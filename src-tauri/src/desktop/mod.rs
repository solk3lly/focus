//! Desktop-native integrations split into cohesive submodules:
//! window management, system tray & global shortcuts, keep-awake, preferences,
//! custom `.focustheme` themes, crash diagnostics, and scheduled OS reminders.

mod diagnostics;
mod keep_awake;
mod prefs;
mod reminders;
pub(crate) mod themes;
mod tray;
mod windows;

use tauri::{AppHandle, Runtime};
use tauri_plugin_notification::NotificationExt;

pub use diagnostics::{
    collect_diagnostics, install_panic_hook, open_folder_in_os, set_logs_dir, DiagnosticsInfo,
};
pub use keep_awake::set_display_awake;
pub use prefs::{
    is_minimize_to_tray_on_close, load_stored_prefs, match_system_theme_on_first_launch,
    record_run_version, save_stored_prefs, should_notify_pomodoro, should_start_hidden,
    DesktopPrefs, StoredDesktopPrefs, UpdateDesktopPrefsInput,
};
pub use reminders::{
    evaluate_due_reminders, normalize_class_reminder_minutes, normalize_hhmm_or_default,
    spawn_reminder_worker, PendingReminder,
};
pub use themes::{
    collect_themes_for_backup, delete_all_custom_themes, delete_custom_theme, install_custom_theme,
    list_installed_themes, parse_and_validate_focustheme, restore_themes_from_backup,
    starter_theme_template_json, themes_dir, BackupCustomTheme, CustomThemeSchema, InstalledTheme,
    MAX_FOCUSTHEME_BYTES,
};
pub use tray::{apply_global_shortcut, setup_tray, update_tray_tooltip, TRAY_ID};
pub use windows::{
    apply_main_zoom, capture_main_window_state, clamp_zoom_factor, is_float_window_open,
    persist_main_window_state, remember_float_position, replace_float_with_main,
    restore_main_window_state, reveal_main_window, set_float_expanded, should_notify_completion,
    show_main_window, sync_window_backgrounds, toggle_float_window, MainWindowState,
};

static BACKGROUND_SHUTDOWN: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);

pub fn signal_background_shutdown() {
    BACKGROUND_SHUTDOWN.store(true, std::sync::atomic::Ordering::SeqCst);
}

pub fn is_background_shutdown() -> bool {
    BACKGROUND_SHUTDOWN.load(std::sync::atomic::Ordering::SeqCst)
}

/// Sends a native OS notification for timer phase transitions, completed sessions,
/// or scheduled reminders.
pub fn send_native_notification<R: Runtime>(app: &AppHandle<R>, title: &str, body: &str) {
    tauri_plugin_log::log::info!("Dispatching native notification");
    if let Err(err) = app.notification().builder().title(title).body(body).show() {
        tauri_plugin_log::log::warn!("Failed to display native notification: {err}");
    }
}
