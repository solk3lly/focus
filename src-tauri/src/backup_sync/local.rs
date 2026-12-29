//! Local folder snapshot rotation and pre-restore safety backups.

use std::fs;
use std::path::{Path, PathBuf};

use chrono::{DateTime, NaiveDateTime, Utc};
use rusqlite::Connection;

use crate::db::appearance_repo::BackupAppearanceSettings;
use crate::db::backup_repo::{self, BackupImportSummary, ImportMode};
use crate::db::DbError;
use crate::desktop::BackupCustomTheme;

use super::config::update_sync_config;
use super::{
    decompress_snapshot_bytes, gzip, is_supported_snapshot_name, snapshot_device_type, Snapshot,
    LOCAL_ROTATION_KEEP, MAX_COMPRESSED_SNAPSHOT_BYTES, SAFETY_ROTATION_KEEP,
    SAFETY_SNAPSHOT_PREFIX, SNAPSHOT_EXT, UNIFIED_SNAPSHOT_PREFIX,
};

/// Reads the UTC time in a snapshot name: `20261218-090000`.
fn snapshot_name_time(name: &str) -> Option<DateTime<Utc>> {
    let rest = name.strip_prefix(UNIFIED_SNAPSHOT_PREFIX)?;
    let stamp = rest.get(..15)?.replace('T', "-");
    NaiveDateTime::parse_from_str(&stamp, "%Y%m%d-%H%M%S")
        .ok()
        .map(|t| t.and_utc())
}

/// Lists supported snapshots, newest first, by the time in the name (or modified time without one).
pub(super) fn list_local_snapshot_files(dir: &Path) -> Vec<(String, PathBuf)> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut files = Vec::new();
    for entry in entries.flatten() {
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if !ft.is_file() {
            continue;
        }
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if is_supported_snapshot_name(&name) {
            let time = snapshot_name_time(&name).or_else(|| {
                let modified = entry.metadata().and_then(|m| m.modified()).ok()?;
                Some(DateTime::<Utc>::from(modified))
            });
            files.push((time, name, path));
        }
    }
    files.sort_by(|a, b| (b.0, &b.1).cmp(&(a.0, &a.1)));
    files
        .into_iter()
        .map(|(_, name, path)| (name, path))
        .collect()
}

fn safety_backup_dir(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("backups")
}

fn list_safety_backup_files(app_data_dir: &Path) -> Vec<(String, PathBuf)> {
    let dir = safety_backup_dir(app_data_dir);
    let mut files = Vec::new();
    let Ok(entries) = fs::read_dir(dir) else {
        return files;
    };
    for entry in entries.flatten() {
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if !ft.is_file() {
            continue;
        }
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with(SAFETY_SNAPSHOT_PREFIX) && name.ends_with(SNAPSHOT_EXT) {
            files.push((name, path));
        }
    }
    files.sort_by(|a, b| b.0.cmp(&a.0));
    files
}

fn build_safety_backup(
    conn: &Connection,
    now: DateTime<Utc>,
    custom_themes: Option<Vec<BackupCustomTheme>>,
    active_theme: Option<String>,
    appearance: Option<BackupAppearanceSettings>,
) -> Result<Vec<u8>, DbError> {
    let json = backup_repo::export_backup_json_with_appearance(
        conn,
        now,
        custom_themes,
        active_theme,
        appearance,
    )?;
    Ok(gzip(json.as_bytes())?)
}

/// Writes safety backup bytes and rotates older ones, keeping the latest 5.
fn store_safety_backup(
    app_data_dir: &Path,
    gz_bytes: &[u8],
    now: DateTime<Utc>,
) -> Result<PathBuf, String> {
    let dir = safety_backup_dir(app_data_dir);
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create safety backup folder: {e}"))?;
    // Two backups in the same second must not overwrite each other, and the later one must sort
    // first, so move to the next free second.
    let mut stamp = now;
    let (filename, target) = loop {
        let filename = format!(
            "{SAFETY_SNAPSHOT_PREFIX}{}{SNAPSHOT_EXT}",
            stamp.format("%Y%m%d-%H%M%S")
        );
        let target = dir.join(&filename);
        if !target.exists() {
            break (filename, target);
        }
        stamp += chrono::Duration::seconds(1);
    };
    let tmp = dir.join(format!(".{filename}.tmp"));
    fs::write(&tmp, gz_bytes).map_err(|e| format!("Failed to write safety backup: {e}"))?;
    fs::rename(&tmp, &target).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("Failed to finalize safety backup: {e}")
    })?;

    for (_name, old_path) in list_safety_backup_files(app_data_dir)
        .into_iter()
        .skip(SAFETY_ROTATION_KEEP)
    {
        let _ = fs::remove_file(old_path);
    }
    Ok(target)
}

