use super::*;
use rustix::fs::{openat2, renameat_with, Mode, OFlags, RenameFlags, ResolveFlags, CWD};
use std::{
    io::Write,
    os::unix::{fs::PermissionsExt, io::AsRawFd},
};

pub fn hash(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
pub fn private_dir(path: &Path) -> Result<()> {
    use std::os::unix::fs::DirBuilderExt;
    fs::DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(path)
}
pub fn atomic(path: &Path, bytes: &[u8], create: bool) -> Result<()> {
    let dir = path.parent().unwrap();
    let mut temp = tempfile::NamedTempFile::new_in(dir)?;
    if !create {
        let old = fs::symlink_metadata(path)?;
        if !old.is_file() {
            return Err(invalid());
        }
        temp.as_file()
            .set_permissions(fs::Permissions::from_mode(old.permissions().mode() & 0o777))?;
    }
    temp.write_all(bytes)?;
    temp.as_file().sync_all()?;
    if create {
        temp.persist_noclobber(path)?;
    } else {
        temp.persist(path)?;
    }
    File::open(dir)?.sync_all()
}
pub fn move_new(from: &Path, to: &Path) -> Result<()> {
    renameat_with(CWD, from, CWD, to, RenameFlags::NOREPLACE)?;
    File::open(from.parent().unwrap())?.sync_all()?;
    File::open(to.parent().unwrap())?.sync_all()
}
pub fn markdown(s: &str) -> bool {
    matches!(
        Path::new(s)
            .extension()
            .and_then(|s| s.to_str())
            .map(str::to_lowercase)
            .as_deref(),
        Some("md" | "markdown")
    )
}
pub fn is_hidden_segment(s: &str) -> bool {
    s.starts_with('.')
        || s.eq_ignore_ascii_case("desktop.ini")
        || s.eq_ignore_ascii_case("Thumbs.db")
        || s == "node_modules"
}
pub fn file_ext(path: &str) -> String {
    Path::new(path)
        .extension()
        .and_then(|s| s.to_str())
        .map(str::to_lowercase)
        .unwrap_or_default()
}
pub fn classify_file(path: &str) -> &'static str {
    let ext = file_ext(path);
    match ext.as_str() {
        "md" | "markdown" => "markdown",
        "png" | "jpg" | "jpeg" | "webp" | "gif" | "svg" | "bmp" | "avif" | "ico" | "tif"
        | "tiff" | "heic" | "heif" => "image",
        "pdf" => "pdf",
        "epub" | "mobi" | "azw3" | "fb2" | "cbz" => "epub",
        "docx" => "docx",
        "odt" => "odt",
        "rtf" => "rtf",
        "xlsx" | "xls" | "xlsb" | "xlsm" | "ods" => "spreadsheet",
        "pptx" => "pptx",
        "csv" | "tsv" | "parquet" | "jsonl" | "ndjson" => "tabular",
        "mp3" | "wav" | "ogg" | "flac" | "m4a" | "aac" | "opus" => "audio",
        "mp4" | "webm" | "mkv" | "mov" | "ogv" => "video",
        "txt" | "py" | "pyw" | "js" | "mjs" | "cjs" | "ts" | "tsx" | "jsx" | "json" | "jsonc"
        | "yaml" | "yml" | "toml" | "html" | "htm" | "css" | "scss" | "sass" | "less" | "rs"
        | "c" | "h" | "cpp" | "cc" | "cxx" | "hpp" | "hh" | "java" | "kt" | "kts" | "swift"
        | "dart" | "go" | "rb" | "lua" | "r" | "php" | "sql" | "xml" | "xsl" | "sh" | "bash"
        | "zsh" | "fish" | "ps1" | "ini" | "cfg" | "conf" | "log" | "diff" | "patch" | "tex"
        | "bib" | "rst" | "adoc" | "org" | "graphql" | "gql" | "proto" | "zig" | "nim" | "ex"
        | "exs" | "erl" | "clj" | "scala" | "hs" | "ml" | "vue" | "svelte" | "astro" | "jinja"
        | "j2" | "njk" | "handlebars" | "hbs" | "dockerfile" | "makefile" | "cmake" | "nix"
        | "tf" | "hcl" | "gradle" | "properties" => "code",
        "" => {
            let name = Path::new(path)
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            if matches!(
                name.as_str(),
                "license"
                    | "makefile"
                    | "dockerfile"
                    | "readme"
                    | "changelog"
                    | "procfile"
                    | "justfile"
                    | "vagrantfile"
                    | "gemfile"
                    | "rakefile"
            ) {
                "code"
            } else {
                "binary"
            }
        }
        _ => "binary",
    }
}
pub fn is_editable_text(path: &str) -> bool {
    matches!(classify_file(path), "markdown" | "code")
        || matches!(file_ext(path).as_str(), "csv" | "tsv" | "jsonl" | "ndjson")
}
pub fn is_blocked_executable(path: &str) -> bool {
    matches!(
        file_ext(path).as_str(),
        "sh" | "bash"
            | "zsh"
            | "fish"
            | "appimage"
            | "desktop"
            | "run"
            | "bin"
            | "exe"
            | "msi"
            | "ps1"
            | "bat"
            | "cmd"
            | "vbs"
            | "com"
    )
}
pub fn valid(path: &str) -> bool {
    !path.is_empty()
        && path.split('/').all(|s| {
            !s.is_empty()
                && !is_hidden_segment(s)
                && !s.contains(['\\', '\0', '\n', '\r'])
        })
}
// Hold directory descriptors across checks and rename, even if a component is replaced.
pub struct Dir(File);
impl Dir {
    pub fn open(root: &File, path: &Path) -> Result<Self> {
        let rel = if path.as_os_str().is_empty() {
            Path::new(".")
        } else {
            path
        };
        let fd = openat2(
            root,
            rel,
            OFlags::CLOEXEC | OFlags::DIRECTORY | OFlags::RDONLY,
            Mode::empty(),
            ResolveFlags::BENEATH | ResolveFlags::NO_SYMLINKS,
        )?;
        Ok(Self(fd.into()))
    }
    pub fn path(&self) -> PathBuf {
        PathBuf::from(format!("/proc/self/fd/{}", self.0.as_raw_fd()))
    }
}
pub fn read_text(path: &Path) -> Result<String> {
    use std::{io::Read, os::unix::fs::OpenOptionsExt};
    let file = fs::OpenOptions::new()
        .read(true)
        .custom_flags((OFlags::NOFOLLOW | OFlags::NONBLOCK).bits() as i32)
        .open(path)?;
    if !file.metadata()?.is_file() {
        return Err(invalid());
    }
    let mut text = String::new();
    file.take(LIMIT + 1).read_to_string(&mut text)?;
    if text.len() as u64 > LIMIT || text.contains('\0') {
        return Err(Error::other(
            "File too large or binary. Original left unchanged.",
        ));
    }
    Ok(text)
}
pub const LIMIT: u64 = 16 * 1024 * 1024;
#[cfg(test)]
thread_local! {static INTERRUPTION: std::cell::Cell<&'static str> = const {std::cell::Cell::new("")};}
#[cfg(test)]
pub fn interrupt_at(stage: &'static str) {
    INTERRUPTION.set(stage)
}
#[cfg(test)]
fn checkpoint(stage: &str) -> Result<()> {
    if INTERRUPTION.get() == stage {
        INTERRUPTION.set("");
        return Err(if stage == "full" {
            Error::from_raw_os_error(28)
        } else {
            Error::other("interrupted")
        });
    }
    Ok(())
}

// The journal is private to this note. A stale exchange can leave either the old
// or the new bytes under the temporary name. Never replace the visible file on
// recovery, and only clean up a recognized temporary copy.
pub fn reconcile(path: &Path, history: &Path) -> Result<()> {
    let journal = history.with_file_name("exchange.json");
    if !journal.try_exists()? {
        return Ok(());
    }
    let data: Value = serde_json::from_slice(&fs::read(&journal)?)?;
    let name = data["name"].as_str().ok_or_else(invalid)?;
    if !name.starts_with(".dotdash-") || name.contains('/') {
        return Err(invalid());
    }
    let staged = path.with_file_name(name);
    match read_text(&staged) {
        Ok(contents) => {
            let digest = hash(contents.as_bytes());
            if data["old"] == digest || data["new"] == digest {
                fs::remove_file(staged)?;
                File::open(path.parent().unwrap())?.sync_all()?;
            } else {
                // A third version was displaced just before a crash. Keep it in
                // history as well as in place for manual recovery.
                let copy = history.join(format!("{}-{}.md", stamp(), digest));
                if !copy.try_exists()? {
                    atomic(&copy, contents.as_bytes(), true)?;
                }
            }
        }
        Err(e) if e.kind() == ErrorKind::NotFound => (),
        Err(e) => return Err(e),
    }
    recovery::discard(&journal)
}
pub fn write_note(path: &Path, text: &str, revision: &str, history: &Path) -> Result<()> {
    if text.len() as u64 > LIMIT || text.contains('\0') {
        return Err(invalid());
    }
    if revision.is_empty() {
        return atomic(path, text.as_bytes(), true);
    }
    reconcile(path, history)?;
    let old = read_text(path)?;
    if hash(old.as_bytes()) != revision {
        return Err(Error::other("conflict"));
    }
    if old == text {
        return Ok(());
    }
    if fs::metadata(path)?.permissions().readonly() {
        return Err(Error::other("Read-only file"));
    }
    private_dir(history)?;
    let backup = history.join(format!("{}-{}.md", stamp(), revision));
    if !backup.exists() {
        atomic(&backup, old.as_bytes(), true)?;
    }
    // Stage and fsync first. Exchange keeps the displaced inode so a racing external
    // save can be detected and restored without destroying its contents.
    let mut temp = tempfile::Builder::new()
        .prefix(".dotdash-")
        .tempfile_in(path.parent().unwrap())?;
    #[cfg(test)]
    checkpoint("full")?;
    temp.as_file().set_permissions(fs::Permissions::from_mode(
        fs::metadata(path)?.permissions().mode() & 0o777,
    ))?;
    temp.write_all(text.as_bytes())?;
    temp.as_file().sync_all()?;
    let journal = history.with_file_name("exchange.json");
    let data = json!({"name":temp.path().file_name().unwrap().to_str(),"old":revision,"new":hash(text.as_bytes())});
    atomic(&journal, &serde_json::to_vec(&data)?, true)?;
    let staged = temp.into_temp_path().keep().map_err(|e| e.error)?;
    #[cfg(test)]
    checkpoint("prepared")?;
    let swap = || renameat_with(CWD, &staged, CWD, path, RenameFlags::EXCHANGE);
    if let Err(err) = swap() {
        let _ = fs::remove_file(staged);
        return Err(err.into());
    }
    #[cfg(test)]
    checkpoint("exchanged")?;
    if read_text(&staged).ok().as_ref() != Some(&old) {
        if read_text(path).as_deref().ok() == Some(text) {
            swap()?;
        }
        let _ = reconcile(path, history);
        return Err(Error::other("conflict"));
    }
    fs::remove_file(staged)?;
    File::open(path.parent().unwrap())?.sync_all()?;
    recovery::discard(&journal)
}
