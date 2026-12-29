//! Stored desktop preferences (`desktop_prefs.json`), launch-version tracking, and notification flags.

use tauri::{AppHandle, Manager, Runtime};

static DESKTOP_PREFS_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredDesktopPrefs {
    #[serde(default)]
    pub start_minimized_to_tray: bool,
    #[serde(default)]
    pub minimize_to_tray_on_close: bool,
    #[serde(default = "default_widget_shortcut")]
    pub widget_shortcut: String,
    #[serde(default = "default_zoom_factor")]
    pub zoom_factor: f64,
    #[serde(default = "default_active_theme")]
    pub active_theme: String,
    #[serde(default = "default_sync_themes")]
    pub sync_themes: bool,
    #[serde(default = "default_dark_theme_id")]
    pub default_dark_theme: String,
    #[serde(default = "default_light_theme_id")]
    pub default_light_theme: String,
    #[serde(default = "default_dark_theme_id")]
    pub active_dark_theme_id: String,
    #[serde(default = "default_light_theme_id")]
    pub active_light_theme_id: String,
    #[serde(default = "default_class_reminder_minutes")]
    pub class_reminder_minutes: i64,
    #[serde(default = "default_true")]
    pub task_reminders_enabled: bool,
    #[serde(default)]
    pub streak_nudge_enabled: bool,
    #[serde(default = "default_streak_nudge_time")]
    pub streak_nudge_time: String,
    #[serde(default = "default_true")]
    pub completion_chime_enabled: bool,
    #[serde(default = "default_true")]
    pub pomodoro_notifications_enabled: bool,
    #[serde(default = "default_true")]
    pub keep_awake_fullscreen: bool,
}

fn default_sync_themes() -> bool {
    true
}

fn default_true() -> bool {
    true
}

fn default_class_reminder_minutes() -> i64 {
    10
}

fn default_streak_nudge_time() -> String {
    "20:00".to_string()
}

fn default_dark_theme_id() -> String {
    "dark".to_string()
}

fn default_light_theme_id() -> String {
    "light".to_string()
}

fn default_widget_shortcut() -> String {
    #[cfg(target_os = "macos")]
    return "Super+Shift+Space".to_string();
    #[cfg(not(target_os = "macos"))]
    return "Ctrl+Shift+Space".to_string();
}

fn default_zoom_factor() -> f64 {
    1.0
}

fn default_active_theme() -> String {
    "dark".to_string()
}

impl Default for StoredDesktopPrefs {
    fn default() -> Self {
        Self {
            start_minimized_to_tray: false,
            minimize_to_tray_on_close: false,
            widget_shortcut: default_widget_shortcut(),
            zoom_factor: default_zoom_factor(),
            active_theme: default_active_theme(),
            sync_themes: true,
            default_dark_theme: default_dark_theme_id(),
            default_light_theme: default_light_theme_id(),
            active_dark_theme_id: default_dark_theme_id(),
            active_light_theme_id: default_light_theme_id(),
            class_reminder_minutes: default_class_reminder_minutes(),
            task_reminders_enabled: true,
            streak_nudge_enabled: false,
            streak_nudge_time: default_streak_nudge_time(),
            completion_chime_enabled: true,
            pomodoro_notifications_enabled: true,
            keep_awake_fullscreen: true,
        }
    }
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopPrefs {
    pub launch_at_startup: bool,
    pub start_minimized_to_tray: bool,
    pub minimize_to_tray_on_close: bool,
    pub widget_shortcut: String,
    pub zoom_factor: f64,
    pub active_theme: String,
    pub sync_themes: bool,
    pub default_dark_theme: String,
    pub default_light_theme: String,
    pub active_dark_theme_id: String,
    pub active_light_theme_id: String,
    pub class_reminder_minutes: i64,
    pub task_reminders_enabled: bool,
    pub streak_nudge_enabled: bool,
    pub streak_nudge_time: String,
    pub completion_chime_enabled: bool,
    pub pomodoro_notifications_enabled: bool,
    pub keep_awake_fullscreen: bool,
}

#[derive(Debug, Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateDesktopPrefsInput {
    pub launch_at_startup: Option<bool>,
    pub start_minimized_to_tray: Option<bool>,
    pub minimize_to_tray_on_close: Option<bool>,
    pub widget_shortcut: Option<String>,
    pub zoom_factor: Option<f64>,
    pub active_theme: Option<String>,
    pub sync_themes: Option<bool>,
    pub default_dark_theme: Option<String>,
    pub default_light_theme: Option<String>,
    pub active_dark_theme_id: Option<String>,
    pub active_light_theme_id: Option<String>,
    pub class_reminder_minutes: Option<i64>,
    pub task_reminders_enabled: Option<bool>,
    pub streak_nudge_enabled: Option<bool>,
    pub streak_nudge_time: Option<String>,
    pub completion_chime_enabled: Option<bool>,
    pub pomodoro_notifications_enabled: Option<bool>,
    pub keep_awake_fullscreen: Option<bool>,
}

