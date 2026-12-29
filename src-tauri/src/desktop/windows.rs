//! Main window geometry persistence, Floating Companion Widget lifecycle, and WebView zoom.

use focus_core::timer::TimerPhase;
use tauri::{AppHandle, Emitter, Manager, Runtime, WebviewUrl, WebviewWindowBuilder};

use super::keep_awake::set_display_awake;
use crate::state::AppState;

static FLOAT_POSITION: std::sync::Mutex<Option<(i32, i32)>> = std::sync::Mutex::new(None);
/// Where opening the checklist moved the widget to, and where it was before (physical y).
static FLOAT_MOVED_UP: std::sync::Mutex<Option<(i32, i32)>> = std::sync::Mutex::new(None);
const FLOAT_WIDTH: f64 = 364.0;
const FLOAT_COMPACT_HEIGHT: f64 = 132.0;
const FLOAT_EXPANDED_HEIGHT: f64 = 420.0;

#[derive(Debug, Clone, Default, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MainWindowState {
    pub x: Option<i32>,
    pub y: Option<i32>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    #[serde(default)]
    pub maximized: bool,
    #[serde(default)]
    pub float_x: Option<i32>,
    #[serde(default)]
    pub float_y: Option<i32>,
}

static MAIN_WINDOW_STATE: std::sync::Mutex<Option<MainWindowState>> = std::sync::Mutex::new(None);
static MAIN_WINDOW_FILE_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

const MAIN_WINDOW_MIN_LOGICAL_W: f64 = 960.0;
const MAIN_WINDOW_MIN_LOGICAL_H: f64 = 640.0;

fn main_window_state_path(app_data_dir: &std::path::Path) -> std::path::PathBuf {
    app_data_dir.join("main-window-state.json")
}

fn load_main_window_state(app_data_dir: &std::path::Path) -> MainWindowState {
    let _guard = MAIN_WINDOW_FILE_LOCK.lock();
    let path = main_window_state_path(app_data_dir);
    let Ok(raw) = std::fs::read_to_string(&path) else {
        return MainWindowState::default();
    };
    match serde_json::from_str::<MainWindowState>(&raw) {
        Ok(st) => st,
        Err(err) => {
            tauri_plugin_log::log::warn!("Corrupt main-window-state.json: {err}");
            crate::backup_sync::preserve_corrupt_config(&path);
            MainWindowState::default()
        }
    }
}

fn write_main_window_state(app_data_dir: &std::path::Path, state: &MainWindowState) {
    let _guard = MAIN_WINDOW_FILE_LOCK.lock();
    let path = main_window_state_path(app_data_dir);
    if let Ok(json) = serde_json::to_string_pretty(state) {
        if let Err(err) = crate::backup_sync::atomic_write_file(&path, json.as_bytes()) {
            tauri_plugin_log::log::warn!("Failed writing main-window-state.json: {err}");
        }
    }
}

/// Captures the main window's current physical bounds in memory when visible, unminimized, and unmaximized.
/// Queries OS window geometry outside the mutex lock to avoid re-entrant deadlocks.
pub fn capture_main_window_state<R: Runtime>(win: &tauri::WebviewWindow<R>) {
    let visible = win.is_visible().unwrap_or(false);
    let minimized = win.is_minimized().unwrap_or(false);
    // Fullscreen is temporary, so its size must not become the size of the window.
    if !visible || minimized || win.is_fullscreen().unwrap_or(false) {
        return;
    }
    let maximized = win.is_maximized().unwrap_or(false);
    let bounds = if !maximized {
        match (win.outer_position(), win.inner_size(), win.scale_factor()) {
            (Ok(pos), Ok(size), Ok(scale)) => {
                let s = scale.max(0.5);
                let min_w = (MAIN_WINDOW_MIN_LOGICAL_W * s).round() as u32;
                let min_h = (MAIN_WINDOW_MIN_LOGICAL_H * s).round() as u32;
                if pos.x > -30_000 && pos.y > -30_000 && size.width >= min_w && size.height >= min_h
                {
                    Some((pos.x, pos.y, size.width, size.height))
                } else {
                    None
                }
            }
            _ => None,
        }
    } else {
        None
    };

    if let Ok(mut guard) = MAIN_WINDOW_STATE.lock() {
        let mut next = guard.clone().unwrap_or_default();
        next.maximized = maximized;
        if let Some((x, y, w, h)) = bounds {
            next.x = Some(x);
            next.y = Some(y);
            next.width = Some(w);
            next.height = Some(h);
        }
        *guard = Some(next);
    }
}

