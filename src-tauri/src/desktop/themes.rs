//! Custom `.focustheme` validation, installation, deletion, and backup/restore helpers.

use super::prefs::{load_stored_prefs, save_stored_prefs, StoredDesktopPrefs};

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupCustomTheme {
    pub filename: String,
    pub content: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
}

pub const MAX_FOCUSTHEME_BYTES: usize = 100 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomThemeSchema {
    pub name: String,
    #[serde(default)]
    pub author: Option<String>,
    pub base: String,
    #[serde(default)]
    pub colors: std::collections::BTreeMap<String, String>,
    #[serde(default)]
    pub swatches: std::collections::BTreeMap<String, String>,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledTheme {
    pub id: String,
    pub file_name: String,
    pub name: String,
    pub author: Option<String>,
    pub base: String,
    pub colors: std::collections::BTreeMap<String, String>,
    pub swatches: std::collections::BTreeMap<String, String>,
}

pub fn themes_dir(app_config_dir: &std::path::Path) -> std::path::PathBuf {
    app_config_dir.join("themes")
}

pub(crate) fn normalize_core_token(key: &str) -> Option<&'static str> {
    match key.trim() {
        "--canvas-bg" | "canvas-bg" | "canvasBg" => Some("--canvas-bg"),
        "--sidebar-bg" | "sidebar-bg" | "sidebarBg" => Some("--sidebar-bg"),
        "--sidebar-active" | "sidebar-active" | "sidebarActive" => Some("--sidebar-active"),
        "--surface" | "surface" => Some("--surface"),
        "--surface-hover" | "surface-hover" | "surfaceHover" => Some("--surface-hover"),
        "--border-subtle" | "border-subtle" | "borderSubtle" => Some("--border-subtle"),
        "--border-strong" | "border-strong" | "borderStrong" => Some("--border-strong"),
        "--text-primary" | "text-primary" | "textPrimary" => Some("--text-primary"),
        "--text-secondary" | "text-secondary" | "textSecondary" => Some("--text-secondary"),
        "--text-muted" | "text-muted" | "textMuted" => Some("--text-muted"),
        "--accent" | "accent" => Some("--accent"),
        _ => None,
    }
}

pub(crate) fn normalize_swatch_token(key: &str) -> Option<&'static str> {
    match key.trim() {
        "--swatch-1" | "swatch-1" | "swatch1" | "1" => Some("--swatch-1"),
        "--swatch-2" | "swatch-2" | "swatch2" | "2" => Some("--swatch-2"),
        "--swatch-3" | "swatch-3" | "swatch3" | "3" => Some("--swatch-3"),
        "--swatch-4" | "swatch-4" | "swatch4" | "4" => Some("--swatch-4"),
        "--swatch-5" | "swatch-5" | "swatch5" | "5" => Some("--swatch-5"),
        "--swatch-6" | "swatch-6" | "swatch6" | "6" => Some("--swatch-6"),
        "--swatch-7" | "swatch-7" | "swatch7" | "7" => Some("--swatch-7"),
        "--swatch-8" | "swatch-8" | "swatch8" | "8" => Some("--swatch-8"),
        _ => None,
    }
}

pub(crate) fn is_valid_css_color(raw: &str) -> bool {
    let val = raw.trim();
    if val.is_empty() || val.len() > 64 || !val.is_ascii() {
        return false;
    }
    if val.contains(';')
        || val.contains('{')
        || val.contains('}')
        || val.contains('<')
        || val.contains('>')
    {
        return false;
    }
    if let Some(hex) = val.strip_prefix('#') {
        return matches!(hex.len(), 3 | 4 | 6 | 8) && hex.bytes().all(|b| b.is_ascii_hexdigit());
    }
    let lower = val.to_ascii_lowercase();
    for prefix in ["rgb(", "rgba(", "hsl(", "hsla("] {
        if let Some(rest) = lower.strip_prefix(prefix) {
            if let Some(inner) = rest.strip_suffix(')') {
                return !inner.is_empty()
                    && inner.bytes().all(|b| {
                        b.is_ascii_digit()
                            || matches!(b, b'.' | b',' | b'%' | b'/' | b' ' | b'+' | b'-')
                    });
            }
        }
    }
    false
}

