//! Focus v1 (`focus-1.0`) merge and replace backup importer.

use std::collections::HashSet;

use chrono::DateTime;
use rusqlite::{params, Connection, OptionalExtension, ToSql};
use focus_core::streak::parse_timezone;

use crate::db::models::ScheduleRepeat;
use crate::db::timetable_repo::{
    insert_calendar_events_for_source, skipped_dates_from_column, skipped_dates_to_column,
};
use crate::db::{is_valid_http_url, now_utc_rfc3339, to_sqlite_bool, DbError};

use super::{
    map_to_curated_color, wipe_user_tables, BackupImportSummary, BackupSchedule, FocusBackup,
    ImportMode, FOCUS_BACKUP_VERSION,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum RowChange {
    Added,
    Updated,
    Unchanged,
}

impl RowChange {
    fn count(self, added: &mut usize, updated: &mut usize) {
        match self {
            RowChange::Added => *added += 1,
            RowChange::Updated => *updated += 1,
            RowChange::Unchanged => {}
        }
    }
}

/// Inserts a backup row, or overwrites the local row with the same ID when the backup copy has a
/// later `updated_at`. Ties keep the local row. `columns` must start with `id`.
///
/// Existing rows are changed with `UPDATE`, never `INSERT OR REPLACE`, because replacing a parent
/// row would delete or unlink its children.
fn upsert_if_newer(
    tx: &Connection,
    table: &str,
    columns: &[&str],
    values: &[&dyn ToSql],
    incoming_updated_at: &str,
) -> Result<RowChange, DbError> {
    debug_assert_eq!(columns.first(), Some(&"id"));
    debug_assert_eq!(columns.len(), values.len());
    let local_updated_at: Option<String> = tx
        .prepare_cached(&format!("SELECT updated_at FROM {table} WHERE id = ?1"))?
        .query_row(&values[..1], |r| r.get(0))
        .optional()?;

    let (sql, applied) = match local_updated_at {
        None => {
            let slots: Vec<String> = (1..=columns.len()).map(|i| format!("?{i}")).collect();
            (
                format!(
                    "INSERT OR IGNORE INTO {table} ({}) VALUES ({})",
                    columns.join(", "),
                    slots.join(", ")
                ),
                RowChange::Added,
            )
        }
        Some(local) if is_later(incoming_updated_at, &local) => {
            let sets: Vec<String> = columns
                .iter()
                .enumerate()
                .skip(1)
                .map(|(i, col)| format!("{col} = ?{}", i + 1))
                .collect();
            (
                format!(
                    "UPDATE OR IGNORE {table} SET {} WHERE id = ?1",
                    sets.join(", ")
                ),
                RowChange::Updated,
            )
        }
        Some(_) => return Ok(RowChange::Unchanged),
    };
    let changed = tx.prepare_cached(&sql)?.execute(values)?;
    Ok(if changed > 0 {
        applied
    } else {
        RowChange::Unchanged
    })
}

/// The repeat of the local copy of `incoming`, if it still starts on the same date.
fn local_repeat(
    tx: &Connection,
    incoming: &BackupSchedule,
) -> Result<Option<ScheduleRepeat>, DbError> {
    Ok(tx
        .query_row(
            "SELECT repeat_unit, repeat_every, repeat_until FROM schedule
             WHERE id = ?1 AND date = ?2",
            params![incoming.id, incoming.date],
            |r| {
                Ok(ScheduleRepeat::from_columns(
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                ))
            },
        )
        .optional()?
        .flatten())
}

/// The dates the local copy of routine `id` skips.
fn local_skipped_dates(tx: &Connection, id: &str) -> Result<Vec<String>, DbError> {
    let raw: Option<String> = tx
        .query_row(
            "SELECT skipped_dates FROM schedule WHERE id = ?1",
            params![id],
            |r| r.get(0),
        )
        .optional()?;
    Ok(raw.map_or_else(Vec::new, |raw| skipped_dates_from_column(&raw)))
}

/// Compares RFC 3339 instants, since devices may write the same time as `Z` or `+00:00`.
fn is_later(incoming: &str, local: &str) -> bool {
    match (
        DateTime::parse_from_rfc3339(incoming),
        DateTime::parse_from_rfc3339(local),
    ) {
        (Ok(incoming), Ok(local)) => incoming > local,
        (Ok(_), Err(_)) => true,
        (Err(_), _) => false,
    }
}

/// Derives a milestone's status from its topics after a merge. Leaves `updated_at` alone: a merge
/// is not an edit, and a fresh timestamp would beat real edits in later merges.
fn refresh_merged_milestone_status(tx: &Connection, milestone_id: &str) -> Result<(), DbError> {
    tx.execute(
        "WITH stats AS (
             SELECT COUNT(*) AS total,
                    COALESCE(SUM(done), 0) AS done,
                    MAX(COALESCE(completed_at, updated_at)) AS last_done
             FROM topic WHERE milestone_id = ?1
         ), next AS (
             SELECT CASE
                        WHEN done = total THEN 'completed'
                        WHEN done > 0 THEN 'partial'
                        WHEN (SELECT status FROM milestone WHERE id = ?1) = 'missed' THEN 'missed'
                        ELSE 'pending'
                    END AS status,
                    last_done
             FROM stats
         )
         UPDATE milestone
         SET status = (SELECT status FROM next),
             completed_at = CASE
                 WHEN (SELECT status FROM next) = 'completed'
                     THEN COALESCE(completed_at, (SELECT last_done FROM next))
                 ELSE NULL
             END
         WHERE id = ?1 AND (SELECT total FROM stats) > 0",
        params![milestone_id],
    )?;
    Ok(())
}

