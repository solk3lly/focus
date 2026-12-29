//! Repository for isolated `appearance_settings` and `custom_theme` SQLite tables.
//!
//! Intentionally imports zero Tauri types so all persistence, validation, and
//! migration logic can be exercised directly against SQLite.

use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use chrono::DateTime;
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};

use crate::desktop::themes::{
    is_safe_focustheme_filename, is_valid_css_color, normalize_core_token, normalize_swatch_token,
    parse_and_validate_focustheme, safe_focustheme_filename_from_name, themes_dir,
    BackupCustomTheme, CustomThemeSchema, MAX_FOCUSTHEME_BYTES,
};

use super::models::deserialize_double_option;
use super::{new_id, now_utc_rfc3339, DbError};

pub const BUILTIN_THEME_IDS: &[&str] = &[
    "dark",
    "light",
    "matcha-cream",
    "matcha-slate",
    "lavender-mist",
    "lavender-dusk",
    "peach-milk",
    "rose-cocoa",
    "sky-paper",
    "starlight-blue",
    "butter-linen",
    "honey-espresso",
];

pub const ACCENT_PRESET_IDS: &[&str] = &[
    "preset:matcha",
    "preset:lavender",
    "preset:peach",
    "preset:sky",
    "preset:honey",
    "preset:rose",
    "preset:mint",
    "preset:periwinkle",
];

const UI_FONTS: &[&str] = &["inter", "plus-jakarta-sans", "nunito", "lora", "system"];
const TIMER_FONTS: &[&str] = &["jetbrains-mono", "ibm-plex-mono", "match-ui"];
const DENSITIES: &[&str] = &["compact", "comfortable", "spacious"];
const SURFACE_CONTRASTS: &[&str] = &["soft", "default", "crisp"];
const SIDEBAR_STYLES: &[&str] = &["tinted", "flat"];

const MIGRATION_MARKER_FILENAME: &str = ".appearance_v11_migrated";

const APPEARANCE_SELECT_COLS: &str = "
    active_theme_id, default_dark_theme_id, default_light_theme_id, accent_override,
    ui_font, timer_font, density, surface_contrast, sidebar_style, updated_at
";

const CUSTOM_THEME_SELECT_COLS: &str = "
    id, name, author, base, colors_json, swatches_json, created_at, updated_at
";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppearanceSettings {
    pub active_theme_id: String,
    pub default_dark_theme_id: String,
    pub default_light_theme_id: String,
    pub accent_override: Option<String>,
    pub ui_font: String,
    pub timer_font: String,
    pub density: String,
    pub surface_contrast: String,
    pub sidebar_style: String,
    pub updated_at: String,
}

fn default_dark_theme_id() -> String {
    "dark".to_string()
}

fn default_light_theme_id() -> String {
    "light".to_string()
}

fn default_ui_font() -> String {
    "inter".to_string()
}

fn default_timer_font() -> String {
    "jetbrains-mono".to_string()
}

fn default_density() -> String {
    "comfortable".to_string()
}

fn default_surface_contrast() -> String {
    "default".to_string()
}

fn default_sidebar_style() -> String {
    "tinted".to_string()
}