/// Persists the last valid main window bounds + maximized flag to disk.
pub fn persist_main_window_state<R: Runtime>(app: &AppHandle<R>) {
    if let Some(win) = app.get_webview_window("main") {
        capture_main_window_state(&win);
    }
    let Ok(app_data_dir) = app.path().app_data_dir() else {
        return;
    };
    let state = MAIN_WINDOW_STATE.lock().ok().and_then(|g| g.clone());
    if let Some(st) = state {
        write_main_window_state(&app_data_dir, &st);
    }
}

fn find_best_monitor_and_clamp(
    x: i32,
    y: i32,
    w: u32,
    h: u32,
    monitors: &[tauri::Monitor],
) -> Option<(i32, i32, u32, u32)> {
    if x <= -30_000 || y <= -30_000 {
        return None;
    }
    let x64 = i64::from(x);
    let y64 = i64::from(y);
    let w64 = i64::from(w);
    let h64 = i64::from(h);
    let right = x64.saturating_add(w64);
    let bottom = y64.saturating_add(h64);

    let mut best: Option<(&tauri::Monitor, i64)> = None;
    for m in monitors {
        let wa = m.work_area();
        let mx = i64::from(wa.position.x);
        let my = i64::from(wa.position.y);
        let m_right = mx.saturating_add(i64::from(wa.size.width));
        let m_bottom = my.saturating_add(i64::from(wa.size.height));
        let overlap_w = right.min(m_right).saturating_sub(x64.max(mx));
        let overlap_h = bottom.min(m_bottom).saturating_sub(y64.max(my));
        if overlap_w >= 64 && overlap_h >= 48 {
            let area = overlap_w.saturating_mul(overlap_h);
            if best.is_none_or(|(_, best_area)| area > best_area) {
                best = Some((m, area));
            }
        }
    }

    let (target, _) = best?;
    let wa = target.work_area();
    let scale = target.scale_factor().max(0.5);
    let min_w = i64::from((MAIN_WINDOW_MIN_LOGICAL_W * scale).round() as u32);
    let min_h = i64::from((MAIN_WINDOW_MIN_LOGICAL_H * scale).round() as u32);

    let mx = i64::from(wa.position.x);
    let my = i64::from(wa.position.y);
    let mw = i64::from(wa.size.width);
    let mh = i64::from(wa.size.height);

    if w64 < min_w || h64 < min_h || mw < min_w || mh < min_h {
        return None;
    }

    let clamped_w = w64.clamp(min_w, mw);
    let clamped_h = h64.clamp(min_h, mh);
    // Keep frameless titlebar strictly reachable inside the target work area.
    let max_x = mx.saturating_add(mw.saturating_sub(clamped_w));
    let max_y = my.saturating_add(mh.saturating_sub(48));
    let clamped_x = x64.clamp(mx, max_x.max(mx));
    let clamped_y = y64.clamp(my, max_y.max(my));

    Some((
        clamped_x as i32,
        clamped_y as i32,
        clamped_w as u32,
        clamped_h as u32,
    ))
}

/// Restores saved physical bounds if valid and on-screen; otherwise centers the window.
pub fn restore_main_window_state<R: Runtime>(
    win: &tauri::WebviewWindow<R>,
    app_data_dir: &std::path::Path,
) {
    let saved = load_main_window_state(app_data_dir);
    if let Ok(mut guard) = MAIN_WINDOW_STATE.lock() {
        *guard = Some(saved.clone());
    }
    if let (Some(fx), Some(fy)) = (saved.float_x, saved.float_y) {
        if let Ok(mut fg) = FLOAT_POSITION.lock() {
            if fg.is_none() {
                *fg = Some((fx, fy));
            }
        }
    }

    let restored = match (saved.x, saved.y, saved.width, saved.height) {
        (Some(x), Some(y), Some(w), Some(h)) => {
            let monitors = win.available_monitors().unwrap_or_default();
            if monitors.is_empty() {
                if w >= MAIN_WINDOW_MIN_LOGICAL_W as u32 && h >= MAIN_WINDOW_MIN_LOGICAL_H as u32 {
                    let _ = win.set_size(tauri::Size::Physical(tauri::PhysicalSize::new(w, h)));
                    let _ = win.set_position(tauri::Position::Physical(
                        tauri::PhysicalPosition::new(x, y),
                    ));
                    true
                } else {
                    false
                }
            } else if let Some((cx, cy, cw, ch)) =
                find_best_monitor_and_clamp(x, y, w, h, &monitors)
            {
                let _ = win.set_size(tauri::Size::Physical(tauri::PhysicalSize::new(cw, ch)));
                let _ = win.set_position(tauri::Position::Physical(tauri::PhysicalPosition::new(
                    cx, cy,
                )));
                true
            } else {
                false
            }
        }
        _ => false,
    };

    if !restored {
        let _ = win.center();
    }
    if saved.maximized {
        let _ = win.maximize();
    }
}

