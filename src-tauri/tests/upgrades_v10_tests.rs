use std::collections::HashSet;
use std::sync::{Arc, Mutex};

use chrono::{DateTime, NaiveDate, Utc};
use focus_core::calendar::expand_ics_for_range;
use focus_core::streak::parse_timezone;
use focus_core::timer::TimerMode;
use focus_lib::commands;
use focus_lib::db::models::{
    AddResourceInput, CreateMilestoneInput, CreateOneOffTaskInput, CreateRoadmapInput,
    CreateScheduleInput, CreateTopicInput, LogSessionInput, NextUpEntry, NextUpScheduleItem,
    ScheduleRepeat, TodayOverview, TopicResource, UpdateOneOffTaskInput, UpdateRoadmapInput,
    UpdateSessionInput,
};
use focus_lib::db::{
    roadmap_repo, search_repo, session_repo, settings_repo, timetable_repo, today_repo, topic_repo,
    Database,
};
use focus_lib::desktop::{evaluate_due_reminders, StoredDesktopPrefs};
use focus_lib::state::AppState;
use focus_lib::timer::{detect_system_sleep, ConfigureTimerSessionInput, TimerService};
use serde_json::{json, Value};
use tauri::ipc::{CallbackFn, InvokeBody};
use tauri::test::{get_ipc_response, mock_builder, mock_context, noop_assets, INVOKE_KEY};
use tauri::webview::InvokeRequest;

