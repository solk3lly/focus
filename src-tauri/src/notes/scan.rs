use super::*;
#[derive(Default)]
pub struct Scan {
    job: String,
    pending: Vec<String>,
    current: Option<(String, fs::ReadDir, Dir)>,
    files: Vec<String>,
    checked: usize,
    total: usize,
}
impl Scan {
    pub fn page(&mut self, root: &File, id: &str, arg: &Value) -> Result<Value> {
        let job = arg["jobId"].as_str().ok_or_else(invalid)?;
        if arg["start"] == true {
            let mut pending = vec![String::new()];
            let mut files = vec![];
            if let Some(retry) = arg["retry"].as_array() {
                pending.clear();
                for p in retry {
                    let s = p.as_str().ok_or_else(invalid)?;
                    if !s.is_empty() && !valid(s) {
                        return Err(invalid());
                    }
                    if Dir::open(root, Path::new(s)).is_ok() {
                        pending.push(s.into())
                    } else {
                        files.push(s.into())
                    }
                }
            }
            *self = Self {
                job: job.into(),
                pending,
                files,
                ..Default::default()
            };
        }
        if self.job != job {
            return Err(invalid());
        }
        let mut entries = vec![];
        let mut failed = vec![];
        let mut skipped: Vec<String> = vec![];
        let mut current = String::new();
        let mut count = 0;
        for _ in 0..128 {
            if self.current.is_none() {
                let Some(path) = self.pending.pop() else {
                    break;
                };
                match Dir::open(root, Path::new(&path))
                    .and_then(|d| Ok((fs::read_dir(d.path())?, d)))
                {
                    Ok((iter, d)) => self.current = Some((path, iter, d)),
                    Err(_) => {
                        failed.push(path);
                        continue;
                    }
                }
            }
            let (prefix, iter, _) = self.current.as_mut().unwrap();
            match iter.next() {
                None => self.current = None,
                Some(Err(_)) => failed.push(prefix.clone()),
                Some(Ok(entry)) => {
                    let Ok(name) = entry.file_name().into_string() else {
                        skipped.push("Invalid UTF-8 filename".into());
                        continue;
                    };
                    let path = if prefix.is_empty() {
                        name
                    } else {
                        format!("{prefix}/{name}")
                    };
                    if !valid(&path) {
                        continue;
                    }
                    match entry.file_type() {
                        Ok(t) if t.is_dir() => {
                            self.pending.push(path.clone());
                            entries.push(json!({"path":path,"dir":true}));
                        }
                        Ok(t) if t.is_file() => self.files.push(path),
                        Ok(_) => continue,
                        Err(_) => failed.push(path),
                    }
                }
            }
        }
        let found = self.files.len() + self.checked;
        let scanning = self.current.is_some() || !self.pending.is_empty();
        if !scanning {
            self.total = found;
            for _ in 0..64 {
                let Some(path) = self.files.pop() else { break };
                self.checked += 1;
                current = path.clone();
                let p = Path::new(&path);
                let result = Dir::open(root, p.parent().unwrap())
                    .and_then(|d| fs::symlink_metadata(d.path().join(p.file_name().unwrap())));
                match result {
                    Ok(m) if m.is_file() => {
                        let kind = classify_file(&path);
                        let ext = file_ext(&path);
                        let modified = m
                            .modified()
                            .ok()
                            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                            .map(|d| d.as_millis());
                        entries.push(json!({"path":path,"modified":modified,"size":m.len(),"kind":kind,"ext":ext}));
                        count += 1;
                    }
                    _ => failed.push(path),
                }
            }
        }
        let phase = if scanning {
            "discover"
        } else if self.files.is_empty() {
            "done"
        } else {
            "index"
        };
        Ok(
            json!({"workspaceId":id,"jobId":job,"phase":phase,"found":found,"processed":self.checked,"total":if scanning{None}else{Some(self.total)},"failed":failed,"skipped":skipped,"current":current,"entries":entries,"count":count}),
        )
    }
}
#[test]
fn scan_nested() {
    let tmp = tempfile::tempdir().unwrap();
    let root = File::open(tmp.path()).unwrap();
    let mut scan = Scan::default();
    let start = json!({"start":true,"jobId":"1"});
    assert_eq!(scan.page(&root, "x", &start).unwrap()["total"], 0);
    for dir in ["A", "B"] {
        fs::create_dir(tmp.path().join(dir)).unwrap();
        fs::write(tmp.path().join(dir).join("README.md"), "note").unwrap();
    }
    let page = scan.page(&root, "x", &start).unwrap();
    assert_eq!(page["total"], 2);
    assert!(scan.page(&root, "x", &json!({"jobId":"0"})).is_err());
}

