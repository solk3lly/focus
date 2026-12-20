use serde::Deserialize;
use std::{
    process::Command,
    sync::Mutex,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager, State};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum NotifyKind {
    Study,
    Break,
    Overtime,
}

#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Alarm {
    id: String,
    at: Option<u64>,
    overtime_at: Option<u64>,
    kind: String,
    since: Option<u64>,
    paused: Option<u64>,
    warmup: Option<u64>,
}
impl Alarm {
    #[cfg(test)]
    fn label(&self, now: u64) -> String {
        self.label_with_mode(now, "label-time")
    }
    fn label_with_mode(&self, now: u64, mode: &str) -> String {
        if mode == "hidden" {
            return String::new();
        }
        let (label, seconds) = if let Some(seconds) = self.paused {
            ("Paused", seconds)
        } else if let Some(end) = self.warmup.filter(|end| *end > now) {
            ("Spark", (end - now).div_ceil(1000))
        } else {
            let label = if self.kind == "break" {
                "Break"
            } else {
                "Focus"
            };
            let seconds = self.since.map_or_else(
                || {
                    self.at
                        .unwrap_or_default()
                        .saturating_sub(now)
                        .div_ceil(1000)
                },
                |start| now.saturating_sub(start) / 1000,
            );
            (label, seconds)
        };
        match mode {
            "time" => format!("{:02}:{:02}", seconds / 60, seconds % 60),
            "phase" => label.to_string(),
            _ => format!("{label} {:02}:{:02}", seconds / 60, seconds % 60),
        }
    }
}

#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Options {
    study_enabled: Option<bool>,
    break_enabled: Option<bool>,
    study_text: String,
    break_text: String,
    study_default_text: String,
    break_default_text: String,
    overtime_default_text: String,
    tray_mode: String,
    quiet_enabled: bool,
    quiet_start_minutes: Option<u16>,
    quiet_end_minutes: Option<u16>,
    tz_offset_minutes: i32,
}

#[derive(Default)]
pub struct Timer {
    pub session: Option<String>,
    active: Option<Alarm>,
    notified: Option<String>,
    overtime_notified: Option<String>,
    indonesian: bool,
    options: Options,
}

fn current_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

impl Timer {
    pub fn has_session(&self) -> bool {
        self.active.is_some()
    }

    fn is_quiet_at(&self, now_ms: u64) -> bool {
        if !self.options.quiet_enabled {
            return false;
        }
        let (Some(start), Some(end)) = (
            self.options.quiet_start_minutes,
            self.options.quiet_end_minutes,
        ) else {
            return false;
        };
        if start == end || start >= 1440 || end >= 1440 {
            return false;
        }
        let total_minutes = (now_ms / 60_000) as i64 + i64::from(self.options.tz_offset_minutes);
        let minute_of_day = total_minutes.rem_euclid(1440) as u16;
        if start < end {
            minute_of_day >= start && minute_of_day < end
        } else {
            minute_of_day >= start || minute_of_day < end
        }
    }

    // Both the native deadline and the webview's successful completion can arrive first.
    fn finish(&mut self, id: String) -> bool {
        if self.notified.as_ref() == Some(&id) {
            return false;
        }
        self.notified = Some(id);
        true
    }

    fn poll(&mut self, ms: u64) -> Option<NotifyKind> {
        if self
            .active
            .as_ref()
            .and_then(|a| a.at)
            .is_some_and(|at| at <= ms)
        {
            let alarm = self.active.take().unwrap();
            let kind = if alarm.kind == "break" {
                NotifyKind::Break
            } else {
                NotifyKind::Study
            };
            return self.finish(alarm.id).then_some(kind);
        }
        if let Some(alarm) = self.active.as_ref() {
            if alarm.overtime_at.is_some_and(|at| at <= ms)
                && self.overtime_notified.as_ref() != Some(&alarm.id)
            {
                self.overtime_notified = Some(alarm.id.clone());
                return Some(NotifyKind::Overtime);
            }
        }
        None
    }