#[test]
fn fts5_global_search_indexes_all_entities_handles_punctuation_and_cleans_cascades() {
    let mut db = Database::open_in_memory().unwrap();
    let now: DateTime<Utc> = "2026-12-10T10:00:00Z".parse().unwrap();

    // 1. Create active roadmap with scratchpad, milestone, topic (with notes + resources), and roadmap resource.
    let detail = roadmap_repo::create_roadmap(
        db.conn_mut(),
        CreateRoadmapInput {
            subject_id: None,
            name: "Systems Programming".into(),
            description: Some("Memory and concurrency".into()),
            color: Some("#3D6FB3".into()),
            icon: None,
            status: None,
            target_days: None,
            default_timer_style: None,
            scratchpad: Some("Remember Valgrind leak flags and ringbuffer alignment".into()),
            is_pinned: false,
            milestones: vec![CreateMilestoneInput {
                day_number: Some(1),
                title: "Virtual Memory".into(),
                objective: None,
                duration_days: Some(5),
                topics: vec![CreateTopicInput {
                    title: "Page Tables & TLB".into(),
                    done: true,
                }],
            }],
            markdown: None,
        },
    )
    .unwrap();
    let topic_id = detail.milestones[0].topics[0].id.clone();

    topic_repo::update_topic_notes(
        db.conn(),
        &topic_id,
        Some("Multi-level radix tree for x86_64 page walking and C++ pointers".into()),
    )
    .unwrap();
    topic_repo::update_topic_resources(
        db.conn(),
        &topic_id,
        vec![TopicResource {
            title: "OSDev Paging Guide".into(),
            url: "https://wiki.osdev.org/Paging".into(),
        }],
    )
    .unwrap();
    roadmap_repo::add_resource(
        db.conn(),
        AddResourceInput {
            roadmap_id: detail.roadmap.id.clone(),
            title: "OSTEP Book".into(),
            url: "https://pages.cs.wisc.edu/~remzi/OSTEP/".into(),
            resource_type: "book".into(),
        },
    )
    .unwrap();

    // 2. Create archived roadmap (must still appear in global search!).
    let arch = roadmap_repo::create_roadmap(
        db.conn_mut(),
        CreateRoadmapInput {
            subject_id: None,
            name: "Compiler Design".into(),
            description: None,
            color: Some("#2E8B84".into()),
            icon: None,
            status: None,
            target_days: None,
            default_timer_style: None,
            scratchpad: None,
            is_pinned: false,
            milestones: vec![],
            markdown: None,
        },
    )
    .unwrap();
    roadmap_repo::archive_roadmap(db.conn(), &arch.roadmap.id).unwrap();

    // 3. Create one-off task, timetable routine, and study session.
    today_repo::create_one_off_task(
        db.conn(),
        CreateOneOffTaskInput {
            title: "Submit kernel lab report".into(),
            time: Some("17:00".into()),
            date: Some("2026-12-10".into()),
        },
        now,
    )
    .unwrap();
    timetable_repo::create_schedule(
        db.conn(),
        CreateScheduleInput {
            title: "Algorithms Recitation".into(),
            kind: "class".into(),
            days_of_week: vec![1],
            date: None,
            repeat: None,
            start_time: "10:00".into(),
            end_time: "11:00".into(),
            roadmap_id: None,
            color: None,
        },
    )
    .unwrap();
    session_repo::log_session(
        db.conn_mut(),
        LogSessionInput {
            roadmap_id: Some(detail.roadmap.id.clone()),
            subject_id: None,
            topic_id: Some(topic_id.clone()),
            title: "Debugged slab allocator".into(),
            mode: Some("focus".into()),
            duration_minutes: 40,
            interruptions: 1,
            notes: Some("Fixed double free in freelist".into()),
            occurred_at: Some(now),
        },
    )
    .unwrap();

    // Verify all entity types are searchable!
    let note_hits = search_repo::global_search(db.conn(), "radix", 20).unwrap();
    assert!(note_hits
        .iter()
        .any(|r| r.kind == "topic_note" && r.topic_id.as_deref() == Some(&topic_id)));

    let topic_res_hits = search_repo::global_search(db.conn(), "osdev", 20).unwrap();
    assert!(topic_res_hits
        .iter()
        .any(|r| r.kind == "topic_resource"
            && r.url.as_deref() == Some("https://wiki.osdev.org/Paging")));

    let scratch_hits = search_repo::global_search(db.conn(), "valgrind", 20).unwrap();
    assert!(scratch_hits
        .iter()
        .any(|r| r.kind == "roadmap_scratchpad"
            && r.roadmap_id.as_deref() == Some(&detail.roadmap.id)));

    let res_hits = search_repo::global_search(db.conn(), "ostep", 20).unwrap();
    assert!(res_hits.iter().any(|r| r.kind == "resource"));

    let arch_hits = search_repo::global_search(db.conn(), "compiler", 20).unwrap();
    assert!(arch_hits.iter().any(|r| r.kind == "roadmap" && r.archived));

    let task_hits = search_repo::global_search(db.conn(), "kernel lab", 20).unwrap();
    assert!(task_hits.iter().any(|r| r.kind == "task"));

    let sched_hits = search_repo::global_search(db.conn(), "recitation", 20).unwrap();
    assert!(sched_hits.iter().any(|r| r.kind == "schedule"));

    let sess_hits = search_repo::global_search(db.conn(), "freelist", 20).unwrap();
    assert!(sess_hits.iter().any(|r| r.kind == "session"));

    // Punctuation & FTS operators must never error.
    let punct_hits =
        search_repo::global_search(db.conn(), "C++ (pointers): \"x86_64\"*", 20).unwrap();
    assert!(!punct_hits.is_empty());

    // Clearing scratchpad removes roadmap_scratchpad hit.
    roadmap_repo::update_roadmap(
        db.conn(),
        &detail.roadmap.id,
        UpdateRoadmapInput {
            scratchpad: Some(None),
            ..Default::default()
        },
    )
    .unwrap();
    assert!(search_repo::global_search(db.conn(), "valgrind", 20)
        .unwrap()
        .is_empty());

    // Permanently deleting roadmap must cascade-clean ALL topic, note, and resource search rows!
    roadmap_repo::delete_roadmap_permanently(db.conn(), &detail.roadmap.id).unwrap();
    assert!(search_repo::global_search(db.conn(), "radix", 20)
        .unwrap()
        .is_empty());
    assert!(search_repo::global_search(db.conn(), "ostep", 20)
        .unwrap()
        .is_empty());
    assert!(search_repo::global_search(db.conn(), "Page Tables", 20)
        .unwrap()
        .is_empty());
}

