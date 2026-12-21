use super::*;
#[test]
fn routes() {
    for (s, expect) in [
        ("/dot-dash/%2e%2e/focus/", false),
        ("/dot-dash/%252e%252e/focus/", true),
        ("/dot-dash/%2E/", true),
        ("/dot-dash/a%2Fb", false),
        ("/dot-dash/a%5Cb", false),
        ("/dot-dash/a\\b", false),
        ("/dot-dash/%ff", false),
        ("/dot-dash/%C0%AF", false),
        ("/dot-dash/./", true),
        ("/dot-dash//focus/", true),
        ("/dot-dash-other/", false),
        ("/dot-dash?next=/focus/#yes", true),
    ] {
        let url = url::Url::parse(&format!("tauri://localhost{s}")).unwrap();
        println!(
            "route {s} -> {} {}",
            url.path(),
            navigation_allowed(&url, false)
        );
        assert_eq!(navigation_allowed(&url, false), expect, "{s}");
    }
    for (s, e) in [
        ("tauri://other/dot-dash/", false),
        ("TAURI://localhost/dot-dash/", true),
        ("TAURI://LOCALHOST/dot-dash/", false),
        ("https://localhost/dot-dash/", false),
    ] {
        for authed in [false, true] {
            assert_eq!(
                navigation_allowed(&url::Url::parse(s).unwrap(), authed),
                e,
                "{s}"
            );
        }
    }
}
