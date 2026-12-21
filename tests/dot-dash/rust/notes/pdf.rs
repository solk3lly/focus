use super::*;
#[test]
fn destinations_and_guard_order() {
    for name in ["a.b.c", "bad.md", "Note."] {
        assert!(normalize_pdf_dest(name.into()).is_err());
    }
    for name in ["Note", "Note.PDF", "", "/", "..", ".pdf"] {
        println!("pdf {name:?} {:?}", normalize_pdf_dest(name.into()));
    }
    let tmp = tempfile::tempdir().unwrap();
    assert!(identity(tmp.path()).is_err());
    let link = tmp.path().join("link");
    std::os::unix::fs::symlink(tmp.path(), &link).unwrap();
    assert!(identity(&link).is_err());
    let s = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/src/notes/pdf.rs"));
    assert!(
        s.contains("PaperSize::new(Some(\"iso_a4\"))")
            && s.contains("op.set_page_setup(&page_setup)")
    );
    let (before, after) = s.split_once("fs::rename(&file, &dest)").unwrap();
    assert!(before.contains("f.sync_all()?"));
    assert!(after.contains("move_new(&file, &dest)?"));
}
include!(concat!(env!("CARGO_MANIFEST_DIR"), "/src/finalize.rs"));
#[test]
fn finished_print_is_revalidated() {
    let t = tempfile::tempdir().unwrap();
    let dest = t.path().join("existing.pdf");
    fs::write(&dest, b"original").unwrap();
    for (body, race) in [
        ("garbage", false),
        ("%PDF-good", true),
        ("%PDF-good", false),
    ] {
        let original = identity(&dest).unwrap();
        let job = tempfile::tempdir_in(t.path()).unwrap();
        fs::write(job.path().join("document.pdf"), body).unwrap();
        if race {
            fs::write(&dest, "concurrent edit").unwrap();
        }
        let before = fs::read(&dest).unwrap();
        let r = finalize(job, dest.clone(), Some(original));
        if race || body == "garbage" {
            assert!(r.is_err());
            assert_eq!(fs::read(&dest).unwrap(), before)
        } else {
            assert!(r.is_ok());
            assert_eq!(fs::read(&dest).unwrap(), body.as_bytes());
        }
    }
}