/// The physical y the compact widget belongs at. Opening the checklist near the bottom of the screen moves
/// the widget up, and this undoes that unless the user has dragged it since.
fn compact_float_y(y: i32) -> i32 {
    let moved = FLOAT_MOVED_UP.lock().ok().and_then(|g| *g);
    match moved {
        Some((moved_to, before)) if (y - moved_to).abs() <= 4 => before,
        _ => y,
    }
}

/// Fits the open checklist between `top` and `bottom`, moving it up when there is no room below.
fn fit_expanded_float(y: f64, top: f64, bottom: f64) -> (f64, f64) {
    const GAP: f64 = 8.0;
    let height = FLOAT_EXPANDED_HEIGHT.min((bottom - top - 2.0 * GAP).max(FLOAT_COMPACT_HEIGHT));
    (y.min(bottom - GAP - height), height)
}

pub fn remember_float_position<R: Runtime>(win: &tauri::WebviewWindow<R>) {
    if let Ok(pos) = win.outer_position() {
        if pos.x <= -30_000 || pos.y <= -30_000 {
            return;
        }
        let saved_y = compact_float_y(pos.y);
        if let Ok(mut guard) = FLOAT_POSITION.lock() {
            *guard = Some((pos.x, saved_y));
        }
        if let Ok(mut mg) = MAIN_WINDOW_STATE.lock() {
            let mut st = mg.clone().unwrap_or_default();
            st.float_x = Some(pos.x);
            st.float_y = Some(saved_y);
            *mg = Some(st.clone());
            drop(mg);
            if let Ok(app_data_dir) = win.app_handle().path().app_data_dir() {
                write_main_window_state(&app_data_dir, &st);
            }
        }
    }
}

