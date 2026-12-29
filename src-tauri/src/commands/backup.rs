//! Tauri commands for JSON backup export/import, Markdown roadmap export,
//! and Phase D dual automatic snapshot backups (Local Sync Folder + Google Drive appData).

use std::path::Path;

use chrono::Utc;
use tauri::{AppHandle, Emitter, Manager, Runtime, State};

use crate::backup_sync::{self, BackupSyncStatus, GdriveSnapshotInfo, SyncExecutionResult};
use crate::db::appearance_repo::{self, BackupAppearanceSettings};
use crate::db::backup_repo::{self, BackupImportSummary, ImportMode, RestoreDiffPreview};
use crate::db::settings_repo;
use crate::desktop;
use crate::state::AppState;

use super::timer::unlink_deleted;
use super::{notify_data_changed, CommandError};

fn err_internal(msg: impl ToString) -> CommandError {
    CommandError {
        code: "internal",
        message: msg.to_string(),
    }
}

fn maybe_restore_themes_and_emit<R: Runtime>(
    app: &AppHandle<R>,
    state: &AppState,
    raw_json: &str,
    apply_appearance: bool,
) {
    let Ok(app_data_dir) = app.path().app_data_dir() else {
        return;
    };
    if !desktop::load_stored_prefs(&app_data_dir).sync_themes {
        return;
    }
    let (themes, active_theme, appearance) =
        backup_repo::extract_backup_themes_and_appearance(raw_json);
    if themes.is_none() && active_theme.is_none() && appearance.is_none() {
        return;
    }
    let restored = match state.lock_db() {
        Ok(db) => match appearance_repo::restore_db_themes_and_appearance_from_backup(
            db.conn(),
            themes.as_deref(),
            active_theme.as_deref(),
            appearance.as_ref(),
            apply_appearance,
        ) {
            Ok(updated) => {
                let rgb = appearance_repo::resolve_active_canvas_rgb(db.conn());
                drop(db);
                desktop::sync_window_backgrounds(app, rgb);
                Some(updated)
            }
            Err(err) => {
                tauri_plugin_log::log::warn!(
                    "Failed restoring themes/appearance from backup: {err}"
                );
                None
            }
        },
        Err(err) => {
            tauri_plugin_log::log::warn!(
                "Failed locking DB to restore themes/appearance from backup: {err}"
            );
            None
        }
    };
    if let Some(updated_appearance) = restored {
        if themes.is_some() {
            let _ = app.emit("themes:changed", ());
        }
        if let Some(ref settings) = updated_appearance {
            let _ = app.emit("appearance:changed", settings);
        }
    }
}

type BackupAppearanceBundle = (
    Option<Vec<desktop::BackupCustomTheme>>,
    Option<String>,
    Option<BackupAppearanceSettings>,
);

fn themes_and_appearance_for_backup<R: Runtime>(
    app: &AppHandle<R>,
    conn: &rusqlite::Connection,
) -> BackupAppearanceBundle {
    let Ok(app_data_dir) = app.path().app_data_dir() else {
        return (None, None, None);
    };
    if !desktop::load_stored_prefs(&app_data_dir).sync_themes {
        return (None, None, None);
    }
    match appearance_repo::collect_db_themes_and_appearance_for_backup(conn) {
        Ok((themes, active, appearance)) => (Some(themes), Some(active), Some(appearance)),
        Err(err) => {
            tauri_plugin_log::log::warn!("Failed collecting themes/appearance for backup: {err}");
            (None, None, None)
        }
    }
}

/// Imports a backup, saving the current data first when it is about to be replaced.
fn import_backup<R: Runtime>(
    app: &AppHandle<R>,
    state: &AppState,
    raw_json: &str,
    mode: ImportMode,
) -> Result<BackupImportSummary, CommandError> {
    let app_data_dir = app.path().app_data_dir().map_err(err_internal)?;
    let summary = {
        let mut db = state.lock_db()?;
        let (themes, active, appearance) = themes_and_appearance_for_backup(app, db.conn());
        backup_sync::import_with_safety_backup_with_appearance(
            &app_data_dir,
            db.conn_mut(),
            raw_json,
            mode,
            Utc::now(),
            themes,
            active,
            appearance,
        )?
    };
    unlink_deleted(app, state);
    Ok(summary)
}

