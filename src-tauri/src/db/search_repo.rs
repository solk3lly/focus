//! Global SQLite FTS5 full-text search across notes, scratchpads, resources,
//! roadmaps (active & archived), topics, tasks, timetable routines, and sessions.

use std::collections::HashSet;

use rusqlite::{params, Connection, OptionalExtension};

use super::models::{GlobalSearchResult, TopicResource};
use super::{from_sqlite_bool, DbError};

const WEEKDAY_NAMES: [&str; 7] = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/// Converts raw user text into a safe FTS5 prefix-match query string.
/// Strips FTS5 operators/punctuation so inputs like `C++`, `O(n)`, or `a:b` never fail.
fn build_fts_query(raw: &str) -> Option<String> {
    let mut terms = Vec::new();
    let mut current = String::new();
    for ch in raw.chars() {
        if ch.is_alphanumeric() || ch == '_' {
            current.push(ch);
        } else if !current.is_empty() {
            terms.push(std::mem::take(&mut current));
        }
    }
    if !current.is_empty() {
        terms.push(current);
    }
    if terms.is_empty() {
        return None;
    }
    Some(
        terms
            .into_iter()
            .take(12)
            .map(|t| format!("\"{}\"*", t.replace('"', "\"\"")))
            .collect::<Vec<_>>()
            .join(" "),
    )
}

/// Searches all indexed Focus content via SQLite FTS5 with BM25 ranking and snippets.
pub fn global_search(
    conn: &Connection,
    raw_query: &str,
    limit: usize,
) -> Result<Vec<GlobalSearchResult>, DbError> {
    let Some(fts_query) = build_fts_query(raw_query) else {
        return Ok(Vec::new());
    };
    let max_results = limit.clamp(1, 100);
    // Fetch a bit extra so we can deduplicate or drop stale entries cleanly.
    let sql_limit = (max_results * 2).min(160) as i64;
    let query_lower = raw_query.trim().to_ascii_lowercase();

    let mut stmt = conn.prepare(
        "SELECT kind, entity_id, roadmap_id,
                snippet(search_index, 5, '', '', '…', 18) AS body_snip
         FROM search_index
         WHERE search_index MATCH ?1
         ORDER BY bm25(search_index, 1.0, 1.0, 1.0, 8.0, 3.0, 1.5)
         LIMIT ?2",
    )?;
    let hits = stmt
        .query_map(params![fts_query, sql_limit], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, Option<String>>(3)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut out = Vec::with_capacity(max_results);
    let mut seen: HashSet<(String, String)> = HashSet::new();

    for (kind, entity_id, _roadmap_id, body_snip) in hits {
        if out.len() >= max_results {
            break;
        }
        if !seen.insert((kind.clone(), entity_id.clone())) {
            continue;
        }
        let clean_snip = body_snip
            .map(|s| s.split_whitespace().collect::<Vec<_>>().join(" "))
            .filter(|s| !s.is_empty());

        let hydrated = match kind.as_str() {
            "roadmap" => hydrate_roadmap(conn, &entity_id, false, clean_snip)?,
            "roadmap_scratchpad" => hydrate_roadmap(conn, &entity_id, true, clean_snip)?,
            "topic" => hydrate_topic(conn, &entity_id, false, clean_snip, &query_lower)?,
            "topic_note" => hydrate_topic(conn, &entity_id, true, clean_snip, &query_lower)?,
            "resource" => hydrate_resource(conn, &entity_id)?,
            "task" => hydrate_task(conn, &entity_id)?,
            "schedule" => hydrate_schedule(conn, &entity_id)?,
            "session" => hydrate_session(conn, &entity_id, clean_snip)?,
            _ => None,
        };
        if let Some(item) = hydrated {
            out.push(item);
        }
    }

    Ok(out)
}

fn hydrate_roadmap(
    conn: &Connection,
    id: &str,
    is_scratchpad: bool,
    snippet: Option<String>,
) -> Result<Option<GlobalSearchResult>, DbError> {
    let row = conn
        .query_row(
            "SELECT id, name, description, color, status, archived_at, scratchpad
             FROM roadmap WHERE id = ?1",
            params![id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, Option<String>>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, Option<String>>(5)?,
                    r.get::<_, Option<String>>(6)?,
                ))
            },
        )
        .optional()?;
    let Some((rid, name, description, color, status, archived_at, scratchpad)) = row else {
        return Ok(None);
    };
    let archived = archived_at.is_some();
    if is_scratchpad {
        let fallback_snip = scratchpad
            .as_deref()
            .map(|s| s.split_whitespace().collect::<Vec<_>>().join(" "))
            .filter(|s| !s.is_empty())
            .map(|s| truncate_chars(&s, 110));
        Ok(Some(GlobalSearchResult {
            kind: "roadmap_scratchpad".to_string(),
            id: rid.clone(),
            title: name.clone(),
            subtitle: Some(if archived {
                "Scratchpad · Archived".to_string()
            } else {
                "Roadmap scratchpad".to_string()
            }),
            snippet: snippet.or(fallback_snip),
            roadmap_id: Some(rid),
            roadmap_name: Some(name),
            topic_id: None,
            milestone_title: None,
            color: Some(color),
            url: None,
            date: None,
            done: None,
            archived,
        }))
    } else {
        let subtitle = if archived {
            format!("Archived · {status}")
        } else {
            description.unwrap_or_else(|| status.clone())
        };
        Ok(Some(GlobalSearchResult {
            kind: "roadmap".to_string(),
            id: rid.clone(),
            title: name.clone(),
            subtitle: Some(subtitle),
            snippet: None,
            roadmap_id: Some(rid),
            roadmap_name: Some(name),
            topic_id: None,
            milestone_title: None,
            color: Some(color),
            url: None,
            date: None,
            done: None,
            archived,
        }))
    }
}