/// Optional additive appearance payload stored in `focus-1.0` backups.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupAppearanceSettings {
    #[serde(default)]
    pub accent_override: Option<String>,
    #[serde(default = "default_ui_font")]
    pub ui_font: String,
    #[serde(default = "default_timer_font")]
    pub timer_font: String,
    #[serde(default = "default_density")]
    pub density: String,
    #[serde(default = "default_surface_contrast")]
    pub surface_contrast: String,
    #[serde(default = "default_sidebar_style")]
    pub sidebar_style: String,
    #[serde(default = "default_dark_theme_id")]
    pub default_dark_theme_id: String,
    #[serde(default = "default_light_theme_id")]
    pub default_light_theme_id: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateAppearanceInput {
    pub active_theme_id: Option<String>,
    pub default_dark_theme_id: Option<String>,
    pub default_light_theme_id: Option<String>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub accent_override: Option<Option<String>>,
    pub ui_font: Option<String>,
    pub timer_font: Option<String>,
    pub density: Option<String>,
    pub surface_contrast: Option<String>,
    pub sidebar_style: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomThemeRecord {
    pub id: String,
    pub name: String,
    pub author: Option<String>,
    pub base: String,
    pub colors: BTreeMap<String, String>,
    pub swatches: BTreeMap<String, String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveCustomThemeInput {
    pub name: String,
    #[serde(default)]
    pub author: Option<String>,
    pub base: String,
    #[serde(default)]
    pub colors: BTreeMap<String, String>,
    #[serde(default)]
    pub swatches: BTreeMap<String, String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LegacyDesktopPrefs {
    #[serde(default)]
    active_theme: Option<String>,
    #[serde(default)]
    default_dark_theme: Option<String>,
    #[serde(default)]
    default_light_theme: Option<String>,
}

fn map_appearance_row(row: &Row<'_>) -> Result<AppearanceSettings, rusqlite::Error> {
    Ok(AppearanceSettings {
        active_theme_id: row.get(0)?,
        default_dark_theme_id: row.get(1)?,
        default_light_theme_id: row.get(2)?,
        accent_override: row.get(3)?,
        ui_font: row.get(4)?,
        timer_font: row.get(5)?,
        density: row.get(6)?,
        surface_contrast: row.get(7)?,
        sidebar_style: row.get(8)?,
        updated_at: row.get(9)?,
    })
}

fn map_custom_theme_row(row: &Row<'_>) -> Result<CustomThemeRecord, DbError> {
    let id: String = row.get(0)?;
    let colors_json: String = row.get(4)?;
    let swatches_json: String = row.get(5)?;
    let colors: BTreeMap<String, String> = serde_json::from_str(&colors_json)
        .map_err(|e| DbError::Validation(format!("corrupt colors_json for theme '{id}': {e}")))?;
    let swatches: BTreeMap<String, String> = serde_json::from_str(&swatches_json)
        .map_err(|e| DbError::Validation(format!("corrupt swatches_json for theme '{id}': {e}")))?;

    Ok(CustomThemeRecord {
        id,
        name: row.get(1)?,
        author: row.get(2)?,
        base: row.get(3)?,
        colors,
        swatches,
        created_at: row.get(6)?,
        updated_at: row.get(7)?,
    })
}

fn validate_enum(value: &str, allowed: &[&str], field: &str) -> Result<String, DbError> {
    let trimmed = value.trim();
    if allowed.contains(&trimmed) {
        Ok(trimmed.to_string())
    } else {
        Err(DbError::Validation(format!(
            "invalid {field} '{trimmed}' (expected one of: {})",
            allowed.join(", ")
        )))
    }
}

fn validate_theme_id(raw: &str) -> Result<String, DbError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 128 {
        return Err(DbError::Validation(
            "theme ID must be between 1 and 128 characters".to_string(),
        ));
    }
    if BUILTIN_THEME_IDS.contains(&trimmed) {
        return Ok(trimmed.to_string());
    }
    if let Some(filename) = trimmed.strip_prefix("custom:") {
        if is_safe_focustheme_filename(filename) {
            return Ok(trimmed.to_string());
        }
    }
    Err(DbError::Validation(format!("invalid theme ID '{trimmed}'")))
}

fn validate_custom_theme_id(raw: &str) -> Result<String, DbError> {
    let trimmed = raw.trim();
    if trimmed.len() > 128 {
        return Err(DbError::Validation(
            "custom theme ID must be at most 128 characters".to_string(),
        ));
    }
    if let Some(filename) = trimmed.strip_prefix("custom:") {
        if is_safe_focustheme_filename(filename) {
            return Ok(trimmed.to_string());
        }
    }
    Err(DbError::Validation(format!(
        "invalid custom theme ID '{trimmed}' (expected custom:<safe-name>.focustheme)"
    )))
}

fn validate_accent_override(raw: &str) -> Result<String, DbError> {
    let trimmed = raw.trim();
    let lower = trimmed.to_ascii_lowercase();
    if ACCENT_PRESET_IDS.contains(&lower.as_str()) {
        return Ok(lower);
    }
    if let Some(hex) = trimmed.strip_prefix('#') {
        if hex.len() == 6 && hex.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Ok(trimmed.to_ascii_uppercase());
        }
    }
    Err(DbError::Validation(format!(
        "invalid accent override '{trimmed}' (expected #RRGGBB or a curated preset ID)"
    )))
}

fn validate_custom_theme_input(input: SaveCustomThemeInput) -> Result<CustomThemeSchema, DbError> {
    let name = input.name.trim().to_string();
    if name.is_empty() || name.chars().count() > 64 {
        return Err(DbError::Validation(
            "Theme name must be between 1 and 64 characters".to_string(),
        ));
    }
    let base = input.base.trim().to_ascii_lowercase();
    if base != "dark" && base != "light" {
        return Err(DbError::Validation(
            "Theme 'base' must be \"dark\" or \"light\"".to_string(),
        ));
    }
    let author = input
        .author
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(64).collect::<String>());

    let mut colors = BTreeMap::new();
    for (k, v) in &input.colors {
        let norm_key = normalize_core_token(k).ok_or_else(|| {
            DbError::Validation(format!(
                "Unsupported color token '{k}' (only the 11 core tokens are allowed)"
            ))
        })?;
        let trimmed = v.trim();
        if !is_valid_css_color(trimmed) {
            return Err(DbError::Validation(format!(
                "Invalid CSS color value for '{norm_key}': '{trimmed}'"
            )));
        }
        colors.insert(norm_key.to_string(), trimmed.to_string());
    }

    let mut swatches = BTreeMap::new();
    for (k, v) in &input.swatches {
        let norm_key = normalize_swatch_token(k).ok_or_else(|| {
            DbError::Validation(format!(
                "Unsupported swatch key '{k}' (expected --swatch-1..--swatch-8)"
            ))
        })?;
        let trimmed = v.trim();
        if !is_valid_css_color(trimmed) {
            return Err(DbError::Validation(format!(
                "Invalid CSS color value for '{norm_key}': '{trimmed}'"
            )));
        }
        swatches.insert(norm_key.to_string(), trimmed.to_string());
    }

    Ok(CustomThemeSchema {
        name,
        author,
        base,
        colors,
        swatches,
    })
}