#[test]
fn timetable_ics_export_roundtrips_routines_exdates_and_timed_tasks_excluding_imported_feeds() {
    let db = Database::open_in_memory().unwrap();
    let now: DateTime<Utc> = "2026-12-07T08:00:00Z".parse().unwrap(); // Monday Dec 7, 2026
    settings_repo::update_settings(
        db.conn(),
        focus_lib::db::models::UpdateSettingsInput {
            timezone: Some("America/Chicago".into()),
            ..Default::default()
        },
    )
    .unwrap();

    // 1. Weekly routine (Mondays) with one skipped date.
    let weekly = timetable_repo::create_schedule(
        db.conn(),
        CreateScheduleInput {
            title: "Linear Algebra, Sec 2".into(),
            kind: "class".into(),
            days_of_week: vec![1], // Monday
            date: None,
            repeat: None,
            start_time: "09:00".into(),
            end_time: "10:15".into(),
            roadmap_id: None,
            color: None,
        },
    )
    .unwrap();
    timetable_repo::set_schedule_skipped(db.conn(), &weekly[0].id, "2026-12-14", true).unwrap();

    // 2. Dated repeating routine every 2 days until Dec 11.
    timetable_repo::create_schedule(
        db.conn(),
        CreateScheduleInput {
            title: "Problem Set Sprint".into(),
            kind: "study".into(),
            days_of_week: vec![],
            date: Some("2026-12-07".into()),
            repeat: Some(ScheduleRepeat {
                unit: "day".into(),
                every: 2,
                until: Some("2026-12-11".into()),
            }),
            start_time: "14:00".into(),
            end_time: "15:00".into(),
            roadmap_id: None,
            color: None,
        },
    )
    .unwrap();

    // 3. One timed task (included) and one untimed task (excluded).
    today_repo::create_one_off_task(
        db.conn(),
        CreateOneOffTaskInput {
            title: "Office hours".into(),
            time: Some("16:30".into()),
            date: Some("2026-12-08".into()),
        },
        now,
    )
    .unwrap();
    today_repo::create_one_off_task(
        db.conn(),
        CreateOneOffTaskInput {
            title: "Untimed errand".into(),
            time: None,
            date: Some("2026-12-08".into()),
        },
        now,
    )
    .unwrap();

    // 4. Imported external .ics feed (must NOT be re-exported!).
    timetable_repo::save_ics_source(
        db.conn(),
        "Imported Feed",
        "file",
        None,
        "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:ext-1\r\nSUMMARY:External Holiday\r\nDTSTART:20261209T120000Z\r\nDTEND:20261209T130000Z\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n",
        None,
        now,
    )
    .unwrap();

    let ics = timetable_repo::export_timetable_ics(db.conn(), now).unwrap();
    assert!(ics.contains("BEGIN:VCALENDAR"));
    assert!(ics.contains("RRULE:FREQ=WEEKLY;BYDAY=MO"));
    assert!(ics.contains("EXDATE;TZID=America/Chicago:20261214T090000"));
    assert!(ics.contains("RRULE:FREQ=DAILY;INTERVAL=2;UNTIL=20261211T235959"));
    assert!(ics.contains("Office hours"));
    assert!(!ics.contains("Untimed errand"));
    assert!(!ics.contains("External Holiday"));

    // Round-trip expand back through focus-core parser!
    let tz = parse_timezone("America/Chicago").unwrap();
    let expanded = expand_ics_for_range(
        &ics,
        NaiveDate::from_ymd_opt(2026, 12, 7).unwrap(),
        NaiveDate::from_ymd_opt(2026, 12, 21).unwrap(),
        tz,
    )
    .unwrap();

    let sprint_days: Vec<&str> = expanded
        .iter()
        .filter(|e| e.title == "Problem Set Sprint")
        .map(|e| e.local_date.as_str())
        .collect();
    assert_eq!(sprint_days, ["2026-12-07", "2026-12-09", "2026-12-11"]);

    let linear_days: Vec<&str> = expanded
        .iter()
        .filter(|e| e.title == "Linear Algebra, Sec 2")
        .map(|e| e.local_date.as_str())
        .collect();
    // Skipped Dec 14 must be excluded!
    assert!(!linear_days.contains(&"2026-12-14"));
    assert!(linear_days.contains(&"2026-12-21"));
}