/// Writes a compressed safety snapshot of the current data before it is wiped,
/// rotating older safety backups to keep the latest 5.
pub fn write_pre_restore_safety_backup(
    app_data_dir: &Path,
    conn: &Connection,
    now: DateTime<Utc>,
    custom_themes: Option<Vec<BackupCustomTheme>>,
    active_theme: Option<String>,
) -> Result<PathBuf, String> {
    write_pre_restore_safety_backup_with_appearance(
        app_data_dir,
        conn,
        now,
        custom_themes,
        active_theme,
        None,
    )
}

/// Same as [`write_pre_restore_safety_backup`], including optional appearance settings.
pub fn write_pre_restore_safety_backup_with_appearance(
    app_data_dir: &Path,
    conn: &Connection,
    now: DateTime<Utc>,
    custom_themes: Option<Vec<BackupCustomTheme>>,
    active_theme: Option<String>,
    appearance: Option<BackupAppearanceSettings>,
) -> Result<PathBuf, String> {
    let gz_bytes = build_safety_backup(conn, now, custom_themes, active_theme, appearance)
        .map_err(|e| format!("Failed to build pre-restore safety backup: {e}"))?;
    store_safety_backup(app_data_dir, &gz_bytes, now)
}

/// Imports a backup. For `Replace`, the current data is saved as a safety backup first.
///
/// The safety file is written only once the import has succeeded, just before it is committed.
/// A bad file therefore cannot rotate out good safety backups, and nothing is replaced unless
/// the safety backup is on disk.
pub fn import_with_safety_backup(
    app_data_dir: &Path,
    conn: &mut Connection,
    raw_json: &str,
    mode: ImportMode,
    now: DateTime<Utc>,
    custom_themes: Option<Vec<BackupCustomTheme>>,
    active_theme: Option<String>,
) -> Result<BackupImportSummary, DbError> {
    import_with_safety_backup_with_appearance(
        app_data_dir,
        conn,
        raw_json,
        mode,
        now,
        custom_themes,
        active_theme,
        None,
    )
}

/// Same as [`import_with_safety_backup`], including optional appearance settings in the safety snapshot.
#[allow(clippy::too_many_arguments)]
pub fn import_with_safety_backup_with_appearance(
    app_data_dir: &Path,
    conn: &mut Connection,
    raw_json: &str,
    mode: ImportMode,
    now: DateTime<Utc>,
    custom_themes: Option<Vec<BackupCustomTheme>>,
    active_theme: Option<String>,
    appearance: Option<BackupAppearanceSettings>,
) -> Result<BackupImportSummary, DbError> {
    if mode != ImportMode::Replace {
        return backup_repo::import_backup_json(conn, raw_json, mode, now);
    }
    let gz_bytes = build_safety_backup(conn, now, custom_themes, active_theme, appearance)?;
    backup_repo::import_backup_json_guarded(conn, raw_json, mode, now, &mut || {
        store_safety_backup(app_data_dir, &gz_bytes, now)
            .map(|_| ())
            .map_err(|e| DbError::Io(std::io::Error::other(e)))
    })
}

/// Restores the newest safety backup, saving the current data as a new one so the undo can itself
/// be undone. Returns the restored JSON too, for its themes.
pub fn undo_last_replace(
    app_data_dir: &Path,
    conn: &mut Connection,
    now: DateTime<Utc>,
    custom_themes: Option<Vec<BackupCustomTheme>>,
    active_theme: Option<String>,
) -> Result<(String, BackupImportSummary), DbError> {
    undo_last_replace_with_appearance(app_data_dir, conn, now, custom_themes, active_theme, None)
}

/// Same as [`undo_last_replace`], including optional appearance settings in the new safety snapshot.
pub fn undo_last_replace_with_appearance(
    app_data_dir: &Path,
    conn: &mut Connection,
    now: DateTime<Utc>,
    custom_themes: Option<Vec<BackupCustomTheme>>,
    active_theme: Option<String>,
    appearance: Option<BackupAppearanceSettings>,
) -> Result<(String, BackupImportSummary), DbError> {
    let (_name, raw_json) = read_latest_safety_backup_json(app_data_dir)
        .map_err(|e| DbError::Io(std::io::Error::other(e)))?;
    let summary = import_with_safety_backup_with_appearance(
        app_data_dir,
        conn,
        &raw_json,
        ImportMode::Replace,
        now,
        custom_themes,
        active_theme,
        appearance,
    )?;
    Ok((raw_json, summary))
}

