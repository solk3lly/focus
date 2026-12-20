use ashpd::desktop::global_shortcuts::{GlobalShortcuts, NewShortcut};
use futures_util::{select, FutureExt, StreamExt};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};
use tokio::sync::oneshot;

#[derive(Default)]
pub struct Shortcuts {
    status: String,
    stop: Option<oneshot::Sender<()>>,
}
type Store = Mutex<Shortcuts>;

#[tauri::command]
pub fn shortcut_status(state: State<Store>) -> String {
    state.lock().unwrap().status.clone()
}

#[tauri::command]
pub fn shortcuts_enable(app: AppHandle, enable: bool) {
    let state = app.state::<Store>();
    let mut s = state.lock().unwrap();
    if !enable {
        if let Some(stop) = s.stop.take() {
            s.status = "stopping".into();
            let _ = stop.send(());
        }
        return;
    }
    if s.stop.is_some() || s.status == "stopping" {
        return;
    }
    let (stop, rx) = oneshot::channel();
    s.stop = Some(stop);
    s.status = "pending".into();
    drop(s);
    tauri::async_runtime::spawn(async move {
        let state = app.state::<Store>();
        let result = bind(&app, &state, rx).await;
        let mut s = state.lock().unwrap();
        s.stop = None;
        s.status = if result.is_ok() {
            String::new()
        } else {
            "unavailable".into()
        };
    });
}

async fn bind(
    app: &AppHandle,
    state: &Store,
    rx: oneshot::Receiver<()>,
) -> Result<(), ashpd::Error> {
    let portal = GlobalShortcuts::new().await?;
    let session = portal.create_session(Default::default()).await?;
    let mut closed = session.receive_closed().await?.fuse();
    let mut activated = portal.receive_activated().await?.fuse();
    let keys = [
        NewShortcut::new("quick-capture", "Quick Capture").preferred_trigger("CTRL+ALT+n"),
        NewShortcut::new("show", "Show Focus").preferred_trigger("CTRL+ALT+f"),
        NewShortcut::new("timer", "Start or pause the Focus timer").preferred_trigger("CTRL+ALT+s"),
    ];
    let response = portal
        .bind_shortcuts(&session, &keys, None, Default::default())
        .await?
        .response()?;
    let labels = response
        .shortcuts()
        .iter()
        .filter(|s| !s.trigger_description().is_empty())
        .map(|s| format!("{} · {}", s.description(), s.trigger_description()))
        .collect::<Vec<_>>();
    if labels.is_empty() {
        return session.close().await;
    }
    state.lock().unwrap().status = labels.join(" / ");
    let mut stop = rx.fuse();
    loop {
        select! {
            _=stop=>return session.close().await,
            _=closed.next()=>return Ok(()),
            event=activated.next()=>match event.as_ref().map(|a|a.shortcut_id()){
                Some("quick-capture")=>crate::quick_capture(app),
                Some("show")=>crate::show(app),
                Some("timer")=>crate::toggle(app),
                None=>return session.close().await,
                _=>()
            }
        }
    }
}