    fn resolve_notification_message(&self, kind: NotifyKind, now_ms: u64) -> Option<String> {
        if self.is_quiet_at(now_ms) {
            return None;
        }
        let raw = match kind {
            NotifyKind::Break => {
                if self.options.break_enabled == Some(false) {
                    return None;
                }
                if !self.options.break_text.trim().is_empty() {
                    self.options.break_text.trim().to_string()
                } else if !self.options.break_default_text.trim().is_empty() {
                    self.options.break_default_text.trim().to_string()
                } else if self.indonesian {
                    "Jeda selesai.".into()
                } else {
                    "Break complete.".into()
                }
            }
            NotifyKind::Study => {
                if self.options.study_enabled == Some(false) {
                    return None;
                }
                if !self.options.study_text.trim().is_empty() {
                    self.options.study_text.trim().to_string()
                } else if !self.options.study_default_text.trim().is_empty() {
                    self.options.study_default_text.trim().to_string()
                } else if self.indonesian {
                    "Sesi belajar selesai.".into()
                } else {
                    "Study session complete.".into()
                }
            }
            NotifyKind::Overtime => {
                if !self.options.overtime_default_text.trim().is_empty() {
                    self.options.overtime_default_text.trim().to_string()
                } else if self.indonesian {
                    "Durasi fokus target tercapai. Timer berlanjut ke waktu tambahan.".into()
                } else {
                    "Target focus duration reached. Timer is continuing in overtime.".into()
                }
            }
        };
        let truncated: String = raw.chars().take(180).collect();
        Some(
            truncated
                .replace('&', "&amp;")
                .replace('<', "&lt;")
                .replace('>', "&gt;"),
        )
    }

    fn notify(&self, kind: NotifyKind, now_ms: u64) {
        let Some(message) = self.resolve_notification_message(kind, now_ms) else {
            return;
        };
        std::thread::spawn(move || {
            if !Command::new("/usr/bin/notify-send")
                .args(["--app-name=Focus", "--", "Focus", &message])
                .status()
                .is_ok_and(|s| s.success())
            {
                eprintln!("Desktop notification unavailable");
            }
        });
    }
}

#[tauri::command]
pub fn sync_timer(
    timer: State<Mutex<Timer>>,
    session: String,
    active: Option<Alarm>,
    completed: Option<String>,
    indonesian: bool,
    options: Options,
    completed_kind: String,
) {
    let mut t = timer.lock().unwrap();
    if t.session.as_ref() != Some(&session) {
        return;
    }
    t.indonesian = indonesian;
    t.options = options;
    let kind = if completed_kind == "break" {
        NotifyKind::Break
    } else {
        NotifyKind::Study
    };
    if let Some(id) = completed {
        if t.finish(id) {
            t.notify(kind, current_epoch_ms())
        }
    }
    t.active = active;
}

pub fn watch(app: AppHandle) {
    std::thread::spawn(move || {
        let mut n = 0;
        let mut last = String::new();
        loop {
            std::thread::sleep(Duration::from_secs(1));
            n = (n + 1) % 10;
            let now = current_epoch_ms();
            let store = app.state::<Mutex<Timer>>();
            let mut t = store.lock().unwrap();
            let due = t.poll(now);
            if let Some(kind) = due {
                t.notify(kind, now);
            }
            let tick = due.is_some() || (t.active.is_some() && n == 0);
            let mode = if t.options.tray_mode.is_empty() {
                "label-time"
            } else {
                t.options.tray_mode.as_str()
            };
            let label = t
                .active
                .as_ref()
                .map(|a| a.label_with_mode(now, mode))
                .unwrap_or_default();
            drop(t);
            if label != last {
                if let Some(tray) = app.tray_by_id("focus") {
                    let _ = tray.set_title(Some(label.as_str()));
                }
                if let Some(item) = app.try_state::<tauri::menu::MenuItem<tauri::Wry>>() {
                    let text = if label.is_empty() {
                        "Show Focus".to_string()
                    } else {
                        format!("Show Focus · {label}")
                    };
                    let _ = item.set_text(text);
                }
                last = label;
            }
            if tick {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.eval("window.focusDesktop?.tick?.()");
                }
            }
        }
    });
}

