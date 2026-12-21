use super::*;
pub fn version_names(dir: &Path) -> Result<Vec<String>> {
    if !dir.try_exists()? {
        return Ok(vec![]);
    }
    let mut names = fs::read_dir(dir)?
        .map(|entry| entry.map(|e| e.file_name().to_string_lossy().to_string()))
        .collect::<Result<Vec<_>>>()?;
    names.sort_unstable_by(|a, b| b.cmp(a));
    Ok(names)
}
pub fn discard(draft: &Path) -> Result<()> {
    if draft.try_exists()? {
        fs::remove_file(draft)?;
    }
    Ok(())
}
pub fn trash(root: &File, path: &Path, relative: &str) -> Result<Value> {
    use rustix::fs::{mkdirat, Mode};
    if let Err(err) = mkdirat(root, ".dotdash-trash", Mode::RWXU) {
        if err != rustix::io::Errno::EXIST {
            return Err(err.into());
        }
    }
    let dir = Dir::open(root, Path::new(".dotdash-trash"))?;
    let key = format!("{}-{:x}", stamp(), OsRng.next_u64());
    let entry = dir.path().join(&key);
    fs::create_dir(&entry)?;
    atomic(&entry.join("original"), relative.as_bytes(), true)?;
    move_new(path, &entry.join("item"))?;
    Ok(json!({"path":key}))
}
pub fn trashed(root: &File) -> Result<Value> {
    let dir = match Dir::open(root, Path::new(".dotdash-trash")) {
        Ok(d) => d,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(json!([])),
        Err(e) => return Err(e),
    };
    let mut list = vec![];
    for key in version_names(&dir.path())? {
        if !valid(&key) {
            continue;
        }
        let Ok(d) = Dir::open(root, &Path::new(".dotdash-trash").join(&key)) else {
            continue;
        };
        let Ok(original) = read_text(&d.path().join("original")) else {
            continue;
        };
        if valid(&original) && d.path().join("item").try_exists()? {
            list.push(json!({"key":key,"path":original}))
        }
    }
    Ok(json!(list))
}
pub fn restore(root: &File, key: &str) -> Result<Value> {
    if !valid(key) || key.contains('/') {
        return Err(invalid());
    }
    let d = Dir::open(root, &Path::new(".dotdash-trash").join(key))?;
    let source = d.path().join("item");
    let original = read_text(&d.path().join("original"))?;
    let path = Path::new(&original);
    let meta = fs::symlink_metadata(&source)?;
    if !valid(&original) || !(meta.is_dir() || meta.is_file()) {
        return Err(invalid());
    }
    let target = Dir::open(root, path.parent().unwrap())?;
    move_new(&source, &target.path().join(path.file_name().unwrap()))?;
    Ok(json!({"path":original}))
}

// Read only app-owned metadata. The original parent or file may no longer exist.
pub fn draft_paths(workspace: &Path) -> Result<Value> {
    let mut paths = Vec::new();
    for key in version_names(workspace)? {
        if key.len() != 64 || !key.bytes().all(|b| b.is_ascii_hexdigit()) {
            continue;
        }
        let file = workspace.join(&key).join("draft.json");
        if !file.try_exists()? {
            continue;
        }
        let Ok(value) = serde_json::from_slice::<Value>(&fs::read(file)?) else {
            continue;
        };
        if let Some(path) = value["path"].as_str() {
            if valid(path) && is_editable_text(path) && hash(path.as_bytes()) == key {
                paths.push(path.to_owned());
            }
        }
    }
    paths.sort();
    Ok(json!(paths))
}
