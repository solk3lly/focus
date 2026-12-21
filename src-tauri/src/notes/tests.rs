use super::*;
use std::os::unix::fs::symlink;
fn vault(tmp: &tempfile::TempDir, name: &str) -> PathBuf {
    let p = tmp.path().join(name);
    fs::create_dir_all(&p).unwrap();
    p
}
#[test]
fn files_recovery() {
    let tmp = tempfile::tempdir().unwrap();
    let root = vault(&tmp, "vault");
    let prefs = tempfile::tempdir().unwrap();
    let mut s = Notes::new(prefs.path().to_owned());
    let id = s.grant(root.clone(), false).unwrap()["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let call = |op: &str, path: &str, text: &str, revision: &str| json!({"op":op,"id":id,"path":path,"text":text,"revision":revision});
    assert!(s.run(call("create", "../x.md", "x", "")).is_err());
    symlink(prefs.path(), root.join("link")).unwrap();
    assert!(s.run(call("create", "link/x.md", "x", "")).is_err());
    let r = s.run(call("create", "a.md", "abc", "")).unwrap();
    let rev = r["revision"].as_str().unwrap();
    assert!(s.run(call("create", "a.md", "oops", "")).is_err());
    s.run(call("draft", "a.md", "xyz", rev)).unwrap();
    assert_eq!(
        s.run(call("read", "a.md", "", "")).unwrap()["draft"]["text"],
        "xyz"
    );
    s.run(call("save", "a.md", "xyz", rev)).unwrap();
    assert!(s.run(call("save", "a.md", "old", rev)).is_err());
    assert_eq!(std::fs::read(root.join("a.md")).unwrap(), b"xyz");
    let trash = s.run(call("trash", "a.md", "", "")).unwrap();
    s.run(call("create", "a.md", "new", "")).unwrap();
    assert!(s
        .run(call("restore", trash["path"].as_str().unwrap(), "", ""))
        .is_err());
}
#[test]
fn files_reject_read_only_and_symlinks() {
    use std::os::unix::fs::PermissionsExt;
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let path = root.join("a.md");
    fs::write(&path, "safe").unwrap();
    fs::set_permissions(&path, fs::Permissions::from_mode(0o400)).unwrap();
    let rev = hash(b"safe");
    assert!(write_note(&path, "edited", &rev, &root.join("history")).is_err());
    let link = root.join("link.md");
    symlink(&path, &link).unwrap();
    assert!(read_text(&link).is_err());
    assert_eq!(fs::read(&path).unwrap(), b"safe");
}
#[test]
fn drop_grants_only_the_selected_directory_once() {
    let dir = tempfile::tempdir().unwrap();
    let private = tempfile::tempdir().unwrap();
    let mut notes = Notes::new(private.path().to_owned());
    notes.dropped = Some(vault(&dir, "drop-vault"));
    let ws = notes.run(json!({"op":"drop"})).unwrap();
    assert!(ws["id"].is_string());
    assert!(notes.run(json!({"op":"drop"})).is_err());
    let next = notes.grant(vault(&private, "other-vault"), false).unwrap();
    assert_ne!(ws["id"], next["id"]);
    assert!(notes
        .run(json!({"id":ws["id"],"op":"create","path":"n.md"}))
        .is_err());
}
#[test]
fn single_file_recovery_and_preview() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("test.md");
    fs::write(&file, [0xff, 0xfe, 65, 0]).unwrap();
    let mut notes = Notes::new(dir.path().join("config"));
    let grant = notes.grant(file, true).unwrap();
    let call = |op: &str, path: &str| json!({"op":op,"path":path,"id":grant["id"]});
    assert!(notes.run(call("read", "test.md")).is_err());
    assert!(notes.run(call("preview", "test.md")).is_ok());
    assert!(notes.run(call("read", "other.md")).is_err());
    assert!(notes.run(call("trash", "test.md")).is_err());
}
#[test]
fn recovery_after_external_rename_and_restart() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = vault(&tmp, "notes");
    let cfg = tempfile::tempdir().unwrap();
    let path = dir.join("original.md");
    fs::write(&path, "old").unwrap();
    let mut s = Notes::new(cfg.path().into());
    let single = s.grant(path.clone(), true).unwrap();
    s.run(json!({"op":"draft","id":single["id"],"path":"original.md","text":"draft","revision":hash(b"old")})).unwrap();
    let moved = dir.join("moved.md");
    fs::rename(&path, &moved).unwrap();
    let arg = json!({"id":single["id"],"path":"original.md","text":"draft"});
    assert!(s.save_copy(&arg, moved.clone()).is_err());
    assert_eq!(fs::read(&moved).unwrap(), b"old");
    assert!(s.save_copy(&arg, dir.join("copy.txt")).is_err());
    drop(s);
    let mut s = Notes::new(cfg.path().into());
    let folder = s.grant(dir.clone(), false).unwrap();
    let list = s.run(json!({"op":"drafts","id":folder["id"]})).unwrap();
    assert_eq!(list, json!(["original.md"]));
    let data = s
        .run(json!({"op":"recover","id":folder["id"],"path":"original.md"}))
        .unwrap();
    assert_eq!(data["text"], "draft");
    let grant = s.grant(moved.clone(), true).unwrap();
    let copy = dir.join("copy.md");
    assert!(s.save_copy(&arg, copy.clone()).is_err());
    let next = s
        .save_copy(
            &json!({"id":grant["id"],"path":"moved.md","text":"draft"}),
            copy.clone(),
        )
        .unwrap();
    assert_eq!(next["single"], "copy.md");
    assert_eq!(fs::read(copy).unwrap(), b"draft");
    assert_eq!(fs::read(moved).unwrap(), b"old");
}

