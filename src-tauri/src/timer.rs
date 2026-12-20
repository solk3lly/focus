use serde::Deserialize;
use std::{
    process::Command,
    sync::Mutex,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager, State};

#[derive(Default, Deserialize)]
#[serde(default)]
pub struct Alarm {
    id: String,
    at: Option<u64>,
    kind: String,
    since: Option<u64>,
    paused: Option<u64>,
    warmup: Option<u64>,
}
impl Alarm {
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
    tray_mode: String,
}
#[derive(Default)]
pub struct Timer {
    pub session: Option<String>,
    active: Option<Alarm>,
    notified: Option<String>,
    indonesian: bool,
    options: Options,
    break_due: bool,
}
impl Timer {
    pub fn has_session(&self) -> bool {
        self.active.is_some()
    }

    // Both the native deadline and the webview's successful completion can arrive first.
    fn finish(&mut self, id: String) -> bool {
        if self.notified.as_ref() == Some(&id) {
            return false;
        }
        self.notified = Some(id);
        true
    }
    fn poll(&mut self, ms: u64) -> bool {
        if self
            .active
            .as_ref()
            .and_then(|a| a.at)
            .is_some_and(|at| at <= ms)
        {
            let alarm = self.active.take().unwrap();
            self.break_due = alarm.kind == "break";
            return self.finish(alarm.id);
        }
        false
    }
    fn notify(&self) {
        let (enabled, custom, default) = if self.break_due {
            (
                self.options.break_enabled,
                &self.options.break_text,
                if self.indonesian {
                    "Jeda selesai."
                } else {
                    "Break complete."
                },
            )
        } else {
            (
                self.options.study_enabled,
                &self.options.study_text,
                if self.indonesian {
                    "Sesi belajar selesai."
                } else {
                    "Study session complete."
                },
            )
        };
        if enabled == Some(false) {
            return;
        }
        let message: String = if custom.trim().is_empty() {
            default.into()
        } else {
            custom.trim().chars().take(180).collect()
        };
        let message = message
            .replace('&', "&amp;")
            .replace('<', "&lt;")
            .replace('>', "&gt;");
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
    t.break_due = completed_kind == "break";
    if let Some(id) = completed {
        if t.finish(id) {
            t.notify()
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
            let now = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis() as u64;
            let store = app.state::<Mutex<Timer>>();
            let mut t = store.lock().unwrap();
            let due = t.poll(now);
            if due {
                t.notify()
            }
            let tick = due || (t.active.is_some() && n == 0);
            let mode = if t.options.tray_mode.is_empty() { "label-time" } else { t.options.tray_mode.as_str() };
            let label = t.active.as_ref().map(|a| a.label_with_mode(now, mode)).unwrap_or_default();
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
    assert!(!timer.poll(29));
    assert!(timer.has_session());
    assert!(timer.poll(30));
    assert!(!timer.has_session());
    assert!(!timer.poll(31));
    assert!(!timer.finish("first".into()));
    timer.active = Some(Alarm {
        id: "second".into(),
        at: None,
        ..Default::default()
    });
    assert!(!timer.poll(1000));
    assert!(timer.has_session());
    assert!(timer.finish("second".into()));
}
