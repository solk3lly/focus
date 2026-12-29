//! System tray icon/menu, global widget shortcut, and shell-initiated timer actions.

use focus_core::timer::TimerPhase;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{App, AppHandle, Emitter, Manager, Runtime};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

use super::windows::{show_main_window, toggle_float_window};
use crate::state::AppState;
use crate::timer::{TimerActionResult, TimerSyncPayload};

pub const TRAY_ID: &str = "main-tray";

/// Updates the system tray tooltip from the current timer state.
pub fn update_tray_tooltip<R: Runtime>(app: &AppHandle<R>, payload: &TimerSyncPayload) {
    let Some(tray) = app.tray_by_id(TRAY_ID) else {
        return;
    };
    let text = match payload.phase {
        TimerPhase::Idle => "Focus — Ready".to_string(),
        TimerPhase::Focus if payload.is_running => {
            format!("Focus — Studying: {}", payload.title)
        }
        TimerPhase::Focus => format!("Focus — Paused: {}", payload.title),
        TimerPhase::Break if payload.is_running => "Focus — Break running".to_string(),
        TimerPhase::Break => "Focus — Break paused".to_string(),
    };
    let _ = tray.set_tooltip(Some(&text));
}

/// Builds the system tray icon and menu.
pub fn setup_tray<R: Runtime>(app: &App<R>) -> tauri::Result<()> {
    let show_item = MenuItem::with_id(app, "tray_show", "Show Focus", true, None::<&str>)?;
    let toggle_item = MenuItem::with_id(
        app,
        "tray_toggle",
        "Start / Pause Timer",
        true,
        None::<&str>,
    )?;
    let stop_item = MenuItem::with_id(app, "tray_stop", "Stop & Log", true, None::<&str>)?;
    let float_item = MenuItem::with_id(
        app,
        "tray_float",
        "Toggle Companion Widget",
        true,
        None::<&str>,
    )?;
    let quit_item = MenuItem::with_id(app, "tray_quit", "Quit", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &show_item,
            &toggle_item,
            &stop_item,
            &float_item,
            &quit_item,
        ],
    )?;

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        .tooltip("Focus — Ready")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "tray_show" => show_main_window(app),
            "tray_toggle" => toggle_timer_from_shell(app),
            "tray_stop" => stop_timer_from_shell(app),
            "tray_float" => {
                let handle = app.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = toggle_float_window(&handle);
                });
            }
            "tray_quit" => {
                if let Some(state) = app.try_state::<AppState>() {
                    let db = state.db_arc();
                    let _ = state.timer.checkpoint_and_shutdown(&db);
                }
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        });

    #[cfg(target_os = "macos")]
    {
        let tray_icon = tauri::include_image!("icons/tray-icon-macos.png");
        builder = builder.icon_templated(tray_icon);
    }
    #[cfg(not(target_os = "macos"))]
    {
        let tray_icon = tauri::include_image!("icons/tray-icon.png");
        builder = builder.icon(tray_icon);
    }

    builder.build(app)?;
    Ok(())
}

