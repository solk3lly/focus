use chrono::NaiveDate;
use focus_core::calendar::{expand_ics_for_range, parse_calendar, parse_ics, CalendarError};
use focus_core::parser::{escape_table_cell, parse_markdown_table, parse_markdown_table_raw};
use focus_core::streak::{
    derive_stats_with_policy, parse_timezone, SessionDayRecord, StreakMode, StreakPolicyEntry,
};
use focus_core::timer::{TimerConfig, TimerEvent, TimerMode, TimerPhase, TimerState};

fn d(s: &str) -> NaiveDate {
    s.parse().unwrap()
}

// ---------------------------------------------------------------------------
// Streak accuracy tests
// ---------------------------------------------------------------------------

#[test]
fn streak_freeze_progress_does_not_bank_while_at_cap() {
    let start = d("2026-01-01");
    let mut sessions = Vec::new();
    // Study 27 consecutive days: earns 3 freezes (at days 7, 14, 21), then 6 extra days at cap.
    for offset in 0..27 {
        sessions.push(SessionDayRecord {
            local_date: start + chrono::Duration::days(offset),
            duration_minutes: 30,
        });
    }
    // Miss day 28 (Jan 28) -> consumes 1 freeze (3 -> 2). Study day 29 (Jan 29).
    sessions.push(SessionDayRecord {
        local_date: start + chrono::Duration::days(28),
        duration_minutes: 30,
    });
    let policies = vec![StreakPolicyEntry {
        effective_from: start,
        streak_mode: StreakMode::Standard,
        min_daily_minutes: 15,
        rest_weekdays: vec![],
    }];

    // After spending 1 freeze and studying 1 day, user should have 2 freezes and need 6 more days
    // (NOT immediately earn a freeze back after 1 day!).
    let stats = derive_stats_with_policy(&sessions, &policies, start + chrono::Duration::days(28));
    assert_eq!(stats.freezes_banked, 2);
    assert_eq!(stats.days_until_next_freeze, 6);
}

#[test]
fn streak_consistency_excludes_unqualified_today_and_rounds() {
    let policies = vec![StreakPolicyEntry {
        effective_from: d("2026-06-01"),
        streak_mode: StreakMode::Standard,
        min_daily_minutes: 15,
        rest_weekdays: vec![],
    }];
    // Studied Jun 1, Jun 2; missed Jun 3; today is Jun 4 (not studied yet).
    // Past planned days: Jun 1, Jun 2, Jun 3 -> 2 / 3 = 66.67% -> rounds to 67%.
    let sessions = vec![
        SessionDayRecord {
            local_date: d("2026-06-01"),
            duration_minutes: 20,
        },
        SessionDayRecord {
            local_date: d("2026-06-02"),
            duration_minutes: 20,
        },
    ];
    let stats = derive_stats_with_policy(&sessions, &policies, d("2026-06-04"));
    assert_eq!(stats.consistency_30d_pct, 67);

    // Perfect 3-day streak up to yesterday, nothing yet today -> 100%, not 75%!
    let perfect = vec![
        SessionDayRecord {
            local_date: d("2026-06-01"),
            duration_minutes: 20,
        },
        SessionDayRecord {
            local_date: d("2026-06-02"),
            duration_minutes: 20,
        },
        SessionDayRecord {
            local_date: d("2026-06-03"),
            duration_minutes: 20,
        },
    ];
    let stats_morning = derive_stats_with_policy(&perfect, &policies, d("2026-06-04"));
    assert_eq!(stats_morning.consistency_30d_pct, 100);
}

#[test]
fn streak_strict_mode_ignores_stale_rest_days_and_future_sessions() {
    // 2026-06-07 is Sunday (weekday 0).
    let policies = vec![StreakPolicyEntry {
        effective_from: d("2026-06-01"),
        streak_mode: StreakMode::Strict,
        min_daily_minutes: 15,
        rest_weekdays: vec![0, 6], // stale rest days must be ignored in Strict mode!
    }];
    let sessions = vec![
        SessionDayRecord {
            local_date: d("2026-06-06"), // Sat
            duration_minutes: 30,
        },
        // Missed Sun Jun 7 -> Strict mode must break streak!
        SessionDayRecord {
            local_date: d("2026-06-08"), // Mon (today)
            duration_minutes: 30,
        },
        SessionDayRecord {
            local_date: d("2026-06-20"), // Future date must not appear as last_session_date
            duration_minutes: 30,
        },
    ];
    let stats = derive_stats_with_policy(&sessions, &policies, d("2026-06-08"));
    assert_eq!(stats.active_streak, 1);
    assert_eq!(stats.last_session_date, Some(d("2026-06-08")));
}

