//! Portable JSON backup export/import and Markdown roadmap export.
//!
//! Intentionally imports zero Tauri types so all backup/restore logic is directly
//! testable against in-memory SQLite databases.

mod diff;
mod export;
mod import_v1;

use chrono::{DateTime, Utc};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::desktop::BackupCustomTheme;

use super::appearance_repo::BackupAppearanceSettings;
use super::models::{
    deserialize_double_option, RoadmapDetail, ScheduleRepeat, SessionRecord, SettingsRecord,
    StreakPolicyRecord, SubjectRecord,
};
use super::{
    normalize_curated_color, DbError, CURATED_ROADMAP_COLORS, DEFAULT_ROADMAP_COLOR,
};

pub use diff::preview_restore_diff;
pub use export::{
    export_backup_json, export_backup_json_with_appearance, export_backup_json_with_themes,
    export_roadmap_markdown,
};

pub const FOCUS_BACKUP_VERSION: &str = "focus-1.0";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ImportMode {
    Merge,
    Replace,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreCounts {
    pub roadmaps: usize,
    pub topics: usize,
    pub sessions: usize,
    pub schedules: usize,
    pub one_off_tasks: usize,
    pub custom_themes: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreDiffPreview {
    pub snapshot_name: Option<String>,
    pub format: String,
    pub local: RestoreCounts,
    pub snapshot: RestoreCounts,
    pub warns_fewer_data: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupImportSummary {
    pub format: String,
    pub mode: String,
    pub subjects_imported: usize,
    pub roadmaps_imported: usize,
    pub milestones_imported: usize,
    pub topics_imported: usize,
    pub sessions_imported: usize,
    pub schedules_imported: usize,
    pub one_off_tasks_imported: usize,
    pub calendar_sources_imported: usize,
    /// Existing rows replaced by a newer copy from the backup (`Merge` only).
    #[serde(default)]
    pub rows_updated: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(self) struct FocusBackup {
    pub(self) version: String,
    pub(self) exported_at: String,
    pub(self) settings: SettingsRecord,
    pub(self) subjects: Vec<SubjectRecord>,
    pub(self) roadmaps: Vec<RoadmapDetail>,
    pub(self) sessions: Vec<SessionRecord>,
    pub(self) schedules: Vec<BackupSchedule>,
    pub(self) schedule_completions: Vec<BackupScheduleCompletion>,
    pub(self) one_off_tasks: Vec<BackupOneOffTask>,
    pub(self) calendar_sources: Vec<BackupCalendarSource>,
    pub(self) freeze_events: Vec<BackupFreezeEvent>,
    #[serde(default)]
    pub(self) streak_policy_history: Vec<StreakPolicyRecord>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(self) custom_themes: Option<Vec<BackupCustomTheme>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(self) active_theme: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(self) appearance: Option<BackupAppearanceSettings>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(self) struct BackupSchedule {
    pub(self) id: String,
    pub(self) roadmap_id: Option<String>,
    pub(self) title: String,
    pub(self) kind: String,
    pub(self) day_of_week: Option<i64>,
    pub(self) date: Option<String>,
    /// Always written, so that a missing key means the app that wrote it cannot store a repeat.
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub(self) repeat: Option<Option<ScheduleRepeat>>,
    /// Always written too, for the same reason.
    #[serde(default)]
    pub(self) skipped_dates: Option<Vec<String>>,
    pub(self) start_time: String,
    pub(self) end_time: String,
    pub(self) color: Option<String>,
    pub(self) created_at: String,
    pub(self) updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(self) struct BackupScheduleCompletion {
    pub(self) id: String,
    pub(self) schedule_id: String,
    pub(self) date: String,
    pub(self) created_at: String,
    pub(self) updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(self) struct BackupOneOffTask {
    pub(self) id: String,
    pub(self) title: String,
    pub(self) date: String,
    pub(self) time: Option<String>,
    pub(self) completed_at: Option<String>,
    pub(self) created_at: String,
    pub(self) updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(self) struct BackupCalendarSource {
    pub(self) id: String,
    pub(self) name: String,
    pub(self) source_kind: String,
    pub(self) ical_url: Option<String>,
    pub(self) raw_ics: Option<String>,
    pub(self) color: String,
    pub(self) active: bool,
    pub(self) last_synced_at: Option<String>,
    pub(self) created_at: String,
    pub(self) updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(self) struct BackupFreezeEvent {
    pub(self) id: String,
    pub(self) used_for_date: String,
    pub(self) freezes_used: i64,
    pub(self) created_at: String,
    pub(self) updated_at: String,
}

/// Extracts optional `custom_themes`, `active_theme`, and `appearance` from a backup JSON string.
pub fn extract_backup_themes_and_appearance(
    raw_json: &str,
) -> (
    Option<Vec<BackupCustomTheme>>,
    Option<String>,
    Option<BackupAppearanceSettings>,
) {
    let Ok(parsed) = serde_json::from_str::<FocusBackup>(raw_json) else {
        return (None, None, None);
    };
    (parsed.custom_themes, parsed.active_theme, parsed.appearance)
}

/// Extracts optional `custom_themes` and `active_theme` from a backup JSON string.
pub fn extract_backup_themes(raw_json: &str) -> (Option<Vec<BackupCustomTheme>>, Option<String>) {
    let (themes, active, _appearance) = extract_backup_themes_and_appearance(raw_json);
    (themes, active)
}

/// Imports a Focus backup (`focus-1.0`).
pub fn import_backup_json(
    conn: &mut Connection,
    raw_json: &str,
    mode: ImportMode,
    now_utc: DateTime<Utc>,
) -> Result<BackupImportSummary, DbError> {
    import_backup_json_guarded(conn, raw_json, mode, now_utc, &mut || Ok(()))
}

/// Same as [`import_backup_json`], but runs `before_commit` once the whole import has succeeded
/// and before it becomes permanent. An error from `before_commit` rolls the import back.
pub fn import_backup_json_guarded(
    conn: &mut Connection,
    raw_json: &str,
    mode: ImportMode,
    _now_utc: DateTime<Utc>,
    before_commit: &mut dyn FnMut() -> Result<(), DbError>,
) -> Result<BackupImportSummary, DbError> {
    let val: Value = serde_json::from_str(raw_json)
        .map_err(|e| DbError::Validation(format!("invalid JSON backup: {e}")))?;

    let version = val
        .get("version")
        .and_then(|v| v.as_str())
        .unwrap_or_default();

    if version == FOCUS_BACKUP_VERSION {
        let parsed: FocusBackup = serde_json::from_value(val)
            .map_err(|e| DbError::Validation(format!("invalid Focus backup schema: {e}")))?;
        import_v1::import_focus_backup(conn, parsed, mode, before_commit)
    } else {
        Err(DbError::Validation(
            "unrecognized backup format (expected focus-1.0)".into(),
        ))
    }
}

// NOTE (Domain Isolation): `appearance_settings` and `custom_theme` live in dedicated
// SQLite tables separate from study data. `wipe_user_tables` MUST NOT delete or reset
// them; they are cleared only when the user explicitly opts into "Also delete custom
// themes" in Clear all data (`appearance_repo::reset_custom_themes_and_appearance`).
pub(self) fn wipe_user_tables(tx: &Connection) -> Result<(), DbError> {
    tx.execute_batch(
        "DELETE FROM timer_checkpoint;
         DELETE FROM schedule_completion;
         DELETE FROM schedule;
         DELETE FROM one_off_task;
         DELETE FROM calendar_event;
         DELETE FROM calendar_source;
         DELETE FROM session;
         DELETE FROM freeze_event;
         DELETE FROM streak_policy_history;
         DELETE FROM resource;
         DELETE FROM topic;
         DELETE FROM milestone;
         DELETE FROM roadmap;
         DELETE FROM subject;",
    )?;
    Ok(())
}

/// Wipes all user study data, schedules, roadmaps, sessions, and streak policy history,
/// resetting `settings` columns to clean defaults (zero schema changes).
///
/// NOTE (Domain Isolation): Does NOT touch `appearance_settings` or `custom_theme`.
pub fn clear_all_local_data(conn: &mut Connection, now_utc: DateTime<Utc>) -> Result<(), DbError> {
    let now = now_utc.to_rfc3339();
    let tx = conn.transaction()?;
    wipe_user_tables(&tx)?;
    tx.execute(
        "UPDATE settings
         SET name = NULL,
             nickname = NULL,
             avatar_path = NULL,
             time_format = '12h',
             default_timer_style = 'focus',
             focus_duration_mins = 25,
             break_duration_mins = 5,
             strict_focus = 0,
             timer_increment_mins = 10,
             auto_consume_freeze = 1,
             auto_start_pomodoro = 0,
             show_quote = 1,
             custom_quote_text = NULL,
             custom_quote_author = NULL,
             dashboard_metric = 'topics',
             daily_goal_minutes = 60,
             yearly_goal_hours = 500,
             completed_task_retention = 'next_day',
             updated_at = ?1",
        params![now],
    )?;
    tx.commit()?;
    Ok(())
}

pub(self) fn map_to_curated_color(raw: Option<&str>) -> String {
    if let Some(c) = raw {
        if let Ok(curated) = normalize_curated_color(c) {
            return curated;
        }
        let sum: usize = c.bytes().map(usize::from).sum();
        return CURATED_ROADMAP_COLORS[sum % CURATED_ROADMAP_COLORS.len()].to_string();
    }
    DEFAULT_ROADMAP_COLOR.to_string()
}