#[test]
fn recovery_interrupted_exchange() {
    for stage in ["full", "prepared", "exchanged"] {
        let dir = tempfile::tempdir().unwrap();
        let cfg = tempfile::tempdir().unwrap();
        let path = dir.path().join("a.md");
        fs::write(&path, "before").unwrap();
        let mut notes = Notes::new(cfg.path().into());
        let w = notes.grant(path.clone(), true).unwrap();
        let arg = |op: &str, w: &Value| json!({"op":op,"id":w["id"],"path":"a.md","revision":hash(b"before"),"text":"after"});
        notes.run(arg("draft", &w)).unwrap();
        interrupt_at(stage);
        let error = notes.run(arg("save", &w)).unwrap_err();
        if stage == "full" {
            assert_eq!(error.raw_os_error(), Some(28));
        }
        drop(notes);
        let mut fresh = Notes::new(cfg.path().into());
        let next = fresh.grant(path.clone(), true).unwrap();
        let read = fresh.run(arg("read", &next)).unwrap();
        if stage == "exchanged" {
            assert_eq!(read["text"], "after");
            assert!(read["draft"].is_null());
        } else {
            assert_eq!(read["text"], "before");
            assert_eq!(read["draft"]["text"], "after");
            fresh.run(arg("save", &next)).unwrap();
        }
        assert_eq!(fs::read(&path).unwrap(), b"after");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }
}
#[test]
fn attachments_are_scoped_and_recoverable() {
    let tmp = tempfile::tempdir().unwrap();
    let root = vault(&tmp, "vault");
    let cfg = tempfile::tempdir().unwrap();
    let mut n = Notes::new(cfg.path().into());
    let id = n.grant(root, false).unwrap()["id"].clone();
    let paste = json!({"id":id,"op":"paste","data":"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAP693mgAAAABJRU5ErkJggg=="});
    let a = n.run(paste.clone()).unwrap();
    let b = n.run(paste).unwrap();
    assert_ne!(a, b);
    assert!(n
        .run(json!({"id":id,"op":"image","path":a}))
        .unwrap()
        .as_str()
        .unwrap()
        .starts_with("data:image/png"));
    assert!(n
        .run(json!({"id":id,"op":"image","path":"../outside.png"}))
        .is_err());
    assert!(n
        .run(json!({"id":id,"op":"paste","data":"PHN2Zz4="}))
        .is_err());
    assert_eq!(
        n.run(json!({"id":id,"op":"pending-images"}))
            .unwrap()
            .as_array()
            .unwrap()
            .len(),
        2
    );
}
#[test]
fn rename_resume_never_overwrites_an_intervening_edit() {
    let tmp = tempfile::tempdir().unwrap();
    let root = vault(&tmp, "vault");
    let cfg = tempfile::tempdir().unwrap();
    let grant = || {
        let mut n = Notes::new(cfg.path().into());
        let id = n.grant(root.clone(), false).unwrap()["id"].clone();
        (n, id)
    };
    let (mut n, id) = grant();
    fs::write(root.join("A.md"), "a").unwrap();
    fs::write(root.join("B.md"), "changed").unwrap();
    let op = json!({"id":id,"op":"rename","path":"A.md","to":"Z.md","edits":[{"path":"B.md","revision":hash(b"[[A]]"),"text":"[[Z]]"}]});
    assert!(n.run(op).is_err());
    assert_eq!(fs::read(root.join("B.md")).unwrap(), b"changed");
    assert!(root.join("Z.md").exists());
    fs::write(root.join("B.md"), "[[A]]").unwrap();
    let (mut fresh, id) = grant();
    fresh.run(json!({"id":id,"op":"resume-rename"})).unwrap();
    assert_eq!(fs::read(root.join("B.md")).unwrap(), b"[[Z]]");
}
#[test]
fn daily_and_capture_are_exclusive() {
    let tmp = tempfile::tempdir().unwrap();
    let root = vault(&tmp, "vault");
    let cfg = tempfile::tempdir().unwrap();
    let mut n = Notes::new(cfg.path().into());
    let id = n.grant(root.clone(), false).unwrap()["id"].clone();
    for path in ["Daily Notes/2026-01-02.md", "Inbox/entry.md"] {
        let create = json!({"id":id,"op":"ensure","path":path,"text":"first"});
        n.run(create.clone()).unwrap();
        n.run(create).unwrap();
        assert_eq!(fs::read(root.join(path)).unwrap(), b"first");
    }
}
#[test]
fn capture_retries_are_account_bound_and_never_silently_succeed_without_a_folder() {
    let tmp = tempfile::tempdir().unwrap();
    let root = vault(&tmp, "vault");
    let cfg = tempfile::tempdir().unwrap();
    let mut n = Notes::new(cfg.path().into());
    let key = "12345678-1234-1234-1234-123456789abc";
    let mut capture = json!({"op":"capture","key":key,"owner":"one","text":"Unique quote"});
    assert!(n.bridge(&capture).is_err());
    n.bridge(&json!({"op":"capture-draft","owner":"one","data":{"key":key,"body":"Unique quote"}}))
        .unwrap();
    let mut n = Notes::new(cfg.path().into());
    assert_eq!(
        n.bridge(&json!({"op":"capture-draft","owner":"one"}))
            .unwrap()["key"],
        key
    );
    assert!(n
        .bridge(&json!({"op":"capture-draft","owner":"two"}))
        .unwrap()
        .is_null());
    let id = n.grant(root.clone(), false).unwrap()["id"].clone();
    capture["id"] = id.clone();
    n.bridge(&json!({"op":"pair","id":id,"owner":"one"}))
        .unwrap();
    n.bridge(&capture).unwrap();
    n.bridge(&capture).unwrap();
    assert_eq!(fs::read_dir(root.join("Inbox")).unwrap().count(), 1);
    capture["owner"] = json!("two");
    assert!(n.bridge(&capture).is_err());
    n.bridge(&json!({"op":"intent","owner":"one","data":{"refs":[{"kind":"topic","id":"t"}]}}))
        .unwrap();
    assert!(n
        .bridge(&json!({"op":"intent","owner":""}))
        .unwrap()
        .is_null());
    assert!(n.bridge(&json!({"op":"intent","owner":"one"})).unwrap()["refs"].is_array());
}

