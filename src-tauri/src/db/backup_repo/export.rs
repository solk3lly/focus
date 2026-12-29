//! JSON backup serialization and Markdown roadmap export.

use chrono::{DateTime, Utc};
use rusqlite::Connection;
use focus_core::parser::{escape_table_cell, escape_topic_cell};

use crate::db::appearance_repo::BackupAppearanceSettings;
use crate::db::models::{RoadmapListFilter, ScheduleRepeat, SessionRecord, SubjectRecord};
use crate::db::roadmap_repo::{get_roadmap, list_roadmaps};
use crate::db::settings_repo::{get_settings, list_streak_policy_records};
use crate::db::timetable_repo::skipped_dates_from_column;
use crate::db::{from_sqlite_bool, DbError};
use crate::desktop::BackupCustomTheme;

use super::{
    BackupCalendarSource, BackupFreezeEvent, BackupOneOffTask, BackupSchedule,
    BackupScheduleCompletion, FocusBackup, FOCUS_BACKUP_VERSION,
};

/// Exports the full local SQLite database into a portable JSON string.
pub fn export_backup_json(conn: &Connection, now_utc: DateTime<Utc>) -> Result<String, DbError> {
    export_backup_json_with_themes(conn, now_utc, None, None)
}

/// Exports the SQLite database plus optional custom `.focustheme` packs and `active_theme`.
pub fn export_backup_json_with_themes(
    conn: &Connection,
    now_utc: DateTime<Utc>,
    custom_themes: Option<Vec<BackupCustomTheme>>,
    active_theme: Option<String>,
) -> Result<String, DbError> {
    export_backup_json_with_appearance(conn, now_utc, custom_themes, active_theme, None)
}