// ---------------------------------------------------------------------------
// Timer accuracy tests
// ---------------------------------------------------------------------------

#[test]
fn timer_rejects_mode_switch_when_paused_and_clamps_zero_durations() {
    let mut timer = TimerState::new(TimerConfig {
        mode: TimerMode::Focus,
        focus_duration_secs: 0,
        break_duration_secs: 0,
        auto_start_pomodoro: false,
    });
    assert_eq!(timer.config.focus_duration_secs, 1);
    assert_eq!(timer.config.break_duration_secs, 1);

    timer.set_usual_durations(1500, 300);
    timer.start(0);
    let _ = timer.pause(300_000);
    assert_eq!(timer.phase, TimerPhase::Focus);
    assert!(!timer.is_running);

    // Switching mode while paused mid-session must fail and keep accumulated focus time!
    assert!(!timer.set_mode(TimerMode::Continuous));
    assert_eq!(timer.config.mode, TimerMode::Focus);
    assert_eq!(timer.phase, TimerPhase::Focus);
    assert_eq!(timer.phase_elapsed_ms, 300_000);
}

#[test]
fn timer_caps_runaway_pomodoro_advance_and_guards_add_time_and_skip_break() {
    let mut pomo = TimerState::new(TimerConfig {
        mode: TimerMode::Pomodoro,
        focus_duration_secs: 60,
        break_duration_secs: 60,
        auto_start_pomodoro: true,
    });
    pomo.start(0);
    // Advance 30 days -> must cap transitions and pause instead of looping 43,200 times.
    let events = pomo.advance_to(30 * 86_400 * 1000);
    assert!(events.len() <= 48, "got {} events", events.len());
    assert!(!pomo.is_running);

    // add_time at the exact completion instant must NOT mutate the reset Idle target.
    let mut focus = TimerState::new(TimerConfig {
        mode: TimerMode::Focus,
        focus_duration_secs: 120,
        break_duration_secs: 60,
        auto_start_pomodoro: false,
    });
    focus.start(0);
    let events = focus.add_time(5, 120_000);
    assert!(matches!(
        events.as_slice(),
        [TimerEvent::SessionCompleted(_)]
    ));
    assert_eq!(focus.phase, TimerPhase::Idle);
    assert_eq!(focus.phase_target_secs, 120);

    // skip_break called at exact break expiry with auto_start_pomodoro = false marks auto_started = true.
    let mut p2 = TimerState::new(TimerConfig {
        mode: TimerMode::Pomodoro,
        focus_duration_secs: 120,
        break_duration_secs: 60,
        auto_start_pomodoro: false,
    });
    p2.start(0);
    let _ = p2.advance_to(120_000); // now in Break
    let evs = p2.skip_break(180_000); // break just expired at 180s
    assert!(p2.is_running);
    assert_eq!(p2.phase, TimerPhase::Focus);
    assert!(matches!(
        evs.last(),
        Some(TimerEvent::PhaseChanged {
            from: TimerPhase::Break,
            to: TimerPhase::Focus,
            auto_started: true
        })
    ));

    // split_session in Continuous resets elapsed stopwatch to 0 without touching phase_target_secs.
    let mut cont = TimerState::new(TimerConfig {
        mode: TimerMode::Continuous,
        focus_duration_secs: 1500,
        break_duration_secs: 300,
        auto_start_pomodoro: false,
    });
    cont.start(0);
    let evs = cont.split_session(125_500);
    assert!(matches!(
        evs.as_slice(),
        [TimerEvent::SessionCompleted(done)] if done.duration_minutes == 2
    ));
    assert_eq!(cont.phase_elapsed_ms, 0);
    assert_eq!(cont.phase_target_secs, 1500);
}

// ---------------------------------------------------------------------------
// Calendar & RRULE accuracy tests
// ---------------------------------------------------------------------------

