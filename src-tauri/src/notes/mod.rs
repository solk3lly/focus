mod attachments;
pub(crate) mod files;
mod index;
mod pdf;
mod recovery;
mod spreadsheet;
pub mod stream;
mod workspace;
use workspace::ensure_dir;
mod scan;
#[cfg(test)]
mod tests;
use files::*;
use rand_core::{OsRng, RngCore};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io::{Error, ErrorKind, Result},
    path::{Path, PathBuf},
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};
fn stamp() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis()
}
fn invalid() -> Error {
    Error::other("Invalid or expired file access")
}
fn library_data(mut data: Value) -> Result<Value> {
    let object = data.as_object_mut().ok_or_else(invalid)?;
    for key in ["pins", "favorites"] {
        // Older renames wrote null for a missing list.
        if object.get(key).is_some_and(Value::is_null) {
            object.remove(key);
        } else if let Some(items) = object.get_mut(key) {
            items
                .as_array_mut()
                .ok_or_else(invalid)?
                .retain(|p| p.as_str().is_some_and(valid));
        }
    }
    Ok(data)
}
struct Workspace {
    id: String,
    root: File,
    key: String,
    single: Option<String>,
    sheets: std::sync::Arc<Mutex<spreadsheet::Cache>>,
    scan: scan::Scan,
    index: index::Index,
    name: String,
    auto_restored: bool,
}
pub struct Notes {
    storage: PathBuf,
    active: Option<Workspace>,
    account: Option<String>,
    intent: Option<(String, Value)>,
    pub dropped: Option<PathBuf>,
}
impl Notes {
    pub fn new(storage: PathBuf) -> Self {
        let mut notes = Self {
            storage,
            active: None,
            account: None,
            intent: None,
            dropped: None,
        };
        let _ = notes.restore_active();
        notes
    }
    fn scope_dir(&self) -> PathBuf {
        match self.account.as_deref().filter(|a| !a.is_empty()) {
            Some(account) => self.storage.join("accounts").join(hash(account.as_bytes())),
            None => self.storage.join("local"),
        }
    }
    fn scope_file(&self) -> PathBuf {
        self.scope_dir().join("active-folder.json")
    }
    pub fn restore_active(&mut self) -> Result<Option<Value>> {
        let file = self.scope_file();
        if !file.try_exists()? {
            return Ok(None);
        }
        let parsed: std::result::Result<Value, _> = fs::read(&file)
            .map_err(|_| ())
            .and_then(|b| serde_json::from_slice(&b).map_err(|_| ()));
        let Some(path) = parsed
            .ok()
            .and_then(|v| v["path"].as_str().map(PathBuf::from))
            .filter(|p| p.is_absolute())
        else {
            let _ = recovery::discard(&file);
            return Ok(None);
        };
        match self.grant_inner(path, false, false) {
            Ok(info) => Ok(Some(info)),
            Err(_) => {
                let _ = recovery::discard(&file);
                Ok(None)
            }
        }
    }
    pub fn bind_account(&mut self, account: Option<String>) {
        if self.account == account {
            return;
        }
        if self.account.is_some() {
            self.active = None;
            self.dropped = None;
            self.intent = None;
        }
        self.account = account.clone();
        if account.is_some() {
            if self.scope_file().try_exists().unwrap_or(false)
                || self.active.as_ref().is_some_and(|w| w.auto_restored)
            {
                self.active = None;
                let _ = self.restore_active();
            }
        }
    }
    pub fn active_root_for(&self, id: &str) -> Option<(File, Option<String>)> {
        let w = self.active.as_ref().filter(|w| w.id == id)?;
        let root = w.root.try_clone().ok()?;
        Some((root, w.single.clone()))
    }
    fn authorized_bridge(&mut self, arg: &Value) -> Result<Value> {
        let owner = arg["owner"].as_str().unwrap_or_default();
        if !owner.is_empty() && self.account.as_deref() != Some(owner) {
            return Err(invalid());
        }
        self.bridge(arg)
    }
    fn grant(&mut self, path: PathBuf, file: bool) -> Result<Value> {
        self.grant_inner(path, file, true)
    }
    fn grant_inner(&mut self, path: PathBuf, file: bool, persist: bool) -> Result<Value> {
        if path
            .file_name()
            .and_then(|x| x.to_str())
            .is_some_and(is_hidden_segment)
            || fs::symlink_metadata(&path)?.is_symlink()
        {
            return Err(invalid());
        }
        let path = path.canonicalize()?;
        let name = path
            .file_name()
            .and_then(|x| x.to_str())
            .unwrap_or("/")
            .to_string();
        if path
            .file_name()
            .and_then(|x| x.to_str())
            .is_some_and(is_hidden_segment)
        {
            return Err(invalid());
        }
        if file && (!path.is_file() || !valid(&name)) {
            return Err(invalid());
        }
        let folder = if file { path.parent().unwrap() } else { &path };
        if !folder.is_dir() {
            return Err(invalid());
        }
        let root = File::open(folder)?;
        let id = format!("{:x}", OsRng.next_u64());
        let key = hash(folder.as_os_str().as_encoded_bytes());
        let single = file.then(|| name.clone());
        let size = if file {
            Some(path.metadata()?.len())
        } else {
            None
        };
        if !file && persist {
            let scope = self.scope_file();
            if let Some(parent) = scope.parent() {
                private_dir(parent)?;
            }
            let payload = serde_json::to_vec(&json!({"path": folder}))?;
            atomic(&scope, &payload, !scope.try_exists()?)?;
        }
        self.active = Some(Workspace {
            id: id.clone(),
            root,
            key,
            single: single.clone(),
            sheets: Default::default(),
            scan: Default::default(),
            index: Default::default(),
            name: name.clone(),
            auto_restored: !persist,
        });
        Ok(
            json!({"id":id,"name":name,"single":single,"kind":single.as_deref().map(classify_file),"size":size}),
        )
    }
    // Only the native Save As dialog supplies the destination. Never give
    // a single-file workspace access to a sibling via a caller-supplied path.
    fn save_copy(&mut self, arg: &Value, dest: PathBuf) -> Result<Value> {
        let w = self
            .active
            .as_ref()
            .filter(|w| arg["id"] == w.id)
            .ok_or_else(invalid)?;
        let source = w.single.as_deref().ok_or_else(invalid)?;
        let name = dest
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or_else(invalid)?;
        if arg["path"] != source
            || !dest.is_absolute()
            || !valid(name)
            || !(markdown(source) && markdown(name)
                || is_editable_text(source)
                    && file_ext(source) == file_ext(name)
                    && is_editable_text(name))
        {
            return Err(invalid());
        }
        let draft = self
            .scope_dir()
            .join(&w.key)
            .join(hash(source.as_bytes()))
            .join("draft.json");
        let text = arg["text"].as_str().ok_or_else(invalid)?;
        let parent = File::open(dest.parent().ok_or_else(invalid)?)?;
        let dir = Dir::open(&parent, Path::new("."))?;
        write_note(&dir.path().join(name), text, "", &self.storage)?;
        let next = self.grant(dest, true)?;
        // The saved copy is authoritative even if the backup cannot be removed.
        let _ = recovery::discard(&draft);
        Ok(next)
    }
    fn run(&mut self, arg: Value) -> Result<Value> {
        let op = arg["op"].as_str().ok_or_else(invalid)?;
        if op == "drop" {
            let path = self.dropped.take().ok_or_else(invalid)?;
            return self.grant(path, false);
        }
        // Account binding can change while an explicit local grant stays active.
        // Never attribute legacy unscoped drafts or sessions to the next opener.
        let scope = self.scope_dir();
        let w = self
            .active
            .as_mut()
            .filter(|w| arg["id"] == w.id)
            .ok_or_else(invalid)?;
        if op == "close" {
            self.active = None;
            let _ = recovery::discard(&self.scope_file());
            return Ok(Value::Null);
        }
        let path = arg["path"].as_str().unwrap_or("");
        if let Some(ref single) = w.single {
            if path != single
                || !matches!(
                    op,
                    "read"
                        | "preview"
                        | "save"
                        | "draft"
                        | "discard"
                        | "history"
                        | "version"
                        | "stat"
                        | "open-external"
                        | "session"
                )
            {
                return Err(invalid());
            }
        }
        // Rename recovery and the history of saved files follow the shared vault.
        let store = self.storage.join(&w.key);
        let personal = scope.join(&w.key);
        match op {
            "ensure" => {
                return workspace::ensure(&w.root, path, arg["text"].as_str().unwrap_or(""))
            }
            "create-untitled" => return workspace::create_inbox_untitled(&w.root),
            "auto-rename" => return workspace::auto_rename_inbox(&w.root, &store, &arg),
            "rename" | "resume-rename" => return workspace::rename(&w.root, &store, &arg),
            "library" => {
                let file = store.join("library.json");
                let exists = file.try_exists()?;
                let mut data = if let Some(value) = arg.get("data") {
                    let clean = library_data(value.clone())?;
                    private_dir(&store)?;
                    atomic(&file, &serde_json::to_vec(&clean)?, !exists)?;
                    clean
                } else if exists {
                    library_data(serde_json::from_slice(&fs::read(&file)?)?)?
                } else {
                    let mut data = json!({});
                    let dir = Dir::open(&w.root, Path::new("."))?;
                    if let Ok(source) = read_text(&dir.path().join(".dotdash-library.json")) {
                        if let Ok(meta) = serde_json::from_str::<Value>(&source) {
                            for key in ["pins", "favorites"] {
                                if let Some(items) = meta[key].as_array() {
                                    data[key] = json!(items
                                        .iter()
                                        .filter_map(Value::as_str)
                                        .filter(|s| valid(s) && markdown(s))
                                        .collect::<Vec<_>>());
                                }
                            }
                        }
                    }
                    data
                };
                data["resume"] = json!(store.join("rename.json").try_exists()?);
                return Ok(data);
            }
            "session" => {
                let file = if w.single.is_some() {
                    if classify_file(path) != "epub" {
                        return Err(invalid());
                    }
                    personal.join(format!("book-{}.json", hash(path.as_bytes())))
                } else {
                    personal.join("session.json")
                };
                if let Some(value) = arg.get("data") {
                    let bytes = serde_json::to_vec(value)?;
                    if !value.is_object() || bytes.len() > 131_072 {
                        return Err(invalid());
                    }
                    private_dir(&personal)?;
                    atomic(&file, &bytes, !file.try_exists()?)?;
                    return Ok(value.clone());
                }
                return if file.try_exists()? {
                    let data: Value = serde_json::from_slice(&fs::read(&file)?)?;
                    data.is_object().then_some(data).ok_or_else(invalid)
                } else {
                    Ok(Value::Null)
                };
            }
            "index" => return w.index.batch(&w.root, &arg),
            "paste" | "image" | "image-linked" | "pending-images" => {
                return attachments::handle(&w.root, &store, &arg)
            }
            "drafts" => return recovery::draft_paths(&personal),
            "scan" => return w.scan.page(&w.root, &w.id, &arg),
            "trashed" => return recovery::trashed(&w.root),
            "restore" => return recovery::restore(&w.root, path),
            _ => (),
        }
        if !valid(path) {
            return Err(invalid());
        }
        let key = hash(path.as_bytes());
        let local = personal.join(&key);
        let draft = local.join("draft.json");
        let history = store.join(key).join("history");
        let text = arg["text"].as_str().unwrap_or("");
        let rev = arg["revision"].as_str().unwrap_or("");
        if op == "recover" && is_editable_text(path) {
            let saved: Value = match fs::read(draft) {
                Ok(bytes) => serde_json::from_slice(&bytes)?,
                Err(e) if e.kind() == ErrorKind::NotFound => return Ok(Value::Null),
                Err(e) => return Err(e),
            };
            if saved["path"] != path || !saved["text"].is_string() {
                return Err(invalid());
            }
            return Ok(saved);
        }
        if op == "discard" {
            recovery::discard(&draft)?;
            return Ok(Value::Null);
        }
        let p = Path::new(path);
        let dir = Dir::open(&w.root, p.parent().unwrap())?;
        let target = dir.path().join(p.file_name().unwrap());
        if op == "mkdir" {
            fs::create_dir(&target)?;
            return Ok(Value::Null);
        }
        if op == "open-external" {
            let meta = fs::symlink_metadata(&target)?;
            if !meta.is_file() && !meta.is_dir() {
                return Err(invalid());
            }
            let root_real = fs::read_link(format!("/proc/self/fd/{}", {
                use std::os::unix::io::AsRawFd;
                w.root.as_raw_fd()
            }))?;
            let real = root_real.join(p).canonicalize()?;
            let Ok(rel_real) = real.strip_prefix(&root_real) else {
                return Err(invalid());
            };
            let rel_str = rel_real.to_str().ok_or_else(invalid)?;
            if !rel_str.is_empty() && !valid(rel_str) {
                return Err(invalid());
            }
            let app_kind = arg["app"].as_str().unwrap_or("system");
            match app_kind {
                "vscode" => {
                    let bin = if Path::new("/usr/bin/code").exists() {
                        "/usr/bin/code"
                    } else {
                        "code"
                    };
                    std::process::Command::new(bin)
                        .arg("--")
                        .arg(&real)
                        .spawn()
                        .map_err(|_| Error::other("VS Code not found on PATH"))?;
                }
                "reveal" => {
                    let parent = if meta.is_dir() {
                        real.as_path()
                    } else {
                        real.parent().unwrap_or(root_real.as_path())
                    };
                    std::process::Command::new("/usr/bin/xdg-open")
                        .arg(parent)
                        .spawn()
                        .map_err(|_| Error::other("File manager unavailable"))?;
                }
                "system" => {
                    if is_blocked_executable(path) || is_blocked_executable(rel_str) {
                        return Err(Error::other(
                            "Executable files cannot be opened directly. Use Reveal in File Manager.",
                        ));
                    }
                    std::process::Command::new("/usr/bin/xdg-open")
                        .arg(&real)
                        .spawn()
                        .map_err(|_| Error::other("System app unavailable"))?;
                }
                _ => return Err(invalid()),
            }
            return Ok(json!(true));
        }
        if matches!(op, "move" | "trash") {
            let meta = fs::symlink_metadata(&target)?;
            if !(meta.is_dir() || meta.is_file()) {
                return Err(invalid());
            }
            if op == "trash" {
                return recovery::trash(&w.root, &target, path);
            }
            let to = arg["to"].as_str().ok_or_else(invalid)?;
            if !valid(to) {
                return Err(invalid());
            }
            let dest = Path::new(to);
            let d = Dir::open(&w.root, dest.parent().unwrap())?;
            move_new(&target, &d.path().join(dest.file_name().unwrap()))?;
            return Ok(Value::Null);
        }
        if !is_editable_text(path) {
            return Err(invalid());
        }
        match op {
            "preview" => {
                use std::{io::Read, os::unix::fs::OpenOptionsExt};
                let stream = fs::OpenOptions::new()
                    .read(true)
                    .custom_flags(
                        (rustix::fs::OFlags::NOFOLLOW | rustix::fs::OFlags::NONBLOCK).bits() as i32,
                    )
                    .open(target)?;
                if !stream.metadata()?.is_file() {
                    return Err(invalid());
                }
                let mut bytes = vec![];
                stream.take(65536).read_to_end(&mut bytes)?;
                Ok(json!(String::from_utf8_lossy(&bytes)))
            }
            "stat" => {
                let m = fs::symlink_metadata(target)?;
                if !m.is_file() {
                    return Err(invalid());
                }
                Ok(json!([
                    m.len(),
                    m.modified()?
                        .duration_since(UNIX_EPOCH)
                        .unwrap_or_default()
                        .as_nanos()
                        .to_string()
                ]))
            }
            "read" => {
                let content = read_text(&target)?;
                reconcile(&target, &history)?;
                let saved: Option<Value> = if draft.try_exists()? {
                    let value: Value = serde_json::from_slice(&fs::read(&draft)?)?;
                    if value["text"] == content {
                        recovery::discard(&draft)?;
                        None
                    } else {
                        Some(value)
                    }
                } else {
                    None
                };
                Ok(json!({"text":content,"revision":hash(content.as_bytes()),"draft":saved}))
            }
            "draft" => {
                private_dir(&local)?;
                let data = json!({"path":path,"text":text,"revision":rev});
                atomic(&draft, &serde_json::to_vec(&data)?, !draft.try_exists()?)?;
                Ok(Value::Null)
            }
            "history" => Ok(json!(recovery::version_names(&history)?)),
            "version" => {
                let key = arg["key"].as_str().ok_or_else(invalid)?;
                if !valid(key) || key.contains('/') {
                    return Err(invalid());
                }
                Ok(json!(read_text(&history.join(key))?))
            }
            "save" | "create" => {
                if op == "save" && (rev.is_empty() || !arg["text"].is_string()) {
                    return Err(invalid());
                }
                write_note(
                    &target,
                    text,
                    if op == "create" { "" } else { rev },
                    &history,
                )?;
                if op == "save" && draft.try_exists()? {
                    let data: Value = serde_json::from_slice(&fs::read(&draft)?)?;
                    if data["text"] == text {
                        recovery::discard(&draft)?
                    }
                }
                Ok(json!({"revision":hash(text.as_bytes())}))
            }
            _ => Err(invalid()),
        }
    }
}
pub fn picker(mode: &str) -> Result<Option<PathBuf>> {
    let mut cmd = std::process::Command::new("/usr/bin/zenity");
    cmd.arg("--file-selection");
    match mode {
        "folder" => cmd.args(["--directory", "--title=Open Folder"]),
        "copy" => cmd.args([
            "--save",
            "--title=Save a new text copy",
            "--filename=Copy.md",
        ]),
        "pdf" => cmd.args([
            "--save",
            "--filename=Note.pdf",
            "--confirm-overwrite",
            "--file-filter=PDF | *.pdf",
            "--title=Export PDF",
        ]),
        "export" => cmd.args([
            "--save",
            "--confirm-overwrite",
            "--filename=focus-settings.json",
        ]),
        _ => cmd.args(["--title=Open File"]),
    };
    let out = cmd.output()?;
    if out.status.code() == Some(1) {
        return Ok(None);
    }
    if !out.status.success() {
        return Err(Error::other("File chooser unavailable"));
    }
    let raw = String::from_utf8(out.stdout).map_err(|_| invalid())?;
    Ok(Some(PathBuf::from(raw.trim_end_matches('\n'))))
}
#[tauri::command]
pub async fn note_command(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    arg: Value,
) -> std::result::Result<Value, String> {
    use tauri::Manager;
    let op = arg["op"].as_str().unwrap_or_default();
    let bridge = matches!(
        op,
        "intent" | "capture-draft" | "capture-folder" | "current" | "capture" | "pair"
    );
    if !window.url().is_ok_and(|u| {
        u.scheme() == "tauri"
            && u.host_str() == Some("localhost")
            && (u.path() == "/dot-dash/"
                || bridge && matches!(u.path(), "/" | "/focus/" | "/auth" | "/auth.html"))
    }) {
        return Err("Notes workspace required".into());
    }
    if op == "pdf" {
        return pdf::export(window).await;
    }
    tauri::async_runtime::spawn_blocking(move || -> Result<Value> {
        let state = app.state::<Mutex<Notes>>();
        if bridge {
            if arg["op"] == "capture-folder" {
                let Some(path) = picker("folder")? else {
                    return Ok(Value::Null);
                };
                return state.lock().unwrap().grant(path, false);
            }
            return state.lock().unwrap().authorized_bridge(&arg);
        }
        if let Some(mode @ ("folder" | "file")) = arg["op"].as_str() {
            let Some(path) = picker(mode)? else {
                return Ok(Value::Null);
            };
            return state.lock().unwrap().grant(path, mode == "file");
        }
        if arg["op"] == "copy" {
            let Some(dest) = picker("copy")? else {
                return Ok(Value::Null);
            };
            return state.lock().unwrap().save_copy(&arg, dest);
        }
        if matches!(
            arg["op"].as_str(),
            Some("spreadsheet-meta" | "spreadsheet-rows")
        ) {
            // Release the notes lock before parsing, so autosave and range requests can continue.
            let (root, cache) = {
                let notes = state.lock().unwrap();
                let w = notes
                    .active
                    .as_ref()
                    .filter(|w| arg["id"] == w.id)
                    .ok_or_else(invalid)?;
                if w.single.as_ref().is_some_and(|p| arg["path"] != *p) {
                    return Err(invalid());
                }
                (w.root.try_clone()?, w.sheets.clone())
            };
            let mut sheets = cache.lock().map_err(|_| invalid())?;
            return sheets.request(&root, &arg);
        }
        let mut notes = state.lock().unwrap();
        notes.run(arg)
    })
    .await
    .map_err(|_| "Notes unavailable".to_string())?
    .map_err(|e| e.to_string())
}
