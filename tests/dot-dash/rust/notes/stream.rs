use super::*;
use std::os::unix::fs::symlink;
#[test]
fn range_limits() {
    for (s, r) in [
        ("bytes=0-", Ok((0, 9))),
        ("bytes=0-0", Ok((0, 0))),
        ("bytes=-0", Err(416)),
        ("bytes=-1", Ok((9, 9))),
        ("bytes=-9999999999999999999", Ok((0, 9))),
        ("bytes=10-5", Err(416)),
        ("bytes=9-5", Err(416)),
        ("bytes=0-1,3-4", Err(416)),
        ("BYTES=0-5", Err(416)),
        ("bytes=٠-٢", Err(416)),
    ] {
        assert_eq!(parse_range(s, 10), r, "{s}");
    }
    assert_eq!(
        parse_range("bytes=18446744073709551614-", u64::MAX),
        Ok((u64::MAX - 1, u64::MAX - 1))
    );
    assert_eq!(
        parse_range("bytes=18446744073709551615-18446744073709551615", u64::MAX),
        Err(416)
    );
    let e = empty_status(416, Some(10));
    assert_eq!(e.headers()["Content-Range"], "bytes */10");
    assert_eq!(e.headers()["X-Content-Type-Options"], "nosniff");
}
#[test]
fn file_types_and_sparse_head() {
    let tmp = tempfile::tempdir().unwrap();
    let p = tmp.path();
    let out = tempfile::tempdir().unwrap();
    let root = File::open(p).unwrap();
    fs::create_dir(p.join(".git")).unwrap();
    fs::write(p.join(".git/config"), "private").unwrap();
    fs::write(out.path().join("data"), "external").unwrap();
    for (to, from) in [
        ("data", "chain"),
        ("missing", "dangling"),
        (".git/config", "hidden"),
        (".git", "dirlink"),
    ] {
        symlink(to, p.join(from)).unwrap();
    }
    symlink(out.path().join("data"), p.join("data")).unwrap();
    fs::create_dir(p.join("folder")).unwrap();
    assert!(std::process::Command::new("mkfifo")
        .arg(p.join("pipe"))
        .status()
        .unwrap()
        .success());
    for name in [
        "pipe",
        "data",
        "chain",
        "dangling",
        "hidden",
        "dirlink/config",
        "folder",
        "missing/",
    ] {
        assert!(serve_file_opts(&root, name, None, true).is_err(), "{name}");
    }
    let n = 10u64 << 30;
    let f = File::create(p.join("movie.mp4")).unwrap();
    assert_eq!(serve_file(&root, "movie.mp4", None).unwrap().body.len(), 0);
    f.set_len(n).unwrap();
    assert_eq!(
        serve_file_opts(&root, "movie.mp4", None, true)
            .unwrap()
            .total,
        n
    );
    assert!(matches!(serve_file(&root, "movie.mp4", None), Err(413)));
    assert_eq!(
        serve_file(&root, "movie.mp4", Some("bytes=-2"))
            .unwrap()
            .body,
        [0, 0]
    );
    let h = serve_file_opts(&root, "movie.mp4", Some("bytes=12-14"), true).unwrap();
    assert!(h.body.is_empty());
    assert_eq!(h.content_len, 3);
}
#[test]
fn uri_and_csp() {
    assert_eq!(decode_uri_path("a%00b"), None);
    let t = tempfile::tempdir().unwrap();
    let root = File::open(t.path()).unwrap();
    let (_, name) = parse_ddfile_path(
        &"ddfile://localhost/abc/+%23%3F%20%E6%96%87%2500"
            .parse()
            .unwrap(),
    )
    .unwrap();
    assert_eq!(name, "+#? 文%00");
    fs::write(t.path().join(&name), "ok").unwrap();
    assert_eq!(serve_file(&root, &name, None).unwrap().body, b"ok");
    assert!(serve_file(&root, &format!("{name}/"), None).is_err());
    for ext in ["svg", "SVG", "html", "HTM", "xml", "xsl"] {
        assert!(active_content_csp(&format!("a.{ext}"))
            .unwrap()
            .contains("default-src 'none'"));
    }
    let s = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/src/notes/stream.rs"));
    assert!(s
        .split("Ok(payload) =>")
        .nth(1)
        .unwrap()
        .contains("\"X-Content-Type-Options\", \"nosniff\""));
}