/// Reads and decompresses the newest pre-restore safety backup.
pub fn read_latest_safety_backup_json(app_data_dir: &Path) -> Result<(String, String), String> {
    let files = list_safety_backup_files(app_data_dir);
    let (name, path) = files
        .first()
        .ok_or_else(|| "No pre-restore safety backup found.".to_string())?;
    let bytes = fs::read(path).map_err(|e| format!("Failed to read safety backup: {e}"))?;
    let json = decompress_snapshot_bytes(&bytes)?;
    Ok((name.clone(), json))
}

pub(super) fn latest_safety_backup_info(app_data_dir: &Path) -> (bool, Option<String>) {
    let files = list_safety_backup_files(app_data_dir);
    let Some((name, path)) = files.first() else {
        return (false, None);
    };
    let modified = fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .map(|st| DateTime::<Utc>::from(st).to_rfc3339())
        .or_else(|| Some(name.clone()));
    (true, modified)
}

/// Writes a compressed snapshot into `sync_dir` and rotates old Desktop snapshots, keeping the
/// latest 7. Never deletes the file just written, nor Android or unrecognized snapshots.
pub fn write_local_snapshot_and_rotate(
    sync_dir: &Path,
    filename: &str,
    gz_bytes: &[u8],
) -> Result<PathBuf, String> {
    if !sync_dir.is_absolute() {
        return Err("Local sync folder must be an absolute path.".to_string());
    }
    if let Ok(meta) = fs::symlink_metadata(sync_dir) {
        if meta.file_type().is_symlink() || !meta.file_type().is_dir() {
            return Err("Refusing to write to a symlink or non-directory sync path.".to_string());
        }
    }
    fs::create_dir_all(sync_dir).map_err(|e| format!("Failed to create sync folder: {e}"))?;
    let target_path = sync_dir.join(filename);
    let tmp_path = sync_dir.join(format!(".{filename}.tmp"));
    fs::write(&tmp_path, gz_bytes).map_err(|e| format!("Failed to write snapshot: {e}"))?;
    fs::rename(&tmp_path, &target_path).map_err(|e| {
        let _ = fs::remove_file(&tmp_path);
        format!("Failed to finalize snapshot: {e}")
    })?;

    let older = list_local_snapshot_files(sync_dir)
        .into_iter()
        .filter(|(name, _)| name != filename && snapshot_device_type(name) == "Desktop")
        .skip(LOCAL_ROTATION_KEEP - 1);
    for (_name, old_path) in older {
        let _ = fs::remove_file(old_path);
    }
    Ok(target_path)
}

/// Writes `snapshot` to the local folder and remembers what was saved.
pub fn save_local_snapshot(
    app_data_dir: &Path,
    sync_dir: &Path,
    snapshot: &Snapshot,
) -> Result<(), String> {
    write_local_snapshot_and_rotate(sync_dir, &snapshot.filename, &snapshot.gz_bytes)?;
    update_sync_config(app_data_dir, |cfg| {
        cfg.last_local_synced_at = Some(Utc::now().to_rfc3339());
        cfg.last_local_fingerprint = Some(snapshot.fingerprint.clone());
        cfg.last_local_snapshot_name = Some(snapshot.filename.clone());
    })
    .map(|_| ())
}

/// Reads and decompresses the newest snapshot JSON from `sync_dir`.
pub fn read_latest_local_snapshot_json(sync_dir: &Path) -> Result<String, String> {
    let files = list_local_snapshot_files(sync_dir);
    let (_, latest_path) = files
        .first()
        .ok_or_else(|| "No Focus snapshots found in the selected local folder.".to_string())?;
    let meta = fs::symlink_metadata(latest_path)
        .map_err(|e| format!("Failed to inspect snapshot: {e}"))?;
    if !meta.file_type().is_file() {
        return Err("Refusing to read non-regular snapshot file.".to_string());
    }
    if meta.len() > MAX_COMPRESSED_SNAPSHOT_BYTES as u64 {
        return Err(format!(
            "Snapshot exceeds maximum compressed size of {} MB.",
            MAX_COMPRESSED_SNAPSHOT_BYTES / (1024 * 1024)
        ));
    }
    let bytes = fs::read(latest_path).map_err(|e| format!("Failed to read snapshot: {e}"))?;
    decompress_snapshot_bytes(&bytes)
}

/// Restores the newest snapshot from `sync_dir` using explicit `mode` (`Merge` or `Replace`).
pub fn restore_latest_local_snapshot(
    conn: &mut Connection,
    sync_dir: &Path,
    mode: ImportMode,
) -> Result<BackupImportSummary, String> {
    let raw_json = read_latest_local_snapshot_json(sync_dir)?;
    backup_repo::import_backup_json(conn, &raw_json, mode, Utc::now()).map_err(|e| e.to_string())
}