pub(super) fn import_focus_backup(
    conn: &mut Connection,
    backup: FocusBackup,
    mode: ImportMode,
    before_commit: &mut dyn FnMut() -> Result<(), DbError>,
) -> Result<BackupImportSummary, DbError> {
    let tx = conn.transaction()?;
    if mode == ImportMode::Replace {
        wipe_user_tables(&tx)?;
        let s = &backup.settings;
        let _ = parse_timezone(&s.timezone)?;
        let retention = match s.completed_task_retention.as_str() {
            "next_day" | "after_7_days" | "never" => s.completed_task_retention.as_str(),
            _ => "next_day",
        };
        tx.execute(
            "UPDATE settings
             SET name = ?1, nickname = ?2, avatar_path = ?3, timezone = ?4, time_format = ?5,
                 default_timer_style = ?6, focus_duration_mins = ?7, break_duration_mins = ?8,
                 strict_focus = ?9, timer_increment_mins = ?10, auto_consume_freeze = ?11,
                 auto_start_pomodoro = ?12, show_quote = ?13, custom_quote_text = ?14,
                 custom_quote_author = ?15, dashboard_metric = ?16, daily_goal_minutes = ?17,
                 yearly_goal_hours = ?18, completed_task_retention = ?19, updated_at = ?20",
            params![
                s.name,
                s.nickname,
                s.avatar_path,
                s.timezone,
                s.time_format,
                s.default_timer_style,
                s.focus_duration_mins,
                s.break_duration_mins,
                to_sqlite_bool(s.strict_focus),
                s.timer_increment_mins,
                to_sqlite_bool(s.auto_consume_freeze),
                to_sqlite_bool(s.auto_start_pomodoro),
                to_sqlite_bool(s.show_quote),
                s.custom_quote_text,
                s.custom_quote_author,
                s.dashboard_metric,
                s.daily_goal_minutes,
                s.yearly_goal_hours,
                retention,
                now_utc_rfc3339(),
            ],
        )?;
    }

    let mut rows_updated = 0_usize;
    let mut touched_milestones: HashSet<String> = HashSet::new();

    let mut subjects_imported = 0_usize;
    for s in &backup.subjects {
        let color = map_to_curated_color(Some(&s.color));
        upsert_if_newer(
            &tx,
            "subject",
            &["id", "name", "color", "icon", "created_at", "updated_at"],
            params![s.id, s.name, color, s.icon, s.created_at, s.updated_at],
            &s.updated_at,
        )?
        .count(&mut subjects_imported, &mut rows_updated);
    }

    let mut roadmaps_imported = 0_usize;
    let mut milestones_imported = 0_usize;
    let mut topics_imported = 0_usize;

    for detail in &backup.roadmaps {
        let rm = &detail.roadmap;
        let color = map_to_curated_color(Some(&rm.color));
        upsert_if_newer(
            &tx,
            "roadmap",
            &[
                "id",
                "subject_id",
                "name",
                "description",
                "color",
                "icon",
                "status",
                "target_days",
                "default_timer_style",
                "scratchpad",
                "is_pinned",
                "archived_at",
                "created_at",
                "updated_at",
            ],
            params![
                rm.id,
                rm.subject_id,
                rm.name,
                rm.description,
                color,
                rm.icon,
                rm.status,
                rm.target_days,
                rm.default_timer_style,
                rm.scratchpad,
                to_sqlite_bool(rm.is_pinned),
                rm.archived_at,
                rm.created_at,
                rm.updated_at,
            ],
            &rm.updated_at,
        )?
        .count(&mut roadmaps_imported, &mut rows_updated);

        for ms in &detail.milestones {
            let ms_change = upsert_if_newer(
                &tx,
                "milestone",
                &[
                    "id",
                    "roadmap_id",
                    "day_number",
                    "title",
                    "objective",
                    "status",
                    "completed_at",
                    "duration_days",
                    "created_at",
                    "updated_at",
                ],
                params![
                    ms.id,
                    ms.roadmap_id,
                    ms.day_number,
                    ms.title,
                    ms.objective,
                    ms.status,
                    ms.completed_at,
                    ms.duration_days,
                    ms.created_at,
                    ms.updated_at,
                ],
                &ms.updated_at,
            )?;
            ms_change.count(&mut milestones_imported, &mut rows_updated);
            if ms_change != RowChange::Unchanged {
                touched_milestones.insert(ms.id.clone());
            }

            for t in &ms.topics {
                let resources_json =
                    serde_json::to_string(&t.resources).unwrap_or_else(|_| "[]".to_string());
                let previous_milestone: Option<String> = tx
                    .prepare_cached("SELECT milestone_id FROM topic WHERE id = ?1")?
                    .query_row(params![t.id], |r| r.get(0))
                    .optional()?;
                let t_change = upsert_if_newer(
                    &tx,
                    "topic",
                    &[
                        "id",
                        "milestone_id",
                        "title",
                        "done",
                        "position",
                        "completed_at",
                        "notes_markdown",
                        "resources_json",
                        "created_at",
                        "updated_at",
                    ],
                    params![
                        t.id,
                        t.milestone_id,
                        t.title,
                        to_sqlite_bool(t.done),
                        t.position,
                        t.completed_at,
                        t.notes_markdown,
                        resources_json,
                        t.created_at,
                        t.updated_at,
                    ],
                    &t.updated_at,
                )?;
                t_change.count(&mut topics_imported, &mut rows_updated);
                if t_change != RowChange::Unchanged {
                    touched_milestones.insert(t.milestone_id.clone());
                    touched_milestones.extend(previous_milestone);
                }
            }
        }

        for res in &detail.resources {
            if !is_valid_http_url(&res.url) {
                continue;
            }
            // Resources are not counted in the summary, as before.
            let mut resources_added = 0_usize;
            upsert_if_newer(
                &tx,
                "resource",
                &[
                    "id",
                    "roadmap_id",
                    "title",
                    "url",
                    "type",
                    "created_at",
                    "updated_at",
                ],
                params![
                    res.id,
                    res.roadmap_id,
                    res.title,
                    res.url,
                    res.resource_type,
                    res.created_at,
                    res.updated_at,
                ],
                &res.updated_at,
            )?
            .count(&mut resources_added, &mut rows_updated);
        }
    }

    // A replaced database is restored exactly as saved; only a merge can mix topics from two sides.
    if mode == ImportMode::Merge {
        for milestone_id in &touched_milestones {
            refresh_merged_milestone_status(&tx, milestone_id)?;
        }
    }

    let mut sessions_imported = 0_usize;
    for sess in &backup.sessions {
        upsert_if_newer(
            &tx,
            "session",
            &[
                "id",
                "roadmap_id",
                "subject_id",
                "topic_id",
                "title",
                "mode",
                "duration_minutes",
                "interruptions",
                "notes",
                "local_date",
                "created_at",
                "updated_at",
            ],
            params![
                sess.id,
                sess.roadmap_id,
                sess.subject_id,
                sess.topic_id,
                sess.title,
                sess.mode,
                sess.duration_minutes,
                sess.interruptions,
                sess.notes,
                sess.local_date,
                sess.created_at,
                sess.updated_at,
            ],
            &sess.updated_at,
        )?
        .count(&mut sessions_imported, &mut rows_updated);
    }

    let mut schedules_imported = 0_usize;
    for sc in &backup.schedules {
        // An app that cannot store a repeat must not remove it by editing the routine.
        let repeat = match &sc.repeat {
            Some(repeat) => repeat.clone(),
            None => local_repeat(&tx, sc)?,
        };
        let skipped_dates = match &sc.skipped_dates {
            Some(dates) => dates.clone(),
            None => local_skipped_dates(&tx, &sc.id)?,
        };
        // A repeat this version cannot read leaves the routine on its first date.
        let start = sc.date.as_deref().and_then(|d| d.parse().ok());
        let repeat = repeat.filter(|r| start.is_some_and(|start| r.rule(start).is_some()));
        upsert_if_newer(
            &tx,
            "schedule",
            &[
                "id",
                "roadmap_id",
                "title",
                "kind",
                "day_of_week",
                "date",
                "start_time",
                "end_time",
                "color",
                "created_at",
                "updated_at",
                "repeat_unit",
                "repeat_every",
                "repeat_until",
                "skipped_dates",
            ],
            params![
                sc.id,
                sc.roadmap_id,
                sc.title,
                sc.kind,
                sc.day_of_week,
                sc.date,
                sc.start_time,
                sc.end_time,
                sc.color,
                sc.created_at,
                sc.updated_at,
                repeat.as_ref().map(|r| &r.unit),
                repeat.as_ref().map(|r| r.every),
                repeat.as_ref().and_then(|r| r.until.as_ref()),
                skipped_dates_to_column(&skipped_dates),
            ],
            &sc.updated_at,
        )?
        .count(&mut schedules_imported, &mut rows_updated);
    }

    for comp in &backup.schedule_completions {
        tx.execute(
            "INSERT OR IGNORE INTO schedule_completion
                (id, schedule_id, date, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                comp.id,
                comp.schedule_id,
                comp.date,
                comp.created_at,
                comp.updated_at
            ],
        )?;
    }

    let mut one_off_tasks_imported = 0_usize;
    for task in &backup.one_off_tasks {
        upsert_if_newer(
            &tx,
            "one_off_task",
            &[
                "id",
                "title",
                "date",
                "time",
                "completed_at",
                "created_at",
                "updated_at",
            ],
            params![
                task.id,
                task.title,
                task.date,
                task.time,
                task.completed_at,
                task.created_at,
                task.updated_at,
            ],
            &task.updated_at,
        )?
        .count(&mut one_off_tasks_imported, &mut rows_updated);
    }

    let mut calendar_sources_imported = 0_usize;
    let tz = parse_timezone(&backup.settings.timezone).unwrap_or(chrono_tz::Tz::UTC);
    let now = now_utc_rfc3339();
    for cal in &backup.calendar_sources {
        let parsed = cal
            .raw_ics
            .as_deref()
            .and_then(|raw| focus_core::calendar::parse_ics(raw).ok());
        // Never swap a working local feed for a missing or unreadable one.
        let local_raw_ics: Option<String> = if parsed.is_none() {
            tx.query_row(
                "SELECT raw_ics FROM calendar_source WHERE id = ?1",
                params![cal.id],
                |r| r.get(0),
            )
            .optional()?
            .flatten()
        } else {
            None
        };
        let raw_ics = local_raw_ics.as_ref().or(cal.raw_ics.as_ref());
        let change = upsert_if_newer(
            &tx,
            "calendar_source",
            &[
                "id",
                "name",
                "source_kind",
                "ical_url",
                "raw_ics",
                "color",
                "active",
                "last_synced_at",
                "created_at",
                "updated_at",
            ],
            params![
                cal.id,
                cal.name,
                cal.source_kind,
                cal.ical_url,
                raw_ics,
                map_to_curated_color(Some(&cal.color)),
                to_sqlite_bool(cal.active),
                cal.last_synced_at,
                cal.created_at,
                cal.updated_at,
            ],
            &cal.updated_at,
        )?;
        change.count(&mut calendar_sources_imported, &mut rows_updated);
        if change == RowChange::Unchanged {
            continue;
        }
        if let Some(parsed) = parsed {
            tx.execute(
                "DELETE FROM calendar_event WHERE calendar_source_id = ?1",
                params![cal.id],
            )?;
            let _ = insert_calendar_events_for_source(&tx, &cal.id, &parsed, tz, &now);
        }
    }

    for frz in &backup.freeze_events {
        tx.execute(
            "INSERT OR IGNORE INTO freeze_event
                (id, used_for_date, freezes_used, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                frz.id,
                frz.used_for_date,
                frz.freezes_used,
                frz.created_at,
                frz.updated_at,
            ],
        )?;
    }

    if backup.streak_policy_history.is_empty() {
        tx.execute(
            "INSERT OR IGNORE INTO streak_policy_history
                (id, effective_from, streak_mode, min_daily_minutes, rest_weekdays_json, created_at)
             VALUES ('baseline', '1970-01-01', 'standard', 15, '[]', '1970-01-01T00:00:00Z')",
            [],
        )?;
    } else {
        for pol in &backup.streak_policy_history {
            let rest_json = serde_json::to_string(&pol.rest_weekdays)
                .map_err(|e| DbError::Validation(format!("invalid rest_weekdays: {e}")))?;
            let min_mins = pol.min_daily_minutes.max(10);
            let mode = match pol.streak_mode.as_str() {
                "standard" | "strict" | "flexible" => pol.streak_mode.as_str(),
                _ => "standard",
            };
            tx.execute(
                "INSERT OR IGNORE INTO streak_policy_history
                    (id, effective_from, streak_mode, min_daily_minutes, rest_weekdays_json, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    pol.id,
                    pol.effective_from,
                    mode,
                    min_mins,
                    rest_json,
                    pol.created_at,
                ],
            )?;
        }
    }

    before_commit()?;
    tx.commit()?;

    Ok(BackupImportSummary {
        format: FOCUS_BACKUP_VERSION.to_string(),
        mode: match mode {
            ImportMode::Merge => "merge".to_string(),
            ImportMode::Replace => "replace".to_string(),
        },
        subjects_imported,
        roadmaps_imported,
        milestones_imported,
        topics_imported,
        sessions_imported,
        schedules_imported,
        one_off_tasks_imported,
        calendar_sources_imported,
        rows_updated,
    })
}
