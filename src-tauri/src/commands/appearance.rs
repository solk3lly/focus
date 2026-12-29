//! Tauri commands for DB-backed appearance settings and custom themes.

use tauri::{AppHandle, Emitter, Runtime, State};

use crate::db::appearance_repo::{
    self, AppearanceSettings, CustomThemeRecord, SaveCustomThemeInput, UpdateAppearanceInput,
};
use crate::state::AppState;

use super::CommandError;

#[tauri::command]
pub fn get_appearance_settings(
    state: State<'_, AppState>,
) -> Result<AppearanceSettings, CommandError> {
    let db = state.lock_db()?;
    Ok(appearance_repo::get_appearance_settings(db.conn())?)
}

#[tauri::command]
pub fn update_appearance_settings<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    input: UpdateAppearanceInput,
) -> Result<AppearanceSettings, CommandError> {
    let (updated, rgb) = {
        let db = state.lock_db()?;
        let updated = appearance_repo::update_appearance_settings(db.conn(), input)?;
        let rgb = appearance_repo::resolve_active_canvas_rgb(db.conn());
        (updated, rgb)
    };
    crate::desktop::sync_window_backgrounds(&app, rgb);
    let _ = app.emit("appearance:changed", &updated);
    Ok(updated)
}

#[tauri::command]
pub fn list_custom_themes(
    state: State<'_, AppState>,
) -> Result<Vec<CustomThemeRecord>, CommandError> {
    let db = state.lock_db()?;
    Ok(appearance_repo::list_custom_themes(db.conn())?)
}

#[tauri::command]
pub fn create_custom_theme<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    input: SaveCustomThemeInput,
) -> Result<CustomThemeRecord, CommandError> {
    let created = {
        let db = state.lock_db()?;
        appearance_repo::create_custom_theme(db.conn(), input)?
    };
    let _ = app.emit("themes:changed", ());
    Ok(created)
}

#[tauri::command]
pub fn update_custom_theme<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    theme_id: String,
    input: SaveCustomThemeInput,
) -> Result<CustomThemeRecord, CommandError> {
    let (updated, appearance, rgb) = {
        let db = state.lock_db()?;
        let (updated, appearance) =
            appearance_repo::update_custom_theme(db.conn(), &theme_id, input)?;
        let rgb = appearance_repo::resolve_active_canvas_rgb(db.conn());
        (updated, appearance, rgb)
    };
    crate::desktop::sync_window_backgrounds(&app, rgb);
    let _ = app.emit("themes:changed", ());
    let _ = app.emit("appearance:changed", &appearance);
    Ok(updated)
}

#[tauri::command]
pub fn delete_custom_theme<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    theme_id: String,
) -> Result<AppearanceSettings, CommandError> {
    let (appearance, rgb) = {
        let db = state.lock_db()?;
        let appearance = appearance_repo::delete_custom_theme(db.conn(), &theme_id)?;
        let rgb = appearance_repo::resolve_active_canvas_rgb(db.conn());
        (appearance, rgb)
    };
    crate::desktop::sync_window_backgrounds(&app, rgb);
    let _ = app.emit("themes:changed", ());
    let _ = app.emit("appearance:changed", &appearance);
    Ok(appearance)
}

#[tauri::command]
pub fn import_custom_theme_file<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    file_name: String,
    raw_json: String,
) -> Result<CustomThemeRecord, CommandError> {
    let (imported, updated_appearance, rgb) = {
        let db = state.lock_db()?;
        let (imported, updated_appearance) =
            appearance_repo::import_custom_theme_file(db.conn(), &file_name, &raw_json)?;
        let rgb = appearance_repo::resolve_active_canvas_rgb(db.conn());
        (imported, updated_appearance, rgb)
    };
    crate::desktop::sync_window_backgrounds(&app, rgb);
    let _ = app.emit("themes:changed", ());
    if let Some(appearance) = updated_appearance {
        let _ = app.emit("appearance:changed", &appearance);
    }
    Ok(imported)
}

#[tauri::command]
pub fn export_custom_theme_file(
    state: State<'_, AppState>,
    theme_id: String,
) -> Result<String, CommandError> {
    let db = state.lock_db()?;
    Ok(appearance_repo::export_custom_theme_file(
        db.conn(),
        &theme_id,
    )?)
}