/// Exports the SQLite database plus optional custom themes, `active_theme`, and `appearance`.
pub fn export_backup_json_with_appearance(
    conn: &Connection,
    now_utc: DateTime<Utc>,
    custom_themes: Option<Vec<BackupCustomTheme>>,
    active_theme: Option<String>,
    appearance: Option<BackupAppearanceSettings>,
) -> Result<String, DbError> {
    let tx = conn.unchecked_transaction()?;
    let conn: &Connection = &tx;
    let settings = get_settings(conn)?;

    let mut subj_stmt = conn.prepare(
        "SELECT id, name, color, icon, created_at, updated_at FROM subject ORDER BY created_at ASC",
    )?;
    let subjects = subj_stmt
        .query_map([], |r| {
            Ok(SubjectRecord {
                id: r.get(0)?,
                name: r.get(1)?,
                color: r.get(2)?,
                icon: r.get(3)?,
                created_at: r.get(4)?,
                updated_at: r.get(5)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let summaries = list_roadmaps(conn, RoadmapListFilter::All)?;
    let mut roadmaps = Vec::with_capacity(summaries.len());
    for s in summaries {
        roadmaps.push(get_roadmap(conn, &s.id)?);
    }

    let mut sess_stmt = conn.prepare(
        "SELECT id, roadmap_id, subject_id, topic_id, title, mode, duration_minutes,
                interruptions, notes, local_date, created_at, updated_at
         FROM session
         ORDER BY created_at ASC",
    )?;
    let sessions = sess_stmt
        .query_map([], |r| {
            Ok(SessionRecord {
                id: r.get(0)?,
                roadmap_id: r.get(1)?,
                subject_id: r.get(2)?,
                topic_id: r.get(3)?,
                title: r.get(4)?,
                mode: r.get(5)?,
                duration_minutes: r.get(6)?,
                interruptions: r.get(7)?,
                notes: r.get(8)?,
                local_date: r.get(9)?,
                created_at: r.get(10)?,
                updated_at: r.get(11)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut sc_stmt = conn.prepare(
        "SELECT id, roadmap_id, title, kind, day_of_week, date, start_time, end_time,
                color, created_at, updated_at, repeat_unit, repeat_every, repeat_until,
                skipped_dates
         FROM schedule
         ORDER BY created_at ASC",
    )?;
    let schedules = sc_stmt
        .query_map([], |r| {
            Ok(BackupSchedule {
                id: r.get(0)?,
                roadmap_id: r.get(1)?,
                title: r.get(2)?,
                kind: r.get(3)?,
                day_of_week: r.get(4)?,
                date: r.get(5)?,
                repeat: Some(ScheduleRepeat::from_columns(
                    r.get(11)?,
                    r.get(12)?,
                    r.get(13)?,
                )),
                skipped_dates: Some(skipped_dates_from_column(&r.get::<_, String>(14)?)),
                start_time: r.get(6)?,
                end_time: r.get(7)?,
                color: r.get(8)?,
                created_at: r.get(9)?,
                updated_at: r.get(10)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut comp_stmt = conn
        .prepare("SELECT id, schedule_id, date, created_at, updated_at FROM schedule_completion")?;
    let schedule_completions = comp_stmt
        .query_map([], |r| {
            Ok(BackupScheduleCompletion {
                id: r.get(0)?,
                schedule_id: r.get(1)?,
                date: r.get(2)?,
                created_at: r.get(3)?,
                updated_at: r.get(4)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut one_off_stmt = conn.prepare(
        "SELECT id, title, date, time, completed_at, created_at, updated_at
         FROM one_off_task
         ORDER BY created_at ASC",
    )?;
    let one_off_tasks = one_off_stmt
        .query_map([], |r| {
            Ok(BackupOneOffTask {
                id: r.get(0)?,
                title: r.get(1)?,
                date: r.get(2)?,
                time: r.get(3)?,
                completed_at: r.get(4)?,
                created_at: r.get(5)?,
                updated_at: r.get(6)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut cal_stmt = conn.prepare(
        "SELECT id, name, source_kind, ical_url, raw_ics, color, active,
                last_synced_at, created_at, updated_at
         FROM calendar_source
         ORDER BY created_at ASC",
    )?;
    let calendar_sources = cal_stmt
        .query_map([], |r| {
            Ok(BackupCalendarSource {
                id: r.get(0)?,
                name: r.get(1)?,
                source_kind: r.get(2)?,
                ical_url: r.get(3)?,
                raw_ics: r.get(4)?,
                color: r.get(5)?,
                active: from_sqlite_bool(r.get::<_, i64>(6)?),
                last_synced_at: r.get(7)?,
                created_at: r.get(8)?,
                updated_at: r.get(9)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut frz_stmt = conn.prepare(
        "SELECT id, used_for_date, freezes_used, created_at, updated_at
         FROM freeze_event
         ORDER BY used_for_date ASC",
    )?;
    let freeze_events = frz_stmt
        .query_map([], |r| {
            Ok(BackupFreezeEvent {
                id: r.get(0)?,
                used_for_date: r.get(1)?,
                freezes_used: r.get(2)?,
                created_at: r.get(3)?,
                updated_at: r.get(4)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let streak_policy_history = list_streak_policy_records(conn)?;

    let backup = FocusBackup {
        version: FOCUS_BACKUP_VERSION.to_string(),
        exported_at: now_utc.to_rfc3339(),
        settings,
        subjects,
        roadmaps,
        sessions,
        schedules,
        schedule_completions,
        one_off_tasks,
        calendar_sources,
        freeze_events,
        streak_policy_history,
        custom_themes,
        active_theme,
        appearance,
    };

    serde_json::to_string_pretty(&backup)
        .map_err(|e| DbError::Validation(format!("failed serializing backup: {e}")))
}

/// Exports a single roadmap's milestones and topics as a Markdown table compatible
/// with `parse_markdown_table`. Without `with_progress` every topic is left unticked.
pub fn export_roadmap_markdown(
    conn: &Connection,
    roadmap_id: &str,
    with_progress: bool,
) -> Result<String, DbError> {
    let detail = get_roadmap(conn, roadmap_id)?;
    let mut out = format!("# {}\n\n", detail.roadmap.name);
    if let Some(ref desc) = detail.roadmap.description {
        if !desc.trim().is_empty() {
            out.push_str(desc.trim());
            out.push_str("\n\n");
        }
    }
    out.push_str("| Day | Milestone | Objective | Topics | Duration |\n");
    out.push_str("| --- | --- | --- | --- | --- |\n");

    for ms in &detail.milestones {
        let topics_cell = if ms.topics.is_empty() {
            String::new()
        } else {
            ms.topics
                .iter()
                .map(|t| {
                    let prefix = if t.done && with_progress {
                        "[x]"
                    } else {
                        "[ ]"
                    };
                    format!("{prefix} {}", escape_topic_cell(&t.title))
                })
                .collect::<Vec<_>>()
                .join("; ")
        };
        out.push_str(&format!(
            "| {} | {} | {} | {} | {} |\n",
            ms.day_number,
            escape_table_cell(&ms.title),
            escape_table_cell(ms.objective.as_deref().unwrap_or("")),
            topics_cell,
            ms.duration_days,
        ));
    }

    Ok(out)
}