#[test]
fn ics_handles_bom_quoted_semicolon_vtimezone_and_outlook_aliases() {
    let ics = "\u{feff}BEGIN:VCALENDAR\r\nVERSION:2.0\r\n\
BEGIN:VTIMEZONE\r\n\
TZID:Custom Campus TZ\r\n\
X-LIC-LOCATION:America/Chicago\r\n\
END:VTIMEZONE\r\n\
BEGIN:VEVENT\r\n\
UID:\r\n\
SUMMARY;ALTREP=\"http://example.com/a;b=1\":Quoted Param Class\r\n\
DTSTART;TZID=\"Custom Campus TZ\":20261207T090000\r\n\
DTEND;TZID=\"Custom Campus TZ\":20261207T100000\r\n\
END:VEVENT\r\n\
BEGIN:VEVENT\r\n\
UID:alias-utc\r\n\
SUMMARY:UTC Alias\r\n\
DTSTART;TZID=Coordinated Universal Time:20261207T150000\r\n\
DTEND;TZID=Coordinated Universal Time:20261207T160000\r\n\
END:VEVENT\r\n\
BEGIN:VEVENT\r\n\
UID:ci-iana\r\n\
SUMMARY:Case Insensitive\r\n\
DTSTART;TZID=america/new_york:20261207T100000\r\n\
DTEND;TZID=america/new_york:20261207T110000\r\n\
END:VEVENT\r\n\
END:VCALENDAR\r\n";

    let chicago = parse_timezone("America/Chicago").unwrap();
    let out = expand_ics_for_range(ics, d("2026-12-07"), d("2026-12-07"), chicago).unwrap();
    assert_eq!(out.len(), 3);
    assert!(out.iter().all(|e| !e.uid.is_empty()));
    let campus = out
        .iter()
        .find(|e| e.title == "Quoted Param Class")
        .unwrap();
    assert_eq!(
        (campus.start_time.as_str(), campus.end_time.as_str()),
        ("09:00", "10:00")
    );
    let utc_alias = out.iter().find(|e| e.uid == "alias-utc").unwrap();
    assert_eq!(
        (utc_alias.start_time.as_str(), utc_alias.end_time.as_str()),
        ("09:00", "10:00")
    );
    let ci = out.iter().find(|e| e.uid == "ci-iana").unwrap();
    assert_eq!(
        (ci.start_time.as_str(), ci.end_time.as_str()),
        ("09:00", "10:00")
    );
}

#[test]
fn ics_deduplicates_master_sequence_and_handles_rdate_and_thisandfuture() {
    let ics = "\
BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:cancelled-later
SUMMARY:Old Active
SEQUENCE:0
DTSTART:20261207T090000Z
DTEND:20261207T100000Z
END:VEVENT
BEGIN:VEVENT
UID:cancelled-later
SUMMARY:Old Active
SEQUENCE:1
STATUS:CANCELLED
DTSTART:20261207T090000Z
DTEND:20261207T100000Z
END:VEVENT
BEGIN:VEVENT
UID:with-rdate
SUMMARY:Extra Review
DTSTART:20261207T100000Z
DTEND:20261207T110000Z
RDATE:20261209T100000Z,20261211T100000Z
EXDATE:20261209T100000Z
END:VEVENT
BEGIN:VEVENT
UID:future-shift
SUMMARY:Original Time
DTSTART:20261207T080000Z
DTEND:20261207T090000Z
RRULE:FREQ=DAILY;COUNT=4
END:VEVENT
BEGIN:VEVENT
UID:future-shift
SUMMARY:Shifted Forward
RECURRENCE-ID;RANGE=THISANDFUTURE:20261209T080000Z
DTSTART:20261209T140000Z
DTEND:20261209T150000Z
RRULE:FREQ=DAILY;COUNT=2
END:VEVENT
END:VCALENDAR
";
    let out = expand_ics_for_range(ics, d("2026-12-07"), d("2026-12-12"), chrono_tz::UTC).unwrap();
    assert!(out.iter().all(|e| e.uid != "cancelled-later"));

    let rdates: Vec<&str> = out
        .iter()
        .filter(|e| e.uid == "with-rdate")
        .map(|e| e.local_date.as_str())
        .collect();
    assert_eq!(rdates, ["2026-12-07", "2026-12-11"]);

    let shifted: Vec<(&str, &str, &str)> = out
        .iter()
        .filter(|e| e.uid == "future-shift")
        .map(|e| {
            (
                e.local_date.as_str(),
                e.start_time.as_str(),
                e.title.as_str(),
            )
        })
        .collect();
    assert_eq!(
        shifted,
        [
            ("2026-12-07", "08:00", "Original Time"),
            ("2026-12-08", "08:00", "Original Time"),
            ("2026-12-09", "14:00", "Shifted Forward"),
            ("2026-12-10", "14:00", "Shifted Forward"),
        ]
    );
}