#[test]
fn scan_hides_dotfiles_silently_and_emits_non_markdown_kinds() {
    let tmp = tempfile::tempdir().unwrap();
    fs::create_dir(tmp.path().join(".git")).unwrap();
    fs::write(tmp.path().join(".git/config"), "[core]").unwrap();
    fs::create_dir(tmp.path().join(".obsidian")).unwrap();
    fs::write(tmp.path().join(".obsidian/app.json"), "{}").unwrap();
    fs::write(tmp.path().join(".gitignore"), "*.tmp").unwrap();
    fs::write(tmp.path().join("desktop.ini"), "[x]").unwrap();
    fs::write(tmp.path().join("note.md"), "# Hi").unwrap();
    fs::write(tmp.path().join("photo.png"), [1, 2, 3]).unwrap();
    fs::write(tmp.path().join("doc.pdf"), "%PDF").unwrap();
    fs::write(tmp.path().join("script.py"), "print(1)").unwrap();
    fs::write(tmp.path().join("sheet.xlsx"), "x").unwrap();
    fs::write(tmp.path().join("book.epub"), "e").unwrap();

    let root = File::open(tmp.path()).unwrap();
    let mut scan = Scan::default();
    let mut entries = vec![];
    let mut skipped = vec![];
    let mut page = scan
        .page(&root, "w", &json!({"start":true,"jobId":"j1"}))
        .unwrap();
    loop {
        if let Some(arr) = page["entries"].as_array() {
            entries.extend(arr.iter().cloned());
        }
        if let Some(arr) = page["skipped"].as_array() {
            skipped.extend(arr.iter().cloned());
        }
        if page["phase"] == "done" {
            break;
        }
        page = scan.page(&root, "w", &json!({"jobId":"j1"})).unwrap();
    }
    assert!(
        skipped.is_empty(),
        "expected no skipped dotfiles, got {skipped:?}"
    );
    let by_path: std::collections::HashMap<_, _> = entries
        .iter()
        .filter(|e| e["dir"] != true)
        .map(|e| {
            (
                e["path"].as_str().unwrap(),
                e["kind"].as_str().unwrap_or(""),
            )
        })
        .collect();
    assert_eq!(by_path.len(), 6);
    assert_eq!(by_path.get("note.md"), Some(&"markdown"));
    assert_eq!(by_path.get("photo.png"), Some(&"image"));
    assert_eq!(by_path.get("doc.pdf"), Some(&"pdf"));
    assert_eq!(by_path.get("script.py"), Some(&"code"));
    assert_eq!(by_path.get("sheet.xlsx"), Some(&"spreadsheet"));
    assert_eq!(by_path.get("book.epub"), Some(&"epub"));
    assert!(!by_path.contains_key(".gitignore"));
    assert!(!by_path.contains_key("desktop.ini"));
}

#[test]
fn scan_pages_preserve_sources_and_count_missing_items_on_retry() {
    let tmp = tempfile::tempdir().unwrap();
    let root = File::open(tmp.path()).unwrap();
    let mut scan = Scan::default();
    let bytes = "\u{feff}---\r\ny: ok # note\n---\r\n# 日  \n";
    for i in 0..160 {
        fs::write(tmp.path().join(format!("{i}.md")), bytes).unwrap();
    }
    let mut page = scan
        .page(&root, "w", &json!({"start":true,"jobId":"one"}))
        .unwrap();
    assert_eq!(page["phase"], "discover");
    assert_eq!(page["total"], Value::Null);
    while page["phase"] != "done" {
        page = scan.page(&root, "w", &json!({"jobId":"one"})).unwrap();
    }
    assert_eq!(page["processed"], 160);
    assert_eq!(fs::read_dir(tmp.path()).unwrap().count(), 160);
    for entry in fs::read_dir(tmp.path()).unwrap() {
        assert_eq!(fs::read(entry.unwrap().path()).unwrap(), bytes.as_bytes());
    }
    let partial = scan
        .page(
            &root,
            "w",
            &json!({"jobId":"retry","start":true,"retry":["1.md","gone.md"]}),
        )
        .unwrap();
    assert_eq!(partial["processed"], 2);
    assert_eq!(partial["failed"], json!(["gone.md"]));
    assert!(scan.page(&root, "w", &json!({"jobId":"one"})).is_err());
}
