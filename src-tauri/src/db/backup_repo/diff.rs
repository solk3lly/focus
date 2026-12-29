//! Non-mutating restore diff preview comparing local SQLite counts against a backup JSON.

use rusqlite::Connection;
use serde_json::Value;

use crate::db::DbError;

use super::{FocusBackup, RestoreCounts, RestoreDiffPreview, FOCUS_BACKUP_VERSION};

fn count_table(conn: &Connection, table: &str) -> Result<usize, DbError> {
    let sql = format!("SELECT COUNT(*) FROM {table}");
    let count: i64 = conn.query_row(&sql, [], |r| r.get(0))?;
    Ok(count.max(0) as usize)
}

/// Computes local SQLite vs. snapshot entity counts without mutating the database.
pub fn preview_restore_diff(
    conn: &Connection,
    raw_json: &str,
    snapshot_name: Option<String>,
    local_custom_themes: usize,
) -> Result<RestoreDiffPreview, DbError> {
    let local = RestoreCounts {
        roadmaps: count_table(conn, "roadmap")?,
        topics: count_table(conn, "topic")?,
        sessions: count_table(conn, "session")?,
        schedules: count_table(conn, "schedule")?,
        one_off_tasks: count_table(conn, "one_off_task")?,
        custom_themes: local_custom_themes,
    };

    let root: Value = serde_json::from_str(raw_json)
        .map_err(|e| DbError::Validation(format!("invalid backup JSON: {e}")))?;

    if root.get("version").and_then(|v| v.as_str()) != Some(FOCUS_BACKUP_VERSION) {
        return Err(DbError::Validation(
            "unrecognized backup JSON format (expected focus-1.0)".into(),
        ));
    }

    let backup: FocusBackup = serde_json::from_value(root)
        .map_err(|e| DbError::Validation(format!("invalid Focus backup schema: {e}")))?;
    let topics = backup
        .roadmaps
        .iter()
        .flat_map(|rm| rm.milestones.iter())
        .map(|ms| ms.topics.len())
        .sum();
    let snapshot = RestoreCounts {
        roadmaps: backup.roadmaps.len(),
        topics,
        sessions: backup.sessions.len(),
        schedules: backup.schedules.len(),
        one_off_tasks: backup.one_off_tasks.len(),
        custom_themes: backup.custom_themes.as_ref().map_or(0, Vec::len),
    };

    let warns_fewer_data = snapshot.roadmaps < local.roadmaps || snapshot.sessions < local.sessions;

    Ok(RestoreDiffPreview {
        snapshot_name,
        format: FOCUS_BACKUP_VERSION.to_string(),
        local,
        snapshot,
        warns_fewer_data,
    })
}
