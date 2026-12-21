use super::*;
use std::os::unix::fs::MetadataExt;
pub fn ensure_dir(root: &File, dir: &str) -> Result<Dir> {
    if !valid(dir) || dir.contains('/') {
        return Err(invalid());
    }
    if let Err(e) = rustix::fs::mkdirat(root, dir, rustix::fs::Mode::RWXU) {
        if e != rustix::io::Errno::EXIST {
            return Err(e.into());
        }
    }
    Dir::open(root, Path::new(dir))
}
pub fn ensure(root: &File, path: &str, text: &str) -> Result<Value> {
    let (folder, name) = path.split_once('/').ok_or_else(invalid)?;
    if !matches!(folder, "Inbox" | "Daily Notes" | "Templates")
        || !valid(path)
        || !markdown(name)
        || name.contains('/')
        || text.len() > LIMIT as usize
    {
        return Err(invalid());
    }
    let dir = ensure_dir(root, folder)?;
    let target = dir.path().join(name);
    match atomic(&target, text.as_bytes(), true) {
        Ok(()) => Ok(json!(true)),
        Err(e) if e.kind() == ErrorKind::AlreadyExists => {
            if folder == "Inbox" && read_text(&target)? != text {
                return Err(Error::other("Capture filename conflict"));
            }
            Ok(json!(false))
        }
        Err(e) => Err(e),
    }
}
pub fn sanitize_file_stem(title: &str) -> String {
    let cleaned: String = title
        .chars()
        .map(|c| {
            if matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || c.is_control() {
                ' '
            } else {
                c
            }
        })
        .collect();
    let collapsed = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    let lower = collapsed.to_ascii_lowercase();
    let no_ext = if lower.ends_with(".markdown") {
        &collapsed[..collapsed.len() - 9]
    } else if lower.ends_with(".md") {
        &collapsed[..collapsed.len() - 3]
    } else {
        &collapsed
    };
    let trimmed = no_ext
        .trim_start_matches(['.', ' '])
        .trim_end_matches(|c: char| c == '.' || c.is_whitespace())
        .trim();
    let mut out = String::new();
    for ch in trimmed.chars().take(120) {
        // Reserve space for the longest collision suffix on Linux (NAME_MAX).
        if out.len() + ch.len_utf8() + " 999.md".len() > 255 {
            break;
        }
        out.push(ch);
    }
    out.trim_end_matches(|c: char| c == '.' || c.is_whitespace())
        .to_string()
}
pub fn create_inbox_untitled(root: &File) -> Result<Value> {
    let dir = ensure_dir(root, "Inbox")?;
    for n in 1..10_000usize {
        let name = format!("Untitled {n}.md");
        let target = dir.path().join(&name);
        match atomic(&target, b"", true) {
            Ok(()) => {
                return Ok(json!({
                    "path": format!("Inbox/{name}"),
                    "revision": hash(b"")
                }));
            }
            Err(e) if e.kind() == ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e),
        }
    }
    Err(Error::other("Too many untitled notes in Inbox"))
}
pub fn auto_rename_inbox(root: &File, store: &Path, arg: &Value) -> Result<Value> {
    let from = arg["path"].as_str().ok_or_else(invalid)?;
    let Some(rest) = from.strip_prefix("Inbox/") else {
        return Err(invalid());
    };
    if !valid(from) || rest.contains('/') || !markdown(from) {
        return Err(invalid());
    }
    let stem = sanitize_file_stem(arg["title"].as_str().unwrap_or(""));
    if stem.is_empty() {
        return Ok(json!({ "path": from }));
    }
    let dir = ensure_dir(root, "Inbox")?;
    if store.join("rename.json").try_exists()? {
        return Err(Error::other("Resume the pending rename first"));
    }
    let edits = arg.get("edits").cloned().unwrap_or_else(|| json!([]));
    for suffix in 1..=999usize {
        let name = if suffix == 1 {
            format!("{stem}.md")
        } else {
            format!("{stem} {suffix}.md")
        };
        let to = format!("Inbox/{name}");
        if to == from {
            return Ok(json!({ "path": from }));
        }
        if !valid(&to) {
            return Err(invalid());
        }
        if occupied(&dir.path().join(&name))? {
            continue;
        }
        let req = json!({"op":"rename","path":from,"to":to,"edits":edits});
        match rename(root, store, &req) {
            Ok(_) => return Ok(json!({ "path": to })),
            Err(e) if e.kind() == ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e),
        }
    }
    Err(Error::other("Unable to find free note name in Inbox"))
}
fn occupied(path: &Path) -> Result<bool> {
    match fs::symlink_metadata(path) {
        Ok(_) => Ok(true),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(false),
        Err(e) => Err(e),
    }
}
fn at(root: &File, path: &str) -> Result<(Dir, PathBuf)> {
    if !valid(path) {
        return Err(invalid());
    }
    let path = Path::new(path);
    let d = Dir::open(root, path.parent().unwrap())?;
    let target = d.path().join(path.file_name().unwrap());
    Ok((d, target))
}
pub fn rename(root: &File, store: &Path, arg: &Value) -> Result<Value> {
    let journal = store.join("rename.json");
    let mut plan: Value = if arg["op"] == "resume-rename" {
        serde_json::from_slice(&fs::read(&journal)?)?
    } else {
        arg.clone()
    };
    let from = plan["path"].as_str().ok_or_else(invalid)?.to_owned();
    let to = plan["to"].as_str().ok_or_else(invalid)?.to_owned();
    let (_a, src) = at(root, &from)?;
    let (_b, dst) = at(root, &to)?;
    if arg["op"] == "rename" {
        let meta = fs::symlink_metadata(&src)?;
        if !(meta.is_dir() || meta.is_file())
            || occupied(&dst)?
            || to.starts_with(&(from.clone() + "/"))
            || !plan["edits"].is_array()
        {
            return Err(invalid());
        }
        plan["identity"] = json!([meta.dev(), meta.ino()]);
        private_dir(store)?;
        atomic(&journal, &serde_json::to_vec(&plan)?, true)?;
    }
    if plan["moved"] != true {
        let identity = |p: &Path| -> Result<Value> {
            let m = fs::symlink_metadata(p)?;
            Ok(json!([m.dev(), m.ino()]))
        };
        if identity(&src).ok().as_ref() == Some(&plan["identity"]) {
            if let Err(err) = move_new(&src, &dst) {
                // Only cancel a failed move while the original is still in place.
                if identity(&src).ok().as_ref() == Some(&plan["identity"]) {
                    let _ = recovery::discard(&journal);
                }
                return Err(err);
            }
        }
        if identity(&dst)? != plan["identity"] {
            return Err(invalid());
        }
        plan["moved"] = json!(true);
        atomic(&journal, &serde_json::to_vec(&plan)?, false)?;
    }
    for edit in plan["edits"].as_array().ok_or_else(invalid)? {
        let name = edit["path"]
            .as_str()
            .filter(|p| markdown(p))
            .ok_or_else(invalid)?;
        let (_parent, target) = at(root, name)?;
        let text = edit["text"].as_str().ok_or_else(invalid)?;
        let rev = edit["revision"]
            .as_str()
            .filter(|s| s.len() == 64)
            .ok_or_else(invalid)?;
        if read_text(&target)? != text {
            write_note(
                &target,
                text,
                rev,
                &store.join(hash(name.as_bytes())).join("history"),
            )?
        }
    }
    let prefs = store.join("library.json");
    if prefs.try_exists()? {
        let mut v: Value = serde_json::from_slice(&fs::read(&prefs)?)?;
        for key in ["pins", "favorites"] {
            if let Some(paths) = v.get_mut(key).and_then(Value::as_array_mut) {
                for p in paths {
                    if let Some(s) = p.as_str() {
                        if s == from || s.starts_with(&(from.clone() + "/")) {
                            *p = json!(format!("{to}{}", &s[from.len()..]));
                        }
                    }
                }
            }
        }
        atomic(&prefs, &serde_json::to_vec(&v)?, false)?;
    }
    recovery::discard(&journal)?;
    Ok(json!(to))
}
impl Notes {
    pub fn bridge(&mut self, arg: &Value) -> Result<Value> {
        let owner = arg["owner"].as_str().unwrap_or("");
        let cache = self.storage.join("capture").join(hash(owner.as_bytes()));
        match arg["op"].as_str().unwrap_or("") {
            "intent" => {
                if let Some(data) = arg.get("data") {
                    self.intent = Some((owner.into(), data.clone()));
                    return Ok(Value::Null);
                }
                if owner.is_empty() && self.intent.as_ref().is_some_and(|(id, _)| !id.is_empty()) {
                    return Ok(Value::Null);
                }
                return Ok(self
                    .intent
                    .take()
                    .filter(|(id, _)| id == owner)
                    .map(|(_, v)| v)
                    .unwrap_or_default());
            }
            "capture-draft" => {
                if let Some(data) = arg.get("data") {
                    if data.is_null() {
                        recovery::discard(&cache)?;
                    } else {
                        let bytes = serde_json::to_vec(data)?;
                        if bytes.len() > 1048576 {
                            return Err(invalid());
                        }
                        private_dir(cache.parent().unwrap())?;
                        atomic(&cache, &bytes, !cache.try_exists()?)?;
                    }
                }
                return if cache.try_exists()? {
                    Ok(serde_json::from_slice(&fs::read(cache)?)?)
                } else {
                    Ok(Value::Null)
                };
            }
            _ => (),
        }
        let Some(w) = self.active.as_ref() else {
            return if arg["op"] == "current" {
                Ok(Value::Null)
            } else {
                Err(Error::other("Open a folder first"))
            };
        };
        let store = self.storage.join(&w.key);
        let pair = store.join("owner");
        let paired =
            !owner.is_empty() && fs::read_to_string(&pair).ok() == Some(hash(owner.as_bytes()));
        if arg["op"] == "current" {
            return Ok(json!({"id":w.id,"single":w.single,"kind":w.single.as_deref().map(classify_file),"name":w.name,"paired":paired}));
        }
        if arg["id"] != w.id || w.single.is_some() {
            return Err(invalid());
        }
        if arg["op"] == "pair" && !owner.is_empty() {
            private_dir(&store)?;
            if !paired {
                atomic(&pair, hash(owner.as_bytes()).as_bytes(), true)
                    .map_err(|_| Error::other("Folder paired with a different account"))?;
            }
            return Ok(json!(true));
        }
        if arg["op"] == "capture" {
            if !owner.is_empty() && !paired {
                return Err(Error::other(
                    "Pair this folder before capturing linked notes",
                ));
            }
            let id = arg["key"]
                .as_str()
                .filter(|s| s.len() == 36 && s.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-'))
                .ok_or_else(invalid)?;
            let path = format!("Inbox/{id}.md");
            ensure(&w.root, &path, arg["text"].as_str().ok_or_else(invalid)?)?;
            return Ok(json!(path));
        }
        Err(invalid())
    }
}