#[test]
fn switching_accounts_revokes_automatic_workspace_and_intent() {
    let tmp = tempfile::tempdir().unwrap();
    let root = vault(&tmp, "vault");
    let cfg = tempfile::tempdir().unwrap();
    let mut n = Notes::new(cfg.path().into());
    let id = n.grant(root.clone(), false).unwrap()["id"].clone();
    n.bind_account(Some("first".into()));
    assert_eq!(n.active.as_ref().unwrap().id, id);
    n.dropped = Some(root);
    n.intent = Some(("first".into(), json!({"title":"private"})));
    n.bind_account(None);
    assert!(n.active.is_none() && n.dropped.is_none() && n.intent.is_none());
    n.bind_account(Some("second".into()));
    assert!(n.run(json!({"op":"library","id":id})).is_err());
    assert!(n
        .authorized_bridge(&json!({"op":"capture-draft","owner":"first"}))
        .is_err());
}

#[test]
fn active_folder_persists_per_scope_and_ignores_missing_targets() {
    let local_tmp = tempfile::tempdir().unwrap();
    let alice_tmp = tempfile::tempdir().unwrap();
    let bob_tmp = tempfile::tempdir().unwrap();
    let local_dir = vault(&local_tmp, "LocalVault");
    let alice_dir = vault(&alice_tmp, "AliceVault");
    let bob_dir = vault(&bob_tmp, "BobVault");
    let cfg = tempfile::tempdir().unwrap();

    // Anonymous local user opens local_dir -> persists across restart.
    let mut n = Notes::new(cfg.path().into());
    n.grant(local_dir, false).unwrap();
    drop(n);
    let mut restarted = Notes::new(cfg.path().into());
    let cur = restarted.bridge(&json!({"op":"current"})).unwrap();
    assert_eq!(cur["name"], "LocalVault");

    // User A logs in and opens alice_dir; saved only under User A's scope.
    restarted.bind_account(Some("user-a".into()));
    restarted.grant(alice_dir, false).unwrap();
    drop(restarted);

    // Restart unauthenticated -> sees LocalVault, NEVER AliceVault.
    let mut anon = Notes::new(cfg.path().into());
    let anon_cur = anon.bridge(&json!({"op":"current"})).unwrap();
    assert_eq!(anon_cur["name"], "LocalVault");

    // Switching to User B -> does NOT see AliceVault.
    anon.bind_account(Some("user-b".into()));
    assert!(anon.bridge(&json!({"op":"current"})).unwrap().is_null()
        || anon.bridge(&json!({"op":"current"})).unwrap()["name"] != "AliceVault");

    // User B opens BobVault.
    anon.grant(bob_dir, false).unwrap();

    // Switching back to User A restores AliceVault; User B restores BobVault.
    anon.bind_account(Some("user-a".into()));
    assert_eq!(anon.bridge(&json!({"op":"current"})).unwrap()["name"], "AliceVault");
    anon.bind_account(Some("user-b".into()));
    assert_eq!(anon.bridge(&json!({"op":"current"})).unwrap()["name"], "BobVault");

    // Explicit close clears persisted folder for User B.
    let bob_id = anon.bridge(&json!({"op":"current"})).unwrap()["id"].clone();
    anon.run(json!({"op":"close","id":bob_id})).unwrap();
    drop(anon);
    let mut check_b = Notes::new(cfg.path().into());
    check_b.bind_account(Some("user-b".into()));
    assert!(check_b.bridge(&json!({"op":"current"})).unwrap().is_null());

    // Deleted persisted folder clears stale pointer gracefully.
    drop(alice_tmp);
    check_b.bind_account(Some("user-a".into()));
    assert!(check_b.bridge(&json!({"op":"current"})).unwrap().is_null());
}

