use super::*;
use std::{
    collections::BTreeSet,
    os::unix::{
        ffi::OsStringExt,
        fs::{symlink, MetadataExt, PermissionsExt},
    },
    sync::{Arc, Barrier},
    thread,
};
fn setup() -> (tempfile::TempDir, PathBuf, Notes, Value) {
    let tmp = tempfile::tempdir().unwrap();
    let p = tmp.path().join("vault");
    fs::create_dir(&p).unwrap();
    let mut n = Notes::new(tmp.path().join("cfg"));
    let id = n.grant(p.clone(), false).unwrap()["id"].clone();
    (tmp, p, n, id)
}
fn store(n: &Notes) -> PathBuf {
    n.storage.join(&n.active.as_ref().unwrap().key)
}
#[test]
fn hidden_and_external() {
    let (_t, p, mut n, id) = setup();
    for name in [
        ".git/config",
        ".obsidian/app",
        ".env",
        ".DS_Store",
        "a/.hidden/b.md",
        "Desktop.INI",
        "THUMBS.DB",
        "node_modules/mod.js",
    ] {
        let f = p.join(name);
        fs::create_dir_all(f.parent().unwrap()).unwrap();
        fs::write(&f, "x").unwrap();
        assert!(!valid(name));
        for op in ["read", "open-external", "draft", "trash"] {
            assert!(n
                .run(json!({"id":id,"op":op,"path":name,"app":"invalid"}))
                .is_err())
        }
        assert!(stream::serve_file(&n.active.as_ref().unwrap().root, name, None).is_err());
    }
    assert!(n.grant(p.join(".env"), true).is_err());
    assert!(n.grant(p.join(".git"), false).is_err());
    symlink(".git", p.join("git")).unwrap();
    let page = n
        .run(json!({"op":"scan","jobId":"t","id":id,"start":true}))
        .unwrap();
    assert_eq!(page["entries"], json!([{"dir":true,"path":"a"}]));
    assert_eq!(page["skipped"], json!([]));
    assert!(n
        .run(json!({"op":"scan","id":id,"jobId":"t","start":true,"retry":[".git/config"]}))
        .is_err());
    for op in ["drafts", "trashed"] {
        assert_eq!(n.run(json!({"op":op,"id":id})).unwrap(), json!([]))
    }
    for name in [
        "-arg.SH",
        "x.AppImage",
        "x.PS1",
        "x.BAT",
        "x.CMD",
        "x.VBS",
        "x.COM",
        "a.txt.sh",
    ] {
        assert!(is_blocked_executable(name), "{name}");
    }
    assert!(valid("-arg.txt") && !is_blocked_executable("a.sh.txt"));
    assert_eq!(classify_file("x.HEIF"), "image");
    assert_eq!(classify_file("x.NDJSON"), "tabular");
    fs::write(p.join("run.sh"), "").unwrap();
    for (i, target) in [".env", "run.sh"].iter().enumerate() {
        let name = format!("alias{i}.txt");
        symlink(target, p.join(&name)).unwrap();
        assert!(n
            .run(json!({"id":id,"op":"open-external","path":name}))
            .is_err());
    }
    for op in ["spreadsheet-meta", "spreadsheet-rows"] {
        assert!(spreadsheet::Cache::default()
            .request(
                &File::open(&p).unwrap(),
                &json!({"path":".git/x.xlsx","op":op})
            )
            .is_err());
    }
}
#[test]
fn external_canonical_policy_contract() {
    let src = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/src/notes/mod.rs"));
    let action = src
        .split("if op == \"open-external\"")
        .nth(1)
        .unwrap()
        .split("_ => return Err")
        .next()
        .unwrap();
    assert!(
        action.contains("!valid(rel_str)")
            && action.contains("is_blocked_executable(rel_str)")
            && action.contains(".arg(\"--\")")
    );
}
#[test]
fn collision_cleanup_and_nested_path() {
    let (_t, p, mut n, id) = setup();
    fs::create_dir_all(p.join("Inbox/nested")).unwrap();
    fs::write(p.join("Inbox/nested/a.md"), "x").unwrap();
    assert!(n
        .run(json!({"id":id,"op":"auto-rename","path":"Inbox/nested/a.md","title":"b"}))
        .is_err());
    let d = store(&n);
    private_dir(&d).unwrap();
    fs::write(p.join("a.md"), "old").unwrap();
    fs::write(p.join("b.md"), "external").unwrap();
    let m = fs::metadata(p.join("a.md")).unwrap();
    let j = d.join("rename.json");
    fs::write(
        &j,
        json!({"path":"a.md","to":"b.md","edits":[],"identity":[m.dev(),m.ino()]}).to_string(),
    )
    .unwrap();
    assert_eq!(
        n.run(json!({"op":"resume-rename","id":id}))
            .unwrap_err()
            .kind(),
        ErrorKind::AlreadyExists
    );
    assert!(!j.exists());
    assert_eq!(fs::read(p.join("b.md")).unwrap(), b"external");
}
#[test]
fn create_and_rename_threads() {
    let (_t, p, n, id) = setup();
    let d = store(&n);
    let shared = Arc::new(Mutex::new(n));
    let batch = |count: usize, rename: bool| {
        let start = Arc::new(Barrier::new(count));
        let jobs=(1..=count).map(|i|{let b=start.clone();let n=shared.clone();let id=id.clone();thread::spawn(move||{
 b.wait();let req=if rename{json!({"id":id,"op":"auto-rename","title":"Shared Title","path":format!("Inbox/Untitled {i}.md")})}else{json!({"id":id,"op":"create-untitled"})};
 n.lock().unwrap().run(req).unwrap()["path"].as_str().unwrap().to_string()
 })}).collect::<Vec<_>>();
        jobs.into_iter()
            .map(|h| h.join().unwrap())
            .collect::<BTreeSet<_>>()
    };
    assert_eq!(
        batch(24, false),
        (1..=24).map(|i| format!("Inbox/Untitled {i}.md")).collect()
    );
    for i in 1..=24 {
        fs::write(p.join(format!("Inbox/Untitled {i}.md")), format!("body{i}")).unwrap()
    }
    let names = batch(12, true);
    assert_eq!(names.len(), 12);
    assert!(!d.join("rename.json").exists());
    assert_eq!(
        names
            .iter()
            .map(|s| fs::read_to_string(p.join(s)).unwrap())
            .collect::<BTreeSet<_>>(),
        (1..=12).map(|i| format!("body{i}")).collect()
    );
    assert_eq!(fs::read_dir(p.join("Inbox")).unwrap().count(), 24);
    // Independent descriptors contend on persist_noclobber without the Notes mutex.
    let start = Arc::new(Barrier::new(16));
    let jobs = (0..16)
        .map(|_| {
            let b = start.clone();
            let root = File::open(&p).unwrap();
            thread::spawn(move || {
                b.wait();
                workspace::create_inbox_untitled(&root).unwrap()["path"].to_string()
            })
        })
        .collect::<Vec<_>>();
    assert_eq!(
        jobs.into_iter()
            .map(|h| h.join().unwrap())
            .collect::<BTreeSet<_>>()
            .len(),
        16
    );
}
#[test]
fn scan_unusual() {
    let (_t, p, mut n, id) = setup();
    let start = json!({"op":"scan","start":true,"jobId":"t","id":id});
    assert_eq!(n.run(start.clone()).unwrap()["total"], 0);
    let restricted = p.join("denied");
    fs::create_dir(&restricted).unwrap();
    fs::set_permissions(&restricted, fs::Permissions::from_mode(0)).unwrap();
    symlink(".", p.join("cycle")).unwrap();
    fs::write(p.join(std::ffi::OsString::from_vec(vec![255])), "x").unwrap();
    fs::create_dir_all(p.join("d/".repeat(200))).unwrap();
    for i in 0..10000 {
        File::create(p.join(format!("{i}.txt"))).unwrap();
    }
    let mut kinds = BTreeSet::new();
    for ext in [
        "md", "png", "pdf", "epub", "docx", "odt", "rtf", "xlsx", "pptx", "csv", "mp3", "mp4",
        "rs", "zzz",
    ] {
        fs::write(p.join(format!("z.{ext}")), "x").unwrap();
    }
    let mut count = 0;
    let mut fails = vec![];
    let mut skipped = vec![];
    let mut dirs = 0;
    for i in 0..500 {
        let page = n
            .run(if i == 0 {
                start.clone()
            } else {
                json!({"op":"scan","id":id,"jobId":"t"})
            })
            .unwrap();
        if i == 0 {
            for j in 0..10000 {
                fs::remove_file(p.join(format!("{j}.txt"))).unwrap()
            }
        }
        for e in page["entries"].as_array().unwrap() {
            if e["dir"] == true {
                dirs += 1
            } else {
                count += 1;
                kinds.insert(e["kind"].to_string());
            }
        }
        fails.extend_from_slice(page["failed"].as_array().unwrap());
        skipped.extend_from_slice(page["skipped"].as_array().unwrap());
        if page["phase"] == "done" {
            break;
        }
    }
    fs::set_permissions(&restricted, fs::Permissions::from_mode(0o700)).unwrap();
    println!(
        "scan files={count} dirs={dirs} fails={} skipped={skipped:?}",
        fails.len()
    );
    assert!(fails.contains(&json!("denied")));
    assert_eq!(dirs, 201);
    assert_eq!(kinds.len(), 14);
    assert_eq!(
        skipped,
        json!(["Invalid UTF-8 filename"])
            .as_array()
            .unwrap()
            .clone()
    );
}
#[test]
fn account_sequences() {
    let (t, p, mut n, _) = setup();
    let cfg = t.path().join("cfg");
    for owner in ["A", "B"] {
        n.bind_account(Some(owner.into()));
        n.grant(p.clone(), false).unwrap();
    }
    for i in 0..81 {
        let mut n = Notes::new(cfg.clone());
        let mut prior = None;
        for j in 0..4 {
            let owner = [None, Some("A".to_string()), Some("B".to_string())]
                [(i / 3usize.pow(j)) % 3]
                .clone();
            let previous = n.active.as_ref().map(|w| w.id.clone());
            n.bind_account(owner.clone());
            if prior != owner {
                if let Some(old) = previous {
                    assert!(n.active_root_for(&old).is_none());
                }
                assert_eq!(n.active.is_some(), owner.is_some());
            }
            prior = owner;
        }
    }
    n.bind_account(None);
    n.grant(p.clone(), false).unwrap();
    n.bind_account(Some("C".into()));
    assert!(n.active.is_some());
    fs::write(p.join("x.txt"), "").unwrap();
    n.grant(p.join("x.txt"), true).unwrap();
    n.bind_account(None);
    assert!(n.active.is_none());
    n.bind_account(Some("B".into()));
    let id = n.active.as_ref().unwrap().id.clone();
    n.run(json!({"op":"close","id":id})).unwrap();
    assert!(!n.scope_file().exists());
}
#[test]
fn corrupt_state() {
    let (t, p, mut n, id) = setup();
    let cfg = t.path().join("cfg");
    let d = store(&n);
    private_dir(&d).unwrap();
    fs::write(p.join("file"), "x").unwrap();
    fs::create_dir(p.join(".hidden")).unwrap();
    for bad in [
        "{".to_owned(),
        "null".to_owned(),
        json!({"path":p.join("file")}).to_string(),
        json!({"path":p.join("deleted")}).to_string(),
        json!({"path":p.join(".hidden")}).to_string(),
    ] {
        fs::write(n.scope_file(), bad).unwrap();
        assert!(Notes::new(cfg.clone()).active.is_none());
        assert!(!n.scope_file().exists());
    }
    for len in [131072, 131073] {
        let data = json!({"x":"x".repeat(len-8)});
        assert_eq!(data.to_string().len(), len);
        assert_eq!(
            n.run(json!({"op":"session","data":data,"id":id})).is_ok(),
            len == 131072
        );
    }
    for data in [json!(true), json!(45), json!([])] {
        assert!(n.run(json!({"op":"session","id":id,"data":data})).is_err());
    }
    let trash = p.join(".dotdash-trash/K");
    fs::create_dir_all(&trash).unwrap();
    fs::write(trash.join("item"), "old").unwrap();
    for path in [".git/config", "../outside"] {
        fs::write(trash.join("original"), path).unwrap();
        assert_eq!(n.run(json!({"id":id,"op":"trashed"})).unwrap(), json!([]));
        assert!(n.run(json!({"op":"restore","id":id,"path":"K"})).is_err());
    }
    fs::write(d.join("library.json"), r#"{"pins":[".git/config",42]}"#).unwrap();
    assert_eq!(
        n.run(json!({"id":id,"op":"library"})).unwrap()["pins"],
        json!([])
    );
    fs::write(d.join("library.json"), "[]").unwrap();
    let shared = Mutex::new(n);
    let res = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        shared.lock().unwrap().run(json!({"op":"library","id":id}))
    }));
    assert!(res.unwrap().is_err());
    assert!(!shared.is_poisoned());
}

