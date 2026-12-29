use std::collections::BTreeMap;
use std::fs;

use chrono::Utc;
use focus_lib::db::appearance_repo::{self, SaveCustomThemeInput, UpdateAppearanceInput};
use focus_lib::db::backup_repo::{self, ImportMode};
use focus_lib::db::models::{CreateRoadmapInput, RoadmapListFilter};
use focus_lib::db::{roadmap_repo, Database};
use focus_lib::desktop::BackupCustomTheme;
use tempfile::tempdir;

fn sample_theme(name: &str, base: &str, accent: &str) -> SaveCustomThemeInput {
    let mut colors = BTreeMap::new();
    colors.insert("accent".to_string(), accent.to_string());
    colors.insert("canvasBg".to_string(), "#161615".to_string());

    let mut swatches = BTreeMap::new();
    swatches.insert("1".to_string(), "#3D6FB3".to_string());

    SaveCustomThemeInput {
        name: name.to_string(),
        author: Some("Tester".to_string()),
        base: base.to_string(),
        colors,
        swatches,
    }
}

#[test]
fn appearance_defaults_and_singleton_guard() {
    let db = Database::open_in_memory().expect("open in-memory db");
    let settings = appearance_repo::get_appearance_settings(db.conn()).expect("get defaults");

    assert_eq!(settings.active_theme_id, "dark");
    assert_eq!(settings.default_dark_theme_id, "dark");
    assert_eq!(settings.default_light_theme_id, "light");
    assert_eq!(settings.accent_override, None);
    assert_eq!(settings.ui_font, "inter");
    assert_eq!(settings.timer_font, "jetbrains-mono");
    assert_eq!(settings.density, "comfortable");
    assert_eq!(settings.surface_contrast, "default");
    assert_eq!(settings.sidebar_style, "tinted");

    let second = db.conn().execute(
        "INSERT INTO appearance_settings (id, updated_at) VALUES ('dup', '2026-01-01T00:00:00Z')",
        [],
    );
    assert!(second.is_err(), "singleton guard must reject second row");
}