#[tauri::command]
pub fn export_backup_json<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
) -> Result<String, CommandError> {
    let db = state.lock_db()?;
    let (themes, active, appearance) = themes_and_appearance_for_backup(&app, db.conn());
    Ok(backup_repo::export_backup_json_with_appearance(
        db.conn(),
        Utc::now(),
        themes,
        active,
        appearance,
    )?)
}

#[tauri::command]
pub fn import_backup_json<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    raw_json: String,
    mode: ImportMode,
) -> Result<BackupImportSummary, CommandError> {
    let summary = import_backup(&app, &state, &raw_json, mode)?;
    maybe_restore_themes_and_emit(&app, &state, &raw_json, mode == ImportMode::Replace);
    let _ = app.emit("backup-sync:changed", ());
    notify_data_changed(&app);
    Ok(summary)
}

#[tauri::command]
pub fn export_roadmap_markdown(
    state: State<'_, AppState>,
    roadmap_id: String,
    with_progress: bool,
) -> Result<String, CommandError> {
    let db = state.lock_db()?;
    Ok(backup_repo::export_roadmap_markdown(
        db.conn(),
        &roadmap_id,
        with_progress,
    )?)
}

async fn save_text_file(
    dialog_title: &str,
    default_name: &str,
    fallback_stem: &str,
    filter_label: &str,
    exts: &[&str],
    content: &str,
) -> Result<Option<String>, CommandError> {
    let primary_ext = exts.first().copied().unwrap_or("txt");
    let clean_name = default_name
        .trim()
        .replace(['/', '\\', ':', '*', '?', '"', '<', '>', '|'], "-");
    let suffix = format!(".{primary_ext}");
    let file_name = if clean_name.is_empty() {
        format!("{fallback_stem}{suffix}")
    } else if clean_name.ends_with(&suffix) {
        clean_name
    } else {
        format!("{clean_name}{suffix}")
    };

    let picked = rfd::AsyncFileDialog::new()
        .set_title(dialog_title)
        .set_file_name(&file_name)
        .add_filter(filter_label, exts)
        .save_file()
        .await;

    let Some(handle) = picked else {
        return Ok(None);
    };
    let path = handle.path().to_path_buf();
    std::fs::write(&path, content.as_bytes()).map_err(err_internal)?;
    Ok(Some(path.to_string_lossy().to_string()))
}

#[tauri::command]
pub async fn save_markdown_file(
    default_name: String,
    content: String,
) -> Result<Option<String>, CommandError> {
    save_text_file(
        "Save Markdown File",
        &default_name,
        "export",
        "Markdown",
        &["md"],
        &content,
    )
    .await
}

#[tauri::command]
pub async fn save_json_file(
    default_name: String,
    content: String,
    extension: Option<String>,
    title: Option<String>,
) -> Result<Option<String>, CommandError> {
    let ext = match extension
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(raw) if raw.eq_ignore_ascii_case("focustheme") => "focustheme",
        _ => "json",
    };
    let filter_label = if ext == "focustheme" {
        "Focus Theme"
    } else {
        "JSON Backup"
    };
    let dialog_title = title
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Save JSON File");
    save_text_file(
        dialog_title,
        &default_name,
        "focus-export",
        filter_label,
        &[ext],
        &content,
    )
    .await
}

#[tauri::command]
pub async fn save_ics_file(
    default_name: String,
    content: String,
) -> Result<Option<String>, CommandError> {
    save_text_file(
        "Export Timetable (.ics)",
        &default_name,
        "focus-timetable",
        "iCalendar",
        &["ics"],
        &content,
    )
    .await
}

#[tauri::command]
pub async fn save_logs_file(
    default_name: String,
    content: String,
    format: String,
) -> Result<Option<String>, CommandError> {
    let ext = if format.eq_ignore_ascii_case("csv") {
        "csv"
    } else {
        "md"
    };
    let filter_label = if ext == "csv" { "CSV" } else { "Markdown" };
    save_text_file(
        "Export Study Logs",
        &default_name,
        "focus-logs",
        filter_label,
        &[ext],
        &content,
    )
    .await
}