fn serialize_theme_maps(
    colors: &BTreeMap<String, String>,
    swatches: &BTreeMap<String, String>,
) -> Result<(String, String), DbError> {
    let colors_json = serde_json::to_string(colors)
        .map_err(|e| DbError::Validation(format!("failed to serialize colors: {e}")))?;
    let swatches_json = serde_json::to_string(swatches)
        .map_err(|e| DbError::Validation(format!("failed to serialize swatches: {e}")))?;
    Ok((colors_json, swatches_json))
}

pub fn builtin_theme_base(id: &str) -> Option<&'static str> {
    match id {
        "dark" | "matcha-slate" | "lavender-dusk" | "rose-cocoa" | "starlight-blue"
        | "honey-espresso" => Some("dark"),
        "light" | "matcha-cream" | "lavender-mist" | "peach-milk" | "sky-paper"
        | "butter-linen" => Some("light"),
        _ => None,
    }
}

fn builtin_theme_canvas_rgb(id: &str) -> Option<(u8, u8, u8)> {
    match id {
        "dark" => Some((0x16, 0x16, 0x15)),
        "light" => Some((0xF4, 0xF2, 0xED)),
        "matcha-cream" => Some((0xF4, 0xF8, 0xF5)),
        "matcha-slate" => Some((0x16, 0x1B, 0x18)),
        "lavender-mist" => Some((0xF6, 0xF4, 0xFA)),
        "lavender-dusk" => Some((0x18, 0x16, 0x20)),
        "peach-milk" => Some((0xFB, 0xF5, 0xF2)),
        "rose-cocoa" => Some((0x1E, 0x18, 0x18)),
        "sky-paper" => Some((0xF2, 0xF6, 0xFA)),
        "starlight-blue" => Some((0x15, 0x1A, 0x21)),
        "butter-linen" => Some((0xFA, 0xF7, 0xEE)),
        "honey-espresso" => Some((0x1C, 0x19, 0x15)),
        _ => None,
    }
}

fn parse_hex_rgb(raw: &str) -> Option<(u8, u8, u8)> {
    let hex = raw.trim().strip_prefix('#')?;
    match hex.len() {
        3 | 4 => {
            let r = u8::from_str_radix(&hex[0..1], 16).ok()?;
            let g = u8::from_str_radix(&hex[1..2], 16).ok()?;
            let b = u8::from_str_radix(&hex[2..3], 16).ok()?;
            Some((r * 17, g * 17, b * 17))
        }
        6 | 8 => {
            let r = u8::from_str_radix(&hex[0..2], 16).ok()?;
            let g = u8::from_str_radix(&hex[2..4], 16).ok()?;
            let b = u8::from_str_radix(&hex[4..6], 16).ok()?;
            Some((r, g, b))
        }
        _ => None,
    }
}

/// Resolves the active theme's canvas background RGB for native window chrome / WebView boot.
pub fn resolve_active_canvas_rgb(conn: &Connection) -> (u8, u8, u8) {
    let Ok(settings) = get_appearance_settings(conn) else {
        return (0x16, 0x16, 0x15);
    };
    if let Some(rgb) = builtin_theme_canvas_rgb(&settings.active_theme_id) {
        return rgb;
    }
    if let Ok(custom) = get_custom_theme(conn, &settings.active_theme_id) {
        if let Some(raw_canvas) = custom.colors.get("--canvas-bg") {
            if let Some(rgb) = parse_hex_rgb(raw_canvas) {
                return rgb;
            }
        }
        return if custom.base == "light" {
            (0xF4, 0xF2, 0xED)
        } else {
            (0x16, 0x16, 0x15)
        };
    }
    (0x16, 0x16, 0x15)
}

fn theme_base(conn: &Connection, id: &str) -> Result<Option<String>, DbError> {
    if let Some(base) = builtin_theme_base(id) {
        return Ok(Some(base.to_string()));
    }
    if id.starts_with("custom:") {
        let base: Option<String> = conn
            .query_row(
                "SELECT base FROM custom_theme WHERE id = ?1",
                params![id],
                |r| r.get(0),
            )
            .optional()?;
        return Ok(base);
    }
    Ok(None)
}

fn is_usable_theme_id(conn: &Connection, id: &str) -> Result<bool, DbError> {
    Ok(theme_base(conn, id)?.is_some())
}

fn validate_usable_theme_id_for_base(
    conn: &Connection,
    raw: &str,
    expected_base: Option<&str>,
) -> Result<String, DbError> {
    let validated = validate_theme_id(raw)?;
    let Some(actual_base) = theme_base(conn, &validated)? else {
        return Err(DbError::Validation(format!(
            "theme '{validated}' does not exist"
        )));
    };
    if let Some(expected) = expected_base {
        if actual_base != expected {
            return Err(DbError::Validation(format!(
                "theme '{validated}' has base '{actual_base}', expected '{expected}'"
            )));
        }
    }
    Ok(validated)
}