fn hydrate_topic(
    conn: &Connection,
    id: &str,
    is_note_hit: bool,
    snippet: Option<String>,
    query_lower: &str,
) -> Result<Option<GlobalSearchResult>, DbError> {
    let row = conn
        .query_row(
            "SELECT t.id, t.title, t.done, t.notes_markdown, t.resources_json,
                    m.title, r.id, r.name, r.color, r.archived_at
             FROM topic t
             JOIN milestone m ON m.id = t.milestone_id
             JOIN roadmap r ON r.id = m.roadmap_id
             WHERE t.id = ?1",
            params![id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    from_sqlite_bool(r.get::<_, i64>(2)?),
                    r.get::<_, Option<String>>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, String>(5)?,
                    r.get::<_, String>(6)?,
                    r.get::<_, String>(7)?,
                    r.get::<_, String>(8)?,
                    r.get::<_, Option<String>>(9)?,
                ))
            },
        )
        .optional()?;
    let Some((
        tid,
        title,
        done,
        notes_markdown,
        resources_json,
        milestone_title,
        roadmap_id,
        roadmap_name,
        color,
        archived_at,
    )) = row
    else {
        return Ok(None);
    };
    let archived = archived_at.is_some();
    let subtitle = if archived {
        format!("{roadmap_name} · {milestone_title} (Archived)")
    } else {
        format!("{roadmap_name} · {milestone_title}")
    };

    if is_note_hit {
        let resources: Vec<TopicResource> =
            serde_json::from_str(&resources_json).unwrap_or_default();
        let notes_lower = notes_markdown.as_deref().unwrap_or("").to_ascii_lowercase();
        let query_tokens: Vec<&str> = query_lower
            .split(|c: char| !c.is_alphanumeric())
            .filter(|s| !s.is_empty())
            .collect();
        let matched_in_notes = !notes_lower.is_empty()
            && !query_tokens.is_empty()
            && query_tokens.iter().any(|tok| notes_lower.contains(tok));
        let matched_resource = resources.iter().find(|res| {
            let t = res.title.to_ascii_lowercase();
            let u = res.url.to_ascii_lowercase();
            query_tokens
                .iter()
                .any(|tok| t.contains(tok) || u.contains(tok))
        });

        if !matched_in_notes {
            if let Some(res) = matched_resource {
                return Ok(Some(GlobalSearchResult {
                    kind: "topic_resource".to_string(),
                    id: tid.clone(),
                    title: res.title.clone(),
                    subtitle: Some(format!("{title} · {roadmap_name}")),
                    snippet: Some(res.url.clone()),
                    roadmap_id: Some(roadmap_id),
                    roadmap_name: Some(roadmap_name),
                    topic_id: Some(tid),
                    milestone_title: Some(milestone_title),
                    color: Some(color),
                    url: Some(res.url.clone()),
                    date: None,
                    done: Some(done),
                    archived,
                }));
            }
        }

        let fallback_snip = notes_markdown
            .as_deref()
            .map(|s| s.split_whitespace().collect::<Vec<_>>().join(" "))
            .filter(|s| !s.is_empty())
            .map(|s| truncate_chars(&s, 110));

        return Ok(Some(GlobalSearchResult {
            kind: "topic_note".to_string(),
            id: tid.clone(),
            title,
            subtitle: Some(subtitle),
            snippet: snippet.or(fallback_snip),
            roadmap_id: Some(roadmap_id),
            roadmap_name: Some(roadmap_name),
            topic_id: Some(tid),
            milestone_title: Some(milestone_title),
            color: Some(color),
            url: None,
            date: None,
            done: Some(done),
            archived,
        }));
    }

    Ok(Some(GlobalSearchResult {
        kind: "topic".to_string(),
        id: tid.clone(),
        title,
        subtitle: Some(subtitle),
        snippet: None,
        roadmap_id: Some(roadmap_id),
        roadmap_name: Some(roadmap_name),
        topic_id: Some(tid),
        milestone_title: Some(milestone_title),
        color: Some(color),
        url: None,
        date: None,
        done: Some(done),
        archived,
    }))
}