#[tauri::command]
pub fn get_backup_sync_status<R: Runtime>(
    app: AppHandle<R>,
) -> Result<BackupSyncStatus, CommandError> {
    let app_data_dir = app.path().app_data_dir().map_err(err_internal)?;
    Ok(backup_sync::build_sync_status(&app_data_dir))
}

#[tauri::command]
pub async fn pick_local_sync_folder() -> Result<Option<String>, CommandError> {
    let picked = rfd::AsyncFileDialog::new()
        .set_title("Choose Focus Snapshot Folder")
        .pick_folder()
        .await;
    Ok(picked.map(|h| h.path().to_string_lossy().to_string()))
}

#[tauri::command]
pub fn configure_local_sync<R: Runtime>(
    app: AppHandle<R>,
    enabled: bool,
    dir: Option<String>,
) -> Result<BackupSyncStatus, CommandError> {
    let app_data_dir = app.path().app_data_dir().map_err(err_internal)?;
    let mut cfg = backup_sync::load_sync_config(&app_data_dir);
    cfg.local_sync_enabled = enabled;
    cfg.local_paused_after_clear = false;
    if let Some(d) = dir {
        let trimmed = d.trim();
        cfg.set_local_sync_dir((!trimmed.is_empty()).then(|| trimmed.to_string()));
    }
    if cfg.local_sync_enabled && cfg.local_sync_dir.is_none() {
        return Err(err_internal(
            "Select a local sync folder before enabling automatic local snapshots.",
        ));
    }
    if cfg.local_sync_enabled {
        if let Some(ref d) = cfg.local_sync_dir {
            let p = Path::new(d);
            if !p.is_absolute() {
                return Err(err_internal("Local sync folder must be an absolute path."));
            }
            if let Ok(meta) = std::fs::symlink_metadata(p) {
                if meta.file_type().is_symlink() || !meta.file_type().is_dir() {
                    return Err(err_internal(
                        "Local sync folder cannot be a symlink or regular file.",
                    ));
                }
            }
            std::fs::create_dir_all(p).map_err(err_internal)?;
        }
    }
    backup_sync::save_sync_config(&app_data_dir, &cfg).map_err(err_internal)?;
    let _ = app.emit("backup-sync:changed", ());
    Ok(backup_sync::build_sync_status(&app_data_dir))
}

#[tauri::command]
pub fn open_local_sync_folder<R: Runtime>(app: AppHandle<R>) -> Result<(), CommandError> {
    let app_data_dir = app.path().app_data_dir().map_err(err_internal)?;
    let cfg = backup_sync::load_sync_config(&app_data_dir);
    let dir = cfg
        .local_sync_dir
        .ok_or_else(|| err_internal("No local sync folder configured."))?;
    desktop::open_folder_in_os(Path::new(&dir)).map_err(err_internal)
}

#[tauri::command]
pub async fn sync_backups_now<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    target: Option<String>,
) -> Result<SyncExecutionResult, CommandError> {
    let app_data_dir = app.path().app_data_dir().map_err(err_internal)?;
    let cfg = backup_sync::load_sync_config(&app_data_dir);
    let snapshot = {
        let db = state.lock_db()?;
        let (themes, active, appearance) = themes_and_appearance_for_backup(&app, db.conn());
        backup_sync::build_snapshot_with_appearance(
            db.conn(),
            Utc::now(),
            themes,
            active,
            appearance,
        )?
    };

    let want_local = matches!(target.as_deref(), None | Some("all") | Some("local"));
    let want_gdrive = matches!(target.as_deref(), None | Some("all") | Some("gdrive"));

    let mut local_written = false;
    if want_local && (target.as_deref() == Some("local") || cfg.local_sync_enabled) {
        if let Some(ref dir) = cfg.local_sync_dir {
            backup_sync::save_local_snapshot(&app_data_dir, Path::new(dir), &snapshot)
                .map_err(err_internal)?;
            local_written = true;
        } else if target.as_deref() == Some("local") {
            return Err(err_internal("No local sync folder configured."));
        }
    }

    let mut gdrive_uploaded = false;
    if want_gdrive && cfg.gdrive_connected {
        backup_sync::save_gdrive_snapshot(&app_data_dir, &snapshot)
            .await
            .map_err(err_internal)?;
        gdrive_uploaded = true;
    } else if target.as_deref() == Some("gdrive") && !cfg.gdrive_connected {
        return Err(err_internal("Google Drive is not connected."));
    }

    let _ = app.emit("backup-sync:changed", ());
    Ok(SyncExecutionResult {
        local_written,
        gdrive_uploaded,
        status: backup_sync::build_sync_status(&app_data_dir),
    })
}

