use std::{env, fs, io::Write, path::PathBuf, sync::Mutex};
use tauri::{LogicalSize, PhysicalPosition, PhysicalSize, State, WebviewWindow};

struct Geometry {
    size: PhysicalSize<u32>,
    position: PhysicalPosition<i32>,
    maximized: bool,
}
#[derive(Default)]
pub struct View(Mutex<Option<Geometry>>);

pub fn clamp_compact_size(width: f64, height: f64) -> (f64, f64) {
    (width.clamp(300.0, 900.0), height.clamp(200.0, 700.0))
}

pub fn clamp_compact_opacity(opacity: f64) -> f64 {
    if !opacity.is_finite() { 1.0 } else { opacity.clamp(0.4, 1.0) }
}

#[tauri::command]
pub fn set_compact_options(window: WebviewWindow, width: Option<f64>, height: Option<f64>, opacity: Option<f64>) -> Result<(f64, f64, f64), String> {
    let (w, h) = clamp_compact_size(width.unwrap_or(390.0), height.unwrap_or(305.0));
    let op = clamp_compact_opacity(opacity.unwrap_or(1.0));
    window.set_size(LogicalSize::new(w, h)).map_err(|_| "Could not resize mini window".to_string())?;
    Ok((w, h, op))
}

#[tauri::command]
pub fn timer_view(window: WebviewWindow, view: State<View>, mode: String) -> Result<(), String> {
    let mut saved = view.0.lock().unwrap();
    let mut apply = || -> tauri::Result<()> {
        if mode == "normal" {
            if let Some(old) = saved.as_ref() {
                window.set_fullscreen(false)?;
                window.set_always_on_top(false)?;
                window.set_min_size(Some(LogicalSize::new(340., 480.)))?;
                window.set_size(old.size)?;
                window.set_position(old.position)?;
                if old.maximized {
                    window.maximize()?;
                }
                *saved = None;
            }
        } else {
            if saved.is_none() {
                *saved = Some(Geometry {
                    size: window.inner_size()?,
                    position: window.outer_position()?,
                    maximized: window.is_maximized()?,
                });
            }
            if mode == "compact" {
                window.set_fullscreen(false)?;
                window.unmaximize()?;
                window.set_min_size(Some(LogicalSize::new(340., 245.)))?;
                window.set_size(LogicalSize::new(390., 305.))?;
                window.set_always_on_top(true)?;
            } else {
                window.set_always_on_top(false)?;
                window.set_fullscreen(true)?;
            }
        }
        Ok(())
    };
    apply().map_err(|_| "Could not change timer view".to_string())
}

#[tauri::command]
pub fn launch_at_login(enabled: Option<bool>) -> Result<bool, String> {
    let home = PathBuf::from(env::var_os("HOME").ok_or("Home directory unavailable")?);
    let dir = env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .unwrap_or_else(|| home.join(".config"))
        .join("autostart");
    login_entry(
        dir,
        home.join(".local/bin/io.github.solk3lly.focus"),
        enabled,
    )
}

fn login_entry(dir: PathBuf, binary: PathBuf, enabled: Option<bool>) -> Result<bool, String> {
    let file = dir.join("io.github.solk3lly.focus.desktop");
    let path = binary.to_str().ok_or("Invalid installation path")?;
    if path.contains(['\n', '\r', '"', '$', '`', '\\', '%']) {
        return Err("Unsupported installation path".into());
    }
    let entry=format!("[Desktop Entry]\nType=Application\nName=Focus Desktop\nExec=\"{path}\"\nX-Focus-Managed=true\n");
    let exists = match fs::read_to_string(&file) {
        Ok(s) if s == entry => true,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => false,
        _ => {
            return Err(
                "A separate login entry already exists. Manage it in Startup Applications.".into(),
            )
        }
    };
    let Some(want) = enabled else {
        return Ok(exists);
    };
    if want == exists {
        return Ok(exists);
    }
    let error = |_: std::io::Error| "Unable to update Startup Applications".to_string();
    if want {
        if !binary.is_file() {
            return Err("Install Focus Desktop before enabling launch at login.".into());
        }
        fs::create_dir_all(dir).map_err(error)?;
        fs::File::create_new(file)
            .map_err(error)?
            .write_all(entry.as_bytes())
            .map_err(error)?;
    } else {
        fs::remove_file(file).map_err(error)?;
    }
    Ok(want)
}

#[test]
fn login_preference_only_manages_its_own_entry() {
    use rand_core::{OsRng, RngCore};
    let root = env::temp_dir().join(format!("focus-login-{}", OsRng.next_u64()));
    fs::create_dir(&root).unwrap();
    let dir = root.join("autostart");
    let binary = root.join("test focus");
    let file = dir.join("io.github.solk3lly.focus.desktop");
    let set = |value| login_entry(dir.clone(), binary.clone(), value);
    assert!(!set(None).unwrap());
    assert!(set(Some(true)).is_err());
    assert!(!dir.exists());
    fs::File::create_new(&binary).unwrap();
    assert!(set(Some(true)).unwrap());
    assert!(set(None).unwrap());
    assert!(set(Some(true)).unwrap());
    assert!(!set(Some(false)).unwrap());
    assert!(!file.exists());
    fs::write(&file, "User entry").unwrap();
    assert!(set(Some(false)).is_err());
    assert!(set(Some(true)).is_err());
    assert_eq!(fs::read_to_string(file).unwrap(), "User entry");
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn compact_options_clamp_safely() {
    assert_eq!(clamp_compact_size(120.0, 90.0), (300.0, 200.0));
    assert_eq!(clamp_compact_size(1200.0, 900.0), (900.0, 700.0));
    assert_eq!(clamp_compact_opacity(0.1), 0.4);
    assert_eq!(clamp_compact_opacity(2.0), 1.0);
    assert_eq!(clamp_compact_opacity(f64::NAN), 1.0);
}
