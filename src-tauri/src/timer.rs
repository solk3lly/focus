use serde::Deserialize;
use std::{
    process::Command,
    sync::Mutex,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager, State};

#[derive(Deserialize)]
pub struct Alarm {
    id: String,
    at: Option<u64>,
}
#[derive(Default)]
pub struct Timer {
    pub session: Option<String>,
    active: Option<Alarm>,
    notified: Option<String>,
    indonesian: bool,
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
            return self.finish(alarm.id);
        }
        false
    }
    fn notify(&self) {
        let message = if self.indonesian {
            "Sesi belajar selesai."
        } else {
            "Study session complete."
        };
        std::thread::spawn(move || {
            if !Command::new("/usr/bin/notify-send")
                .args(["--app-name=Focus", "Focus", message])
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
) {
    let mut t = timer.lock().unwrap();
    if t.session.as_ref() != Some(&session) {
        return;
    }
    t.indonesian = indonesian;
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
            drop(t);
            if tick {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.eval("window.focusDesktop?.tick?.()");
                }
            }
        }
    });
}

#[test]
fn deadline_and_completion_notify_once() {
    let mut timer = Timer {
        active: Some(Alarm {
            id: "first".into(),
            at: Some(30),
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
    });
    assert!(!timer.poll(1000));
    assert!(timer.has_session());
    assert!(timer.finish("second".into()));
}