#[test]
fn update_appearance_validates_fields_and_clears_accent_override() {
    let db = Database::open_in_memory().expect("open in-memory db");
    let conn = db.conn();

    // Accepts preset:matcha
    let updated = appearance_repo::update_appearance_settings(
        conn,
        UpdateAppearanceInput {
            accent_override: Some(Some("preset:matcha".to_string())),
            ..Default::default()
        },
    )
    .expect("preset accent should succeed");
    assert_eq!(updated.accent_override.as_deref(), Some("preset:matcha"));

    // Accepts lowercase #a1b2c3 and normalizes to uppercase
    let updated = appearance_repo::update_appearance_settings(
        conn,
        UpdateAppearanceInput {
            accent_override: Some(Some("#a1b2c3".to_string())),
            ..Default::default()
        },
    )
    .expect("hex accent should succeed");
    assert_eq!(updated.accent_override.as_deref(), Some("#A1B2C3"));

    // Leaves accent_override unchanged when field is omitted (None)
    let updated = appearance_repo::update_appearance_settings(
        conn,
        UpdateAppearanceInput {
            ui_font: Some("nunito".to_string()),
            timer_font: Some("ibm-plex-mono".to_string()),
            density: Some("compact".to_string()),
            surface_contrast: Some("crisp".to_string()),
            sidebar_style: Some("flat".to_string()),
            ..Default::default()
        },
    )
    .expect("other fields should succeed without clearing accent");
    assert_eq!(updated.accent_override.as_deref(), Some("#A1B2C3"));
    assert_eq!(updated.ui_font, "nunito");
    assert_eq!(updated.timer_font, "ibm-plex-mono");
    assert_eq!(updated.density, "compact");
    assert_eq!(updated.surface_contrast, "crisp");
    assert_eq!(updated.sidebar_style, "flat");

    // Explicit null (Some(None)) clears accent_override
    let updated = appearance_repo::update_appearance_settings(
        conn,
        serde_json::from_str::<UpdateAppearanceInput>(r#"{"accentOverride": null}"#)
            .expect("deserialize explicit null"),
    )
    .expect("explicit null clears accent");
    assert_eq!(updated.accent_override, None);

    // Rejects invalid hex, unknown preset, and invalid enums
    assert!(appearance_repo::update_appearance_settings(
        conn,
        UpdateAppearanceInput {
            accent_override: Some(Some("#12345".to_string())),
            ..Default::default()
        }
    )
    .is_err());

    assert!(appearance_repo::update_appearance_settings(
        conn,
        UpdateAppearanceInput {
            accent_override: Some(Some("preset:invalid".to_string())),
            ..Default::default()
        }
    )
    .is_err());

    assert!(appearance_repo::update_appearance_settings(
        conn,
        UpdateAppearanceInput {
            ui_font: Some("comic-sans".to_string()),
            ..Default::default()
        }
    )
    .is_err());

    assert!(appearance_repo::update_appearance_settings(
        conn,
        UpdateAppearanceInput {
            timer_font: Some("papyrus".to_string()),
            ..Default::default()
        }
    )
    .is_err());

    assert!(appearance_repo::update_appearance_settings(
        conn,
        UpdateAppearanceInput {
            density: Some("huge".to_string()),
            ..Default::default()
        }
    )
    .is_err());

    assert!(appearance_repo::update_appearance_settings(
        conn,
        UpdateAppearanceInput {
            surface_contrast: Some("ultra".to_string()),
            ..Default::default()
        }
    )
    .is_err());

    assert!(appearance_repo::update_appearance_settings(
        conn,
        UpdateAppearanceInput {
            sidebar_style: Some("floating".to_string()),
            ..Default::default()
        }
    )
    .is_err());

    // Rejects unknown / traversal / missing custom theme IDs
    assert!(appearance_repo::update_appearance_settings(
        conn,
        UpdateAppearanceInput {
            active_theme_id: Some("unknown-theme".to_string()),
            ..Default::default()
        }
    )
    .is_err());
    assert!(appearance_repo::update_appearance_settings(
        conn,
        UpdateAppearanceInput {
            active_theme_id: Some("custom:../evil.focustheme".to_string()),
            ..Default::default()
        }
    )
    .is_err());
    assert!(appearance_repo::update_appearance_settings(
        conn,
        UpdateAppearanceInput {
            active_theme_id: Some("custom:missing.focustheme".to_string()),
            ..Default::default()
        }
    )
    .is_err());
    assert!(appearance_repo::update_appearance_settings(
        conn,
        UpdateAppearanceInput {
            default_dark_theme_id: Some("custom:missing.focustheme".to_string()),
            ..Default::default()
        }
    )
    .is_err());
    assert!(appearance_repo::update_appearance_settings(
        conn,
        UpdateAppearanceInput {
            default_light_theme_id: Some("custom:missing.focustheme".to_string()),
            ..Default::default()
        }
    )
    .is_err());
}

#[test]
fn unicode_64_char_theme_roundtrip_and_import_base_flip_reset() {
    let db = Database::open_in_memory().expect("open in-memory db");
    let conn = db.conn();

    // 64 multi-byte Unicode characters (> 64 UTF-8 bytes) must round-trip through export & import.
    let unicode_name: String = "桜".repeat(64);
    assert!(unicode_name.len() > 64);
    assert_eq!(unicode_name.chars().count(), 64);

    let created =
        appearance_repo::create_custom_theme(conn, sample_theme(&unicode_name, "dark", "#94D1B0"))
            .expect("create 64-char Unicode theme");
    let exported = appearance_repo::export_custom_theme_file(conn, &created.id)
        .expect("export 64-char Unicode theme");
    let (reimported, app_after_insert) =
        appearance_repo::import_custom_theme_file(conn, "sakura.focustheme", &exported)
            .expect("re-import 64-char Unicode theme");
    assert_eq!(reimported.name, unicode_name);
    assert!(app_after_insert.is_none());

    // Assign imported dark theme as default_dark_theme_id, then re-import same file with base="light".
    appearance_repo::update_appearance_settings(
        conn,
        UpdateAppearanceInput {
            default_dark_theme_id: Some(reimported.id.clone()),
            ..Default::default()
        },
    )
    .expect("assign default dark theme");

    let light_json = r##"{"name":"Sakura Light","base":"light","colors":{"--accent":"#3E7659"}}"##;
    let (flipped, app_after_flip) =
        appearance_repo::import_custom_theme_file(conn, "sakura.focustheme", light_json)
            .expect("overwrite theme with flipped base");
    assert_eq!(flipped.id, reimported.id);
    assert_eq!(flipped.base, "light");
    let updated_app = app_after_flip.expect("default_dark_theme_id reset should emit appearance");
    assert_eq!(updated_app.default_dark_theme_id, "dark");
}

#[test]
fn custom_theme_crud_validation_and_fallbacks() {
    let db = Database::open_in_memory().expect("open in-memory db");
    let conn = db.conn();

    let created = appearance_repo::create_custom_theme(
        conn,
        sample_theme("Matcha Custom", "dark", "#94D1B0"),
    )
    .expect("create custom theme");

    let suffix = created
        .id
        .strip_prefix("custom:")
        .and_then(|s| s.strip_suffix(".focustheme"))
        .expect("id must match custom:<ulid>.focustheme");
    assert_eq!(suffix.len(), 26, "ULID segment must be 26 chars");
    assert!(
        ulid::Ulid::from_string(suffix).is_ok(),
        "segment must be a valid ULID"
    );

    // Token keys are normalized
    assert_eq!(
        created.colors.get("--accent").map(String::as_str),
        Some("#94D1B0")
    );
    assert_eq!(
        created.colors.get("--canvas-bg").map(String::as_str),
        Some("#161615")
    );
    assert_eq!(
        created.swatches.get("--swatch-1").map(String::as_str),
        Some("#3D6FB3")
    );

    // Validation rejects empty/65-char names, invalid CSS colors, and unknown tokens
    assert!(
        appearance_repo::create_custom_theme(conn, sample_theme("   ", "dark", "#94D1B0")).is_err()
    );
    assert!(appearance_repo::create_custom_theme(
        conn,
        sample_theme(&"a".repeat(65), "dark", "#94D1B0")
    )
    .is_err());
    assert!(appearance_repo::create_custom_theme(
        conn,
        sample_theme("Bad Color", "dark", "#fff; color: red")
    )
    .is_err());
    let mut bad_token = sample_theme("Bad Token", "dark", "#94D1B0");
    bad_token
        .colors
        .insert("--topbar-bg".to_string(), "#000000".to_string());
    assert!(appearance_repo::create_custom_theme(conn, bad_token).is_err());

    // Assign custom theme as active and default_dark_theme_id
    appearance_repo::update_appearance_settings(
        conn,
        UpdateAppearanceInput {
            active_theme_id: Some(created.id.clone()),
            default_dark_theme_id: Some(created.id.clone()),
            ..Default::default()
        },
    )
    .expect("assign custom theme");

    // Changing base from dark -> light resets default_dark_theme_id back to "dark"
    let (updated, appearance_after_flip) = appearance_repo::update_custom_theme(
        conn,
        &created.id,
        sample_theme("Matcha Light", "light", "#3E7659"),
    )
    .expect("update custom theme base");
    assert_eq!(updated.base, "light");
    assert_eq!(appearance_after_flip.default_dark_theme_id, "dark");

    // Reassign to dark base & dark slots, then delete -> falls back active & default_dark to "dark"
    appearance_repo::update_custom_theme(
        conn,
        &created.id,
        sample_theme("Matcha Dark", "dark", "#94D1B0"),
    )
    .expect("switch back to dark");
    appearance_repo::update_appearance_settings(
        conn,
        UpdateAppearanceInput {
            active_theme_id: Some(created.id.clone()),
            default_dark_theme_id: Some(created.id.clone()),
            ..Default::default()
        },
    )
    .expect("reassign dark slots");

    let appearance_after_delete =
        appearance_repo::delete_custom_theme(conn, &created.id).expect("delete custom theme");
    assert_eq!(appearance_after_delete.active_theme_id, "dark");
    assert_eq!(appearance_after_delete.default_dark_theme_id, "dark");
    assert!(appearance_repo::list_custom_themes(conn)
        .unwrap()
        .is_empty());
}

#[test]
fn legacy_focustheme_and_prefs_migration_is_idempotent() {
    let db = Database::open_in_memory().expect("open in-memory db");
    let conn = db.conn();
    let cfg_dir = tempdir().unwrap();
    let data_dir = tempdir().unwrap();

    let themes_dir = cfg_dir.path().join("themes");
    fs::create_dir_all(&themes_dir).unwrap();
    fs::write(
        themes_dir.join("nord.focustheme"),
        r##"{"name":"Nord","author":"Legacy","base":"dark","colors":{"--accent":"#88C0D0"},"swatches":{"--swatch-1":"#5E81AC"}}"##,
    )
    .unwrap();
    fs::write(
        data_dir.path().join("desktop_prefs.json"),
        r#"{"activeTheme":"custom:nord.focustheme","defaultDarkTheme":"custom:nord.focustheme","defaultLightTheme":"light"}"#,
    )
    .unwrap();

    appearance_repo::migrate_legacy_themes_and_prefs(
        conn,
        cfg_dir.path(),
        data_dir.path(),
        false,
        false,
    )
    .expect("first migration");
    appearance_repo::migrate_legacy_themes_and_prefs(
        conn,
        cfg_dir.path(),
        data_dir.path(),
        false,
        false,
    )
    .expect("second migration (idempotent)");

    let themes = appearance_repo::list_custom_themes(conn).expect("list themes");
    assert_eq!(themes.len(), 1);
    assert_eq!(themes[0].id, "custom:nord.focustheme");
    assert_eq!(themes[0].name, "Nord");

    let settings = appearance_repo::get_appearance_settings(conn).expect("get settings");
    assert_eq!(settings.active_theme_id, "custom:nord.focustheme");
    assert_eq!(settings.default_dark_theme_id, "custom:nord.focustheme");
}

#[test]
fn first_launch_sets_light_theme_when_system_is_light() {
    let db = Database::open_in_memory().expect("open in-memory db");
    let conn = db.conn();
    let cfg_dir = tempdir().unwrap();
    let data_dir = tempdir().unwrap();

    appearance_repo::migrate_legacy_themes_and_prefs(
        conn,
        cfg_dir.path(),
        data_dir.path(),
        true,
        true,
    )
    .expect("first launch light");

    let settings = appearance_repo::get_appearance_settings(conn).expect("get settings");
    assert_eq!(settings.active_theme_id, "light");
}

#[test]
fn backup_roundtrip_preserves_db_themes_and_appearance_and_lww_merge() {
    let db1 = Database::open_in_memory().expect("open source db");
    let created = appearance_repo::create_custom_theme_with_id(
        db1.conn(),
        "custom:pastel-sky.focustheme",
        sample_theme("Pastel Sky", "light", "#3F72A3"),
        Some("2026-12-01T10:00:00Z"),
        Some("2026-12-02T10:00:00Z"),
    )
    .expect("create theme");
    appearance_repo::update_appearance_settings(
        db1.conn(),
        UpdateAppearanceInput {
            active_theme_id: Some(created.id.clone()),
            default_light_theme_id: Some(created.id.clone()),
            accent_override: Some(Some("preset:sky".to_string())),
            ui_font: Some("nunito".to_string()),
            density: Some("spacious".to_string()),
            ..Default::default()
        },
    )
    .expect("update source appearance");

    let (themes, active, appearance) =
        appearance_repo::collect_db_themes_and_appearance_for_backup(db1.conn())
            .expect("collect backup appearance");
    assert_eq!(themes.len(), 1);
    assert_eq!(themes[0].filename, "pastel-sky.focustheme");
    assert_eq!(
        themes[0].updated_at.as_deref(),
        Some("2026-12-02T10:00:00Z")
    );
    assert_eq!(active, created.id);
    assert_eq!(appearance.accent_override.as_deref(), Some("preset:sky"));

    let exported = backup_repo::export_backup_json_with_appearance(
        db1.conn(),
        Utc::now(),
        Some(themes),
        Some(active),
        Some(appearance),
    )
    .expect("export backup");

    // Merge mode imports custom theme while leaving local appearance untouched.
    let mut db2 = Database::open_in_memory().expect("open merge target db");
    backup_repo::import_backup_json(db2.conn_mut(), &exported, ImportMode::Merge, Utc::now())
        .expect("merge import");
    let (ext_themes, ext_active, ext_appearance) =
        backup_repo::extract_backup_themes_and_appearance(&exported);
    let merge_appearance_res = appearance_repo::restore_db_themes_and_appearance_from_backup(
        db2.conn(),
        ext_themes.as_deref(),
        ext_active.as_deref(),
        ext_appearance.as_ref(),
        false,
    )
    .expect("merge restore appearance");
    assert!(merge_appearance_res.is_none());
    assert_eq!(
        appearance_repo::list_custom_themes(db2.conn())
            .unwrap()
            .len(),
        1
    );
    let db2_settings = appearance_repo::get_appearance_settings(db2.conn()).unwrap();
    assert_eq!(db2_settings.active_theme_id, "dark");
    assert_eq!(db2_settings.ui_font, "inter");
    assert_eq!(db2_settings.accent_override, None);

    // Replace mode imports custom theme AND restores appearance verbatim.
    let mut db3 = Database::open_in_memory().expect("open replace target db");
    backup_repo::import_backup_json(db3.conn_mut(), &exported, ImportMode::Replace, Utc::now())
        .expect("replace import");
    let replace_appearance_res = appearance_repo::restore_db_themes_and_appearance_from_backup(
        db3.conn(),
        ext_themes.as_deref(),
        ext_active.as_deref(),
        ext_appearance.as_ref(),
        true,
    )
    .expect("replace restore appearance");
    let db3_settings = replace_appearance_res.expect("appearance should be restored");
    assert_eq!(db3_settings.active_theme_id, created.id);
    assert_eq!(db3_settings.default_light_theme_id, created.id);
    assert_eq!(db3_settings.accent_override.as_deref(), Some("preset:sky"));
    assert_eq!(db3_settings.ui_font, "nunito");
    assert_eq!(db3_settings.density, "spacious");

    // LWW on Merge: older, equal, and missing updatedAt keep local; strictly newer wins.
    let older = BackupCustomTheme {
        filename: "pastel-sky.focustheme".to_string(),
        content: r##"{"name":"Older Name","base":"light","colors":{"--accent":"#111111"}}"##
            .to_string(),
        updated_at: Some("2026-12-01T10:00:00Z".to_string()),
    };
    let tied = BackupCustomTheme {
        filename: "pastel-sky.focustheme".to_string(),
        content: r##"{"name":"Tied Name","base":"light","colors":{"--accent":"#222222"}}"##
            .to_string(),
        updated_at: Some("2026-12-02T10:00:00Z".to_string()),
    };
    let missing_ts = BackupCustomTheme {
        filename: "pastel-sky.focustheme".to_string(),
        content: r##"{"name":"No Timestamp","base":"light","colors":{"--accent":"#333333"}}"##
            .to_string(),
        updated_at: None,
    };
    for candidate in [older.clone(), tied, missing_ts] {
        appearance_repo::restore_db_themes_and_appearance_from_backup(
            db2.conn(),
            Some(&[candidate]),
            None,
            None,
            false,
        )
        .expect("merge older/tied/missing");
        assert_eq!(
            appearance_repo::get_custom_theme(db2.conn(), &created.id)
                .unwrap()
                .name,
            "Pastel Sky"
        );
    }

    let newer = BackupCustomTheme {
        filename: "pastel-sky.focustheme".to_string(),
        content: r##"{"name":"Newer Name","base":"light","colors":{"--accent":"#444444"}}"##
            .to_string(),
        updated_at: Some("2026-12-03T10:00:00Z".to_string()),
    };
    appearance_repo::restore_db_themes_and_appearance_from_backup(
        db2.conn(),
        Some(&[newer]),
        None,
        None,
        false,
    )
    .expect("merge newer");
    assert_eq!(
        appearance_repo::get_custom_theme(db2.conn(), &created.id)
            .unwrap()
            .name,
        "Newer Name"
    );

    // Replace updates matching theme IDs even when incoming updatedAt is older (e.g. Undo).
    appearance_repo::restore_db_themes_and_appearance_from_backup(
        db2.conn(),
        Some(&[older]),
        None,
        None,
        true,
    )
    .expect("replace older overwrites matching id");
    assert_eq!(
        appearance_repo::get_custom_theme(db2.conn(), &created.id)
            .unwrap()
            .name,
        "Older Name"
    );
}

#[test]
fn legacy_backup_without_appearance_keeps_local_appearance_and_custom_themes() {
    let mut db = Database::open_in_memory().expect("open db");
    let local_theme = appearance_repo::create_custom_theme_with_id(
        db.conn(),
        "custom:local-only.focustheme",
        sample_theme("Local Only", "dark", "#94D1B0"),
        None,
        None,
    )
    .expect("seed local theme");
    appearance_repo::update_appearance_settings(
        db.conn(),
        UpdateAppearanceInput {
            ui_font: Some("lora".to_string()),
            ..Default::default()
        },
    )
    .expect("seed local ui font");

    let empty_source = Database::open_in_memory().expect("open legacy source db");
    let legacy_json = backup_repo::export_backup_json(empty_source.conn(), Utc::now())
        .expect("export legacy backup without appearance");
    assert!(!legacy_json.contains("\"appearance\""));
    assert!(!legacy_json.contains("\"customThemes\""));

    backup_repo::import_backup_json(db.conn_mut(), &legacy_json, ImportMode::Replace, Utc::now())
        .expect("replace with legacy backup");
    let (ext_themes, ext_active, ext_appearance) =
        backup_repo::extract_backup_themes_and_appearance(&legacy_json);
    assert!(ext_themes.is_none());
    assert!(ext_active.is_none());
    assert!(ext_appearance.is_none());

    appearance_repo::restore_db_themes_and_appearance_from_backup(
        db.conn(),
        ext_themes.as_deref(),
        ext_active.as_deref(),
        ext_appearance.as_ref(),
        true,
    )
    .expect("restore legacy appearance");

    let themes = appearance_repo::list_custom_themes(db.conn()).unwrap();
    assert_eq!(themes.len(), 1);
    assert_eq!(themes[0].id, local_theme.id);
    assert_eq!(
        appearance_repo::get_appearance_settings(db.conn())
            .unwrap()
            .ui_font,
        "lora"
    );
}

#[test]
fn clear_all_local_data_isolation_respects_delete_themes_flag() {
    let mut db = Database::open_in_memory().expect("open db");
    roadmap_repo::create_roadmap(
        db.conn_mut(),
        CreateRoadmapInput {
            subject_id: None,
            name: "Linear Algebra".to_string(),
            description: None,
            color: None,
            icon: None,
            status: None,
            target_days: None,
            default_timer_style: None,
            scratchpad: None,
            is_pinned: false,
            milestones: Vec::new(),
            markdown: None,
        },
    )
    .expect("seed roadmap");
    appearance_repo::create_custom_theme(db.conn(), sample_theme("Keep Me", "dark", "#94D1B0"))
        .expect("seed theme");
    appearance_repo::update_appearance_settings(
        db.conn(),
        UpdateAppearanceInput {
            ui_font: Some("lora".to_string()),
            ..Default::default()
        },
    )
    .expect("seed appearance");

    backup_repo::clear_all_local_data(db.conn_mut(), Utc::now()).expect("clear study data");
    assert!(
        roadmap_repo::list_roadmaps(db.conn(), RoadmapListFilter::All)
            .unwrap()
            .is_empty(),
        "study data must be wiped"
    );
    assert_eq!(
        appearance_repo::list_custom_themes(db.conn())
            .unwrap()
            .len(),
        1,
        "custom themes must stay untouched when delete_themes is false"
    );
    assert_eq!(
        appearance_repo::get_appearance_settings(db.conn())
            .unwrap()
            .ui_font,
        "lora",
        "appearance_settings must stay untouched when delete_themes is false"
    );

    let reset =
        appearance_repo::reset_custom_themes_and_appearance(db.conn()).expect("reset themes");
    assert!(appearance_repo::list_custom_themes(db.conn())
        .unwrap()
        .is_empty());
    assert_eq!(reset.active_theme_id, "dark");
    assert_eq!(reset.ui_font, "inter");
}