#[test]
fn grant_rejects_hidden_targets_and_recent_op_is_removed() {
    let root = tempfile::tempdir().unwrap();
    let cfg = tempfile::tempdir().unwrap();
    let hidden_git = root.path().join(".git");
    let hidden_obs = root.path().join(".obsidian");
    fs::create_dir(&hidden_git).unwrap();
    fs::create_dir(&hidden_obs).unwrap();
    let hidden_file = root.path().join(".env");
    fs::write(&hidden_file, "SECRET=1").unwrap();

    let mut n = Notes::new(cfg.path().into());
    assert!(n.grant(hidden_git, false).is_err());
    assert!(n.grant(hidden_obs, false).is_err());
    assert!(n.grant(hidden_file, true).is_err());
    assert!(n.run(json!({"op":"recent"})).is_err());
}

#[test]
fn classify_file_maps_all_supported_kinds() {
    assert_eq!(classify_file("notes/a.md"), "markdown");
    assert_eq!(classify_file("src/app.py"), "code");
    assert_eq!(classify_file("LICENSE"), "code");
    assert_eq!(classify_file("img/photo.png"), "image");
    assert_eq!(classify_file("docs/paper.pdf"), "pdf");
    assert_eq!(classify_file("books/novel.epub"), "epub");
    assert_eq!(classify_file("office/doc.docx"), "docx");
    assert_eq!(classify_file("office/doc.odt"), "odt");
    assert_eq!(classify_file("office/doc.rtf"), "rtf");
    assert_eq!(classify_file("office/sheet.xlsx"), "spreadsheet");
    assert_eq!(classify_file("office/slides.pptx"), "pptx");
    assert_eq!(classify_file("data/table.csv"), "tabular");
    assert_eq!(classify_file("media/track.mp3"), "audio");
    assert_eq!(classify_file("media/clip.mp4"), "video");
    assert_eq!(classify_file("archive/bundle.zip"), "binary");
    assert!(is_hidden_segment(".git"));
    assert!(is_hidden_segment(".obsidian"));
    assert!(is_hidden_segment("desktop.ini"));
    assert!(!is_hidden_segment("notes.md"));
}