#[test]
fn tray_clock_tracks_deadlines_and_pauses() {
    let mut alarm = Alarm {
        at: Some(61001),
        kind: "break".into(),
        ..Default::default()
    };
    assert_eq!(alarm.label(1000), "Break 01:01");
    alarm.paused = Some(59);
    assert_eq!(alarm.label(30000), "Paused 00:59");
    alarm.paused = None;
    alarm.kind = "study".into();
    alarm.since = Some(1000);
    assert_eq!(alarm.label(63000), "Focus 01:02");
    assert_eq!(alarm.label_with_mode(63000, "time"), "01:02");
    assert_eq!(alarm.label_with_mode(63000, "phase"), "Focus");
    assert_eq!(alarm.label_with_mode(63000, "hidden"), "");
}

#[test]
fn deadline_and_completion_notify_once() {
    let mut timer = Timer {
        active: Some(Alarm {
            id: "first".into(),
            at: Some(30),
            ..Default::default()
        }),
        ..Default::default()
    };
    assert_eq!(timer.poll(29), None);
    assert!(timer.has_session());
    assert_eq!(timer.poll(30), Some(NotifyKind::Study));
    assert!(!timer.has_session());
    assert_eq!(timer.poll(31), None);
    assert!(!timer.finish("first".into()));
    timer.active = Some(Alarm {
        id: "second".into(),
        at: None,
        ..Default::default()
    });
    assert_eq!(timer.poll(1000), None);
    assert!(timer.has_session());
    assert!(timer.finish("second".into()));
}

#[test]
fn quiet_hours_respects_timezone_and_overnight_windows() {
    let mut timer = Timer::default();
    // Overnight window: 22:00 (1320) to 07:00 (420) in UTC+7 (+420 min)
    timer.options.quiet_enabled = true;
    timer.options.quiet_start_minutes = Some(22 * 60);
    timer.options.quiet_end_minutes = Some(7 * 60);
    timer.options.tz_offset_minutes = 7 * 60;
    timer.options.study_default_text = "Session complete.".into();

    // 15:30 UTC == 22:30 UTC+7 -> quiet!
    let at_2230_wib = (15 * 60 + 30) * 60_000;
    assert!(timer.is_quiet_at(at_2230_wib));
    assert_eq!(timer.resolve_notification_message(NotifyKind::Study, at_2230_wib), None);

    // 23:30 UTC == 06:30 UTC+7 -> still quiet!
    let at_0630_wib = (23 * 60 + 30) * 60_000;
    assert!(timer.is_quiet_at(at_0630_wib));

    // 00:00 UTC == 07:00 UTC+7 -> end boundary is exclusive -> NOT quiet!
    let at_0700_wib = 0;
    assert!(!timer.is_quiet_at(at_0700_wib));
    assert_eq!(
        timer.resolve_notification_message(NotifyKind::Study, at_0700_wib),
        Some("Session complete.".into())
    );

    // Same-day window: 13:00 to 15:00 in UTC-5 (-300 min)
    timer.options.quiet_start_minutes = Some(13 * 60);
    timer.options.quiet_end_minutes = Some(15 * 60);
    timer.options.tz_offset_minutes = -5 * 60;
    // 18:30 UTC == 13:30 UTC-5 -> quiet
    assert!(timer.is_quiet_at((18 * 60 + 30) * 60_000));
    // 17:30 UTC == 12:30 UTC-5 -> not quiet
    assert!(!timer.is_quiet_at((17 * 60 + 30) * 60_000));
}

#[test]
fn overtime_notification_fires_once_without_clearing_active_session() {
    let mut timer = Timer {
        active: Some(Alarm {
            id: "ot-1".into(),
            at: Some(500_000),
            overtime_at: Some(100_000),
            kind: "study".into(),
            ..Default::default()
        }),
        options: Options {
            overtime_default_text: "Target reached.".into(),
            ..Default::default()
        },
        ..Default::default()
    };
    assert_eq!(timer.poll(99_999), None);
    assert_eq!(timer.poll(100_000), Some(NotifyKind::Overtime));
    assert!(timer.has_session());
    assert_eq!(
        timer.resolve_notification_message(NotifyKind::Overtime, 100_000),
        Some("Target reached.".into())
    );
    // Subsequent polls must not re-fire overtime notification
    assert_eq!(timer.poll(100_500), None);
    assert!(timer.has_session());
}