fn reconcile_default_slots_on_base_change(
    conn: &Connection,
    id: &str,
    old_base: &str,
    new_base: &str,
    now: &str,
) -> Result<(AppearanceSettings, bool), DbError> {
    let mut appearance = get_appearance_settings(conn)?;
    let mut changed = false;
    if old_base != new_base {
        if old_base == "dark" && appearance.default_dark_theme_id == id {
            appearance.default_dark_theme_id = "dark".to_string();
            changed = true;
        }
        if old_base == "light" && appearance.default_light_theme_id == id {
            appearance.default_light_theme_id = "light".to_string();
            changed = true;
        }
        if changed {
            appearance.updated_at = now.to_string();
            conn.execute(
                "UPDATE appearance_settings
                 SET default_dark_theme_id = ?1,
                     default_light_theme_id = ?2,
                     updated_at = ?3
                 WHERE singleton_guard = 1",
                params![
                    appearance.default_dark_theme_id,
                    appearance.default_light_theme_id,
                    appearance.updated_at,
                ],
            )?;
        }
    }
    Ok((appearance, changed))
}

/// Inserts the singleton default `appearance_settings` row if absent.
pub fn ensure_default_appearance_settings(conn: &Connection) -> Result<(), DbError> {
    let exists: i64 =
        conn.query_row("SELECT COUNT(*) FROM appearance_settings", [], |r| r.get(0))?;
    if exists == 0 {
        conn.execute(
            "INSERT INTO appearance_settings (id, singleton_guard, updated_at) VALUES (?1, 1, ?2)",
            params![new_id(), now_utc_rfc3339()],
        )?;
    }
    Ok(())
}

/// Fetches the singleton `appearance_settings` row.
pub fn get_appearance_settings(conn: &Connection) -> Result<AppearanceSettings, DbError> {
    let sql = format!("SELECT {APPEARANCE_SELECT_COLS} FROM appearance_settings LIMIT 1");
    conn.query_row(&sql, [], map_appearance_row)
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => {
                DbError::NotFound("appearance_settings".to_string())
            }
            other => DbError::Sqlite(other),
        })
}

/// Validates and applies partial updates to the singleton `appearance_settings` row.
pub fn update_appearance_settings(
    conn: &Connection,
    input: UpdateAppearanceInput,
) -> Result<AppearanceSettings, DbError> {
    let mut current = get_appearance_settings(conn)?;

    if let Some(theme_id) = input.active_theme_id {
        current.active_theme_id = validate_usable_theme_id_for_base(conn, &theme_id, None)?;
    }
    if let Some(theme_id) = input.default_dark_theme_id {
        current.default_dark_theme_id =
            validate_usable_theme_id_for_base(conn, &theme_id, Some("dark"))?;
    }
    if let Some(theme_id) = input.default_light_theme_id {
        current.default_light_theme_id =
            validate_usable_theme_id_for_base(conn, &theme_id, Some("light"))?;
    }
    if let Some(accent_opt) = input.accent_override {
        current.accent_override = match accent_opt {
            None => None,
            Some(raw) => Some(validate_accent_override(&raw)?),
        };
    }
    if let Some(ui_font) = input.ui_font {
        current.ui_font = validate_enum(&ui_font, UI_FONTS, "ui_font")?;
    }
    if let Some(timer_font) = input.timer_font {
        current.timer_font = validate_enum(&timer_font, TIMER_FONTS, "timer_font")?;
    }
    if let Some(density) = input.density {
        current.density = validate_enum(&density, DENSITIES, "density")?;
    }
    if let Some(contrast) = input.surface_contrast {
        current.surface_contrast = validate_enum(&contrast, SURFACE_CONTRASTS, "surface_contrast")?;
    }
    if let Some(style) = input.sidebar_style {
        current.sidebar_style = validate_enum(&style, SIDEBAR_STYLES, "sidebar_style")?;
    }

    current.updated_at = now_utc_rfc3339();
    conn.execute(
        "UPDATE appearance_settings
         SET active_theme_id = ?1,
             default_dark_theme_id = ?2,
             default_light_theme_id = ?3,
             accent_override = ?4,
             ui_font = ?5,
             timer_font = ?6,
             density = ?7,
             surface_contrast = ?8,
             sidebar_style = ?9,
             updated_at = ?10
         WHERE singleton_guard = 1",
        params![
            current.active_theme_id,
            current.default_dark_theme_id,
            current.default_light_theme_id,
            current.accent_override,
            current.ui_font,
            current.timer_font,
            current.density,
            current.surface_contrast,
            current.sidebar_style,
            current.updated_at,
        ],
    )?;

    Ok(current)
}

/// Lists all saved custom themes sorted case-insensitively by name.
pub fn list_custom_themes(conn: &Connection) -> Result<Vec<CustomThemeRecord>, DbError> {
    let sql = format!(
        "SELECT {CUSTOM_THEME_SELECT_COLS} FROM custom_theme ORDER BY LOWER(name) ASC, id ASC"
    );
    let mut stmt = conn.prepare(&sql)?;
    let mut rows = stmt.query([])?;
    let mut themes = Vec::new();
    while let Some(row) = rows.next()? {
        themes.push(map_custom_theme_row(row)?);
    }
    Ok(themes)
}

