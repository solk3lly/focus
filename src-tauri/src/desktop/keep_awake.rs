//! Cross-platform display keep-awake during fullscreen focus sessions.

#[cfg(target_os = "macos")]
static CAFFEINATE_CHILD: std::sync::OnceLock<std::sync::Mutex<Option<std::process::Child>>> =
    std::sync::OnceLock::new();

#[cfg(all(unix, not(target_os = "macos")))]
static LINUX_INHIBIT_CHILD: std::sync::OnceLock<std::sync::Mutex<Option<std::process::Child>>> =
    std::sync::OnceLock::new();

#[cfg(target_os = "windows")]
static WINDOWS_KEEPAWAKE_TX: std::sync::OnceLock<std::sync::mpsc::Sender<bool>> =
    std::sync::OnceLock::new();

/// Keeps the OS display awake during fullscreen focus (`awake = true`) or restores normal sleep.
pub fn set_display_awake(awake: bool) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let tx = WINDOWS_KEEPAWAKE_TX.get_or_init(|| {
            let (tx, rx) = std::sync::mpsc::channel::<bool>();
            let _ = std::thread::Builder::new()
                .name("focus-keepawake".into())
                .spawn(move || {
                    const ES_CONTINUOUS: u32 = 0x8000_0000;
                    const ES_SYSTEM_REQUIRED: u32 = 0x0000_0001;
                    const ES_DISPLAY_REQUIRED: u32 = 0x0000_0002;
                    extern "system" {
                        fn SetThreadExecutionState(es_flags: u32) -> u32;
                    }
                    while let Ok(enable) = rx.recv() {
                        let flags = if enable {
                            ES_CONTINUOUS | ES_DISPLAY_REQUIRED | ES_SYSTEM_REQUIRED
                        } else {
                            ES_CONTINUOUS
                        };
                        let prev = unsafe { SetThreadExecutionState(flags) };
                        if prev == 0 {
                            tauri_plugin_log::log::warn!(
                                "SetThreadExecutionState failed (awake={enable})"
                            );
                        }
                    }
                    // Ensure thread clears execution state if channel closes.
                    unsafe {
                        SetThreadExecutionState(ES_CONTINUOUS);
                    }
                });
            tx
        });
        tx.send(awake)
            .map_err(|_| "Failed to signal Windows keep-awake worker.".to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        let lock = CAFFEINATE_CHILD.get_or_init(|| std::sync::Mutex::new(None));
        let mut guard = lock
            .lock()
            .map_err(|_| "caffeinate mutex poisoned".to_string())?;
        if let Some(mut child) = guard.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
        if awake {
            let pid = std::process::id().to_string();
            let child = std::process::Command::new("caffeinate")
                .args(["-d", "-i", "-w", &pid])
                .spawn()
                .map_err(|e| format!("Failed to start caffeinate: {e}"))?;
            *guard = Some(child);
        }
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let lock = LINUX_INHIBIT_CHILD.get_or_init(|| std::sync::Mutex::new(None));
        let mut guard = lock
            .lock()
            .map_err(|_| "linux inhibit mutex poisoned".to_string())?;
        if let Some(mut child) = guard.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
        if awake {
            // Try desktop D-Bus inhibitors in order; each holds an auto-releasing D-Bus lock
            // for the lifetime of the child process so a crash never leaks an inhibit cookie.
            let candidates: &[(&str, &[&str])] = &[
                (
                    "gnome-session-inhibit",
                    &[
                        "--inhibit",
                        "idle",
                        "--app-id",
                        "Focus",
                        "--reason",
                        "Focus session active",
                        "sleep",
                        "infinity",
                    ],
                ),
                ("kde-inhibit", &["--screenSaver", "sleep", "infinity"]),
                (
                    "systemd-inhibit",
                    &[
                        "--what=idle",
                        "--who=Focus",
                        "--why=Focus session active",
                        "sleep",
                        "infinity",
                    ],
                ),
            ];
            let mut spawned = None;
            for (bin, args) in candidates {
                if let Ok(child) = std::process::Command::new(bin)
                    .args(*args)
                    .stdin(std::process::Stdio::null())
                    .stdout(std::process::Stdio::null())
                    .stderr(std::process::Stdio::null())
                    .spawn()
                {
                    spawned = Some(child);
                    break;
                }
            }
            if let Some(child) = spawned {
                *guard = Some(child);
            } else {
                tauri_plugin_log::log::warn!(
                    "No Linux D-Bus inhibit utility available (tried gnome-session-inhibit, kde-inhibit, systemd-inhibit)"
                );
            }
        }
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos", unix)))]
    {
        let _ = awake;
    }
    Ok(())
}