/// Shows and focuses the main window. If the widget replaced it during fullscreen, it is still
/// fullscreen: ending that earlier would have made Windows show it next to the widget.
pub fn reveal_main_window<R: Runtime>(app: &AppHandle<R>, fullscreen: bool) {
    if let Some(win) = app.get_webview_window("main") {
        let hidden = !win.is_visible().unwrap_or(true);
        if hidden && win.is_fullscreen().unwrap_or(false) != fullscreen {
            let _ = win.set_fullscreen(fullscreen);
        }
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

/// Closes the Companion Widget (if open) and shows/focuses the main Focus window.
pub fn show_main_window<R: Runtime>(app: &AppHandle<R>) {
    replace_float_with_main(app, false);
}

/// Like `show_main_window`, for the fullscreen timer when `fullscreen` is set.
pub fn replace_float_with_main<R: Runtime>(app: &AppHandle<R>, fullscreen: bool) {
    if let Some(float_win) = app.get_webview_window("float") {
        remember_float_position(&float_win);
        let _ = float_win.destroy();
        let _ = app.emit("float:state", false);
    }
    reveal_main_window(app, fullscreen);
}

/// Checks if physical pixel rect `(x, y)` with logical size `(w_logical, h_logical)` is reachable
/// on any connected monitor, using each monitor's own physical work area and DPI scale factor.
fn is_physical_point_on_monitors(
    x: i32,
    y: i32,
    w_logical: f64,
    h_logical: f64,
    monitors: &[tauri::Monitor],
) -> bool {
    if x <= -30_000 || y <= -30_000 {
        return false;
    }
    let x64 = i64::from(x);
    let y64 = i64::from(y);
    monitors.iter().any(|m| {
        let s = m.scale_factor().max(0.5);
        let wa = m.work_area();
        let w_phys = (w_logical * s).round() as i64;
        let h_phys = (h_logical * s).round() as i64;
        let mx = i64::from(wa.position.x);
        let my = i64::from(wa.position.y);
        let mw = i64::from(wa.size.width);
        let mh = i64::from(wa.size.height);
        x64 + w_phys > mx + 32 && x64 < mx + mw - 32 && y64 >= my && y64 + (h_phys / 2) <= my + mh
    })
}

/// Hides the main window (preserving state/scroll) and opens or focuses the
/// frameless always-on-top Floating Companion Widget.
fn open_float_window<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    let monitor = app
        .get_webview_window("main")
        .and_then(|w| w.current_monitor().ok().flatten())
        .or_else(|| app.primary_monitor().ok().flatten());

    if let Some(win) = app.get_webview_window("float") {
        if let Some(main_win) = app.get_webview_window("main") {
            let _ = set_display_awake(false);
            let _ = main_win.hide();
        }
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_always_on_top(true);
        let _ = win.set_focus();
        let _ = app.emit("float:state", true);
        return Ok(());
    }

    // Hydrate persisted float coordinates from disk if not loaded yet.
    if FLOAT_POSITION.lock().ok().and_then(|g| *g).is_none() {
        if let Ok(app_data_dir) = app.path().app_data_dir() {
            let disk = load_main_window_state(&app_data_dir);
            if let (Some(fx), Some(fy)) = (disk.float_x, disk.float_y) {
                if let Ok(mut fg) = FLOAT_POSITION.lock() {
                    *fg = Some((fx, fy));
                }
            }
        }
    }

    let monitors = app
        .get_webview_window("main")
        .and_then(|w| w.available_monitors().ok())
        .unwrap_or_default();
    let saved_pos = FLOAT_POSITION
        .lock()
        .ok()
        .and_then(|g| *g)
        .filter(|&(x, y)| {
            monitors.is_empty()
                || is_physical_point_on_monitors(x, y, FLOAT_WIDTH, FLOAT_COMPACT_HEIGHT, &monitors)
        });
    let default_pos = monitor.map(|m| {
        let scale = m.scale_factor().max(0.5);
        let area = m.work_area();
        let pad = (16.0 * scale).round() as i32;
        let w_phys = (FLOAT_WIDTH * scale).round() as i32;
        let px = (area.position.x + area.size.width as i32 - w_phys - pad).max(area.position.x);
        let py = area.position.y + pad;
        (px, py)
    });

    let (bg_r, bg_g, bg_b) = app
        .try_state::<AppState>()
        .and_then(|s| {
            s.lock_db()
                .ok()
                .map(|db| crate::db::appearance_repo::resolve_active_canvas_rgb(db.conn()))
        })
        .unwrap_or((0x16, 0x16, 0x15));

    let builder = WebviewWindowBuilder::new(
        app,
        "float",
        WebviewUrl::App("index.html?window=float".into()),
    )
    .title("Focus Companion")
    .inner_size(FLOAT_WIDTH, FLOAT_COMPACT_HEIGHT)
    .background_color(tauri::window::Color(bg_r, bg_g, bg_b, 255))
    .decorations(false)
    .resizable(false)
    .maximizable(false)
    .minimizable(false)
    .skip_taskbar(true)
    .always_on_top(true)
    .visible(false)
    .general_autofill_enabled(false);

    // Build first before hiding main so a build failure never leaves zero visible windows.
    let float_win = builder.build()?;
    if let Some((px, py)) = saved_pos.or(default_pos) {
        let _ = float_win.set_position(tauri::Position::Physical(tauri::PhysicalPosition::new(
            px, py,
        )));
    }
    let _ = float_win.show();
    if let Some(main_win) = app.get_webview_window("main") {
        let _ = set_display_awake(false);
        let _ = main_win.hide();
    }
    let _ = app.emit("float:state", true);
    Ok(())
}

/// Resizes the Floating Companion Widget between compact and expanded checklist modes.
pub fn set_float_expanded<R: Runtime>(app: &AppHandle<R>, expanded: bool) -> Result<(), String> {
    let Some(win) = app.get_webview_window("float") else {
        return Ok(());
    };
    let mut height = if expanded {
        FLOAT_EXPANDED_HEIGHT
    } else {
        FLOAT_COMPACT_HEIGHT
    };
    let mut move_to = None;
    if let (Ok(pos), Ok(scale)) = (win.outer_position(), win.scale_factor()) {
        let s = scale.max(0.5);
        let mut new_y_phys = pos.y;
        let mut moved_up = None;
        if !expanded {
            new_y_phys = compact_float_y(pos.y);
        } else if let Ok(Some(m)) = win.current_monitor() {
            let wa = m.work_area();
            let offset_y_logical = f64::from(pos.y - wa.position.y) / s;
            let work_h_logical = f64::from(wa.size.height) / s;
            let (new_offset_y, fitted_h) =
                fit_expanded_float(offset_y_logical, 0.0, work_h_logical);
            height = fitted_h;
            new_y_phys = wa.position.y + (new_offset_y * s).round() as i32;
            if new_y_phys < pos.y {
                moved_up = Some((new_y_phys, pos.y));
            }
        }
        if let Ok(mut guard) = FLOAT_MOVED_UP.lock() {
            *guard = moved_up;
        }
        if (new_y_phys - pos.y).abs() >= 1 {
            move_to = Some(tauri::Position::Physical(tauri::PhysicalPosition::new(
                pos.x, new_y_phys,
            )));
        }
    }
    if let Some(pos) = move_to {
        win.set_position(pos).map_err(|e| e.to_string())?;
    }
    win.set_size(tauri::LogicalSize::new(FLOAT_WIDTH, height))
        .map_err(|e| e.to_string())
}

/// Returns whether the Floating Companion Widget window is currently open and visible.
pub fn is_float_window_open<R: Runtime>(app: &AppHandle<R>) -> bool {
    app.get_webview_window("float")
        .is_some_and(|w| w.is_visible().unwrap_or(false))
}

/// Returns true when neither the main window nor float window is actively
/// visible and focused, so native OS notifications only fire in the background.
pub fn should_notify_completion<R: Runtime>(app: &AppHandle<R>) -> bool {
    let is_active = |label: &str| -> bool {
        let Some(win) = app.get_webview_window(label) else {
            return false;
        };
        let visible = win.is_visible().unwrap_or(false);
        let minimized = win.is_minimized().unwrap_or(false);
        let focused = win.is_focused().unwrap_or(false);
        visible && !minimized && focused
    };
    !is_active("main") && !is_active("float")
}

/// Returns true when Strict Focus is actively gating fullscreen exit on the main window.
fn is_strict_fullscreen_active<R: Runtime>(app: &AppHandle<R>) -> bool {
    let Some(main_win) = app.get_webview_window("main") else {
        return false;
    };
    if !main_win.is_visible().unwrap_or(false) || !main_win.is_fullscreen().unwrap_or(false) {
        return false;
    }
    let Some(state) = app.try_state::<AppState>() else {
        return false;
    };
    let db = state.db_arc();
    let strict_enabled = db
        .lock()
        .ok()
        .and_then(|g| crate::db::settings_repo::get_settings(g.conn()).ok())
        .is_some_and(|s| s.strict_focus);
    if !strict_enabled {
        return false;
    }
    state
        .timer
        .get_state(&db)
        .is_ok_and(|t| t.phase == TimerPhase::Focus)
}

/// Toggles the floating companion window open or closed. Returns true if opened.
pub fn toggle_float_window<R: Runtime>(app: &AppHandle<R>) -> Result<bool, String> {
    if let Some(win) = app.get_webview_window("float") {
        if win.is_visible().unwrap_or(false) {
            show_main_window(app);
            return Ok(false);
        }
    }
    // Never silently hide fullscreen Strict Focus via the global shortcut or tray; prompt inside main.
    if is_strict_fullscreen_active(app) {
        if let Some(main_win) = app.get_webview_window("main") {
            let _ = main_win.set_focus();
        }
        let _ = app.emit("strict-focus:request-exit", ());
        return Ok(false);
    }
    open_float_window(app).map_err(|e| e.to_string())?;
    Ok(true)
}

pub fn clamp_zoom_factor(factor: f64) -> f64 {
    if !factor.is_finite() {
        return 1.0;
    }
    ((factor.clamp(0.8, 1.5)) * 10.0).round() / 10.0
}

/// Applies native WebView zoom factor (clamped to `0.8..=1.5` in `0.1` steps) to `main`.
pub fn apply_main_zoom<R: Runtime>(app: &AppHandle<R>, factor: f64) -> Result<f64, String> {
    let clamped = clamp_zoom_factor(factor);
    if let Some(win) = app.get_webview_window("main") {
        win.set_zoom(clamped).map_err(|e| e.to_string())?;
    }
    Ok(clamped)
}

/// Syncs native window/webview background colors on open windows to match the active theme canvas
/// so dark themes do not flash white during window creation or resize.
pub fn sync_window_backgrounds<R: Runtime>(app: &AppHandle<R>, rgb: (u8, u8, u8)) {
    let color = tauri::window::Color(rgb.0, rgb.1, rgb.2, 255);
    for label in ["main", "float"] {
        if let Some(win) = app.get_webview_window(label) {
            let _ = win.set_background_color(Some(color));
        }
    }
}

#[cfg(test)]
mod float_tests {
    use super::fit_expanded_float;

    #[test]
    fn open_checklist_stays_on_screen() {
        // Room below: it stays where it is.
        assert_eq!(fit_expanded_float(16.0, 0.0, 1000.0), (16.0, 420.0));
        // Near the bottom it moves up, also on a monitor that does not start at 0.
        assert_eq!(fit_expanded_float(850.0, 0.0, 1000.0), (572.0, 420.0));
        assert_eq!(fit_expanded_float(-60.0, -1000.0, 0.0), (-428.0, 420.0));
        // On a very short screen it is also made shorter.
        assert_eq!(fit_expanded_float(200.0, 0.0, 300.0), (8.0, 284.0));
    }
}