/// Fetches a single custom theme by ID.
pub fn get_custom_theme(conn: &Connection, id: &str) -> Result<CustomThemeRecord, DbError> {
    let sql = format!("SELECT {CUSTOM_THEME_SELECT_COLS} FROM custom_theme WHERE id = ?1");
    let mut stmt = conn.prepare(&sql)?;
    let mut rows = stmt.query(params![id])?;
    match rows.next()? {
        Some(row) => map_custom_theme_row(row),
        None => Err(DbError::NotFound(format!("custom_theme '{id}'"))),
    }
}

/// Validates and creates a new custom theme with a generated `custom:<ulid>.focustheme` ID.
pub fn create_custom_theme(
    conn: &Connection,
    input: SaveCustomThemeInput,
) -> Result<CustomThemeRecord, DbError> {
    let id = format!("custom:{}.focustheme", new_id());
    create_custom_theme_with_id(conn, &id, input, None, None)
}

/// Validates and creates a custom theme using an explicit `custom:<safe-name>.focustheme` ID.
pub fn create_custom_theme_with_id(
    conn: &Connection,
    id: &str,
    input: SaveCustomThemeInput,
    created_at: Option<&str>,
    updated_at: Option<&str>,
) -> Result<CustomThemeRecord, DbError> {
    let valid_id = validate_custom_theme_id(id)?;
    let schema = validate_custom_theme_input(input)?;
    let (colors_json, swatches_json) = serialize_theme_maps(&schema.colors, &schema.swatches)?;
    let created = created_at
        .map(str::to_string)
        .unwrap_or_else(now_utc_rfc3339);
    let updated = updated_at
        .map(str::to_string)
        .unwrap_or_else(|| created.clone());

    conn.execute(
        "INSERT INTO custom_theme (id, name, author, base, colors_json, swatches_json, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            valid_id,
            schema.name,
            schema.author,
            schema.base,
            colors_json,
            swatches_json,
            created,
            updated,
        ],
    )?;

    Ok(CustomThemeRecord {
        id: valid_id,
        name: schema.name,
        author: schema.author,
        base: schema.base,
        colors: schema.colors,
        swatches: schema.swatches,
        created_at: created,
        updated_at: updated,
    })
}

/// Updates an existing custom theme in place. If its polarity (`base`) changed and it was
/// assigned to the old polarity's dark/light toggle slot, resets that slot to its built-in default.
pub fn update_custom_theme(
    conn: &Connection,
    id: &str,
    input: SaveCustomThemeInput,
) -> Result<(CustomThemeRecord, AppearanceSettings), DbError> {
    let schema = validate_custom_theme_input(input)?;
    let existing = get_custom_theme(conn, id)?;
    let (colors_json, swatches_json) = serialize_theme_maps(&schema.colors, &schema.swatches)?;
    let now = now_utc_rfc3339();

    conn.execute(
        "UPDATE custom_theme
         SET name = ?2,
             author = ?3,
             base = ?4,
             colors_json = ?5,
             swatches_json = ?6,
             updated_at = ?7
         WHERE id = ?1",
        params![
            id,
            schema.name,
            schema.author,
            schema.base,
            colors_json,
            swatches_json,
            now,
        ],
    )?;

    let (appearance, _) =
        reconcile_default_slots_on_base_change(conn, id, &existing.base, &schema.base, &now)?;

    let updated = CustomThemeRecord {
        id: existing.id,
        name: schema.name,
        author: schema.author,
        base: schema.base,
        colors: schema.colors,
        swatches: schema.swatches,
        created_at: existing.created_at,
        updated_at: now,
    };
    Ok((updated, appearance))
}

/// Deletes a custom theme and resets any `appearance_settings` slots referencing it.
pub fn delete_custom_theme(conn: &Connection, id: &str) -> Result<AppearanceSettings, DbError> {
    let deleted_base: String = conn
        .query_row(
            "SELECT base FROM custom_theme WHERE id = ?1",
            params![id],
            |r| r.get(0),
        )
        .optional()?
        .ok_or_else(|| DbError::NotFound(format!("custom_theme '{id}'")))?;

    conn.execute("DELETE FROM custom_theme WHERE id = ?1", params![id])?;

    let mut appearance = get_appearance_settings(conn)?;
    let mut changed = false;
    if appearance.default_dark_theme_id == id {
        appearance.default_dark_theme_id = "dark".to_string();
        changed = true;
    }
    if appearance.default_light_theme_id == id {
        appearance.default_light_theme_id = "light".to_string();
        changed = true;
    }
    if appearance.active_theme_id == id {
        appearance.active_theme_id = if deleted_base == "light" {
            appearance.default_light_theme_id.clone()
        } else {
            appearance.default_dark_theme_id.clone()
        };
        changed = true;
    }

    if changed {
        appearance.updated_at = now_utc_rfc3339();
        conn.execute(
            "UPDATE appearance_settings
             SET active_theme_id = ?1,
                 default_dark_theme_id = ?2,
                 default_light_theme_id = ?3,
                 updated_at = ?4
             WHERE singleton_guard = 1",
            params![
                appearance.active_theme_id,
                appearance.default_dark_theme_id,
                appearance.default_light_theme_id,
                appearance.updated_at,
            ],
        )?;
    }

    Ok(appearance)
}