#[test]
fn ics_rrule_bysetpos_intersection_yearly_byday_and_fast_forward() {
    // 1. Last weekday of month (BYSETPOS=-1) in Dec 2026 -> Thu Dec 31.
    // 2. Friday the 13th (BYMONTHDAY=13;BYDAY=FR) in 2026 -> Feb 13, Mar 13, Nov 13.
    // 3. Yearly 20th Monday without BYMONTH -> 2026-05-18.
    // 4. Daily rule started in 1970 (infinite, no COUNT) must still appear in Dec 2026!
    let ics = "\
BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:last-weekday
SUMMARY:Month Close
DTSTART;VALUE=DATE:20260101
RRULE:FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1
END:VEVENT
BEGIN:VEVENT
UID:fri13
SUMMARY:Fri 13
DTSTART;VALUE=DATE:20260101
RRULE:FREQ=MONTHLY;BYMONTHDAY=13;BYDAY=FR
END:VEVENT
BEGIN:VEVENT
UID:y-byday
SUMMARY:20th Monday
DTSTART;VALUE=DATE:20260101
RRULE:FREQ=YEARLY;BYDAY=20MO
END:VEVENT
BEGIN:VEVENT
UID:ancient-daily
SUMMARY:Daily Standup
DTSTART:19700101T090000Z
DTEND:19700101T093000Z
RRULE:FREQ=DAILY
END:VEVENT
END:VCALENDAR
";
    let out = expand_ics_for_range(ics, d("2026-01-01"), d("2026-12-31"), chrono_tz::UTC).unwrap();

    let dec_close: Vec<&str> = out
        .iter()
        .filter(|e| e.uid == "last-weekday" && e.local_date.starts_with("2026-12"))
        .map(|e| e.local_date.as_str())
        .collect();
    assert_eq!(dec_close, ["2026-12-31"]);

    let fri13: Vec<&str> = out
        .iter()
        .filter(|e| e.uid == "fri13")
        .map(|e| e.local_date.as_str())
        .collect();
    assert_eq!(fri13, ["2026-02-13", "2026-03-13", "2026-11-13"]);

    let y_byday: Vec<&str> = out
        .iter()
        .filter(|e| e.uid == "y-byday")
        .map(|e| e.local_date.as_str())
        .collect();
    assert_eq!(y_byday, ["2026-05-18"]);

    let ancient: Vec<&str> = out
        .iter()
        .filter(|e| e.uid == "ancient-daily" && e.local_date == "2026-12-07")
        .map(|e| e.local_date.as_str())
        .collect();
    assert_eq!(ancient, ["2026-12-07"]);
}

#[test]
fn ics_rejects_invalid_rrule_and_duration_edge_cases() {
    for bad_rule in [
        "FREQ=DAILY;COUNT=0",
        "FREQ=WEEKLY;WKST=1MO",
        "FREQ=MONTHLY;BYDAY=0MO",
        "FREQ=MONTHLY;BYMONTH=13",
    ] {
        let ics = format!(
            "BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:bad\nDTSTART:20261207T090000Z\nRRULE:{bad_rule}\nEND:VEVENT\nEND:VCALENDAR"
        );
        assert!(
            matches!(parse_ics(&ics), Err(CalendarError::InvalidRRule(_))),
            "expected error for {bad_rule}"
        );
    }

    for bad_dur in ["P", "PT", "P1T2H", "PT1HT2M"] {
        let ics = format!(
            "BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:bad\nDTSTART:20261207T090000Z\nDURATION:{bad_dur}\nEND:VEVENT\nEND:VCALENDAR"
        );
        assert!(
            matches!(parse_calendar(&ics), Err(CalendarError::InvalidDateTime(_))),
            "expected error for {bad_dur}"
        );
    }
}