#[tauri::command]
pub fn restore_latest_local_backup<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    mode: ImportMode,
) -> Result<BackupImportSummary, CommandError> {
    let app_data_dir = app.path().app_data_dir().map_err(err_internal)?;
    let cfg = backup_sync::load_sync_config(&app_data_dir);
    let dir = cfg
        .local_sync_dir
        .ok_or_else(|| err_internal("No local sync folder configured."))?;
    let raw_json =
        backup_sync::read_latest_local_snapshot_json(Path::new(&dir)).map_err(err_internal)?;
    let summary = import_backup(&app, &state, &raw_json, mode)?;
    maybe_restore_themes_and_emit(&app, &state, &raw_json, mode == ImportMode::Replace);
    let _ = app.emit("backup-sync:changed", ());
    notify_data_changed(&app);
    Ok(summary)
}

#[tauri::command]
pub async fn connect_google_drive<R: Runtime>(
    app: AppHandle<R>,
) -> Result<BackupSyncStatus, CommandError> {
    let app_data_dir = app.path().app_data_dir().map_err(err_internal)?;
    let status = backup_sync::connect_google_drive(&app_data_dir)
        .await
        .map_err(err_internal)?;
    let _ = app.emit("backup-sync:changed", ());
    Ok(status)
}

#[tauri::command]
pub async fn disconnect_google_drive<R: Runtime>(
    app: AppHandle<R>,
) -> Result<BackupSyncStatus, CommandError> {
    let app_data_dir = app.path().app_data_dir().map_err(err_internal)?;
    if let Ok(token) = backup_sync::load_refresh_token() {
        backup_sync::revoke_refresh_token(&token).await;
    }
    backup_sync::clear_refresh_token();
    let _ = backup_sync::update_sync_config(&app_data_dir, |cfg| {
        cfg.gdrive_connected = false;
        cfg.gdrive_account_email = None;
    });
    let _ = app.emit("backup-sync:changed", ());
    Ok(backup_sync::build_sync_status(&app_data_dir))
}

#[tauri::command]
pub async fn list_gdrive_snapshots<R: Runtime>(
    app: AppHandle<R>,
) -> Result<Vec<GdriveSnapshotInfo>, CommandError> {
    let app_data_dir = app.path().app_data_dir().map_err(err_internal)?;
    match backup_sync::list_gdrive_snapshots(&app_data_dir).await {
        Ok(list) => Ok(list),
        Err(err) => {
            let _ = app.emit("backup-sync:changed", ());
            Err(err_internal(err))
        }
    }
}

#[tauri::command]
pub async fn preview_gdrive_snapshot_diff<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    file_id: Option<String>,
    snapshot_name: Option<String>,
) -> Result<RestoreDiffPreview, CommandError> {
    let app_data_dir = app.path().app_data_dir().map_err(err_internal)?;
    let (resolved_name, raw_json) =
        match backup_sync::download_gdrive_snapshot_json(&app_data_dir, file_id.as_deref()).await {
            Ok(v) => v,
            Err(err) => {
                let _ = app.emit("backup-sync:changed", ());
                return Err(err_internal(err));
            }
        };
    let db = state.lock_db()?;
    let local_themes_count = appearance_repo::list_custom_themes(db.conn())
        .map(|themes| themes.len())
        .unwrap_or(0);
    Ok(backup_repo::preview_restore_diff(
        db.conn(),
        &raw_json,
        snapshot_name.or(Some(resolved_name)),
        local_themes_count,
    )?)
}

#[tauri::command]
pub fn preview_local_backup_diff(
    state: State<'_, AppState>,
    raw_json: String,
    snapshot_name: Option<String>,
) -> Result<RestoreDiffPreview, CommandError> {
    let db = state.lock_db()?;
    let local_themes_count = appearance_repo::list_custom_themes(db.conn())
        .map(|themes| themes.len())
        .unwrap_or(0);
    Ok(backup_repo::preview_restore_diff(
        db.conn(),
        &raw_json,
        snapshot_name,
        local_themes_count,
    )?)
}