/// Deletes all saved custom themes and resets `appearance_settings` to clean defaults.
///
/// Only called when the user explicitly opts into "Also delete custom themes" in Clear all data.
pub fn reset_custom_themes_and_appearance(
    conn: &Connection,
) -> Result<AppearanceSettings, DbError> {
    conn.execute("DELETE FROM custom_theme", [])?;
    let now = now_utc_rfc3339();
    conn.execute(
        "UPDATE appearance_settings
         SET active_theme_id = 'dark',
             default_dark_theme_id = 'dark',
             default_light_theme_id = 'light',
             accent_override = NULL,
             ui_font = 'inter',
             timer_font = 'jetbrains-mono',
             density = 'comfortable',
             surface_contrast = 'default',
             sidebar_style = 'tinted',
             updated_at = ?1
         WHERE singleton_guard = 1",
        params![now],
    )?;
    get_appearance_settings(conn)
}

fn is_later_rfc3339(incoming: &str, local: &str) -> bool {
    match (
        DateTime::parse_from_rfc3339(incoming),
        DateTime::parse_from_rfc3339(local),
    ) {
        (Ok(incoming), Ok(local)) => incoming > local,
        (Ok(_), Err(_)) => true,
        (Err(_), _) => false,
    }
}

/// Validates a `.focustheme` JSON file and inserts or updates it in `custom_theme`.
///
/// Returns the saved record plus updated `AppearanceSettings` if overwriting an existing theme
/// flipped its polarity and reset a default Dark/Light toggle slot.
pub fn import_custom_theme_file(
    conn: &Connection,
    file_name: &str,
    raw_json: &str,
) -> Result<(CustomThemeRecord, Option<AppearanceSettings>), DbError> {
    if raw_json.len() > MAX_FOCUSTHEME_BYTES {
        return Err(DbError::Validation(format!(
            "Theme file exceeds {} KB limit.",
            MAX_FOCUSTHEME_BYTES / 1024
        )));
    }
    let schema = parse_and_validate_focustheme(raw_json).map_err(DbError::Validation)?;
    let safe_file_name = safe_focustheme_filename_from_name(file_name, &schema.name);
    let id = format!("custom:{safe_file_name}");
    let (colors_json, swatches_json) = serialize_theme_maps(&schema.colors, &schema.swatches)?;
    let now = now_utc_rfc3339();

    let existing: Option<(String, String)> = conn
        .query_row(
            "SELECT created_at, base FROM custom_theme WHERE id = ?1",
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;

    let (created_at, updated_appearance) = match existing {
        Some((existing_created, existing_base)) => {
            conn.execute(
                "UPDATE custom_theme
                 SET name = ?2,
                     author = ?3,
                     base = ?4,
                     colors_json = ?5,
                     swatches_json = ?6,
                     updated_at = ?7
                 WHERE id = ?1",
                params![
                    id,
                    schema.name,
                    schema.author,
                    schema.base,
                    colors_json,
                    swatches_json,
                    now,
                ],
            )?;
            let (appearance, changed) = reconcile_default_slots_on_base_change(
                conn,
                &id,
                &existing_base,
                &schema.base,
                &now,
            )?;
            (existing_created, changed.then_some(appearance))
        }
        None => {
            conn.execute(
                "INSERT INTO custom_theme (id, name, author, base, colors_json, swatches_json, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![
                    id,
                    schema.name,
                    schema.author,
                    schema.base,
                    colors_json,
                    swatches_json,
                    now,
                    now,
                ],
            )?;
            (now.clone(), None)
        }
    };

    Ok((
        CustomThemeRecord {
            id,
            name: schema.name,
            author: schema.author,
            base: schema.base,
            colors: schema.colors,
            swatches: schema.swatches,
            created_at,
            updated_at: now,
        },
        updated_appearance,
    ))
}

/// Serializes a stored custom theme into pretty `.focustheme` JSON for sharing.
pub fn export_custom_theme_file(conn: &Connection, theme_id: &str) -> Result<String, DbError> {
    let record = get_custom_theme(conn, theme_id)?;
    let schema = CustomThemeSchema {
        name: record.name,
        author: record.author,
        base: record.base,
        colors: record.colors,
        swatches: record.swatches,
    };
    serde_json::to_string_pretty(&schema)
        .map_err(|e| DbError::Validation(format!("failed to serialize custom theme: {e}")))
}

/// Collects DB-backed custom themes, active theme ID, and appearance settings for `focus-1.0` backups.
pub fn collect_db_themes_and_appearance_for_backup(
    conn: &Connection,
) -> Result<(Vec<BackupCustomTheme>, String, BackupAppearanceSettings), DbError> {
    let records = list_custom_themes(conn)?;
    let mut themes = Vec::with_capacity(records.len());
    for record in records {
        let filename = record
            .id
            .strip_prefix("custom:")
            .unwrap_or(&record.id)
            .to_string();
        if !is_safe_focustheme_filename(&filename) {
            continue;
        }
        let schema = CustomThemeSchema {
            name: record.name,
            author: record.author,
            base: record.base,
            colors: record.colors,
            swatches: record.swatches,
        };
        let Ok(content) = serde_json::to_string_pretty(&schema) else {
            continue;
        };
        if content.len() > MAX_FOCUSTHEME_BYTES {
            continue;
        }
        themes.push(BackupCustomTheme {
            filename,
            content,
            updated_at: Some(record.updated_at),
        });
    }
    themes.sort_by(|a, b| a.filename.cmp(&b.filename));

    let settings = get_appearance_settings(conn)?;
    let backup_appearance = BackupAppearanceSettings {
        accent_override: settings.accent_override,
        ui_font: settings.ui_font,
        timer_font: settings.timer_font,
        density: settings.density,
        surface_contrast: settings.surface_contrast,
        sidebar_style: settings.sidebar_style,
        default_dark_theme_id: settings.default_dark_theme_id,
        default_light_theme_id: settings.default_light_theme_id,
    };
    Ok((themes, settings.active_theme_id, backup_appearance))
}

