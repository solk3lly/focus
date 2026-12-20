use super::*;
use std::cell::RefCell;
use std::rc::Rc;
use webkit2gtk::PrintOperationExt;
pub async fn export(window: tauri::WebviewWindow) -> std::result::Result<Value, String> {
    let dest = tauri::async_runtime::spawn_blocking(|| picker("pdf"))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())?;
    let Some(dest) = dest else {
        return Ok(Value::Null);
    };
    if dest.extension().is_none_or(|e| e != "pdf") || dest.exists() {
        return Err("Choose a new .pdf filename".into());
    }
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
        move_new(&file, &dest)?;
        drop(dir);
        Ok(json!(true))
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())
}