#[tauri::command]
pub async fn restore_gdrive_snapshot<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    file_id: Option<String>,
    mode: ImportMode,
) -> Result<BackupImportSummary, CommandError> {
    let app_data_dir = app.path().app_data_dir().map_err(err_internal)?;
    let (_name, raw_json) =
        match backup_sync::download_gdrive_snapshot_json(&app_data_dir, file_id.as_deref()).await {
            Ok(v) => v,
            Err(err) => {
                let _ = app.emit("backup-sync:changed", ());
                return Err(err_internal(err));
            }
        };
    let summary = import_backup(&app, &state, &raw_json, mode)?;
    maybe_restore_themes_and_emit(&app, &state, &raw_json, mode == ImportMode::Replace);
    let _ = app.emit("backup-sync:changed", ());
    notify_data_changed(&app);
    Ok(summary)
}

#[tauri::command]
pub async fn restore_latest_gdrive_backup<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    mode: ImportMode,
) -> Result<BackupImportSummary, CommandError> {
    restore_gdrive_snapshot(app, state, None, mode).await
}

#[tauri::command]
pub fn undo_last_replace<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
) -> Result<BackupImportSummary, CommandError> {
    let app_data_dir = app.path().app_data_dir().map_err(err_internal)?;
    let (raw_json, summary) = {
        let mut db = state.lock_db()?;
        let (themes, active, appearance) = themes_and_appearance_for_backup(&app, db.conn());
        backup_sync::undo_last_replace_with_appearance(
            &app_data_dir,
            db.conn_mut(),
            Utc::now(),
            themes,
            active,
            appearance,
        )?
    };
    unlink_deleted(&app, &state);
    maybe_restore_themes_and_emit(&app, &state, &raw_json, true);
    let _ = app.emit("backup-sync:changed", ());
    notify_data_changed(&app);
    Ok(summary)
}

#[tauri::command]
pub fn clear_all_local_data<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    delete_themes: bool,
) -> Result<(), CommandError> {
    // NOTE (Domain Isolation): `backup_repo::clear_all_local_data` intentionally preserves
    // `appearance_settings` and `custom_theme`. They are ONLY reset below when the user
    // explicitly passes `delete_themes = true` ("Also delete custom themes").
    let app_data_dir = app.path().app_data_dir().map_err(err_internal)?;
    let app_config_dir = app.path().app_config_dir().map_err(err_internal)?;
    let db_arc = state.db_arc();
    // 1. Write a pre-wipe safety backup before deleting SQLite data.
    {
        let db = state.lock_db()?;
        let (themes, active, appearance) = themes_and_appearance_for_backup(&app, db.conn());
        backup_sync::write_pre_restore_safety_backup_with_appearance(
            &app_data_dir,
            db.conn(),
            Utc::now(),
            themes,
            active,
            appearance,
        )
        .map_err(err_internal)?;
    }
    backup_sync::pause_local_sync_for_clear(&app_data_dir).map_err(err_internal)?;
    // 2. Clear in-memory timer state cleanly without logging a session.
    let _ = state.timer.discard_to_idle(&db_arc);
    // 3. Wipe user tables in SQLite.
    let settings = {
        let mut db = state.lock_db()?;
        backup_repo::clear_all_local_data(db.conn_mut(), Utc::now())?;
        settings_repo::get_settings(db.conn())?
    };
    state.timer.sync_from_settings(&settings)?;
    unlink_deleted(&app, &state);
    // 4. Clear Google Drive credentials and sync metadata.
    backup_sync::clear_gdrive_auth_state(&app_data_dir);
    let _ = app.emit("timer:state", &state.timer.get_state(&db_arc)?);
    notify_data_changed(&app);
    let _ = app.emit("backup-sync:changed", ());
    // 5. The data is gone by now, so a theme that cannot be deleted must not hide that.
    if delete_themes {
        let db_reset = state.lock_db().map_err(CommandError::from).and_then(|db| {
            appearance_repo::reset_custom_themes_and_appearance(db.conn())
                .map_err(CommandError::from)
        });
        let file_deleted = desktop::delete_all_custom_themes(&app_config_dir, &app_data_dir);
        let _ = app.emit("themes:changed", ());
        if let Ok(ref appearance) = db_reset {
            let _ = app.emit("appearance:changed", appearance);
        }
        match (db_reset, file_deleted) {
            (Ok(_), Ok(())) => {}
            (Err(err), _) => {
                return Err(err_internal(format!(
                    "Your data was cleared, but some themes could not be deleted: {}",
                    err.message
                )));
            }
            (Ok(_), Err(err)) => {
                return Err(err_internal(format!(
                    "Your data was cleared, but some themes could not be deleted: {err}"
                )));
            }
        }
    }
    Ok(())
}

