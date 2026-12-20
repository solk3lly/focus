use super::*;
use base64::{engine::general_purpose::STANDARD, Engine};
use std::io::Read;
use std::os::unix::fs::OpenOptionsExt;
fn detect(bytes: &[u8]) -> Result<&'static str> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Ok("png")
    } else if bytes.starts_with(&[255, 216, 255]) {
        Ok("jpeg")
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        Ok("webp")
    } else if bytes.starts_with(b"GIF89a") || bytes.starts_with(b"GIF87a") {
        Ok("gif")
    } else {
        Err(Error::other("Unsupported image"))
    }
}
pub fn handle(root: &File, store: &Path, arg: &Value) -> Result<Value> {
    let path = arg["path"].as_str().unwrap_or_default();
    let pending = store.join("images");
    match arg["op"].as_str().unwrap() {
        "paste" => {
            let data = arg["data"]
                .as_str()
                .filter(|s| s.len() <= 22500000)
                .ok_or_else(invalid)?;
            let bytes = STANDARD.decode(data).map_err(|_| invalid())?;
            if bytes.len() as u64 > LIMIT {
                return Err(invalid());
            }
            let name = format!("image-{:016x}.{}", OsRng.next_u64(), detect(&bytes)?);
            let dir = ensure_dir(root, "Attachments")?;
            private_dir(&pending)?;
            let marker = pending.join(&name);
            atomic(&marker, b"", true)?;
            if let Err(e) = atomic(&dir.path().join(&name), &bytes, true) {
                let _ = fs::remove_file(marker);
                return Err(e);
            }
            Ok(json!(format!("Attachments/{name}")))
        }
        "pending-images" => Ok(json!(recovery::version_names(&pending)?
            .iter()
            .map(|n| format!("Attachments/{n}"))
            .collect::<Vec<_>>())),
        "image-linked" => {
            let name = path
                .strip_prefix("Attachments/")
                .filter(|p| valid(p) && !p.contains('/'))
                .ok_or_else(invalid)?;
            recovery::discard(&pending.join(name))?;
            Ok(Value::Null)
        }
        _ => {
            if !valid(path) {
                return Err(invalid());
            }
            let p = Path::new(path);
            let dir = Dir::open(root, p.parent().unwrap())?;
            let file = fs::OpenOptions::new()
                .read(true)
                .custom_flags(
                    (rustix::fs::OFlags::NOFOLLOW | rustix::fs::OFlags::NONBLOCK).bits() as i32,
                )
                .open(dir.path().join(p.file_name().unwrap()))?;
            if !file.metadata()?.is_file() {
                return Err(invalid());
            }
            let mut bytes = vec![];
            file.take(LIMIT + 1).read_to_end(&mut bytes)?;
            if bytes.len() as u64 > LIMIT {
                return Err(invalid());
            }
            Ok(json!(format!(
                "data:image/{};base64,{}",
                detect(&bytes)?,
                STANDARD.encode(bytes)
            )))
        }
    }
}