fn hydrate_resource(conn: &Connection, id: &str) -> Result<Option<GlobalSearchResult>, DbError> {
    let row = conn
        .query_row(
            "SELECT res.id, res.roadmap_id, res.title, res.url, res.type,
                    r.name, r.color, r.archived_at
             FROM resource res
             JOIN roadmap r ON r.id = res.roadmap_id
             WHERE res.id = ?1",
            params![id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, String>(5)?,
                    r.get::<_, String>(6)?,
                    r.get::<_, Option<String>>(7)?,
                ))
            },
        )
        .optional()?;
    let Some((rid, roadmap_id, title, url, rtype, roadmap_name, color, archived_at)) = row else {
        return Ok(None);
    };
    let archived = archived_at.is_some();
    Ok(Some(GlobalSearchResult {
        kind: "resource".to_string(),
        id: rid,
        title,
        subtitle: Some(format!("{roadmap_name} · {rtype}")),
        snippet: Some(url.clone()),
        roadmap_id: Some(roadmap_id),
        roadmap_name: Some(roadmap_name),
        topic_id: None,
        milestone_title: None,
        color: Some(color),
        url: Some(url),
        date: None,
        done: None,
        archived,
    }))
}

fn hydrate_task(conn: &Connection, id: &str) -> Result<Option<GlobalSearchResult>, DbError> {
    let row = conn
        .query_row(
            "SELECT id, title, date, time, completed_at FROM one_off_task WHERE id = ?1",
            params![id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, Option<String>>(3)?,
                    r.get::<_, Option<String>>(4)?,
                ))
            },
        )
        .optional()?;
    let Some((tid, title, date, time, completed_at)) = row else {
        return Ok(None);
    };
    let done = completed_at.is_some();
    let subtitle = match time {
        Some(t) => format!("{date} · {t}"),
        None => date.clone(),
    };
    Ok(Some(GlobalSearchResult {
        kind: "task".to_string(),
        id: tid,
        title,
        subtitle: Some(subtitle),
        snippet: None,
        roadmap_id: None,
        roadmap_name: None,
        topic_id: None,
        milestone_title: None,
        color: None,
        url: None,
        date: Some(date),
        done: Some(done),
        archived: false,
    }))
}

