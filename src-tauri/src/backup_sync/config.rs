//! Sync configuration persistence, atomic config I/O, and suggested cloud folder detection.

use std::fs;
use std::path::{Path, PathBuf};

use chrono::Utc;
use serde::{Deserialize, Serialize};

static SYNC_CONFIG_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// Writes `bytes` atomically via a temporary sibling file and rename.
pub fn atomic_write_file(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("config");
    let tmp_name = format!("{file_name}.tmp-{}", std::process::id());
    let tmp_path = path.with_file_name(tmp_name);
    {
        let mut f = fs::File::create(&tmp_path).map_err(|e| e.to_string())?;
        std::io::Write::write_all(&mut f, bytes).map_err(|e| e.to_string())?;
        let _ = f.sync_all();
    }
    if let Err(err) = fs::rename(&tmp_path, path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(err.to_string());
    }
    Ok(())
}

/// Backs up a corrupt config file before falling back to defaults.
pub fn preserve_corrupt_config(path: &Path) {
    let ts = Utc::now().timestamp();
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("config.json");
    let corrupt_path = path.with_file_name(format!("{file_name}.corrupt-{ts}"));
    if let Err(err) = fs::rename(path, &corrupt_path) {
        tauri_plugin_log::log::warn!("Failed to preserve corrupt config {}: {err}", file_name);
    } else {
        tauri_plugin_log::log::warn!(
            "Preserved corrupt config {} as {}",
            file_name,
            corrupt_path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("corrupt")
        );
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupSyncConfig {
    #[serde(default)]
    pub local_sync_enabled: bool,
    #[serde(default)]
    pub local_sync_dir: Option<String>,
    /// Automatic folder backup was turned off by clearing all data, not by the user.
    #[serde(default)]
    pub local_paused_after_clear: bool,
    #[serde(default)]
    pub last_local_synced_at: Option<String>,
    #[serde(default)]
    pub gdrive_connected: bool,
    #[serde(default)]
    pub gdrive_account_email: Option<String>,
    #[serde(default)]
    pub last_gdrive_synced_at: Option<String>,
    #[serde(default)]
    pub last_daily_local_date: Option<String>,
    #[serde(default)]
    pub last_daily_gdrive_date: Option<String>,
    /// Content fingerprint and file name of the last snapshot written to `local_sync_dir`.
    #[serde(default)]
    pub last_local_fingerprint: Option<String>,
    #[serde(default)]
    pub last_local_snapshot_name: Option<String>,
    /// Content fingerprint of the last snapshot uploaded to Google Drive.
    #[serde(default)]
    pub last_gdrive_fingerprint: Option<String>,
}

impl BackupSyncConfig {
    /// `true` when the local folder still holds a snapshot of exactly this data.
    pub fn local_snapshot_is_current(&self, fingerprint: &str) -> bool {
        let (Some(dir), Some(name)) = (&self.local_sync_dir, &self.last_local_snapshot_name) else {
            return false;
        };
        self.last_local_fingerprint.as_deref() == Some(fingerprint)
            && Path::new(dir).join(name).is_file()
    }

    /// `true` when the last Google Drive upload held exactly this data.
    pub fn gdrive_snapshot_is_current(&self, fingerprint: &str) -> bool {
        self.last_gdrive_fingerprint.as_deref() == Some(fingerprint)
    }

    pub fn daily_local_due(&self, local_date: &str) -> bool {
        self.local_sync_enabled
            && self.local_sync_dir.is_some()
            && self.last_daily_local_date.as_deref() != Some(local_date)
    }

    pub fn daily_gdrive_due(&self, local_date: &str) -> bool {
        self.gdrive_connected && self.last_daily_gdrive_date.as_deref() != Some(local_date)
    }

    /// Changes the local folder. A new folder starts with no snapshot history.
    pub fn set_local_sync_dir(&mut self, dir: Option<String>) {
        if self.local_sync_dir != dir {
            self.last_daily_local_date = None;
            self.last_local_fingerprint = None;
            self.last_local_snapshot_name = None;
        }
        self.local_sync_dir = dir;
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SuggestedSyncFolder {
    pub label: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupSyncStatus {
    pub local_sync_enabled: bool,
    pub local_sync_dir: Option<String>,
    pub local_paused_after_clear: bool,
    pub last_local_synced_at: Option<String>,
    pub local_snapshot_count: usize,
    pub suggested_folders: Vec<SuggestedSyncFolder>,
    pub gdrive_credentials_configured: bool,
    pub gdrive_connected: bool,
    pub gdrive_account_email: Option<String>,
    pub last_gdrive_synced_at: Option<String>,
    pub has_pre_restore_safety_backup: bool,
    pub latest_safety_backup_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncExecutionResult {
    pub local_written: bool,
    pub gdrive_uploaded: bool,
    pub status: BackupSyncStatus,
}

fn load_sync_config_unlocked(app_data_dir: &Path) -> BackupSyncConfig {
    let path = app_data_dir.join("backup_sync_config.json");
    let Ok(raw) = fs::read_to_string(&path) else {
        return BackupSyncConfig::default();
    };
    match serde_json::from_str::<BackupSyncConfig>(&raw) {
        Ok(cfg) => cfg,
        Err(err) => {
            tauri_plugin_log::log::warn!("Corrupt backup_sync_config.json: {err}");
            preserve_corrupt_config(&path);
            BackupSyncConfig::default()
        }
    }
}

pub fn load_sync_config(app_data_dir: &Path) -> BackupSyncConfig {
    let _guard = SYNC_CONFIG_LOCK.lock();
    load_sync_config_unlocked(app_data_dir)
}

pub fn save_sync_config(app_data_dir: &Path, cfg: &BackupSyncConfig) -> Result<(), String> {
    let _guard = SYNC_CONFIG_LOCK.lock();
    let path = app_data_dir.join("backup_sync_config.json");
    let json = serde_json::to_string_pretty(cfg).map_err(|e| e.to_string())?;
    atomic_write_file(&path, json.as_bytes())
}

/// Atomically reloads, mutates, and persists `backup_sync_config.json` under lock.
pub fn update_sync_config<F>(app_data_dir: &Path, mutate: F) -> Result<BackupSyncConfig, String>
where
    F: FnOnce(&mut BackupSyncConfig),
{
    let _guard = SYNC_CONFIG_LOCK.lock();
    let mut cfg = load_sync_config_unlocked(app_data_dir);
    mutate(&mut cfg);
    let path = app_data_dir.join("backup_sync_config.json");
    let json = serde_json::to_string_pretty(&cfg).map_err(|e| e.to_string())?;
    atomic_write_file(&path, json.as_bytes())?;
    Ok(cfg)
}

/// Turns automatic folder backup off before all data is cleared. The folder keeps only the latest
/// snapshots, so nearly empty ones would otherwise push out those that still hold the old data.
pub fn pause_local_sync_for_clear(app_data_dir: &Path) -> Result<(), String> {
    update_sync_config(app_data_dir, |cfg| {
        if cfg.local_sync_enabled {
            cfg.local_sync_enabled = false;
            cfg.local_paused_after_clear = true;
        }
    })
    .map(|_| ())
}

pub fn gdrive_client_credentials() -> Option<(String, String)> {
    let client_id = option_env!("FOCUS_GDRIVE_CLIENT_ID")
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .or_else(|| {
            std::env::var("FOCUS_GDRIVE_CLIENT_ID")
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        });
    let client_secret = option_env!("FOCUS_GDRIVE_CLIENT_SECRET")
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .or_else(|| {
            std::env::var("FOCUS_GDRIVE_CLIENT_SECRET")
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        });
    match (client_id, client_secret) {
        (Some(id), Some(secret)) => Some((id, secret)),
        _ => None,
    }
}

pub(super) fn detect_suggested_sync_folders() -> Vec<SuggestedSyncFolder> {
    let mut suggestions = Vec::new();
    let mut seen_paths = std::collections::HashSet::new();

    let mut push_if_exists = |label: &str, base: PathBuf| {
        if base.is_dir() {
            let target = base.join("Focus Backups");
            let key = target.to_string_lossy().to_string();
            if seen_paths.insert(key.clone()) {
                suggestions.push(SuggestedSyncFolder {
                    label: label.to_string(),
                    path: key,
                });
            }
        }
    };

    for env_key in ["OneDrive", "OneDriveConsumer", "OneDriveCommercial"] {
        if let Ok(val) = std::env::var(env_key) {
            if !val.trim().is_empty() {
                push_if_exists("OneDrive", PathBuf::from(val));
            }
        }
    }

    if let Some(home) = dirs::home_dir() {
        push_if_exists("OneDrive", home.join("OneDrive"));
        push_if_exists("iCloud Drive", home.join("iCloudDrive"));
        push_if_exists(
            "iCloud Drive",
            home.join("Library/Mobile Documents/com~apple~CloudDocs"),
        );
        push_if_exists("Google Drive", home.join("Google Drive"));
        push_if_exists("Google Drive", home.join("My Drive"));
        push_if_exists("Dropbox", home.join("Dropbox"));
    }

    suggestions
}