#[test]
fn calendar_source_persists_last_error_and_skipped_events() {
    let db = Database::open_in_memory().unwrap();
    let now: DateTime<Utc> = "2026-12-10T10:00:00Z".parse().unwrap();

    let ics_with_bad = "\
BEGIN:VCALENDAR
BEGIN:VEVENT
UID:ok
SUMMARY:Valid Event
DTSTART:20261210T090000Z
DTEND:20261210T100000Z
END:VEVENT
BEGIN:VEVENT
UID:bad
SUMMARY:Broken Date
DTSTART:not-a-date
END:VEVENT
END:VCALENDAR
";
    let src = timetable_repo::save_ics_source(
        db.conn(),
        "Uni Feed",
        "url",
        Some("https://example.com/cal.ics"),
        ics_with_bad,
        None,
        now,
    )
    .unwrap();
    assert_eq!(src.skipped_events, 1);
    assert_eq!(src.last_error, None);

    timetable_repo::record_calendar_source_error(db.conn(), &src.id, Some("HTTP 503 timeout"))
        .unwrap();
    let listed = timetable_repo::list_calendar_sources(db.conn()).unwrap();
    assert_eq!(listed[0].skipped_events, 1);
    assert_eq!(listed[0].last_error.as_deref(), Some("HTTP 503 timeout"));

    // Successful update clears last_error and refreshes skipped_events.
    let clean_ics = "BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:ok\nSUMMARY:Valid\nDTSTART:20261210T090000Z\nDTEND:20261210T100000Z\nEND:VEVENT\nEND:VCALENDAR";
    let updated =
        timetable_repo::update_ics_source_raw(db.conn(), &src.id, clean_ics, now).unwrap();
    assert_eq!(updated.last_error, None);
    assert_eq!(updated.skipped_events, 0);
}

