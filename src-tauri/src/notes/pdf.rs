use super::*;
use std::cell::RefCell;
use std::rc::Rc;
use webkit2gtk::PrintOperationExt;
fn normalize_pdf_dest(mut path: PathBuf) -> Result<PathBuf> {
    match path.extension() {
        None => {
            path.set_extension("pdf");
        }
        Some(ext) if ext.eq_ignore_ascii_case("pdf") => (),
        _ => return Err(Error::other("Choose a PDF filename")),
    }
    Ok(path)
}

fn identity(path: &Path) -> Result<(u64, u64, u64, SystemTime)> {
    use std::os::unix::fs::MetadataExt;
    let m = fs::symlink_metadata(path)?;
    if !m.is_file() {
        return Err(invalid());
    }
    Ok((m.dev(), m.ino(), m.len(), m.modified()?))
}

pub async fn export(window: tauri::WebviewWindow) -> std::result::Result<Value, String> {
    let selected = tauri::async_runtime::spawn_blocking(|| -> Result<_> {
        let Some(path) = picker("pdf")? else {
            return Ok(None);
        };
        let dest = normalize_pdf_dest(path)?;
        // Zenity may ignore --confirm-overwrite and never sees an appended extension.
        let original = if dest.try_exists()? {
            let original = identity(&dest)?;
            let status = std::process::Command::new("/usr/bin/zenity")
                .args([
                    "--question",
                    "--no-markup",
                    "--default-cancel",
                    "--title=Replace PDF?",
                ])
                .arg(format!("--text=Replace {}?", dest.display()))
                .status()?;
            if !status.success() {
                return Ok(None);
            }
            Some(original)
        } else {
            None
        };
        Ok(Some((dest, original)))
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())?;
    let Some((dest, original)) = selected else {
        return Ok(Value::Null);
    };
    // WebKit writes into a private directory. Never expose an incomplete PDF under the chosen name.
    let dir = tempfile::tempdir_in(
        dest.parent()
            .ok_or_else(|| "Missing destination".to_string())?,
    )
    .map_err(|e| e.to_string())?;
    let file = dir.path().join("document.pdf");
    let uri = url::Url::from_file_path(&file).map_err(|_| "Invalid PDF destination".to_string())?;
    let (tx, rx) = tokio::sync::oneshot::channel();
    window
        .with_webview(move |webview| {
            let op = webkit2gtk::PrintOperation::new(&webview.inner());
            let settings = gtk::PrintSettings::new();
            settings.set_printer("Print to File");
            settings.set("output-uri", Some(uri.as_str()));
            settings.set("output-file-format", Some("pdf"));
            let paper = gtk::PaperSize::new(Some("iso_a4"));
            let page_setup = gtk::PageSetup::new();
            page_setup.set_paper_size(&paper);
            settings.set_paper_size(&paper);
            op.set_page_setup(&page_setup);
            op.set_print_settings(&settings);
            let tx = Rc::new(RefCell::new(Some(tx)));
            let bad = tx.clone();
            op.connect_failed(move |_, e| {
                if let Some(sender) = bad.borrow_mut().take() {
                    let _ = sender.send(Err(e.to_string()));
                }
            });
            op.connect_finished(move |_| {
                if let Some(sender) = tx.borrow_mut().take() {
                    let _ = sender.send(Ok(()));
                }
            });
            op.print();
        })
        .map_err(|e| e.to_string())?;
    tokio::time::timeout(std::time::Duration::from_secs(120), rx)
        .await
        .map_err(|_| "PDF timed out")?
        .map_err(|_| "Printing interrupted")??;
    tauri::async_runtime::spawn_blocking(move || -> Result<Value> {
        use std::io::Read;
        let f = File::open(&file)?;
        let mut header = [0; 5];
        (&f).read_exact(&mut header)?;
        if &header != b"%PDF-" {
            return Err(Error::other("Invalid PDF"));
        }
        f.sync_all()?;
        if let Some(original) = original {
            if identity(&dest)? != original {
                return Err(Error::other("Destination changed while printing"));
            }
            fs::rename(&file, &dest)?;
        } else {
            move_new(&file, &dest)?;
        }
        drop(dir);
        Ok(json!(true))
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())
}

#[test]
fn normalizes_pdf_names_only() {
    assert_eq!(
        normalize_pdf_dest("Note".into()).unwrap(),
        Path::new("Note.pdf")
    );
    assert_eq!(
        normalize_pdf_dest("Note.PDF".into()).unwrap(),
        Path::new("Note.PDF")
    );
    assert!(normalize_pdf_dest("Note.md".into()).is_err());
}