fn hydrate_schedule(conn: &Connection, id: &str) -> Result<Option<GlobalSearchResult>, DbError> {
    let row = conn
        .query_row(
            "SELECT sc.id, sc.roadmap_id, r.name, sc.title, sc.kind, sc.day_of_week,
                    sc.date, sc.start_time, sc.end_time, COALESCE(sc.color, r.color)
             FROM schedule sc
             LEFT JOIN roadmap r ON r.id = sc.roadmap_id
             WHERE sc.id = ?1",
            params![id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, Option<String>>(1)?,
                    r.get::<_, Option<String>>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, Option<i64>>(5)?,
                    r.get::<_, Option<String>>(6)?,
                    r.get::<_, String>(7)?,
                    r.get::<_, String>(8)?,
                    r.get::<_, Option<String>>(9)?,
                ))
            },
        )
        .optional()?;
    let Some((sid, roadmap_id, roadmap_name, title, kind, dow, date, start_t, end_t, color)) = row
    else {
        return Ok(None);
    };
    let when = if let Some(d) = dow
        .and_then(|v| usize::try_from(v).ok())
        .and_then(|i| WEEKDAY_NAMES.get(i))
    {
        format!("Every {d} · {start_t}–{end_t}")
    } else if let Some(ref d) = date {
        format!("{d} · {start_t}–{end_t}")
    } else {
        format!("{start_t}–{end_t}")
    };
    Ok(Some(GlobalSearchResult {
        kind: "schedule".to_string(),
        id: sid,
        title,
        subtitle: Some(format!("{kind} · {when}")),
        snippet: None,
        roadmap_id,
        roadmap_name,
        topic_id: None,
        milestone_title: None,
        color,
        url: None,
        date,
        done: None,
        archived: false,
    }))
}

fn hydrate_session(
    conn: &Connection,
    id: &str,
    snippet: Option<String>,
) -> Result<Option<GlobalSearchResult>, DbError> {
    let row = conn
        .query_row(
            "SELECT s.id, s.roadmap_id, r.name, r.color, s.topic_id, s.title, s.mode,
                    s.duration_minutes, s.notes, s.local_date
             FROM session s
             LEFT JOIN roadmap r ON r.id = s.roadmap_id
             WHERE s.id = ?1",
            params![id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, Option<String>>(1)?,
                    r.get::<_, Option<String>>(2)?,
                    r.get::<_, Option<String>>(3)?,
                    r.get::<_, Option<String>>(4)?,
                    r.get::<_, String>(5)?,
                    r.get::<_, String>(6)?,
                    r.get::<_, i64>(7)?,
                    r.get::<_, Option<String>>(8)?,
                    r.get::<_, String>(9)?,
                ))
            },
        )
        .optional()?;
    let Some((
        sid,
        roadmap_id,
        roadmap_name,
        color,
        topic_id,
        title,
        mode,
        mins,
        notes,
        local_date,
    )) = row
    else {
        return Ok(None);
    };
    let subtitle = match roadmap_name.as_deref() {
        Some(rn) => format!("{local_date} · {mins}m · {rn}"),
        None => format!("{local_date} · {mins}m · {mode}"),
    };
    let fallback_snip = notes
        .as_deref()
        .map(|s| s.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|s| !s.is_empty())
        .map(|s| truncate_chars(&s, 110));
    Ok(Some(GlobalSearchResult {
        kind: "session".to_string(),
        id: sid,
        title,
        subtitle: Some(subtitle),
        snippet: snippet.or(fallback_snip),
        roadmap_id,
        roadmap_name,
        topic_id,
        milestone_title: None,
        color,
        url: None,
        date: Some(local_date),
        done: None,
        archived: false,
    }))
}

fn truncate_chars(s: &str, max_chars: usize) -> String {
    if s.chars().count() <= max_chars {
        s.to_string()
    } else {
        let mut out: String = s.chars().take(max_chars.saturating_sub(1)).collect();
        out.push('…');
        out
    }
}