/// Returns true when Pomodoro `Focus <-> Break` transition notifications are enabled.
pub fn should_notify_pomodoro<R: Runtime>(app: &AppHandle<R>) -> bool {
    let Ok(app_data_dir) = app.path().app_data_dir() else {
        return true;
    };
    load_stored_prefs(&app_data_dir).pomodoro_notifications_enabled
}

/// Returns true when clicking `×` on the main window should minimize to tray.
pub fn is_minimize_to_tray_on_close<R: Runtime>(app: &AppHandle<R>) -> bool {
    let Ok(app_data_dir) = app.path().app_data_dir() else {
        return false;
    };
    load_stored_prefs(&app_data_dir).minimize_to_tray_on_close
}

/// Decides whether the main window stays in the tray at launch. The first launch of a new
/// version always shows it, so the app does not seem to vanish after an in-app update.
pub fn should_start_hidden(
    args: &[String],
    start_minimized_to_tray: bool,
    is_new_version: bool,
) -> bool {
    let has_tray_flag = args.iter().any(|a| a == "--minimized" || a == "--tray");
    has_tray_flag || (start_minimized_to_tray && !is_new_version)
}

/// Remembers the version that is running. Returns true if the last launch used another one.
pub fn record_run_version(app_data_dir: &std::path::Path, version: &str) -> bool {
    let path = app_data_dir.join("last-run-version");
    if std::fs::read_to_string(&path).is_ok_and(|last| last.trim() == version) {
        return false;
    }
    if let Err(err) = std::fs::write(&path, version) {
        // Without the record every launch would look new, and the setting would never work.
        tauri_plugin_log::log::warn!("Could not save the last run version: {err}");
        return false;
    }
    true
}

pub fn load_stored_prefs(app_data_dir: &std::path::Path) -> StoredDesktopPrefs {
    let _guard = DESKTOP_PREFS_LOCK.lock();
    let path = app_data_dir.join("desktop_prefs.json");
    let Ok(raw) = std::fs::read_to_string(&path) else {
        return StoredDesktopPrefs::default();
    };
    match serde_json::from_str::<StoredDesktopPrefs>(&raw) {
        Ok(prefs) => prefs,
        Err(err) => {
            tauri_plugin_log::log::warn!("Corrupt desktop_prefs.json: {err}");
            crate::backup_sync::preserve_corrupt_config(&path);
            StoredDesktopPrefs::default()
        }
    }
}

pub fn save_stored_prefs(
    app_data_dir: &std::path::Path,
    prefs: &StoredDesktopPrefs,
) -> Result<(), String> {
    let _guard = DESKTOP_PREFS_LOCK.lock();
    let path = app_data_dir.join("desktop_prefs.json");
    let json = serde_json::to_string_pretty(prefs).map_err(|e| e.to_string())?;
    crate::backup_sync::atomic_write_file(&path, json.as_bytes())
}

/// Starts a new installation in light mode when the computer uses it. Dark is the default, so only
/// light has to be saved. Anyone with a database or saved settings keeps the theme they have.
pub fn match_system_theme_on_first_launch(app_data_dir: &std::path::Path, system_is_light: bool) {
    let is_first_launch = !app_data_dir.join("focus.db").exists()
        && !app_data_dir.join("desktop_prefs.json").exists();
    if !is_first_launch || !system_is_light {
        return;
    }
    let prefs = StoredDesktopPrefs {
        active_theme: default_light_theme_id(),
        ..Default::default()
    };
    if let Err(err) = save_stored_prefs(app_data_dir, &prefs) {
        tauri_plugin_log::log::warn!("Could not save the first theme: {err}");
    }
}