#[test]
fn editable_text_ops_support_code_and_reject_hidden_or_binary() {
    let tmp = tempfile::tempdir().unwrap();
    let root = vault(&tmp, "vault");
    let cfg = tempfile::tempdir().unwrap();
    fs::write(root.join("script.py"), "print('hi')\n").unwrap();
    fs::write(root.join("notes.txt"), "hello\n").unwrap();
    fs::write(root.join(".env"), "SECRET=1\n").unwrap();
    fs::write(root.join("archive.zip"), b"PK\x03\x04\x00\x01").unwrap();

    let mut n = Notes::new(cfg.path().into());
    let id = n.grant(root.clone(), false).unwrap()["id"].clone();
    let read_py = n
        .run(json!({"op":"read","id":id,"path":"script.py"}))
        .unwrap();
    assert_eq!(read_py["text"], "print('hi')\n");
    let rev = read_py["revision"].as_str().unwrap();
    n.run(json!({"op":"save","id":id,"path":"script.py","text":"print('ok')\n","revision":rev}))
        .unwrap();
    assert_eq!(fs::read_to_string(root.join("script.py")).unwrap(), "print('ok')\n");
    assert!(n.run(json!({"op":"read","id":id,"path":"notes.txt"})).is_ok());
    assert!(n.run(json!({"op":"read","id":id,"path":".env"})).is_err());
    assert!(n.run(json!({"op":"read","id":id,"path":"archive.zip"})).is_err());
    assert!(n
        .run(json!({"op":"open-external","id":id,"path":".env","app":"system"}))
        .is_err());
    fs::write(root.join("run.sh"), "#!/bin/sh\necho hi\n").unwrap();
    assert!(n
        .run(json!({"op":"open-external","id":id,"path":"run.sh","app":"system"}))
        .is_err());
}

