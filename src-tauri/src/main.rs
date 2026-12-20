mod backend;
mod catalog;
#[cfg(test)]
mod checks;
mod database;
mod native_update;
mod session_store;
mod shortcuts;
mod timer;
mod updates;
mod window_controls;
mod workspace;

use backend::{Backend, Reply, Request};
use std::sync::Mutex;
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    AppHandle, Manager,
};
use timer::Timer;

#[tauri::command]
async fn request(app: AppHandle, request: Request) -> Result<Reply, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Mutex<Backend>>();
        let mut backend = state.lock().unwrap();
        let reply = backend.handle(request).unwrap_or_else(|failure| failure);
        let clock = app.state::<Mutex<Timer>>();
        let mut timer = clock.lock().unwrap();
        if timer.session != backend.session {
            *timer = Timer::default();
            timer.session = backend.session.clone();
        }
        reply
    })
    .await
    .map_err(|_| "Local request failed".into())
}

#[tauri::command]
async fn open_resource(url: url::Url) -> Result<(), String> {
    if !matches!(url.scheme(), "http" | "https")
        || !url.has_host()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err("Invalid resource link".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        std::process::Command::new("/usr/bin/xdg-open")
            .arg(url.as_str())
            .status()
            .is_ok_and(|result| result.success())
    })
    .await
    .unwrap_or(false)
    .then_some(())
    .ok_or_else(|| "Unable to open resource".into())
}

fn show(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}
fn toggle(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.eval("window.focusDesktop?.toggle?.()");
    }
}
fn request_quit(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.eval("window.requestFocusQuit?.()");
    }
}
#[tauri::command]
fn show_workspace(app: AppHandle) {
    show(&app);
}
#[tauri::command]
fn quit_after_save(app: AppHandle) {
    app.exit(0);
}
fn tray(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "show", "Show Focus", true, None::<&str>)?;
    let toggle_item = MenuItem::with_id(
        app,
        "toggle",
        "Start / pause Focus timer",
        true,
        None::<&str>,
    )?;
    let quit = MenuItem::with_id(app, "quit", "Quit Focus", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &toggle_item, &quit])?;
    app.manage(open);
    TrayIconBuilder::with_id("focus")
        .icon(app.default_window_icon().unwrap().clone())
        .menu(&menu)
        .tooltip("Focus")
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "show" => show(app),
            "toggle" => toggle(app),
            "quit" => request_quit(app),
            _ => (),
        })
        .build(app)?;
    Ok(())
}
fn main() -> Result<(), Box<dyn std::error::Error>> {
    // Both desktop builds share the web application's primary database by default.
    let name = std::env::var("FOCUS_DATABASE").unwrap_or_else(|_| "focus_web".into());
    let db = database::Database::local(name.clone())?;
    // Keep local test sessions and the installed application independent.
    let mut context = tauri::generate_context!();
    if name != "focus_web" {
        context
            .config_mut()
            .identifier
            .push_str(&format!(".{name}"));
    }
    let instance = format!("{}.desktop", context.config().identifier);
    tauri::Builder::default()
        .plugin(
            tauri_plugin_single_instance::Builder::new()
                .dbus_id(instance)
                .callback(|app, _, _| show(app))
                .build(),
        )
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(window_controls::View::default())
        .manage(Mutex::new(Timer::default()))
        .manage(Mutex::new(updates::Updates::default()))
        .manage(Mutex::new(shortcuts::Shortcuts::default()))
        .invoke_handler(tauri::generate_handler![
            request,
            open_resource,
            timer::sync_timer,
            window_controls::timer_view,
            window_controls::set_compact_options,
            window_controls::launch_at_login,
            quit_after_save,
            show_workspace,
            updates::check_updates,
            updates::update_status,
            updates::install_update,
            updates::restart_desktop,
            shortcuts::shortcuts_enable,
            shortcuts::shortcut_status
        ])
        .setup(move |app| {
            if let Err(error)=db.migrate(){
                let message=if error.to_string().contains("Migration history") {
                    "Focus database versions disagree. Check that the desktop and database use matching releases."
                } else if error.to_string().contains("Backup") {
                    "Focus could not verify the safety backup. Check free disk space and PostgreSQL client tools."
                } else {
                    "Focus could not open or migrate the local database. Check the focus-web-postgres user service, disk space and database permissions, then reopen Focus."
                };
                eprintln!("{message}");
                let _=std::process::Command::new("/usr/bin/zenity").args(["--error","--title=Focus","--text",message]).status();
                return Err(message.into());
            }
            app.manage(Mutex::new(Backend::new(db)));
            // Finish migrations and register the session service before loading any page.
            tauri::WebviewWindowBuilder::from_config(app, &app.config().app.windows[0])?
                .initialization_script(if std::env::args().any(|a| a == "--safe-mode") {
                    "window.focusSafeMode = true;"
                } else {
                    ""
                })
                .on_navigation(|url| url.scheme() == "tauri" && url.host_str() == Some("localhost"))
                .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
                .on_document_title_changed(|window, title| {
                    if !title.is_empty() {
                        let _ = window.set_title(&title);
                    }
                })
                .build()?;
            let handle = app.handle();
            if let Err(e) = tray(handle) {
                eprintln!("System tray unavailable: {e}")
            }
            timer::watch(handle.clone());
            if name == "focus_web" {
                updates::check_updates(handle.clone());
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                if window.app_handle().tray_by_id("focus").is_none() || window.hide().is_err() {
                    request_quit(window.app_handle());
                }
            }
        })
        .build(context)?
        .run(|app,event| {
            if let tauri::RunEvent::ExitRequested { api,code:None,.. }=event {
                api.prevent_exit();
                request_quit(app);
            }
        });
    Ok(())
}