/// Restores custom themes (non-destructively) and optionally appearance settings from a backup.
///
/// - When `apply_appearance` is `false` (`Merge`): inserts missing themes and updates existing
///   themes only when incoming `updatedAt` is strictly later than local `updatedAt` (ties or
///   missing timestamps keep local); leaves local `appearance_settings` untouched.
/// - When `apply_appearance` is `true` (`Replace` / `Undo`): updates matching theme IDs while
///   preserving local themes absent from the backup, and restores `appearance` (or only valid
///   `active_theme` when restoring an older backup without `appearance`).
pub fn restore_db_themes_and_appearance_from_backup(
    conn: &Connection,
    custom_themes: Option<&[BackupCustomTheme]>,
    active_theme: Option<&str>,
    appearance: Option<&BackupAppearanceSettings>,
    apply_appearance: bool,
) -> Result<Option<AppearanceSettings>, DbError> {
    let now = now_utc_rfc3339();

    if let Some(themes) = custom_themes {
        for theme in themes {
            if !is_safe_focustheme_filename(&theme.filename) {
                continue;
            }
            if theme.content.len() > MAX_FOCUSTHEME_BYTES {
                continue;
            }
            let Ok(schema) = parse_and_validate_focustheme(&theme.content) else {
                continue;
            };
            let Ok((colors_json, swatches_json)) =
                serialize_theme_maps(&schema.colors, &schema.swatches)
            else {
                continue;
            };
            let id = format!("custom:{}", theme.filename);
            let incoming_ts = theme
                .updated_at
                .as_deref()
                .filter(|ts| DateTime::parse_from_rfc3339(ts).is_ok());

            let existing_updated: Option<String> = conn
                .query_row(
                    "SELECT updated_at FROM custom_theme WHERE id = ?1",
                    params![id],
                    |r| r.get(0),
                )
                .optional()?;

            match existing_updated {
                None => {
                    let ts = incoming_ts.unwrap_or(&now);
                    conn.execute(
                        "INSERT INTO custom_theme (id, name, author, base, colors_json, swatches_json, created_at, updated_at)
                         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                        params![
                            id,
                            schema.name,
                            schema.author,
                            schema.base,
                            colors_json,
                            swatches_json,
                            ts,
                            ts,
                        ],
                    )?;
                }
                Some(local_updated) => {
                    let should_update = if apply_appearance {
                        true
                    } else {
                        incoming_ts.is_some_and(|ts| is_later_rfc3339(ts, &local_updated))
                    };
                    if should_update {
                        let next_updated = incoming_ts.unwrap_or(&local_updated);
                        conn.execute(
                            "UPDATE custom_theme
                             SET name = ?2,
                                 author = ?3,
                                 base = ?4,
                                 colors_json = ?5,
                                 swatches_json = ?6,
                                 updated_at = ?7
                             WHERE id = ?1",
                            params![
                                id,
                                schema.name,
                                schema.author,
                                schema.base,
                                colors_json,
                                swatches_json,
                                next_updated,
                            ],
                        )?;
                    }
                }
            }
        }
    }

    let current = get_appearance_settings(conn)?;
    let mut next = current.clone();

    if apply_appearance {
        if let Some(app_in) = appearance {
            next.accent_override = match app_in.accent_override.as_deref() {
                None => None,
                Some(raw) => validate_accent_override(raw).ok(),
            };
            if let Ok(v) = validate_enum(&app_in.ui_font, UI_FONTS, "ui_font") {
                next.ui_font = v;
            }
            if let Ok(v) = validate_enum(&app_in.timer_font, TIMER_FONTS, "timer_font") {
                next.timer_font = v;
            }
            if let Ok(v) = validate_enum(&app_in.density, DENSITIES, "density") {
                next.density = v;
            }
            if let Ok(v) = validate_enum(
                &app_in.surface_contrast,
                SURFACE_CONTRASTS,
                "surface_contrast",
            ) {
                next.surface_contrast = v;
            }
            if let Ok(v) = validate_enum(&app_in.sidebar_style, SIDEBAR_STYLES, "sidebar_style") {
                next.sidebar_style = v;
            }
            if let Ok(dark_id) = validate_theme_id(&app_in.default_dark_theme_id) {
                if theme_base(conn, &dark_id)?.as_deref() == Some("dark") {
                    next.default_dark_theme_id = dark_id;
                }
            }
            if let Ok(light_id) = validate_theme_id(&app_in.default_light_theme_id) {
                if theme_base(conn, &light_id)?.as_deref() == Some("light") {
                    next.default_light_theme_id = light_id;
                }
            }
        }

        if let Some(active) = active_theme {
            if let Ok(valid_active) = validate_theme_id(active) {
                if is_usable_theme_id(conn, &valid_active)? {
                    next.active_theme_id = valid_active;
                }
            }
        }
    }

    // Reconcile default polarity slots in both Merge and Replace modes in case an updated
    // custom theme flipped its base polarity.
    if theme_base(conn, &next.default_dark_theme_id)?.as_deref() != Some("dark") {
        next.default_dark_theme_id = "dark".to_string();
    }
    if theme_base(conn, &next.default_light_theme_id)?.as_deref() != Some("light") {
        next.default_light_theme_id = "light".to_string();
    }

    if next == current {
        return Ok(None);
    }

    next.updated_at = now;
    conn.execute(
        "UPDATE appearance_settings
         SET active_theme_id = ?1,
             default_dark_theme_id = ?2,
             default_light_theme_id = ?3,
             accent_override = ?4,
             ui_font = ?5,
             timer_font = ?6,
             density = ?7,
             surface_contrast = ?8,
             sidebar_style = ?9,
             updated_at = ?10
         WHERE singleton_guard = 1",
        params![
            next.active_theme_id,
            next.default_dark_theme_id,
            next.default_light_theme_id,
            next.accent_override,
            next.ui_font,
            next.timer_font,
            next.density,
            next.surface_contrast,
            next.sidebar_style,
            next.updated_at,
        ],
    )?;

    Ok(Some(next))
}