#[test]
fn create_inbox_untitled_picks_smallest_free_integer() {
    let tmp = tempfile::tempdir().unwrap();
    let root = vault(&tmp, "vault");
    let cfg = tempfile::tempdir().unwrap();
    let mut n = Notes::new(cfg.path().into());
    let id = n.grant(root.clone(), false).unwrap()["id"].clone();

    let r1 = n.run(json!({"op":"create-untitled","id":id})).unwrap();
    let r2 = n.run(json!({"op":"create-untitled","id":id})).unwrap();
    let r3 = n.run(json!({"op":"create-untitled","id":id})).unwrap();
    assert_eq!(r1["path"], "Inbox/Untitled 1.md");
    assert_eq!(r2["path"], "Inbox/Untitled 2.md");
    assert_eq!(r3["path"], "Inbox/Untitled 3.md");
    assert!(root.join("Inbox/Untitled 1.md").exists());
    assert_eq!(fs::read(root.join("Inbox/Untitled 1.md")).unwrap(), b"");
    assert_eq!(r1["revision"], hash(b""));

    fs::remove_file(root.join("Inbox/Untitled 2.md")).unwrap();
    let r4 = n.run(json!({"op":"create-untitled","id":id})).unwrap();
    assert_eq!(r4["path"], "Inbox/Untitled 2.md");
}

#[test]
fn auto_rename_inbox_deduplicates_without_clobber() {
    let tmp = tempfile::tempdir().unwrap();
    let root = vault(&tmp, "vault");
    let cfg = tempfile::tempdir().unwrap();
    let mut n = Notes::new(cfg.path().into());
    let id = n.grant(root.clone(), false).unwrap()["id"].clone();

    let r1 = n.run(json!({"op":"create-untitled","id":id})).unwrap();
    let r2 = n.run(json!({"op":"create-untitled","id":id})).unwrap();
    fs::write(root.join("Inbox/Untitled 1.md"), "# Rencana Belajar\n").unwrap();
    fs::write(root.join("Inbox/Untitled 2.md"), "# Rencana Belajar\n").unwrap();

    let out1 = n
        .run(json!({"op":"auto-rename","id":id,"path":r1["path"],"title":"Rencana Belajar","edits":[]}))
        .unwrap();
    assert_eq!(out1["path"], "Inbox/Rencana Belajar.md");

    let out2 = n
        .run(json!({"op":"auto-rename","id":id,"path":r2["path"],"title":"Rencana Belajar","edits":[]}))
        .unwrap();
    assert_eq!(out2["path"], "Inbox/Rencana Belajar 2.md");
    assert!(root.join("Inbox/Rencana Belajar.md").exists());
    assert!(root.join("Inbox/Rencana Belajar 2.md").exists());

    // Rejects renaming notes outside Inbox/.
    fs::write(root.join("Outside.md"), "stay").unwrap();
    assert!(n
        .run(json!({"op":"auto-rename","id":id,"path":"Outside.md","title":"Moved","edits":[]}))
        .is_err());

    // Sanitizes illegal characters & leading dots.
    let r3 = n.run(json!({"op":"create-untitled","id":id})).unwrap();
    let out3 = n
        .run(json!({"op":"auto-rename","id":id,"path":r3["path"],"title":".hidden: a/b? *c*","edits":[]}))
        .unwrap();
    assert_eq!(out3["path"], "Inbox/hidden a b c.md");

    // Empty title leaves Untitled N.md untouched.
    let r4 = n.run(json!({"op":"create-untitled","id":id})).unwrap();
    let out4 = n
        .run(json!({"op":"auto-rename","id":id,"path":r4["path"],"title":"   ","edits":[]}))
        .unwrap();
    assert_eq!(out4["path"], r4["path"]);
}

#[test]
fn session_op_persists_inside_private_storage_only() {
    let tmp = tempfile::tempdir().unwrap();
    let root = vault(&tmp, "vault");
    let cfg = tempfile::tempdir().unwrap();
    let mut n = Notes::new(cfg.path().into());
    let id = n.grant(root.clone(), false).unwrap()["id"].clone();

    assert!(n.run(json!({"op":"session","id":id})).unwrap().is_null());
    let payload = json!({
        "tabs": [{"id":"t1","type":"home"},{"id":"t2","type":"file","path":"a.md","kind":"markdown"}],
        "activeTab": "t2",
        "sidebarOpen": true,
        "inspectorOpen": false
    });
    n.run(json!({"op":"session","id":id,"data":payload})).unwrap();
    assert_eq!(n.run(json!({"op":"session","id":id})).unwrap(), payload);
    // Must NEVER write any file or dotfile into the user's vault directory!
    assert_eq!(fs::read_dir(&root).unwrap().count(), 0);
}