/// Validates and normalizes a `.focustheme` JSON string strictly to whitelisted tokens and color values.
pub fn parse_and_validate_focustheme(raw: &str) -> Result<CustomThemeSchema, String> {
    let parsed: CustomThemeSchema =
        serde_json::from_str(raw).map_err(|e| format!("Invalid .focustheme JSON: {e}"))?;
    let name = parsed.name.trim().to_string();
    if name.is_empty() || name.chars().count() > 64 {
        return Err("Theme name must be between 1 and 64 characters".to_string());
    }
    let base = parsed.base.trim().to_ascii_lowercase();
    if base != "dark" && base != "light" {
        return Err("Theme 'base' must be \"dark\" or \"light\"".to_string());
    }
    let author = parsed
        .author
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(64).collect::<String>());

    let mut colors = std::collections::BTreeMap::new();
    for (k, v) in &parsed.colors {
        let norm_key = normalize_core_token(k).ok_or_else(|| {
            format!("Unsupported color token '{k}' (only the 11 core tokens are allowed)")
        })?;
        let trimmed = v.trim();
        if !is_valid_css_color(trimmed) {
            return Err(format!(
                "Invalid CSS color value for '{norm_key}': '{trimmed}'"
            ));
        }
        colors.insert(norm_key.to_string(), trimmed.to_string());
    }

    let mut swatches = std::collections::BTreeMap::new();
    for (k, v) in &parsed.swatches {
        let norm_key = normalize_swatch_token(k).ok_or_else(|| {
            format!("Unsupported swatch key '{k}' (expected --swatch-1..--swatch-8)")
        })?;
        let trimmed = v.trim();
        if !is_valid_css_color(trimmed) {
            return Err(format!(
                "Invalid CSS color value for '{norm_key}': '{trimmed}'"
            ));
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

pub fn list_installed_themes(app_config_dir: &std::path::Path) -> Vec<InstalledTheme> {
    let dir = themes_dir(app_config_dir);
    let _ = std::fs::create_dir_all(&dir);
    let mut out = Vec::new();
    let Ok(entries) = std::fs::read_dir(&dir) else {
        return out;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = std::fs::symlink_metadata(&path) else {
            continue;
        };
        if !meta.file_type().is_file() || meta.len() > MAX_FOCUSTHEME_BYTES as u64 {
            continue;
        }
        let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
            continue;
        };
        if !ext.eq_ignore_ascii_case("focustheme") {
            continue;
        }
        let file_name = entry.file_name().to_string_lossy().to_string();
        let Ok(raw) = std::fs::read_to_string(&path) else {
            continue;
        };
        let Ok(schema) = parse_and_validate_focustheme(&raw) else {
            continue;
        };
        out.push(InstalledTheme {
            id: format!("custom:{file_name}"),
            file_name,
            name: schema.name,
            author: schema.author,
            base: schema.base,
            colors: schema.colors,
            swatches: schema.swatches,
        });
    }
    out.sort_by_key(|a| a.name.to_lowercase());
    out
}

fn is_reserved_windows_stem(stem: &str) -> bool {
    matches!(
        stem.to_ascii_uppercase().as_str(),
        "CON"
            | "PRN"
            | "AUX"
            | "NUL"
            | "COM1"
            | "COM2"
            | "COM3"
            | "COM4"
            | "COM5"
            | "COM6"
            | "COM7"
            | "COM8"
            | "COM9"
            | "LPT1"
            | "LPT2"
            | "LPT3"
            | "LPT4"
            | "LPT5"
            | "LPT6"
            | "LPT7"
            | "LPT8"
            | "LPT9"
    )
}

fn slugify_ascii_stem(source: &str) -> String {
    let mut slug: String = source
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c.to_ascii_lowercase()
            } else {
                '-'
            }
        })
        .collect();
    while slug.contains("--") {
        slug = slug.replace("--", "-");
    }
    let trimmed: String = slug.trim_matches('-').chars().take(64).collect();
    let trimmed = trimmed.trim_matches('-');
    if trimmed.is_empty() || is_reserved_windows_stem(trimmed) {
        String::new()
    } else {
        trimmed.to_string()
    }
}

pub(crate) fn safe_focustheme_filename_from_name(file_name: &str, fallback_name: &str) -> String {
    use sha2::{Digest, Sha256};

    let stem_source = std::path::Path::new(file_name)
        .file_stem()
        .and_then(|s| s.to_str())
        .map(str::trim)
        .unwrap_or("");

    let primary = slugify_ascii_stem(stem_source);
    if !primary.is_empty() {
        return format!("{primary}.focustheme");
    }

    // If the file stem itself is non-empty and not a reserved Windows device name, it is a
    // non-ASCII filename (e.g. `桜.focustheme`). Hash the file stem directly so re-importing
    // the same file remains idempotent even if the theme's display name changes inside JSON.
    if !stem_source.is_empty() && !is_reserved_windows_stem(stem_source) {
        let digest = Sha256::digest(stem_source.as_bytes());
        return format!(
            "custom-theme-{:02x}{:02x}{:02x}{:02x}.focustheme",
            digest[0], digest[1], digest[2], digest[3]
        );
    }

    let secondary = slugify_ascii_stem(fallback_name);
    if !secondary.is_empty() {
        return format!("{secondary}.focustheme");
    }

    let hash_input = fallback_name.trim();
    let digest = Sha256::digest(hash_input.as_bytes());
    format!(
        "custom-theme-{:02x}{:02x}{:02x}{:02x}.focustheme",
        digest[0], digest[1], digest[2], digest[3]
    )
}

