use super::*;
#[test]
fn byte_limit_and_recovery() {
    for ch in ["x", "文"] {
        for n in [262143, 262144, 262145] {
            let dir = tempfile::tempdir().unwrap();
            let p = resolve_profile_dir(dir.path(), Some("A"));
            let mut text =
                r#"{"version":2,"__proto__":{},"constructor":{},"prototype":{},"pad":""#.to_owned();
            let left = n - text.len() - 2;
            text.push_str(&ch.repeat(left / ch.len()));
            text.push_str(&" ".repeat(left % ch.len()));
            text.push_str("\"}");
            assert_eq!(text.len(), n);
            let arg = json!({"revision":hash(b""),"text":text,"account":"B","owner":"B"});
            assert_eq!(profile(&p, "write", &arg).is_ok(), n <= 262144);
            assert!(!resolve_profile_dir(dir.path(), Some("B")).exists());
        }
    }
    let d = tempfile::tempdir().unwrap();
    let file = d.path().join("focus-settings.json");
    fs::write(&file, "{").unwrap();
    let mut arg = json!({"text":"{\"version\":2}","revision":hash(b"{")});
    assert!(profile(d.path(), "write", &arg).is_err());
    arg["recover"] = json!(true);
    profile(d.path(), "write", &arg).unwrap();
    assert_eq!(
        fs::read_to_string(d.path().join(format!("damaged-{}.json", hash(b"{")))).unwrap(),
        "{"
    );
}
include!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/src/mock_settings_file.rs"
));
#[test]
fn ipc_verified_profile() {
    use tauri::Manager;
    let tmp = tempfile::tempdir().unwrap();
    let app = tauri::test::mock_app();
    app.manage(Profile(Mutex::new(tmp.path().to_path_buf())));
    app.manage(crate::AuthState::default());
    for account in [None, Some("A"), Some("B"), Some("A")] {
        *app.state::<crate::AuthState>().0.lock().unwrap() = account.map(str::to_owned);
        let dest = resolve_profile_dir(tmp.path(), account);
        private_dir(&dest).unwrap();
        let payload = json!({"version":2,"id":account}).to_string();
        fs::write(dest.join("focus-settings.json"), &payload).unwrap();
        let read=tauri::async_runtime::block_on(settings_profile(app.handle().clone(),"read".into(),json!({"account":"unverified","owner":"different","__proto__":{},"constructor":true,"prototype":0}))).unwrap();
        assert_eq!(read["text"], payload);
    }
}