fn parse_shortcut(raw: &str) -> Result<Shortcut, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Shortcut cannot be empty".to_string());
    }
    let parts: Vec<&str> = trimmed.split('+').map(|p| p.trim()).collect();
    if parts.is_empty() {
        return Err("Invalid shortcut".to_string());
    }
    let key_part = parts[parts.len() - 1];
    let mut mods = Modifiers::empty();
    for m in &parts[..parts.len() - 1] {
        match m.to_ascii_lowercase().as_str() {
            "ctrl" | "control" => mods |= Modifiers::CONTROL,
            "shift" => mods |= Modifiers::SHIFT,
            "alt" | "option" => mods |= Modifiers::ALT,
            "super" | "meta" | "cmd" | "command" | "win" => mods |= Modifiers::SUPER,
            other => return Err(format!("Unsupported modifier: {other}")),
        }
    }
    let code = match key_part.to_ascii_lowercase().as_str() {
        "space" => Code::Space,
        "enter" | "return" => Code::Enter,
        "tab" => Code::Tab,
        "escape" | "esc" => Code::Escape,
        "a" => Code::KeyA,
        "b" => Code::KeyB,
        "c" => Code::KeyC,
        "d" => Code::KeyD,
        "e" => Code::KeyE,
        "f" => Code::KeyF,
        "g" => Code::KeyG,
        "h" => Code::KeyH,
        "i" => Code::KeyI,
        "j" => Code::KeyJ,
        "k" => Code::KeyK,
        "l" => Code::KeyL,
        "m" => Code::KeyM,
        "n" => Code::KeyN,
        "o" => Code::KeyO,
        "p" => Code::KeyP,
        "q" => Code::KeyQ,
        "r" => Code::KeyR,
        "s" => Code::KeyS,
        "t" => Code::KeyT,
        "u" => Code::KeyU,
        "v" => Code::KeyV,
        "w" => Code::KeyW,
        "x" => Code::KeyX,
        "y" => Code::KeyY,
        "z" => Code::KeyZ,
        "0" => Code::Digit0,
        "1" => Code::Digit1,
        "2" => Code::Digit2,
        "3" => Code::Digit3,
        "4" => Code::Digit4,
        "5" => Code::Digit5,
        "6" => Code::Digit6,
        "7" => Code::Digit7,
        "8" => Code::Digit8,
        "9" => Code::Digit9,
        "f1" => Code::F1,
        "f2" => Code::F2,
        "f3" => Code::F3,
        "f4" => Code::F4,
        "f5" => Code::F5,
        "f6" => Code::F6,
        "f7" => Code::F7,
        "f8" => Code::F8,
        "f9" => Code::F9,
        "f10" => Code::F10,
        "f11" => Code::F11,
        "f12" => Code::F12,
        _ => key_part
            .parse::<Code>()
            .map_err(|_| format!("Unsupported shortcut key: {key_part}"))?,
    };
    Ok(Shortcut::new(
        if mods.is_empty() { None } else { Some(mods) },
        code,
    ))
}

/// Applies the configured global shortcut to toggle the Floating Companion Widget.
pub fn apply_global_shortcut<R: Runtime>(
    app: &AppHandle<R>,
    shortcut_str: &str,
) -> Result<(), String> {
    let trimmed = shortcut_str.trim();
    if trimmed.is_empty() {
        let _ = app.global_shortcut().unregister_all();
        return Ok(());
    }
    // Validate and parse before unregistering the working shortcut.
    let shortcut = parse_shortcut(trimmed)?;
    let _ = app.global_shortcut().unregister_all();
    app.global_shortcut()
        .on_shortcut(shortcut, |app, _shortcut, event| {
            if event.state() == ShortcutState::Pressed {
                let handle = app.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = toggle_float_window(&handle);
                });
            }
        })
        .map_err(|e| e.to_string())
}

fn toggle_timer_from_shell<R: Runtime>(app: &AppHandle<R>) {
    let Some(state) = app.try_state::<AppState>() else {
        return;
    };
    let db = state.db_arc();
    let Ok(before) = state.timer.get_state_with_events(&db) else {
        return;
    };
    if before.logged_session.is_some() || !before.phase_transitions.is_empty() {
        emit_and_update_tray(app, &before);
    }
    let res = if before.timer.is_running {
        state.timer.pause(&db)
    } else {
        state.timer.start(&db)
    };
    if let Ok(action) = res {
        emit_and_update_tray(app, &action);
    }
}

fn stop_timer_from_shell<R: Runtime>(app: &AppHandle<R>) {
    let Some(state) = app.try_state::<AppState>() else {
        return;
    };
    let db = state.db_arc();
    if let Ok(action) = state.timer.stop(&db) {
        emit_and_update_tray(app, &action);
    }
}

fn emit_and_update_tray<R: Runtime>(app: &AppHandle<R>, result: &TimerActionResult) {
    if let Some(ref session) = result.logged_session {
        let _ = app.emit("timer:session-logged", session);
        if let Some(state) = app.try_state::<AppState>() {
            crate::timer::trigger_daily_auto_backup_if_due(app, &state.db_arc(), session);
        }
    }
    if !result.phase_transitions.is_empty() {
        crate::timer::emit_phase_transitions(app, &result.phase_transitions);
    }
    let _ = app.emit("timer:state", &result.timer);
    update_tray_tooltip(app, &result.timer);
}