pub fn install_custom_theme(
    app_config_dir: &std::path::Path,
    file_name: &str,
    raw_json: &str,
) -> Result<InstalledTheme, String> {
    if raw_json.len() > MAX_FOCUSTHEME_BYTES {
        return Err(format!(
            "Theme file exceeds {} KB limit.",
            MAX_FOCUSTHEME_BYTES / 1024
        ));
    }
    let schema = parse_and_validate_focustheme(raw_json)?;
    let dir = themes_dir(app_config_dir);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;

    let safe_file_name = safe_focustheme_filename_from_name(file_name, &schema.name);

    let normalized_json = serde_json::to_string_pretty(&schema).map_err(|e| e.to_string())?;
    crate::backup_sync::atomic_write_file(&dir.join(&safe_file_name), normalized_json.as_bytes())?;

    Ok(InstalledTheme {
        id: format!("custom:{safe_file_name}"),
        file_name: safe_file_name,
        name: schema.name,
        author: schema.author,
        base: schema.base,
        colors: schema.colors,
        swatches: schema.swatches,
    })
}

/// Deletes an installed `.focustheme` file after validating its filename against path traversal,
/// and resets `active_theme`, `default_dark_theme`, or `default_light_theme` in `desktop_prefs.json`
/// if any of them pointed to the deleted theme.
pub fn delete_custom_theme(
    app_config_dir: &std::path::Path,
    app_data_dir: &std::path::Path,
    file_name: &str,
) -> Result<StoredDesktopPrefs, String> {
    let trimmed = file_name.trim();
    if !is_safe_focustheme_filename(trimmed) {
        return Err("Invalid theme filename.".to_string());
    }

    let path = themes_dir(app_config_dir).join(trimmed);
    if !path.is_file() {
        return Err(format!("Theme '{trimmed}' not found."));
    }

    // Read base before deleting so active_theme falls back to matching light/dark built-in.
    let deleted_base = std::fs::read_to_string(&path)
        .ok()
        .and_then(|raw| parse_and_validate_focustheme(&raw).ok())
        .map(|s| s.base)
        .unwrap_or_else(|| "dark".to_string());

    std::fs::remove_file(&path).map_err(|e| e.to_string())?;

    let theme_id = format!("custom:{trimmed}");
    let mut stored = load_stored_prefs(app_data_dir);
    let mut prefs_changed = false;

    if stored.default_dark_theme == theme_id {
        stored.default_dark_theme = "dark".to_string();
        stored.active_dark_theme_id = "dark".to_string();
        prefs_changed = true;
    }
    if stored.default_light_theme == theme_id {
        stored.default_light_theme = "light".to_string();
        stored.active_light_theme_id = "light".to_string();
        prefs_changed = true;
    }
    if stored.active_theme == theme_id {
        stored.active_theme = if deleted_base == "light" {
            stored.default_light_theme.clone()
        } else {
            stored.default_dark_theme.clone()
        };
        prefs_changed = true;
    }

    if prefs_changed {
        save_stored_prefs(app_data_dir, &stored)?;
    }

    Ok(stored)
}

/// Deletes every installed theme, going back to a built-in one if needed. Tries them all and
/// returns the first error.
pub fn delete_all_custom_themes(
    app_config_dir: &std::path::Path,
    app_data_dir: &std::path::Path,
) -> Result<(), String> {
    let mut first_error = Ok(());
    for theme in list_installed_themes(app_config_dir) {
        let deleted = delete_custom_theme(app_config_dir, app_data_dir, &theme.file_name);
        first_error = first_error.and(deleted.map(|_| ()));
    }
    first_error
}

