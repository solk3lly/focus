//! Local crash report logging, diagnostic summary collection, and OS folder opening.

static LOGS_DIR: std::sync::OnceLock<std::path::PathBuf> = std::sync::OnceLock::new();

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticsInfo {
    pub logs_dir: String,
    pub latest_crash_file: Option<String>,
    pub latest_crash_preview: Option<String>,
    pub crash_count: usize,
}

/// Registers the local logs directory for panic crash dumps.
pub fn set_logs_dir(dir: std::path::PathBuf) {
    let _ = std::fs::create_dir_all(&dir);
    let _ = LOGS_DIR.set(dir);
}

/// Installs a panic hook that writes sanitized local crash reports (OS, app version,
/// timestamp, panic location, message, and backtrace — zero personal study data).
pub fn install_panic_hook() {
    let prev = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let dir = LOGS_DIR
            .get()
            .cloned()
            .unwrap_or_else(|| std::env::temp_dir().join("focus-logs"));
        let _ = std::fs::create_dir_all(&dir);
        if let Ok(entries) = std::fs::read_dir(&dir) {
            let mut crash_files: Vec<(String, std::path::PathBuf)> = entries
                .flatten()
                .filter_map(|e| {
                    let ft = e.file_type().ok()?;
                    if !ft.is_file() {
                        return None;
                    }
                    let name = e.file_name().to_string_lossy().to_string();
                    if name.starts_with("crash-") && name.ends_with(".log") {
                        Some((name, e.path()))
                    } else {
                        None
                    }
                })
                .collect();
            crash_files.sort_by(|a, b| b.0.cmp(&a.0));
            for (_, old_path) in crash_files.into_iter().skip(9) {
                let _ = std::fs::remove_file(old_path);
            }
        }
        let now = chrono::Utc::now();
        let filename = format!("crash-{}.log", now.format("%Y%m%dT%H%M%SZ"));
        let path = dir.join(filename);

        let location = info
            .location()
            .map(|l| format!("{}:{}:{}", l.file(), l.line(), l.column()))
            .unwrap_or_else(|| "unknown".to_string());
        let message = if let Some(s) = info.payload().downcast_ref::<&str>() {
            (*s).to_string()
        } else if let Some(s) = info.payload().downcast_ref::<String>() {
            s.clone()
        } else {
            "non-string panic payload".to_string()
        };
        let backtrace = std::backtrace::Backtrace::force_capture();
        let report = format!(
            "Focus Crash Report\nTimestamp (UTC): {}\nVersion: {}\nOS: {} ({})\nLocation: {}\nMessage: {}\n\nBacktrace:\n{}\n",
            now.to_rfc3339(),
            env!("CARGO_PKG_VERSION"),
            std::env::consts::OS,
            std::env::consts::ARCH,
            location,
            message,
            backtrace
        );
        let _ = std::fs::write(&path, report);
        prev(info);
    }));
}

pub fn collect_diagnostics(app_data_dir: &std::path::Path) -> DiagnosticsInfo {
    let logs_dir = app_data_dir.join("logs");
    let _ = std::fs::create_dir_all(&logs_dir);
    let mut crash_files: Vec<(String, std::path::PathBuf)> = Vec::new();
    if let Ok(entries) = std::fs::read_dir(&logs_dir) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with("crash-") && name.ends_with(".log") {
                crash_files.push((name, entry.path()));
            }
        }
    }
    crash_files.sort_by(|a, b| b.0.cmp(&a.0));
    let crash_count = crash_files.len();
    let (latest_crash_file, latest_crash_preview) = match crash_files.first() {
        Some((name, path)) => {
            let content = std::fs::read_to_string(path).ok().map(|s| {
                if s.len() > 16_384 {
                    s.chars().take(16_384).collect()
                } else {
                    s
                }
            });
            (Some(name.clone()), content)
        }
        None => (None, None),
    };
    DiagnosticsInfo {
        logs_dir: logs_dir.to_string_lossy().to_string(),
        latest_crash_file,
        latest_crash_preview,
        crash_count,
    }
}

pub fn open_folder_in_os(path: &std::path::Path) -> Result<(), String> {
    std::fs::create_dir_all(path).map_err(|e| e.to_string())?;
    #[cfg(target_os = "windows")]
    let status = std::process::Command::new("explorer").arg(path).spawn();
    #[cfg(target_os = "macos")]
    let status = std::process::Command::new("open").arg(path).spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let status = std::process::Command::new("xdg-open").arg(path).spawn();
    status.map(|_| ()).map_err(|e| e.to_string())
}