/// One-time idempotent migration importing legacy `.focustheme` files and theme selections
/// from `desktop_prefs.json` into SQLite (or setting `'light'` on a fresh Light-OS launch).
pub fn migrate_legacy_themes_and_prefs(
    conn: &Connection,
    app_config_dir: &Path,
    app_data_dir: &Path,
    system_is_light: bool,
    is_first_launch: bool,
) -> Result<(), DbError> {
    let marker_path = app_data_dir.join(MIGRATION_MARKER_FILENAME);
    if marker_path.exists() {
        return Ok(());
    }

    ensure_default_appearance_settings(conn)?;

    if is_first_launch {
        if system_is_light {
            update_appearance_settings(
                conn,
                UpdateAppearanceInput {
                    active_theme_id: Some("light".to_string()),
                    ..Default::default()
                },
            )?;
        }
    } else {
        import_legacy_focustheme_files(conn, app_config_dir)?;
        migrate_legacy_desktop_prefs(conn, app_data_dir)?;
    }

    fs::create_dir_all(app_data_dir)?;
    fs::write(&marker_path, b"1")?;
    Ok(())
}

fn import_legacy_focustheme_files(conn: &Connection, app_config_dir: &Path) -> Result<(), DbError> {
    let dir = themes_dir(app_config_dir);
    let Ok(entries) = fs::read_dir(&dir) else {
        return Ok(());
    };
    let now = now_utc_rfc3339();
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if !meta.file_type().is_file() || meta.len() > MAX_FOCUSTHEME_BYTES as u64 {
            continue;
        }
        let Some(file_name) = path.file_name().and_then(|s| s.to_str()) else {
            continue;
        };
        if !is_safe_focustheme_filename(file_name) {
            continue;
        }
        let Ok(raw) = fs::read_to_string(&path) else {
            continue;
        };
        let Ok(schema) = parse_and_validate_focustheme(&raw) else {
            continue;
        };
        let (colors_json, swatches_json) = serialize_theme_maps(&schema.colors, &schema.swatches)?;
        let id = format!("custom:{file_name}");
        conn.execute(
            "INSERT OR IGNORE INTO custom_theme (id, name, author, base, colors_json, swatches_json, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)",
            params![id, schema.name, schema.author, schema.base, colors_json, swatches_json, now],
        )?;
    }
    Ok(())
}

fn migrate_legacy_desktop_prefs(conn: &Connection, app_data_dir: &Path) -> Result<(), DbError> {
    let prefs_path = app_data_dir.join("desktop_prefs.json");
    let Ok(raw) = fs::read_to_string(&prefs_path) else {
        return Ok(());
    };
    let Ok(prefs) = serde_json::from_str::<LegacyDesktopPrefs>(&raw) else {
        return Ok(());
    };

    let mut input = UpdateAppearanceInput::default();
    let mut has_update = false;

    if let Some(dark_id) = prefs.default_dark_theme.as_deref().map(str::trim) {
        if dark_id != "dark" && theme_base(conn, dark_id)?.as_deref() == Some("dark") {
            input.default_dark_theme_id = Some(dark_id.to_string());
            has_update = true;
        }
    }
    if let Some(light_id) = prefs.default_light_theme.as_deref().map(str::trim) {
        if light_id != "light" && theme_base(conn, light_id)?.as_deref() == Some("light") {
            input.default_light_theme_id = Some(light_id.to_string());
            has_update = true;
        }
    }
    if let Some(active_id) = prefs.active_theme.as_deref().map(str::trim) {
        if active_id != "dark" && is_usable_theme_id(conn, active_id)? {
            input.active_theme_id = Some(active_id.to_string());
            has_update = true;
        }
    }

    if has_update {
        update_appearance_settings(conn, input)?;
    }
    Ok(())
}