fn sanitize_diagnostic_text(raw: &str) -> String {
    let mut sanitized = raw.to_string();
    for env_key in ["USERPROFILE", "HOME"] {
        if let Ok(home) = std::env::var(env_key) {
            let trimmed = home.trim();
            if trimmed.len() >= 3 {
                sanitized = sanitized.replace(trimmed, "<USER_HOME>");
            }
        }
    }
    // Strip URL query strings so private feed tokens never leak in exported logs.
    let mut out = String::with_capacity(sanitized.len());
    for token in sanitized.split_inclusive(char::is_whitespace) {
        if (token.contains("http://") || token.contains("https://")) && token.contains('?') {
            if let Some(q_idx) = token.find('?') {
                let trailing_ws: String = token
                    .chars()
                    .rev()
                    .take_while(|c| c.is_whitespace())
                    .collect::<String>()
                    .chars()
                    .rev()
                    .collect();
                out.push_str(&token[..q_idx]);
                out.push_str("?<REDACTED>");
                out.push_str(&trailing_ws);
                continue;
            }
        }
        out.push_str(token);
    }
    out
}

fn read_log_tail_lines(path: &std::path::Path, max_lines: usize) -> Option<String> {
    use std::io::{Read, Seek, SeekFrom};
    const MAX_LOG_TAIL_BYTES: u64 = 256 * 1024;

    let mut file = std::fs::File::open(path).ok()?;
    let len = file.metadata().ok()?.len();
    let start = len.saturating_sub(MAX_LOG_TAIL_BYTES);
    file.seek(SeekFrom::Start(start)).ok()?;
    let mut buf = Vec::new();
    file.read_to_end(&mut buf).ok()?;
    let text = String::from_utf8_lossy(&buf);
    let lines: Vec<&str> = text.lines().collect();
    // Skip partial first line when seeking mid-file.
    let slice = if start > 0 && lines.len() > 1 {
        &lines[1..]
    } else {
        &lines[..]
    };
    let tail_start = slice.len().saturating_sub(max_lines);
    let joined = slice[tail_start..].join("\n");
    Some(sanitize_diagnostic_text(&joined))
}

#[tauri::command]
pub async fn export_diagnostic_logs<R: Runtime>(
    app: AppHandle<R>,
) -> Result<Option<String>, CommandError> {
    let app_data_dir = app.path().app_data_dir().map_err(err_internal)?;
    let logs_dir = app_data_dir.join("logs");
    let mut sections = Vec::new();
    sections.push(format!(
        "Focus Diagnostic Logs\nVersion: {}\nOS: {} ({})\nExported (UTC): {}",
        env!("CARGO_PKG_VERSION"),
        std::env::consts::OS,
        std::env::consts::ARCH,
        Utc::now().to_rfc3339()
    ));
    let log_file = logs_dir.join("focus.log");
    if let Some(tail) = read_log_tail_lines(&log_file, 300) {
        sections.push(format!("=== focus.log (last 300 lines) ===\n{tail}"));
    }
    let diag = desktop::collect_diagnostics(&app_data_dir);
    if let Some(preview) = diag.latest_crash_preview {
        sections.push(format!(
            "=== Latest Crash Report ===\n{}",
            sanitize_diagnostic_text(&preview)
        ));
    }

    save_text_file(
        "Export Diagnostic Logs",
        "focus-diagnostic-logs.txt",
        "focus-diagnostic-logs",
        "Text Log",
        &["txt", "log"],
        &sections.join("\n\n"),
    )
    .await
}