#[test]
fn ics_preserves_wall_clock_duration_across_dst_and_handles_lord_howe_30m_gap() {
    // Same-zone DTSTART/DTEND starting on US fall-back day (2026-11-01 01:00 -> 02:30 CDT/CST is 2h30m UTC,
    // but subsequent non-DST days must be 01:00 -> 02:30 local wall time, NOT 01:00 -> 03:30!).
    let ics = "\
BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:dst-wall
SUMMARY:Night Lab
DTSTART;TZID=America/Chicago:20261101T010000
DTEND;TZID=America/Chicago:20261101T023000
RRULE:FREQ=DAILY;COUNT=2
END:VEVENT
BEGIN:VEVENT
UID:lord-howe
SUMMARY:Island Shift
DTSTART;TZID=Australia/Lord_Howe:20261004T021500
DURATION:PT1H
END:VEVENT
END:VCALENDAR
";
    let chicago = parse_timezone("America/Chicago").unwrap();
    let out = expand_ics_for_range(ics, d("2026-11-01"), d("2026-11-02"), chicago).unwrap();
    let nov2 = out.iter().find(|e| e.local_date == "2026-11-02").unwrap();
    assert_eq!(
        (nov2.start_time.as_str(), nov2.end_time.as_str()),
        ("01:00", "02:30")
    );

    // Australia/Lord_Howe springs forward 30 min on 2026-10-04 at 02:00 -> 02:30.
    // 02:15 falls in the 30-minute gap and should step to 02:45 (NOT 03:15!).
    let lh = parse_timezone("Australia/Lord_Howe").unwrap();
    let lh_out = expand_ics_for_range(ics, d("2026-10-04"), d("2026-10-04"), lh).unwrap();
    let lh_ev = lh_out.iter().find(|e| e.uid == "lord-howe").unwrap();
    assert_eq!(lh_ev.start_time, "02:45");
}

// ---------------------------------------------------------------------------
// Markdown table parser accuracy tests
// ---------------------------------------------------------------------------

#[test]
fn parser_handles_reordered_columns_missing_separator_second_table_and_day_prefix() {
    // 1. Reordered columns + "Day 5" as row 1 + no Objective column + second unrelated table after blank line.
    let md = "\
| Title | Topics | Day | Duration |
| --- | --- | --- | --- |
| Dynamic Programming | [ ] Knapsack - [x] LIS | Day 5 | 4 |

| Rubric | Weight |
| --- | --- |
| Attendance | 10% |
";
    let rows = parse_markdown_table(md).unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].day_number, 5);
    assert_eq!(rows[0].title, "Dynamic Programming");
    assert_eq!(rows[0].objective, "");
    assert_eq!(rows[0].duration_days, 4);
    assert_eq!(rows[0].topics.len(), 2);
    assert_eq!(rows[0].topics[0].title, "Knapsack");
    assert_eq!(rows[0].topics[1].title, "LIS");
    assert!(rows[0].topics[1].done);

    // 2. Table without separator row must not skip first data row!
    let no_sep =
        "| Day | Milestone | Topics |\n| 1 | Basics | Arrays, Strings |\n| 2 | Trees | BST |";
    let rows2 = parse_markdown_table(no_sep).unwrap();
    assert_eq!(rows2.len(), 2);
    assert_eq!(rows2[0].title, "Basics");
    assert_eq!(rows2[0].objective, "");
}

#[test]
fn parser_handles_backslash_parity_mixed_checkbox_lines_and_html_edge_cases() {
    // Even backslashes before `|` end the cell instead of gluing the next column.
    let md = "| Day | Milestone | Objective | Topics |\n|---|---|---|---|\n| 1 | C:\\dir\\\\| <p>Para 1</p><p>Para 2</p> | Intro<br>[ ] Loops<br><details open>Note</details> |";
    let rows = parse_markdown_table_raw(md).unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].title, "C:\\dir\\");
    assert_eq!(rows[0].objective, "Para 1\nPara 2");
    assert_eq!(rows[0].topics, vec!["Intro", "[ ] Loops", "Note"]);

    // Math prose like `<p and a = b>` must NOT be stripped as HTML.
    let math_md = format!(
        "| Day | Milestone | Objective | Topics |\n|---|---|---|---|\n| 1 | {} | x <p and a = b> y | a < b |",
        escape_table_cell("a | b \\| c")
    );
    let math_rows = parse_markdown_table_raw(&math_md).unwrap();
    assert_eq!(math_rows[0].title, "a | b \\| c");
    assert_eq!(math_rows[0].objective, "x <p and a = b> y");
}