pub fn starter_theme_template_json() -> String {
    let mut colors = std::collections::BTreeMap::new();
    colors.insert("--canvas-bg".to_string(), "#161615".to_string());
    colors.insert("--sidebar-bg".to_string(), "#1C1C1B".to_string());
    colors.insert("--sidebar-active".to_string(), "#30302C".to_string());
    colors.insert("--surface".to_string(), "#232321".to_string());
    colors.insert("--surface-hover".to_string(), "#2B2B28".to_string());
    colors.insert("--border-subtle".to_string(), "#33332F".to_string());
    colors.insert("--border-strong".to_string(), "#474741".to_string());
    colors.insert("--text-primary".to_string(), "#ECEAE4".to_string());
    colors.insert("--text-secondary".to_string(), "#BBB8AE".to_string());
    colors.insert("--text-muted".to_string(), "#9E9B91".to_string());
    colors.insert("--accent".to_string(), "#DF7443".to_string());

    let mut swatches = std::collections::BTreeMap::new();
    swatches.insert("--swatch-1".to_string(), "#3D6FB3".to_string());
    swatches.insert("--swatch-2".to_string(), "#2E8B84".to_string());
    swatches.insert("--swatch-3".to_string(), "#7A5BB0".to_string());
    swatches.insert("--swatch-4".to_string(), "#B8613B".to_string());
    swatches.insert("--swatch-5".to_string(), "#4A7C59".to_string());
    swatches.insert("--swatch-6".to_string(), "#A85475".to_string());
    swatches.insert("--swatch-7".to_string(), "#8C6D2E".to_string());
    swatches.insert("--swatch-8".to_string(), "#526A82".to_string());

    let template = CustomThemeSchema {
        name: "Custom Focus Theme".to_string(),
        author: Some("Focus".to_string()),
        base: "dark".to_string(),
        colors,
        swatches,
    };
    serde_json::to_string_pretty(&template).unwrap_or_else(|_| "{}".to_string())
}

pub(crate) fn is_safe_focustheme_filename(name: &str) -> bool {
    if name.is_empty()
        || !name.ends_with(".focustheme")
        || name.contains('/')
        || name.contains('\\')
        || name.contains("..")
    {
        return false;
    }
    std::path::Path::new(name)
        .file_name()
        .and_then(|s| s.to_str())
        == Some(name)
}

/// Collects valid `.focustheme` files (`<= 100 KB`) and `active_theme` when `sync_themes` is enabled.
pub fn collect_themes_for_backup(
    app_data_dir: &std::path::Path,
    app_config_dir: &std::path::Path,
) -> (Option<Vec<BackupCustomTheme>>, Option<String>) {
    let prefs = load_stored_prefs(app_data_dir);
    if !prefs.sync_themes {
        return (None, None);
    }

    let dir = themes_dir(app_config_dir);
    let mut themes = Vec::new();
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let Some(filename) = path.file_name().and_then(|s| s.to_str()) else {
                continue;
            };
            if !is_safe_focustheme_filename(filename) {
                continue;
            }
            let Ok(meta) = entry.metadata() else {
                continue;
            };
            if meta.len() > MAX_FOCUSTHEME_BYTES as u64 {
                continue;
            }
            let Ok(content) = std::fs::read_to_string(&path) else {
                continue;
            };
            if content.len() > MAX_FOCUSTHEME_BYTES
                || parse_and_validate_focustheme(&content).is_err()
            {
                continue;
            }
            themes.push(BackupCustomTheme {
                filename: filename.to_string(),
                content,
                updated_at: None,
            });
        }
    }
    themes.sort_by(|a, b| a.filename.cmp(&b.filename));
    (Some(themes), Some(prefs.active_theme))
}

/// Restores backed-up `.focustheme` files (merging without wiping existing local themes) and
/// optionally applies `active_theme` into `desktop_prefs.json` (only on `Replace all`).
/// Returns `Ok(Some(active_theme))` if `active_theme` was updated.
pub fn restore_themes_from_backup(
    app_data_dir: &std::path::Path,
    app_config_dir: &std::path::Path,
    custom_themes: Option<&[BackupCustomTheme]>,
    active_theme: Option<&str>,
    apply_active_theme: bool,
) -> Result<Option<String>, String> {
    let mut prefs = load_stored_prefs(app_data_dir);
    if !prefs.sync_themes {
        return Ok(None);
    }

    if let Some(themes) = custom_themes {
        let dir = themes_dir(app_config_dir);
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        for theme in themes {
            if !is_safe_focustheme_filename(&theme.filename) {
                continue;
            }
            if theme.content.len() > MAX_FOCUSTHEME_BYTES {
                continue;
            }
            if parse_and_validate_focustheme(&theme.content).is_err() {
                continue;
            }
            let target = dir.join(&theme.filename);
            std::fs::write(&target, &theme.content).map_err(|e| e.to_string())?;
        }
    }

    let mut restored_active = None;
    if apply_active_theme {
        if let Some(theme_id) = active_theme {
            let trimmed = theme_id.trim();
            if !trimmed.is_empty() && trimmed != prefs.active_theme {
                prefs.active_theme = trimmed.to_string();
                save_stored_prefs(app_data_dir, &prefs)?;
                restored_active = Some(trimmed.to_string());
            }
        }
    }

    Ok(restored_active)
}
