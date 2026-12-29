//! Scheduled class, event, timed-task, study-block, and streak-nudge OS reminders.

use focus_core::calendar::resolve_local_datetime_in_tz;
use tauri::{AppHandle, Manager, Runtime};

use super::prefs::{load_stored_prefs, StoredDesktopPrefs};
use super::{is_background_shutdown, send_native_notification};

pub fn normalize_class_reminder_minutes(mins: i64) -> i64 {
    match mins {
        0 | 5 | 10 | 15 => mins,
        _ => 10,
    }
}

pub fn normalize_hhmm_or_default(raw: &str, fallback: &str) -> String {
    let trimmed = raw.trim();
    if chrono::NaiveTime::parse_from_str(trimmed, "%H:%M").is_ok() {
        trimmed.to_string()
    } else {
        fallback.to_string()
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PendingReminder {
    pub dedup_key: (String, String, String, String),
    pub title: String,
    pub body: String,
}

/// Evaluates due OS reminders for classes, `.ics` events, timed tasks, study/work blocks,
/// and the optional evening streak nudge.
///
/// Guardrails:
/// - Deduplicates in memory by `(local_date, item_id, kind, trigger_time)` so editing an item
///   to a later time today still fires at the new time.
/// - Catches up upcoming class/event reminders if the device woke after trigger time but before
///   class start; skips already-started classes and keeps a strict `[0..=2 min]` window for
///   timed tasks and streak nudges.
pub fn evaluate_due_reminders(
    now_utc: chrono::DateTime<chrono::Utc>,
    tz: chrono_tz::Tz,
    overview: &crate::db::models::TodayOverview,
    today_qualified: bool,
    current_streak: u32,
    prefs: &StoredDesktopPrefs,
    fired_keys: &mut std::collections::HashSet<(String, String, String, String)>,
) -> Vec<PendingReminder> {
    let now_local = now_utc.with_timezone(&tz);
    let today_str = overview.today_date.clone();
    let Ok(today_naive) = chrono::NaiveDate::parse_from_str(&today_str, "%Y-%m-%d") else {
        return Vec::new();
    };

    // Keep memory bounded across midnight rollovers. `overview` may be tomorrow's.
    let current_date = now_local.format("%Y-%m-%d").to_string();
    fired_keys.retain(|(d, _, _, _)| *d >= current_date);

    let mut out = Vec::new();
    let pre_mins = normalize_class_reminder_minutes(prefs.class_reminder_minutes);
    if pre_mins > 0 {
        let mut check_pre_start_dt = |item_id: String,
                                      kind: &str,
                                      start_naive: chrono::NaiveDateTime,
                                      title_prefix: String,
                                      body: String| {
            let trigger_naive = start_naive - chrono::Duration::minutes(pre_mins);
            let trigger_dt = resolve_local_datetime_in_tz(trigger_naive, tz);
            let start_dt = resolve_local_datetime_in_tz(start_naive, tz);
            let secs_past_trigger = now_local.signed_duration_since(trigger_dt).num_seconds();
            let secs_until_start = start_dt.signed_duration_since(now_local).num_seconds();
            // Catch up if PC woke after trigger time but BEFORE class starts; skip already-started items.
            if secs_past_trigger >= 0 && secs_until_start > 0 {
                let trig_key = trigger_naive.format("%Y-%m-%dT%H:%M").to_string();
                let key = (today_str.clone(), item_id, kind.to_string(), trig_key);
                if fired_keys.insert(key.clone()) {
                    let mins_left = ((secs_until_start + 59) / 60).max(1);
                    out.push(PendingReminder {
                        dedup_key: key,
                        title: format!("{title_prefix} in {mins_left} min"),
                        body,
                    });
                }
            }
        };

        for entry in &overview.next_up {
            match entry {
                crate::db::models::NextUpEntry::Schedule(item) => {
                    if item.done {
                        continue;
                    }
                    let k = item.kind.to_ascii_lowercase();
                    if k != "class" && k != "event" {
                        continue;
                    }
                    if let Ok(start_t) =
                        chrono::NaiveTime::parse_from_str(&item.start_time, "%H:%M")
                    {
                        check_pre_start_dt(
                            item.id.clone(),
                            "class_pre",
                            today_naive.and_time(start_t),
                            item.title.clone(),
                            format!("Starts at {}–{}", item.start_time, item.end_time),
                        );
                    }
                }
                crate::db::models::NextUpEntry::Ics(item) => {
                    if item.is_all_day {
                        continue;
                    }
                    // Only the day an event starts gets a reminder, not the days it runs into.
                    if item.is_continuation || item.date != today_str {
                        continue;
                    }
                    if let Ok(start_t) =
                        chrono::NaiveTime::parse_from_str(&item.start_time, "%H:%M")
                    {
                        check_pre_start_dt(
                            item.id.clone(),
                            "ics_pre",
                            today_naive.and_time(start_t),
                            item.title.clone(),
                            format!("{} · starts at {}", item.source_name, item.start_time),
                        );
                    }
                }
                _ => {}
            }
        }
    }

    let mut check_trigger_dt = |item_id: String,
                                kind: &str,
                                trigger_naive: chrono::NaiveDateTime,
                                title: String,
                                body: String| {
        let trigger_dt = resolve_local_datetime_in_tz(trigger_naive, tz);
        let delta_secs = now_local.signed_duration_since(trigger_dt).num_seconds();
        if (0..=120).contains(&delta_secs) {
            let trig_key = trigger_naive.format("%Y-%m-%dT%H:%M").to_string();
            let key = (today_str.clone(), item_id, kind.to_string(), trig_key);
            if fired_keys.insert(key.clone()) {
                out.push(PendingReminder {
                    dedup_key: key,
                    title,
                    body,
                });
            }
        }
    };

    if prefs.task_reminders_enabled {
        for entry in &overview.next_up {
            let (id, date, done, hhmm, title) = match entry {
                crate::db::models::NextUpEntry::OneOff(task) => {
                    let Some(ref time) = task.time else { continue };
                    let title = format!("Task reminder: {}", task.title);
                    (&task.id, &task.date, task.done, time, title)
                }
                // Classes and events have their own reminder, some minutes before they start.
                crate::db::models::NextUpEntry::Schedule(item)
                    if !matches!(item.kind.to_ascii_lowercase().as_str(), "class" | "event") =>
                {
                    let label = match item.kind.to_ascii_lowercase().as_str() {
                        "task" => "Task reminder",
                        "work" => "Work reminder",
                        _ => "Time to study",
                    };
                    let title = format!("{label}: {}", item.title);
                    (&item.id, &item.date, item.done, &item.start_time, title)
                }
                _ => continue,
            };
            // Overdue tasks are listed too, but their reminder time was on an earlier day.
            if done || *date != overview.today_date {
                continue;
            }
            if let Ok(t) = chrono::NaiveTime::parse_from_str(hhmm, "%H:%M") {
                check_trigger_dt(
                    id.clone(),
                    "task_due",
                    today_naive.and_time(t),
                    title,
                    format!("Scheduled for {hhmm} today"),
                );
            }
        }
    }

    if prefs.streak_nudge_enabled && !today_qualified {
        let nudge_hhmm = normalize_hhmm_or_default(&prefs.streak_nudge_time, "20:00");
        let body = if current_streak > 0 {
            format!("Log a focus session before midnight to keep your {current_streak}-day streak.")
        } else {
            "Start a short focus session today to build your study streak.".to_string()
        };
        if let Ok(t) = chrono::NaiveTime::parse_from_str(&nudge_hhmm, "%H:%M") {
            check_trigger_dt(
                "daily_streak".to_string(),
                "streak_nudge",
                today_naive.and_time(t),
                "Study streak reminder".to_string(),
                body,
            );
        }
    }

    out
}

/// Spawns a lightweight 30-second background ticker that checks for upcoming class,
/// timed task, and evening streak reminders.
pub fn spawn_reminder_worker<R: Runtime>(
    app: AppHandle<R>,
    db: std::sync::Arc<std::sync::Mutex<crate::db::Database>>,
) {
    std::thread::Builder::new()
        .name("focus-reminders".into())
        .spawn(move || {
            let mut fired_keys = std::collections::HashSet::new();
            loop {
                for _ in 0..30 {
                    if is_background_shutdown() {
                        return;
                    }
                    std::thread::sleep(std::time::Duration::from_secs(1));
                }
                if is_background_shutdown() {
                    return;
                }
                let Ok(app_data_dir) = app.path().app_data_dir() else {
                    continue;
                };
                let prefs = load_stored_prefs(&app_data_dir);
                let pre_mins = normalize_class_reminder_minutes(prefs.class_reminder_minutes);
                let need_overview = pre_mins > 0 || prefs.task_reminders_enabled;
                if !need_overview && !prefs.streak_nudge_enabled {
                    continue;
                }

                let now_utc = chrono::Utc::now();
                let eval_result = {
                    let Ok(guard) = db.lock() else {
                        tauri_plugin_log::log::error!("Reminder worker failed locking database");
                        continue;
                    };
                    let conn = guard.conn();
                    let Ok(settings) = crate::db::settings_repo::get_settings(conn) else {
                        continue;
                    };
                    let Ok(tz) = focus_core::streak::parse_timezone(&settings.timezone) else {
                        continue;
                    };
                    let overview = if need_overview {
                        match crate::db::today_repo::get_today_overview(conn, now_utc) {
                            Ok(ov) => ov,
                            Err(_) => continue,
                        }
                    } else {
                        let today_str = now_utc
                            .with_timezone(&tz)
                            .date_naive()
                            .format("%Y-%m-%d")
                            .to_string();
                        crate::db::models::TodayOverview {
                            today_date: today_str,
                            date_label: String::new(),
                            greeting_period: String::new(),
                            is_empty: true,
                            week_days: Vec::new(),
                            week_total_minutes: 0,
                            daily_goal_minutes: 60,
                            next_up: Vec::new(),
                            available_topics: Vec::new(),
                            all_available_topics: Vec::new(),
                        }
                    };
                    // A class just after midnight has its reminder on the day before.
                    let soon = now_utc + chrono::Duration::minutes(pre_mins);
                    let local_date =
                        |t: chrono::DateTime<chrono::Utc>| t.with_timezone(&tz).date_naive();
                    let tomorrow = if local_date(soon) != local_date(now_utc) {
                        crate::db::today_repo::get_today_overview(conn, soon).ok()
                    } else {
                        None
                    };
                    let need_streak_stats = if prefs.streak_nudge_enabled {
                        let nudge_hhmm =
                            normalize_hhmm_or_default(&prefs.streak_nudge_time, "20:00");
                        let now_local = now_utc.with_timezone(&tz);
                        let today_naive = now_local.date_naive();
                        let already_fired = fired_keys.iter().any(|(d, id, kind, _)| {
                            d == &overview.today_date
                                && id == "daily_streak"
                                && kind == "streak_nudge"
                        });
                        !already_fired
                            && chrono::NaiveTime::parse_from_str(&nudge_hhmm, "%H:%M")
                                .ok()
                                .is_some_and(|t| {
                                    let trig = resolve_local_datetime_in_tz(
                                        today_naive.and_time(t),
                                        tz,
                                    );
                                    let delta =
                                        now_local.signed_duration_since(trig).num_seconds();
                                    (-30..=180).contains(&delta)
                                })
                    } else {
                        false
                    };
                    let (today_qualified, streak) = if need_streak_stats {
                        match crate::db::session_repo::get_stats(conn, now_utc) {
                            Ok(st) => (st.today_qualified, st.display_streak),
                            Err(_) => continue,
                        }
                    } else {
                        (true, 0)
                    };
                    Some((tz, overview, tomorrow, today_qualified, streak))
                };

                if let Some((tz, overview, tomorrow, today_qualified, streak)) = eval_result {
                    for day in std::iter::once(&overview).chain(&tomorrow) {
                        let due = evaluate_due_reminders(
                            now_utc,
                            tz,
                            day,
                            today_qualified,
                            streak,
                            &prefs,
                            &mut fired_keys,
                        );
                        for reminder in due {
                            send_native_notification(&app, &reminder.title, &reminder.body);
                        }
                    }
                }
            }
        })
        .ok();
}