#[test]
fn non_markdown_trash_restore_drafts_and_rename_parity() {
    let tmp = tempfile::tempdir().unwrap();
    let root = vault(&tmp, "vault");
    let cfg = tempfile::tempdir().unwrap();
    fs::write(root.join("script.py"), "print(1)\n").unwrap();
    fs::write(root.join("photo.png"), b"PNGDATA").unwrap();
    let mut n = Notes::new(cfg.path().into());
    let id = n.grant(root.clone(), false).unwrap()["id"].clone();

    n.run(json!({"op":"draft","id":id,"path":"script.py","text":"print(2)\n","revision":hash(b"print(1)\n")})).unwrap();
    assert_eq!(n.run(json!({"op":"drafts","id":id})).unwrap(), json!(["script.py"]));

    let trashed = n.run(json!({"op":"trash","id":id,"path":"photo.png"})).unwrap();
    assert!(!root.join("photo.png").exists());
    n.run(json!({"op":"restore","id":id,"path":trashed["path"]})).unwrap();
    assert_eq!(fs::read(root.join("photo.png")).unwrap(), b"PNGDATA");

    n.run(json!({"op":"rename","id":id,"path":"script.py","to":"main.py","edits":[]})).unwrap();
    assert!(root.join("main.py").exists());
}

#[test]
fn auto_rename_reports_pending_rename_journal_immediately() {
    let tmp = tempfile::tempdir().unwrap();
    let root = vault(&tmp, "vault");
    let cfg = tempfile::tempdir().unwrap();
    let mut n = Notes::new(cfg.path().into());
    let id = n.grant(root.clone(), false).unwrap()["id"].clone();
    let r = n.run(json!({"op":"create-untitled","id":id})).unwrap();
    let key = hash(root.canonicalize().unwrap().as_os_str().as_encoded_bytes());
    let store = cfg.path().join(&key);
    private_dir(&store).unwrap();
    fs::write(store.join("rename.json"), b"{}").unwrap();
    let err = n
        .run(json!({"op":"auto-rename","id":id,"path":r["path"],"title":"Hello","edits":[]}))
        .unwrap_err();
    assert!(err.to_string().to_lowercase().contains("pending rename"), "got: {err}");
}

#[test]
fn single_file_identifies_viewer() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("main.rs");
    fs::write(&file, "fn main() {}").unwrap();
    let mut notes = Notes::new(dir.path().join("config"));
    let grant = notes.grant(file, true).unwrap();
    assert_eq!(grant["kind"], "code");
    assert_eq!(grant["size"], 12);
}

#[test]
fn private_state_follows_the_account_even_with_the_same_folder() {
    let tmp = tempfile::tempdir().unwrap();
    let root = vault(&tmp, "vault");
    fs::write(root.join("x.md"), "saved").unwrap();
    let mut n = Notes::new(tmp.path().join("cfg"));
    let id = n.grant(root.clone(), false).unwrap()["id"].clone();
    let call = |id: &Value, op: &str| json!({"op":op,"id":id,"path":"x.md"});
    n.run(json!({"op":"draft","id":id,"path":"x.md","text":"local"}))
        .unwrap();
    n.bind_account(Some("A".into()));
    assert!(n.run(call(&id, "recover")).unwrap().is_null());
    let a = n.grant(root.clone(), false).unwrap()["id"].clone();
    n.run(json!({"id":a,"op":"draft","path":"x.md","text":"private"}))
        .unwrap();
    n.run(json!({"id":a,"op":"session","data":{"tabs":["x.md"]}}))
        .unwrap();
    n.bind_account(Some("B".into()));
    let b = n.grant(root, false).unwrap()["id"].clone();
    assert!(n.run(call(&a, "close")).is_err());
    assert!(n.run(json!({"op":"close"})).is_err());
    assert!(n.scope_file().exists());
    assert_eq!(n.run(call(&b, "drafts")).unwrap(), json!([]));
    assert!(n.run(call(&b, "read")).unwrap()["draft"].is_null());
    assert!(n.run(call(&b, "session")).unwrap().is_null());
    n.run(call(&b, "discard")).unwrap();
    n.bind_account(Some("A".into()));
    let restored = json!(n.active.as_ref().unwrap().id);
    assert_eq!(
        n.run(call(&restored, "recover")).unwrap()["text"],
        "private"
    );
    assert_eq!(
        n.run(call(&restored, "session")).unwrap()["tabs"],
        json!(["x.md"])
    );
}

