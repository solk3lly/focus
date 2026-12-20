mod backend;
mod catalog;
#[cfg(test)]
mod checks;
mod database;
mod native_update;
mod notes;
mod session_store;
mod settings_file;
mod shortcuts;
mod timer;
mod updates;
mod window_controls;
mod workspace;

use backend::{Backend, Reply, Request};
use std::sync::{Arc, Mutex};
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    AppHandle, Manager,
};
use timer::Timer;

#[derive(Default)]
pub struct AuthState(pub Arc<Mutex<Option<String>>>);

pub fn navigation_allowed(url: &url::Url, authenticated: bool) -> bool {
    // WebKit reports sandboxed inline preview frames as navigation actions.
    // Only accept the exact internal srcdoc URL, never a general blob: or data: URL.
    if url.as_str() == "about:srcdoc" {
        return true;
    }
    if url.scheme() != "tauri" || url.host_str() != Some("localhost") {
        return false;
    }
    if authenticated {
        return true;
    }
    let path = url.path();
    let lower = path.to_ascii_lowercase();
    if path.contains('\\') || lower.contains("%2f") || lower.contains("%5c") {
        return false;
    }
    let Some(decoded) = notes::stream::decode_uri_path(path) else {
        return false;
    };
    if decoded.contains('\\') || decoded.split('/').any(|seg| seg == "..") {
        return false;
    }
    matches!(path, "/auth" | "/auth.html") || path == "/dot-dash" || path.starts_with("/dot-dash/")
}

#[tauri::command]
async fn request(app: AppHandle, request: Request) -> Result<Reply, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app
            .try_state::<Mutex<Backend>>()
            .ok_or_else(|| "Study service unavailable".to_string())?;
        let mut backend = state.lock().unwrap();
        let reply = backend.handle(request).unwrap_or_else(|failure| failure);
        {
            let auth = app.state::<AuthState>();
            *auth.0.lock().unwrap() = backend.account.clone();
        }
        let clock = app.state::<Mutex<Timer>>();
        let mut timer = clock.lock().unwrap();
        if timer.session != backend.session {
            app.state::<Mutex<notes::Notes>>()
                .lock()
                .unwrap()
                .bind_account(backend.account.clone());
            *timer = Timer::default();
            timer.session = backend.session.clone();
        }
        Ok(reply)
    })
    .await
    .map_err(|_| "Local request failed".to_string())?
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
fn quick_capture(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let hidden = !w.is_visible().unwrap_or(true);
        show(app);
        let _ = w.eval(format!(
            "window.focusDesktop?.capture?.({{hidden:{hidden}}})"
        ));
    }
}
#[tauri::command]
fn capture_done(app: AppHandle) {
    if app.tray_by_id("focus").is_some() {
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.hide();
        }
    }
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
    let capture = MenuItem::with_id(app, "quick-capture", "Quick Capture", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Focus", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &toggle_item, &capture, &quit])?;
    app.manage(open);
    TrayIconBuilder::with_id("focus")
        .icon(app.default_window_icon().unwrap().clone())
        .menu(&menu)
        .tooltip("Focus")
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "show" => show(app),
            "toggle" => toggle(app),
            "quick-capture" => quick_capture(app),
            "quit" => request_quit(app),
            _ => (),
        })
        .build(app)?;
    Ok(())
}
#[tauri::command]
async fn start_study(app: AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Mutex<database::Database>>();
        let db = state.lock().unwrap();
        if app.try_state::<Mutex<Backend>>().is_none() {
            db.migrate().map_err(|error| {
                let reason = error.to_string();
                if reason.contains("Migration history") {
                    "Migration history mismatch"
                } else if reason.contains("Backup") {
                    "Database backup failed"
                } else {
                    "Local PostgreSQL unavailable"
                }
            })?;
            app.manage(Mutex::new(Backend::new(db.clone())));
        }
        Ok::<(), String>(())
    })
    .await
    .map_err(|_| "Study service unavailable".to_string())?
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
        .register_asynchronous_uri_scheme_protocol("ddfile", |ctx, request, responder| {
            notes::stream::handle_protocol(ctx.app_handle(), request, responder);
        })
        .plugin(
            tauri_plugin_single_instance::Builder::new()
                .dbus_id(instance)
                .callback(|app, _, _| show(app))
                .build(),
        )
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(AuthState::default())
        .manage(window_controls::View::default())
        .manage(Mutex::new(Timer::default()))
        .manage(Mutex::new(updates::Updates::default()))
        .manage(Mutex::new(shortcuts::Shortcuts::default()))
        .invoke_handler(tauri::generate_handler![
            request,
            start_study,
            notes::note_command,
            settings_file::settings_profile,
            open_resource,
            timer::sync_timer,
            window_controls::timer_view,
            window_controls::launch_at_login,
            quit_after_save,
            show_workspace,
            capture_done,
            updates::check_updates,
            updates::update_status,
            updates::install_update,
            updates::restart_desktop,
            shortcuts::shortcuts_enable,
            shortcuts::shortcut_status
        ])
        .setup(move |app| {
            app.manage(Mutex::new(db));
            app.manage(Mutex::new(notes::Notes::new(
                app.path().app_local_data_dir()?.join("notes"),
            )));
            app.manage(settings_file::Profile(Mutex::new(
                app.path().app_config_dir()?,
            )));
            let auth_guard = app.state::<AuthState>().0.clone();
            let nav_app = app.handle().clone();
            tauri::WebviewWindowBuilder::from_config(app, &app.config().app.windows[0])?
                .initialization_script(if std::env::args().any(|a| a == "--safe-mode") {
                    "window.focusSafeMode = true;"
                } else {
                    ""
                })
                .on_navigation(move |url| {
                    let authed = auth_guard.lock().unwrap().is_some();
                    if navigation_allowed(url, authed) {
                        return true;
                    }
                    if url.scheme() == "tauri" && url.host_str() == Some("localhost") {
                        let mut next = url.path().to_string();
                        if let Some(q) = url.query() {
                            next.push('?');
                            next.push_str(q);
                        }
                        if let Some(f) = url.fragment() {
                            next.push('#');
                            next.push_str(f);
                        }
                        let mut redirect = url::Url::parse("tauri://localhost/auth").unwrap();
                        redirect.query_pairs_mut().append_pair("next", &next);
                        let handle = nav_app.clone();
                        tauri::async_runtime::spawn(async move {
                            if let Some(w) = handle.get_webview_window("main") {
                                let _ = w.navigate(redirect);
                            }
                        });
                    }
                    false
                })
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
        .on_webview_event(|webview, event| {
            if let tauri::WebviewEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) = event {
                if paths.len() == 1 && webview.url().is_ok_and(|u| u.path() == "/dot-dash/") {
                    webview
                        .state::<Mutex<notes::Notes>>()
                        .lock()
                        .unwrap()
                        .dropped = Some(paths[0].clone());
                    let _ = webview.eval("window.dispatchEvent(new Event('notes-drop'))");
                }
            }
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
        .run(|app, event| {
            if let tauri::RunEvent::ExitRequested {
                api, code: None, ..
            } = event
            {
                api.prevent_exit();
                request_quit(app);
            }
        });
    Ok(())
}