#[test]
fn bytes_limits_and_encodings() {
    let (_t, p, mut n, id) = setup();
    for ext in ["md", "py", "js", "csv", "txt"] {
        let path = format!("data.{ext}");
        let text = "\u{feff}---\r\n# YAML  \ntitle: 女👩‍🔬 عربى\r\n---\nbody  \r\n";
        fs::write(p.join(&path), text).unwrap();
        let r = n.run(json!({"id":id,"op":"read","path":path})).unwrap();
        assert_eq!(r["text"], text);
        let next = format!("{text}☃  ");
        n.run(json!({"id":id,"op":"save","path":path,"revision":r["revision"],"text":next}))
            .unwrap();
        assert_eq!(fs::read(p.join(&path)).unwrap(), next.as_bytes());
    }
    for len in [0, LIMIT - 1, LIMIT, LIMIT + 1] {
        let path = "size.md";
        let data = "a".repeat(len as usize);
        fs::write(p.join(path), &data).unwrap();
        let ok = n.run(json!({"id":id,"op":"read","path":path})).is_ok();
        assert_eq!(ok, len <= LIMIT);
        assert_eq!(
            n.run(json!({"id":id,"op":"preview","path":path}))
                .unwrap()
                .as_str()
                .unwrap()
                .len(),
            len.min(65536) as usize
        );
        assert_eq!(n.run(json!({"op":"save","id":id,"path":path,"text":data,"revision":hash(data.as_bytes())})).is_ok(),len<=LIMIT);
    }
    for data in [b"a\0b", b"x\xffy"] {
        fs::write(p.join("bad.md"), data).unwrap();
        for op in ["read", "preview", "save"] {
            let r =
                n.run(json!({"op":op,"id":id,"path":"bad.md","text":"new","revision":hash(data)}));
            println!("bad {data:?} {op} {r:?}");
            assert_eq!(r.is_ok(), op == "preview");
        }
        assert_eq!(fs::read(p.join("bad.md")).unwrap(), data);
    }
}
#[test]
fn long_names() {
    for title in [
        "😀".repeat(120),
        "文".repeat(120),
        "e\u{301}".repeat(120),
        "x\u{1}y".into(),
        "...foo.md.".into(),
        ".".into(),
        "..".into(),
        ".hidden".into(),
        ". .private".into(),
    ] {
        let (_t, p, mut n, id) = setup();
        let d = store(&n);
        let r = n.run(json!({"op":"create-untitled","id":id})).unwrap();
        let path = r["path"].as_str().unwrap();
        fs::write(p.join(path), "safe").unwrap();
        let out = n
            .run(json!({"op":"auto-rename","id":id,"title":title,"path":path}))
            .unwrap();
        assert!(!d.join("rename.json").exists());
        let again = n
            .run(json!({"op":"auto-rename","id":id,"title":"Short","path":out["path"]}))
            .unwrap();
        assert_eq!(again["path"], "Inbox/Short.md");
        let names = fs::read_dir(p.join("Inbox"))
            .unwrap()
            .map(|f| fs::read(f.unwrap().path()).unwrap())
            .collect::<Vec<_>>();
        assert_eq!(names, vec![b"safe".to_vec()]);
    }
}
#[test]
fn lifecycle() {
    let (t, p, mut n, id) = setup();
    let cfg = t.path().join("cfg");
    fs::write(p.join("x.py"), "hello").unwrap();
    fs::copy(
        Path::new(env!("CARGO_MANIFEST_DIR")).join("fixtures/book.xlsx"),
        p.join("book.xlsx"),
    )
    .unwrap();
    assert_eq!(
        n.run(json!({"op":"scan","id":id,"start":true,"jobId":"x"}))
            .unwrap()["total"],
        2
    );
    let r = n.run(json!({"id":id,"op":"create-untitled"})).unwrap();
    n.run(json!({"id":id,"op":"save","path":r["path"],"revision":r["revision"],"text":"# Plan\n- [ ] Go"})).unwrap();
    let path = n
        .run(json!({"op":"auto-rename","id":id,"path":r["path"],"title":"Plan"}))
        .unwrap()["path"]
        .clone();
    let session = json!({"tabs":[{"type":"file","path":path}]});
    n.run(json!({"op":"session","id":id,"data":session}))
        .unwrap();
    let trash = n.run(json!({"op":"trash","id":id,"path":"x.py"})).unwrap();
    n.run(json!({"op":"restore","id":id,"path":trash["path"]}))
        .unwrap();
    let (root, _) = n.active_root_for(id.as_str().unwrap()).unwrap();
    assert_eq!(
        stream::serve_file(&root, "x.py", Some("bytes=1-3"))
            .unwrap()
            .body,
        b"ell"
    );
    let mut cache = spreadsheet::Cache::default();
    for op in ["spreadsheet-meta", "spreadsheet-rows"] {
        cache
            .request(
                &root,
                &json!({"path":"book.xlsx","op":op,"sheet":"Data '字' 1"}),
            )
            .unwrap();
    }
    n.bind_account(Some("A".into()));
    n.bind_account(Some("B".into()));
    assert!(n.active.is_none());
    drop(n);
    let mut new = Notes::new(cfg);
    let key = new.active.as_ref().unwrap().id.clone();
    assert_eq!(new.run(json!({"id":key,"op":"session"})).unwrap(), session);
    assert_eq!(
        new.run(json!({"id":key,"op":"read","path":path})).unwrap()["text"],
        "# Plan\n- [ ] Go"
    );
}
#[test]
fn stale_close() {
    let (_t, p, mut n, old) = setup();
    let new = n.grant(p, false).unwrap()["id"].clone();
    let r = n.run(json!({"id":old,"op":"close"}));
    assert!(r.is_err());
    assert!(n.active_root_for(new.as_str().unwrap()).is_some());
    assert!(n.scope_file().exists());
}
#[test]
fn replacement_and_prefix() {
    let (t, p, mut n, id) = setup();
    fs::create_dir(p.join("foo")).unwrap();
    fs::write(p.join("foo/x.md"), "original").unwrap();
    fs::write(p.join("foobar.md"), "sibling").unwrap();
    n.run(json!({"id":id,"op":"library","data":{"pins":["foo/x.md","foobar.md"]}}))
        .unwrap();
    n.run(json!({"id":id,"op":"rename","path":"foo","to":"bar","edits":[]}))
        .unwrap();
    assert_eq!(
        n.run(json!({"op":"library","id":id})).unwrap()["pins"],
        json!(["bar/x.md", "foobar.md"])
    );
    fs::rename(&p, t.path().join("old")).unwrap();
    fs::create_dir_all(p.join("bar")).unwrap();
    fs::write(p.join("bar/x.md"), "replacement").unwrap();
    assert_eq!(
        n.run(json!({"op":"read","id":id,"path":"bar/x.md"}))
            .unwrap()["text"],
        "original"
    );
}
#[test]
fn raw_rename_contention() {
    // Direct helper calls intentionally bypass the Tauri Notes lock.
    let (_t, p, n, _) = setup();
    let d = store(&n);
    fs::create_dir(p.join("Inbox")).unwrap();
    let barrier = Arc::new(Barrier::new(12));
    let handles = (1..=12)
        .map(|i| {
            let from = format!("Inbox/Untitled {i}.md");
            fs::write(p.join(&from), format!("body{i}")).unwrap();
            let f = File::open(&p).unwrap();
            let dir = d.clone();
            let b = barrier.clone();
            thread::spawn(move || {
                b.wait();
                workspace::auto_rename_inbox(&f, &dir, &json!({"path":from,"title":"Shared Title"}))
            })
        })
        .collect::<Vec<_>>();
    let results = handles
        .into_iter()
        .map(|t| t.join().unwrap())
        .collect::<Vec<_>>();
    let success = results.iter().filter(|r| r.is_ok()).count();
    let names = fs::read_dir(p.join("Inbox"))
        .unwrap()
        .map(|e| e.unwrap().path())
        .collect::<Vec<_>>();
    let bodies = names
        .iter()
        .map(|s| fs::read_to_string(s).unwrap())
        .collect::<BTreeSet<_>>();
    println!(
        "raw callers success={success} errors={} sample={:?} unique={} journal={}",
        12 - success,
        results.iter().find(|x| x.is_err()),
        bodies.len(),
        d.join("rename.json").exists()
    );
    assert_eq!(names.len(), 12);
    assert_eq!(bodies, (1..=12).map(|i| format!("body{i}")).collect());
    assert!(!d.join("rename.json").exists());
}
#[test]
fn account_same_path() {
    let (_t, p, mut n, _) = setup();
    let mut stale = Value::Null;
    for user in ["A", "B"] {
        n.bind_account(Some(user.into()));
        let id = n.grant(p.clone(), false).unwrap()["id"].clone();
        if user == "A" {
            n.run(json!({"id":id,"op":"draft","path":"x.md","text":"not saved by A"}))
                .unwrap();
            n.run(json!({"id":id,"op":"session","data":{"tabs":["A.md"]}}))
                .unwrap();
            stale = id;
        } else {
            assert!(n.run(json!({"id":stale,"op":"drafts"})).is_err());
            let session = n.run(json!({"id":id,"op":"session"})).unwrap();
            let draft = n
                .run(json!({"id":id,"op":"recover","path":"x.md"}))
                .unwrap();
            assert!(draft.is_null() && session.is_null());
        }
    }
}
#[test]
fn stable_scan() {
    let (_t, p, mut n, id) = setup();
    for i in 0..10_000 {
        File::create(p.join(format!("{i}.md"))).unwrap();
    }
    let mut paths = BTreeSet::new();
    for i in 0..300 {
        let page = n
            .run(json!({"op":"scan","id":id,"jobId":"stable","start":i==0}))
            .unwrap();
        for item in page["entries"].as_array().unwrap() {
            assert!(paths.insert(item["path"].as_str().unwrap().to_owned()));
        }
        if page["phase"] == "done" {
            assert_eq!(page["processed"], 10000);
            break;
        }
    }
    assert_eq!(paths.len(), 10000);
}
#[test]
fn strict_recovery_expectations() {
    let (_t, p, mut n, id) = setup();
    let d = store(&n);
    private_dir(&d).unwrap();
    fs::write(d.join("library.json"), "[]").unwrap();
    let result = n.run(json!({"id":id,"op":"library"}));
    assert!(result.is_err() || result.unwrap().is_object());
    drop(p);
}
#[test]
fn strict_retry() {
    let (_t, _p, mut n, id) = setup();
    let r = n.run(json!({"op":"create-untitled","id":id})).unwrap();
    let _ = n.run(json!({"op":"auto-rename","id":id,"path":r["path"],"title":"😀".repeat(120)}));
    assert!(
        !store(&n).join("rename.json").exists(),
        "permanent error must not block later renames"
    );
}
#[test]
fn strict_old_close() {
    let (_t, p, mut n, id) = setup();
    let latest = n.grant(p, false).unwrap();
    let _ = n.run(json!({"op":"close","id":id}));
    assert!(n.active_root_for(latest["id"].as_str().unwrap()).is_some());
}

