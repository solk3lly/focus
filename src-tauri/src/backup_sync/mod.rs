//! Dual automatic snapshot backup engine (Local Sync Folder + Google Drive `drive.appdata`).
//!
//! Snapshots reuse the existing JSON backup serializer compressed with gzip (`.json.gz`).
//! Restores are ALWAYS explicit — startup never overwrites local SQLite silently.

mod config;
mod gdrive;
mod local;

use std::io::{Read, Write};
use std::path::Path;

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use chrono::{DateTime, Utc};
use flate2::read::GzDecoder;
use flate2::write::GzEncoder;
use flate2::Compression;
use rusqlite::Connection;
use sha2::{Digest, Sha256};

use crate::db::appearance_repo::BackupAppearanceSettings;
use crate::db::backup_repo;
use crate::db::DbError;
use crate::desktop::BackupCustomTheme;

pub use config::{
    atomic_write_file, gdrive_client_credentials, load_sync_config, pause_local_sync_for_clear,
    preserve_corrupt_config, save_sync_config, update_sync_config, BackupSyncConfig,
    BackupSyncStatus, SuggestedSyncFolder, SyncExecutionResult,
};
pub(crate) use gdrive::{clear_gdrive_auth_state, load_refresh_token};
pub use gdrive::{
    clear_refresh_token, connect_google_drive, download_gdrive_snapshot_json,
    list_gdrive_snapshots, open_url_in_os, parse_gdrive_snapshot_list, revoke_refresh_token,
    save_gdrive_snapshot, select_desktop_gdrive_prune_ids, GdriveSnapshotInfo,
};
pub use local::{
    import_with_safety_backup, import_with_safety_backup_with_appearance,
    read_latest_local_snapshot_json, read_latest_safety_backup_json, restore_latest_local_snapshot,
    save_local_snapshot, undo_last_replace, undo_last_replace_with_appearance,
    write_local_snapshot_and_rotate, write_pre_restore_safety_backup,
    write_pre_restore_safety_backup_with_appearance,
};

pub(self) const UNIFIED_SNAPSHOT_PREFIX: &str = "focus-backup-";
pub(self) const UNIFIED_SNAPSHOT_DESKTOP_SUFFIX: &str = "-desktop.json.gz";
pub(self) const SAFETY_SNAPSHOT_PREFIX: &str = "pre-restore-safety-";
pub(self) const SNAPSHOT_EXT: &str = ".json.gz";
pub(self) const LOCAL_ROTATION_KEEP: usize = 7;
pub(self) const SAFETY_ROTATION_KEEP: usize = 5;
pub const MAX_COMPRESSED_SNAPSHOT_BYTES: usize = 25 * 1024 * 1024;
pub const MAX_DECOMPRESSED_SNAPSHOT_BYTES: usize = 50 * 1024 * 1024;

/// Returns `true` if a filename matches the unified `focus-backup-*` format.
pub fn is_supported_snapshot_name(name: &str) -> bool {
    let valid_prefix = name.starts_with(UNIFIED_SNAPSHOT_PREFIX);
    let valid_ext = name.ends_with(SNAPSHOT_EXT) || name.ends_with(".json");
    valid_prefix && valid_ext
}

/// Infers the originating platform (`"Desktop"`, `"Android"`, or `"Unknown"`) from a snapshot filename.
pub fn snapshot_device_type(name: &str) -> &'static str {
    let lower = name.to_ascii_lowercase();
    if lower.contains("-android.") {
        "Android"
    } else if lower.contains("-desktop.") {
        "Desktop"
    } else {
        "Unknown"
    }
}

/// A compressed snapshot ready to be written to any backup destination.
#[derive(Debug, Clone)]
pub struct Snapshot {
    pub filename: String,
    pub gz_bytes: Vec<u8>,
    /// Identifies the data in the snapshot, ignoring when it was taken.
    pub fingerprint: String,
}

pub(self) fn gzip(bytes: &[u8]) -> std::io::Result<Vec<u8>> {
    let mut encoder = GzEncoder::new(Vec::new(), Compression::default());
    encoder.write_all(bytes)?;
    encoder.finish()
}

/// Serializes SQLite state plus optional custom themes and compresses it with gzip.
pub fn build_snapshot(
    conn: &Connection,
    now: DateTime<Utc>,
    custom_themes: Option<Vec<BackupCustomTheme>>,
    active_theme: Option<String>,
) -> Result<Snapshot, DbError> {
    build_snapshot_with_appearance(conn, now, custom_themes, active_theme, None)
}