#[test]
fn corrupt_metadata_does_not_disable_the_workspace() {
    let tmp = tempfile::tempdir().unwrap();
    let root = vault(&tmp, "vault");
    let mut n = Notes::new(tmp.path().join("cfg"));
    let id = n.grant(root.clone(), false).unwrap()["id"].clone();
    let store = n.storage.join(&n.active.as_ref().unwrap().key);
    private_dir(&store).unwrap();
    let file = store.join("library.json");
    fs::write(&file, "[]").unwrap();
    assert!(n.run(json!({"op":"library","id":id})).is_err());
    assert!(n.run(json!({"op":"library","id":id,"data":true})).is_err());
    assert_eq!(fs::read_to_string(&file).unwrap(), "[]");
    let data = json!({"pins":["x.md",".git/config",42],"favorites":["../outside","img.png"]});
    fs::write(&file, r#"{"favorites":null}"#).unwrap();
    assert_eq!(n.run(json!({"op":"library","id":id})).unwrap(), json!({"resume":false}));
    fs::write(&file, data.to_string()).unwrap();
    assert_eq!(
        n.run(json!({"op":"library","id":id})).unwrap()["pins"],
        json!(["x.md"])
    );
    n.run(json!({"op":"library","id":id,"data":data})).unwrap();
    let saved: Value = serde_json::from_slice(&fs::read(&file).unwrap()).unwrap();
    assert_eq!(saved, json!({"pins":["x.md"],"favorites":["img.png"]}));
    assert!(n.run(json!({"op":"session","id":id,"data":[]})).is_err());
    let dir = root.join(".dotdash-trash/bad");
    fs::create_dir_all(&dir).unwrap();
    fs::write(dir.join("item"), "").unwrap();
    for path in [".git/config", "../outside"] {
        fs::write(dir.join("original"), path).unwrap();
        assert_eq!(n.run(json!({"op":"trashed","id":id})).unwrap(), json!([]));
    }
}

#[test]
fn auto_rename_limits_utf8_bytes_and_leaves_no_failed_journal() {
    let tmp = tempfile::tempdir().unwrap();
    let root = vault(&tmp, "vault");
    let mut n = Notes::new(tmp.path().join("cfg"));
    let id = n.grant(root.clone(), false).unwrap()["id"].clone();
    let title = "😀".repeat(120);
    for suffix in [".md", " 2.md"] {
        let path = n.run(json!({"op":"create-untitled","id":id})).unwrap()["path"].clone();
        let bad = json!({"op":"rename","id":id,"path":path,"to":title,"edits":[]});
        assert!(n.run(bad).is_err());
        assert_eq!(
            n.run(json!({"op":"library","id":id})).unwrap()["resume"],
            false
        );
        let out = n
            .run(json!({"op":"auto-rename","id":id,"path":path,"title":title}))
            .unwrap();
        assert_eq!(out["path"], format!("Inbox/{}{suffix}", "😀".repeat(62)));
        assert!(root.join(out["path"].as_str().unwrap()).exists());
    }
    assert_eq!(workspace::sanitize_file_stem(". .private"), "private");
}
