// A per-user installation has no package manager. Only replace the running
// executable in our own installation path, never a development build.
use rand_core::{OsRng, RngCore};
use std::{
    env,
    fs::{self, File, OpenOptions, Permissions},
    io::{self, Write},
    os::unix::fs::{MetadataExt, OpenOptionsExt, PermissionsExt},
    path::{Path, PathBuf},
};
use tauri_plugin_updater::Update;

pub const TARGET: &str = "linux-x86_64-native";
const NAME: &str = "io.github.solk3lly.focus";

pub fn install_location() -> Option<PathBuf> {
    if cfg!(debug_assertions) || !cfg!(target_arch = "x86_64") {
        return None;
    }
    Some(
        PathBuf::from(env::var_os("HOME")?)
            .join(".local/bin")
            .join(NAME),
    )
}

pub fn installed_path() -> Option<PathBuf> {
    let path = install_location()?;
    if env::current_exe().ok()? != path {
        return None;
    }
    let dest = fs::symlink_metadata(&path).ok()?;
    let running = fs::metadata("/proc/self/exe").ok()?;
    (dest.is_file() && dest.dev() == running.dev() && dest.ino() == running.ino()).then_some(path)
}

// Only accept the Linux x86-64 executable, never an archive or AppImage.
pub fn compatible(bytes: &[u8]) -> bool {
    bytes.len() >= 64
        && bytes.starts_with(b"\x7fELF\x02\x01\x01")
        && &bytes[8..10] != b"AI"
        && matches!(&bytes[16..18], [2, 0] | [3, 0])
        && bytes[18..20] == [62, 0]
}

pub fn apply(update: &Update, bytes: &[u8]) -> bool {
    let Some(path) = installed_path() else {
        return false;
    };
    apply_verified(&path, update, bytes)
}

fn apply_verified(path: &Path, update: &Update, bytes: &[u8]) -> bool {
    if !compatible(bytes) || update.verify(bytes).is_err() {
        return false;
    }
    replace(path, bytes).is_ok()
}

pub fn valid_replacement(path: &Path, update: &Update) -> bool {
    fs::symlink_metadata(path).is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o100 != 0)
        && fs::read(path).is_ok_and(|bytes| compatible(&bytes) && update.verify(&bytes).is_ok())
}

fn replace(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let dir = path.parent().ok_or(io::ErrorKind::InvalidInput)?;
    let folder = File::open(dir)?;
    let temp = dir.join(format!(".{NAME}-{:016x}.tmp", OsRng.next_u64()));
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(&temp)?;
    let result = (|| {
        file.write_all(bytes)?;
        file.set_permissions(Permissions::from_mode(0o755))?;
        file.sync_all()?;
        let backup = dir.join(format!(".{NAME}-{}.previous", env!("CARGO_PKG_VERSION")));
        // Avoid clobbering any existing backup. A retry after an interrupted
        // rename may find the hard link it already made.
        if let Err(error) = fs::hard_link(path, &backup) {
            let old = fs::symlink_metadata(&backup)?;
            let current = fs::symlink_metadata(path)?;
            if old.dev() != current.dev() || old.ino() != current.ino() {
                return Err(error);
            }
        }
        folder.sync_all()?;
        fs::rename(&temp, path)?;
        // The rename is the commit point. A later sync failure does not undo it.
        if folder.sync_all().is_err() {
            eprintln!("Unable to sync Focus update directory");
        }
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result
}

#[cfg(test)]
pub fn rehearse_update(dir: &Path, update: &Update, bytes: &[u8]) {
    let trial = dir.join(format!("install-test-{:016x}", OsRng.next_u64()));
    fs::create_dir(&trial).unwrap();
    let path = trial.join(NAME);
    let installed = PathBuf::from(env::var_os("HOME").unwrap())
        .join(".local/bin")
        .join(NAME);
    let before = fs::read(installed).unwrap();
    fs::write(&path, &before).unwrap();
    assert!(!apply_verified(&path, update, &bytes[..bytes.len() - 1]));
    assert!(fs::read(&path).unwrap() == before);
    assert!(apply_verified(&path, update, bytes));
    assert!(fs::read(&path).unwrap() == bytes);
    assert!(valid_replacement(&path, update));
    fs::write(&path, &bytes[..bytes.len() - 1]).unwrap();
    assert!(!valid_replacement(&path, update));
    assert_ne!(fs::metadata(&path).unwrap().permissions().mode() & 0o100, 0);
    let backup = trial.join(format!(".{NAME}-{}.previous", env!("CARGO_PKG_VERSION")));
    assert!(fs::read(backup).unwrap() == before);
    fs::remove_dir_all(trial).unwrap();
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reject_other_formats() {
        assert!(!compatible(&[]));
        assert!(!compatible(&[0; 64]));
        let mut header = [0u8; 64];
        header[..7].copy_from_slice(b"\x7fELF\x02\x01\x01");
        header[16] = 3;
        header[18] = 62;
        assert!(compatible(&header));
        header[8..10].copy_from_slice(b"AI");
        assert!(!compatible(&header));
        assert!(installed_path().is_none());
    }
    #[test]
    fn replacement_preserves_old_data_and_fails_closed_on_conflict() {
        let dir = env::temp_dir().join(format!("focus-test-{:016x}", OsRng.next_u64()));
        fs::create_dir(&dir).unwrap();
        let path = dir.join("test-data");
        fs::write(&path, b"before").unwrap();
        replace(&path, b"after").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"after");
        assert!(replace(&path, b"conflicting").is_err());
        assert_eq!(fs::read(&path).unwrap(), b"after");
        let backup = dir.join(format!(".{NAME}-{}.previous", env!("CARGO_PKG_VERSION")));
        assert_eq!(fs::read(&backup).unwrap(), b"before");
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 2);
        fs::remove_dir_all(dir).unwrap();
    }
}