/// Serializes SQLite state plus optional custom themes, active theme, and appearance settings.
pub fn build_snapshot_with_appearance(
    conn: &Connection,
    now: DateTime<Utc>,
    custom_themes: Option<Vec<BackupCustomTheme>>,
    active_theme: Option<String>,
    appearance: Option<BackupAppearanceSettings>,
) -> Result<Snapshot, DbError> {
    let json = backup_repo::export_backup_json_with_appearance(
        conn,
        now,
        custom_themes,
        active_theme,
        appearance,
    )?;
    Ok(Snapshot {
        filename: format!(
            "{UNIFIED_SNAPSHOT_PREFIX}{}{UNIFIED_SNAPSHOT_DESKTOP_SUFFIX}",
            now.format("%Y%m%d-%H%M%S")
        ),
        gz_bytes: gzip(json.as_bytes())?,
        fingerprint: snapshot_fingerprint(&json)?,
    })
}

/// Hashes the user data in a backup. Leaves out the export time and anything that changes by
/// itself when a calendar subscription refreshes, since neither is a user edit.
fn snapshot_fingerprint(json: &str) -> Result<String, DbError> {
    let mut root: serde_json::Value = serde_json::from_str(json)
        .map_err(|e| DbError::Validation(format!("failed reading backup: {e}")))?;
    if let Some(obj) = root.as_object_mut() {
        obj.remove("exportedAt");
    }
    if let Some(sources) = root
        .get_mut("calendarSources")
        .and_then(|v| v.as_array_mut())
    {
        for source in sources.iter_mut().filter_map(|s| s.as_object_mut()) {
            source.remove("lastSyncedAt");
            if source.get("sourceKind").and_then(|v| v.as_str()) == Some("url") {
                source.remove("rawIcs");
                source.remove("updatedAt");
            }
        }
    }
    Ok(URL_SAFE_NO_PAD.encode(Sha256::digest(root.to_string().as_bytes())))
}

/// Decompresses a `.json.gz` snapshot (or reads plain UTF-8 JSON if uncompressed)
/// with strict compressed (25 MB) and decompressed (50 MB) size limits.
pub fn decompress_snapshot_bytes(bytes: &[u8]) -> Result<String, String> {
    if bytes.len() > MAX_COMPRESSED_SNAPSHOT_BYTES {
        return Err(format!(
            "Snapshot exceeds maximum compressed size of {} MB.",
            MAX_COMPRESSED_SNAPSHOT_BYTES / (1024 * 1024)
        ));
    }
    if bytes.len() >= 2 && bytes[0] == 0x1f && bytes[1] == 0x8b {
        let mut decoder = GzDecoder::new(bytes).take((MAX_DECOMPRESSED_SNAPSHOT_BYTES + 1) as u64);
        let mut out = Vec::new();
        decoder
            .read_to_end(&mut out)
            .map_err(|e| format!("Failed to decompress snapshot: {e}"))?;
        if out.len() > MAX_DECOMPRESSED_SNAPSHOT_BYTES {
            return Err(format!(
                "Decompressed snapshot exceeds maximum size of {} MB.",
                MAX_DECOMPRESSED_SNAPSHOT_BYTES / (1024 * 1024)
            ));
        }
        String::from_utf8(out).map_err(|e| format!("Invalid UTF-8 snapshot: {e}"))
    } else {
        String::from_utf8(bytes.to_vec()).map_err(|e| format!("Invalid UTF-8 snapshot: {e}"))
    }
}

pub fn build_sync_status(app_data_dir: &Path) -> BackupSyncStatus {
    let cfg = load_sync_config(app_data_dir);
    let local_snapshot_count = cfg
        .local_sync_dir
        .as_deref()
        .map(Path::new)
        .map(|p| local::list_local_snapshot_files(p).len())
        .unwrap_or(0);
    let (has_pre_restore_safety_backup, latest_safety_backup_at) =
        local::latest_safety_backup_info(app_data_dir);
    BackupSyncStatus {
        local_sync_enabled: cfg.local_sync_enabled,
        local_paused_after_clear: cfg.local_paused_after_clear,
        local_sync_dir: cfg.local_sync_dir,
        last_local_synced_at: cfg.last_local_synced_at,
        local_snapshot_count,
        suggested_folders: config::detect_suggested_sync_folders(),
        gdrive_credentials_configured: gdrive_client_credentials().is_some(),
        gdrive_connected: cfg.gdrive_connected,
        gdrive_account_email: cfg.gdrive_account_email,
        last_gdrive_synced_at: cfg.last_gdrive_synced_at,
        has_pre_restore_safety_backup,
        latest_safety_backup_at,
    }
}