#[test]
fn long_title_then_short_and_legacy_journal() {
    let (_t, p, mut n, id) = setup();
    for title in ["😀".repeat(120), "文".repeat(120)] {
        let original = n.run(json!({"op":"create-untitled","id":id})).unwrap()["path"].clone();
        fs::write(p.join(original.as_str().unwrap()), "unsaved title").unwrap();
        let next = n
            .run(json!({"op":"auto-rename","id":id,"path":original,"title":title}))
            .unwrap();
        let from = next["path"].as_str().unwrap();
        let meta = fs::metadata(p.join(from)).unwrap();
        let plan = json!({"op":"rename","identity":[meta.dev(),meta.ino()],"path":from,"to":format!("Inbox/{title}.md"),"edits":[]});
        let journal = store(&n).join("rename.json");
        fs::write(&journal, plan.to_string()).unwrap();
        assert!(n.run(json!({"op":"resume-rename","id":id})).is_err());
        assert!(!journal.exists());
        let renamed = n
            .run(json!({"op":"auto-rename","id":id,"path":from,"title":"Short"}))
            .unwrap();
        let name = renamed["path"].as_str().unwrap();
        assert!(name.starts_with("Inbox/Short"));
        assert_eq!(fs::read_to_string(p.join(name)).unwrap(), "unsaved title");
        assert!(!journal.exists());
    }
}
#[test]
fn legacy_quarantine_and_book_positions() {
    let (_t, p, mut n, local) = setup();
    let shared = store(&n);
    let old = shared.join(hash(b"x.md"));
    private_dir(&old).unwrap();
    let data = json!({"path":"x.md","text":"legacy"}).to_string();
    fs::write(old.join("draft.json"), &data).unwrap();
    fs::write(shared.join("session.json"), r#"{"tabs":["legacy"]}"#).unwrap();
    assert_eq!(n.run(json!({"id":local,"op":"drafts"})).unwrap(), json!([]));
    fs::write(p.join("x.epub"), "stub").unwrap();
    for (index, name) in ["A", "B", "A"].into_iter().enumerate() {
        n.bind_account(Some(name.to_owned()));
        let id = n.grant(p.clone(), false).unwrap()["id"].clone();
        assert!(n.run(json!({"id":id,"op":"session"})).unwrap().is_null());
        assert!(n
            .run(json!({"id":id,"op":"recover","path":"x.md"}))
            .unwrap()
            .is_null());
        let book = n.grant(p.join("x.epub"), true).unwrap()["id"].clone();
        let pos = n
            .run(json!({"id":book,"op":"session","path":"x.epub"}))
            .unwrap();
        if name == "B" {
            assert!(pos.is_null());
        } else if index == 0 {
            assert!(pos.is_null());
            n.run(json!({"id":book,"op":"session","path":"x.epub","data":{"position":"A"}}))
                .unwrap();
            assert!(n
                .scope_dir()
                .join(n.active.as_ref().unwrap().key.clone())
                .join(format!("book-{}.json", hash(b"x.epub")))
                .exists());
        } else {
            assert_eq!(pos["position"], "A");
        }
    }
    assert_eq!(fs::read_to_string(old.join("draft.json")).unwrap(), data);
    assert_eq!(
        fs::read_to_string(shared.join("session.json")).unwrap(),
        r#"{"tabs":["legacy"]}"#
    );
}
#[test]
fn save_copy_preserves_the_other_draft() {
    let (_t, p, mut n, _local) = setup();
    fs::write(p.join("x.md"), "on disk").unwrap();
    for who in ["A", "B"] {
        n.bind_account(Some(who.into()));
        let id = n.grant(p.join("x.md"), true).unwrap()["id"].clone();
        n.run(json!({"id":id,"op":"draft","path":"x.md","text":who}))
            .unwrap();
        if who == "B" {
            n.save_copy(
                &json!({"id":id,"path":"x.md","text":"B"}),
                p.join("copy.md"),
            )
            .unwrap();
            let b = n.grant(p.clone(), false).unwrap()["id"].clone();
            assert_eq!(n.run(json!({"id":b,"op":"drafts"})).unwrap(), json!([]));
        }
    }
    n.bind_account(Some("A".into()));
    let a = n.grant(p.clone(), false).unwrap()["id"].clone();
    assert_eq!(
        n.run(json!({"id":a,"op":"recover","path":"x.md"})).unwrap()["text"],
        "A"
    );
    assert_eq!(fs::read_to_string(p.join("copy.md")).unwrap(), "B");
    assert_eq!(fs::read_to_string(p.join("x.md")).unwrap(), "on disk");
}