#[test]
fn session_interruptions_topic_ownership_and_today_validation() {
    let mut db = Database::open_in_memory().unwrap();
    let now: DateTime<Utc> = "2026-12-10T10:00:00Z".parse().unwrap();

    let rm1 = roadmap_repo::create_roadmap(
        db.conn_mut(),
        CreateRoadmapInput {
            subject_id: None,
            name: "RM1".into(),
            description: None,
            color: None,
            icon: None,
            status: None,
            target_days: None,
            default_timer_style: None,
            scratchpad: None,
            is_pinned: false,
            milestones: vec![CreateMilestoneInput {
                day_number: Some(1),
                title: "M1".into(),
                objective: None,
                duration_days: Some(3),
                topics: vec![CreateTopicInput {
                    title: "T1".into(),
                    done: false,
                }],
            }],
            markdown: None,
        },
    )
    .unwrap();
    let rm2 = roadmap_repo::create_roadmap(
        db.conn_mut(),
        CreateRoadmapInput {
            subject_id: None,
            name: "RM2".into(),
            description: None,
            color: None,
            icon: None,
            status: None,
            target_days: None,
            default_timer_style: None,
            scratchpad: None,
            is_pinned: false,
            milestones: vec![],
            markdown: None,
        },
    )
    .unwrap();
    let t1 = rm1.milestones[0].topics[0].id.clone();

    let sess = session_repo::log_session(
        db.conn_mut(),
        LogSessionInput {
            roadmap_id: Some(rm1.roadmap.id.clone()),
            subject_id: None,
            topic_id: Some(t1.clone()),
            title: "Focus".into(),
            mode: Some("focus".into()),
            duration_minutes: 30,
            interruptions: 0,
            notes: None,
            occurred_at: Some(now),
        },
    )
    .unwrap();

    // Update interruptions works and negative is rejected.
    let updated = session_repo::update_session(
        db.conn_mut(),
        &sess.id,
        UpdateSessionInput {
            interruptions: Some(3),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(updated.interruptions, 3);
    assert!(session_repo::update_session(
        db.conn_mut(),
        &sess.id,
        UpdateSessionInput {
            interruptions: Some(-1),
            ..Default::default()
        },
    )
    .is_err());

    // Mismatched explicit roadmap + topic is rejected.
    assert!(session_repo::update_session(
        db.conn_mut(),
        &sess.id,
        UpdateSessionInput {
            roadmap_id: Some(Some(rm2.roadmap.id.clone())),
            topic_id: Some(Some(t1.clone())),
            ..Default::default()
        },
    )
    .is_err());

    // Moving session to rm2 without explicit topic clears stale t1.
    let moved = session_repo::update_session(
        db.conn_mut(),
        &sess.id,
        UpdateSessionInput {
            roadmap_id: Some(Some(rm2.roadmap.id.clone())),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(moved.topic_id, None);

    // One-off task rejects bad HH:MM on update; schedule completion rejects bad YYYY-MM-DD.
    let task = today_repo::create_one_off_task(
        db.conn(),
        CreateOneOffTaskInput {
            title: "Check".into(),
            time: Some("09:00".into()),
            date: Some("2026-12-10".into()),
        },
        now,
    )
    .unwrap();
    assert!(today_repo::update_one_off_task(
        db.conn(),
        &task.id,
        UpdateOneOffTaskInput {
            time: Some(Some("25:99".into())),
            ..Default::default()
        },
    )
    .is_err());
    assert!(today_repo::toggle_schedule_completion(db.conn(), "any", "not-a-date", true).is_err());
}

#[test]
fn sleep_detection_paused_set_mode_guard_and_reminder_catchup() {
    // Sleep detection: normal 10s tick is false; macOS/Linux wall-clock jump is true; Windows overshoot is true.
    assert!(!detect_system_sleep(10_000, 10_050, 10_000));
    assert!(detect_system_sleep(10_000, 300_000, 10_000));
    assert!(detect_system_sleep(300_000, 300_000, 10_000));

    // TimerService rejects set_mode when paused mid-session.
    let db = Arc::new(Mutex::new(Database::open_in_memory().unwrap()));
    let timer = TimerService::initialize(&db).unwrap();
    timer.start(&db).unwrap();
    timer.pause(&db).unwrap();
    assert!(timer.set_mode(&db, TimerMode::Continuous).is_err());

    // configure_session reconciles roadmap_id when topic_id belongs to another roadmap.
    let rm = {
        let mut g = db.lock().unwrap();
        roadmap_repo::create_roadmap(
            g.conn_mut(),
            CreateRoadmapInput {
                subject_id: None,
                name: "Math".into(),
                description: None,
                color: None,
                icon: None,
                status: None,
                target_days: None,
                default_timer_style: None,
                scratchpad: None,
                is_pinned: false,
                milestones: vec![CreateMilestoneInput {
                    day_number: Some(1),
                    title: "Calc".into(),
                    objective: None,
                    duration_days: Some(3),
                    topics: vec![CreateTopicInput {
                        title: "Integrals".into(),
                        done: false,
                    }],
                }],
                markdown: None,
            },
        )
        .unwrap()
    };
    let tid = rm.milestones[0].topics[0].id.clone();
    let cfg = timer
        .configure_session(
            &db,
            ConfigureTimerSessionInput {
                title: Some("Integrals".into()),
                roadmap_id: Some(None),
                topic_id: Some(Some(tid.clone())),
            },
        )
        .unwrap();
    assert_eq!(
        cfg.timer.roadmap_id.as_deref(),
        Some(rm.roadmap.id.as_str())
    );
    assert_eq!(cfg.timer.topic_id.as_deref(), Some(tid.as_str()));

    // Reminders: catch-up after trigger but before class start, skip after start, and label "work" properly.
    let tz = parse_timezone("UTC").unwrap();
    let prefs = StoredDesktopPrefs {
        class_reminder_minutes: 10,
        task_reminders_enabled: true,
        streak_nudge_enabled: false,
        ..Default::default()
    };
    let overview = TodayOverview {
        today_date: "2026-12-10".into(),
        date_label: "Thu, Dec 10".into(),
        greeting_period: "morning".into(),
        is_empty: false,
        week_days: vec![],
        week_total_minutes: 0,
        daily_goal_minutes: 60,
        next_up: vec![
            NextUpEntry::Schedule(NextUpScheduleItem {
                id: "cls1".into(),
                date: "2026-12-10".into(),
                stays_due: false,
                skipped: false,
                title: "Calculus".into(),
                kind: "class".into(),
                start_time: "09:00".into(),
                end_time: "10:00".into(),
                roadmap_id: None,
                roadmap_name: None,
                color: None,
                done: false,
            }),
            NextUpEntry::Schedule(NextUpScheduleItem {
                id: "wrk1".into(),
                date: "2026-12-10".into(),
                stays_due: false,
                skipped: false,
                title: "TA Shift".into(),
                kind: "work".into(),
                start_time: "11:00".into(),
                end_time: "12:00".into(),
                roadmap_id: None,
                roadmap_name: None,
                color: None,
                done: false,
            }),
        ],
        available_topics: vec![],
        all_available_topics: vec![],
    };

    let mut fired = HashSet::new();
    // Waking at 08:54 (4 min past 08:50 trigger, 6 min before 09:00 class) -> catch-up fires!
    let catchup = evaluate_due_reminders(
        "2026-12-10T08:54:00Z".parse().unwrap(),
        tz,
        &overview,
        false,
        0,
        &prefs,
        &mut fired,
    );
    assert_eq!(catchup.len(), 1);
    assert_eq!(catchup[0].title, "Calculus in 6 min");

    // Waking at 09:02 (after class already started) with fresh fired set -> skipped!
    let mut fired_late = HashSet::new();
    let late = evaluate_due_reminders(
        "2026-12-10T09:02:00Z".parse().unwrap(),
        tz,
        &overview,
        false,
        0,
        &prefs,
        &mut fired_late,
    );
    assert!(late.is_empty());

    // Work routine at 11:00:30 says "Work reminder: TA Shift", NOT "Time to study"!
    let work_due = evaluate_due_reminders(
        "2026-12-10T11:00:30Z".parse().unwrap(),
        tz,
        &overview,
        false,
        0,
        &prefs,
        &mut fired,
    );
    assert_eq!(work_due.len(), 1);
    assert_eq!(work_due[0].title, "Work reminder: TA Shift");
}

#[test]
fn widget_ipc_allows_new_companion_commands_and_still_blocks_destructive_ones() {
    let db = Database::open_in_memory().unwrap();
    let app = mock_builder()
        .manage(AppState::new(db).unwrap())
        .invoke_handler(commands::invoke_handler())
        .build(mock_context(noop_assets()))
        .unwrap();
    let widget = tauri::WebviewWindowBuilder::new(&app, "float", Default::default())
        .build()
        .unwrap();
    let origin = if cfg!(target_os = "windows") {
        "http://tauri.localhost"
    } else {
        "tauri://localhost"
    };
    let invoke = |cmd: &str, args: Value| {
        get_ipc_response(
            &widget,
            InvokeRequest {
                cmd: cmd.to_string(),
                callback: CallbackFn(0),
                error: CallbackFn(1),
                url: origin.parse().unwrap(),
                body: InvokeBody::Json(args),
                headers: Default::default(),
                invoke_key: INVOKE_KEY.to_string(),
            },
        )
        .map(|b| b.deserialize::<Value>().unwrap())
    };

    invoke("timer_skip_break", json!({})).unwrap();
    let task = invoke(
        "create_one_off_task",
        json!({ "input": { "title": "Widget quick task", "time": "18:00" } }),
    )
    .unwrap();
    assert_eq!(task["title"], "Widget quick task");

    let sess = invoke(
        "log_session",
        json!({ "input": { "title": "Inline widget time", "durationMinutes": 15 } }),
    )
    .unwrap();
    invoke(
        "delete_session",
        json!({ "sessionId": sess["id"].as_str().unwrap() }),
    )
    .unwrap();

    // Still blocked on widget:
    let err = invoke("global_search", json!({ "query": "test" })).unwrap_err();
    assert_eq!(err["code"], "forbidden");
}
