use crate::{native_update, timer::Timer};
use serde_json::{json, Value};
use std::{sync::Mutex, time::Duration};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_updater::{Error, Update, UpdaterExt};
use url::Url;

const ENDPOINT: &str = "https://github.com/solk3lly/focus/releases/latest/download/latest.json";

#[derive(Default)]
pub struct Updates {
    phase: &'static str,
    ready: Option<(Update, Vec<u8>)>,
    installed: Option<Update>,
    progress: u64,
    total: Option<u64>,
}
type Store = Mutex<Updates>;
fn appimage() -> bool {
    !cfg!(debug_assertions)
        && std::env::var_os("APPIMAGE").is_some()
        && native_update::installed_path().is_none()
}
fn installable() -> bool {
    native_update::installed_path().is_some() || appimage()
}
fn trusted(url: &Url) -> bool {
    url.scheme() == "https"
        && url.host_str() == Some("github.com")
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
        && url.path().starts_with("/solk3lly/focus/releases/download/")
}
// A package replaced outside the running app may already be the verified update.
// Only the original installation path is eligible. Never enable writes to a different inode.
fn replacement_path(app: &AppHandle) -> Option<std::path::PathBuf> {
    let path = native_update::install_location()?;
    (tauri::process::current_binary(&app.env()).ok()? == path).then_some(path)
}

impl Updates {
    fn begin_replacement_check(&mut self) -> Option<Update> {
        if self.phase != "ready" {
            return None;
        }
        let (update, _) = self.ready.take()?;
        self.phase = "verifying";
        Some(update)
    }

    fn finish_replacement_check(&mut self, update: Update, verified: bool) {
        self.installed = verified.then_some(update);
        self.phase = if self.installed.is_some() {
            "installed"
        } else {
            "changed"
        };
    }
}

#[tauri::command]
pub fn update_status(app: AppHandle, updates: State<Store>, timer: State<Mutex<Timer>>) -> Value {
    let mut state = updates.lock().unwrap();
    let can_install = installable();
    if !can_install && state.phase == "ready" {
        if let Some(path) = replacement_path(&app) {
            if let Some(update) = state.begin_replacement_check() {
                tauri::async_runtime::spawn_blocking(move || {
                    let verified = native_update::valid_replacement(&path, &update);
                    app.state::<Store>()
                        .lock()
                        .unwrap()
                        .finish_replacement_check(update, verified);
                });
            }
        }
    }
    json!({"phase":state.phase,"bytes":state.progress,"total":state.total,"version":env!("CARGO_PKG_VERSION"),
        "next":state.installed.as_ref().or_else(||state.ready.as_ref().map(|(u,_)|u)).map(|u|&u.version),
        "timerActive":timer.lock().unwrap().has_session(),
        "installable":can_install})
}
#[tauri::command]
pub fn check_updates(app: AppHandle) {
    let shared = app.state::<Store>();
    let mut state = shared.lock().unwrap();
    if matches!(
        state.phase,
        "checking"
            | "downloading"
            | "verifying"
            | "installing"
            | "ready"
            | "installed"
            | "restarting"
    ) {
        return;
    }
    let Some(key) = option_env!("FOCUS_UPDATER_PUBLIC_KEY")
        .or_else(|| {
            app.config()
                .plugins
                .0
                .get("updater")?
                .get("pubkey")?
                .as_str()
        })
        .map(str::trim)
        .filter(|k| !k.is_empty())
        .map(str::to_owned)
    else {
        state.phase = "unconfigured";
        return;
    };
    state.phase = "checking";
    state.progress = 0;
    state.total = None;
    drop(state);
    tauri::async_runtime::spawn(async move {
        let shared = app.state::<Store>();
        let result = download(&app, &shared, &key).await;
        let mut state = shared.lock().unwrap();
        match result {
            Ok(Some(verified)) => {
                state.ready = Some(verified);
                state.phase = "ready"
            }
            Ok(None) => state.phase = "current",
            Err(reason) => state.phase = reason,
        }
    });
}
async fn download(
    app: &AppHandle,
    state: &Store,
    key: &str,
) -> Result<Option<(Update, Vec<u8>)>, &'static str> {
    let builder = app.updater_builder();
    let builder = if appimage() {
        builder
    } else {
        builder.target(native_update::TARGET)
    };
    let updater = builder
        .pubkey(key)
        .endpoints(vec![Url::parse(ENDPOINT).unwrap()])
        .map_err(|_| "configuration")?
        .timeout(Duration::from_secs(180))
        .configure_client(|c| c.https_only(true))
        .build()
        .map_err(|_| "configuration")?;
    let Some(mut update) = updater.check().await.map_err(|err| match err {
        Error::ReleaseNotFound => "missing",
        Error::TargetNotFound(_) | Error::TargetsNotFound(_) => "incompatible",
        _ => "offline",
    })?
    else {
        return Ok(None);
    };
    if !trusted(&update.download_url) || update.signature.trim().is_empty() {
        return Err("rejected");
    }
    update.timeout = Some(Duration::from_secs(300));
    state.lock().unwrap().phase = "downloading";
    // The plugin verifies the artifact and signed version before returning any bytes.
    let bytes = update
        .download(
            |n, total| {
                let mut state = state.lock().unwrap();
                state.progress += n as u64;
                state.total = total.filter(|len| *len > 0 && *len >= state.progress);
            },
            || state.lock().unwrap().phase = "verifying",
        )
        .await
        .map_err(|_| "rejected")?;
    if !appimage() && !native_update::compatible(&bytes) {
        return Err("incompatible");
    }
    Ok(Some((update, bytes)))
}

#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<(), String> {
    if !installable() {
        return Err("unsupported".into());
    }
    let (update, bytes) = {
        let store = app.state::<Store>();
        let mut state = store.lock().unwrap();
        let ready = state.ready.take().ok_or("unavailable")?;
        state.phase = "installing";
        ready
    };
    let result = tauri::async_runtime::spawn_blocking(move || {
        let applied = if appimage() {
            update.install(bytes).is_ok()
        } else {
            native_update::apply(&update, &bytes)
        };
        applied.then_some(update)
    })
    .await
    .unwrap_or(None);
    let store = app.state::<Store>();
    let mut state = store.lock().unwrap();
    if let Some(update) = result {
        state.installed = Some(update);
        state.phase = "installed";
        Ok(())
    } else {
        state.phase = "failed";
        Err("failed".into())
    }
}

fn restart_allowed(phase: &str, timer_active: bool) -> Result<(), &'static str> {
    if timer_active {
        return Err("timer");
    }
    if matches!(
        phase,
        "checking" | "downloading" | "verifying" | "ready" | "installing" | "restarting"
    ) {
        return Err("busy");
    }
    Ok(())
}

#[tauri::command]
pub async fn restart_desktop(app: AppHandle) -> Result<(), &'static str> {
    // After atomic replacement /proc/self/exe still points at the old inode.
    // Tauri restarts from the original launch path cached before main().
    let path = tauri::process::current_binary(&app.env()).map_err(|_| "unavailable")?;
    let store = app.state::<Store>();
    let timer = app.state::<Mutex<Timer>>();
    let installed = {
        let state = store.lock().unwrap();
        restart_allowed(state.phase, timer.lock().unwrap().has_session())?;
        state.installed.clone()
    };
    if let Some(update) = installed {
        if app.env().appimage.is_none()
            && !tauri::async_runtime::spawn_blocking(move || {
                native_update::valid_replacement(&path, &update)
            })
            .await
            .unwrap_or(false)
        {
            return Err("changed");
        }
    } else if !installable() {
        return Err("unavailable");
    }
    let mut state = store.lock().unwrap();
    restart_allowed(state.phase, timer.lock().unwrap().has_session())?;
    state.phase = "restarting";
    drop(state);
    app.request_restart();
    Ok(())
}

#[test]
fn restart_waits_for_installation_and_timer() {
    for phase in [
        "checking",
        "downloading",
        "verifying",
        "ready",
        "installing",
        "restarting",
    ] {
        assert_eq!(restart_allowed(phase, false), Err("busy"));
    }
    for phase in ["installed", "current", "offline"] {
        assert_eq!(restart_allowed(phase, true), Err("timer"));
        assert!(restart_allowed(phase, false).is_ok());
    }
}

#[test]
fn restrict_release_sources() {
    assert!(trusted(
        &Url::parse("https://github.com/solk3lly/focus/releases/download/v1/file").unwrap()
    ));
    for s in [
        "http://github.com/solk3lly/focus/releases/download/f",
        "https://github.com/other/focus/releases/download/f",
        "https://github.com.example.org/solk3lly/focus/releases/download/f",
    ] {
        assert!(!trusted(&Url::parse(s).unwrap()))
    }
    let conf: Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
    assert!(conf["plugins"]["updater"]["pubkey"]
        .as_str()
        .is_some_and(|key| !key.is_empty()));
    assert_eq!(conf["plugins"]["updater"]["requireSignedVersion"], true);
    assert_eq!(conf["plugins"]["updater"]["allowDowngrades"], false);
}

#[cfg(test)]
mod release_tests {
    use super::*;
    use std::{env, fs, path::PathBuf};
    use tauri::test::{mock_builder, mock_context, noop_assets};
    use tauri_plugin_updater::Updater;

    // Use the real Tauri updater without starting a window, tray or database.
    fn client(version: &str) -> Updater {
        let config: Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let mut context = mock_context(noop_assets());
        context.package_info_mut().version = version.parse().unwrap();
        context
            .config_mut()
            .plugins
            .0
            .insert("updater".into(), config["plugins"]["updater"].clone());
        let app = mock_builder()
            .plugin(tauri_plugin_updater::Builder::new().build())
            .build(context)
            .unwrap();
        app.updater_builder()
            .target(native_update::TARGET)
            .endpoints(vec![Url::parse(ENDPOINT).unwrap()])
            .unwrap()
            .timeout(Duration::from_secs(90))
            .configure_client(|c| c.https_only(true))
            .build()
            .unwrap()
    }

    fn manifest(version: &str) -> Value {
        json!({"version":version,"platforms":{(native_update::TARGET):{
            "url":"https://github.com/solk3lly/focus/releases/download/v0.1.1/focus-linux-x86_64",
            "signature":"invalid"
        }}})
    }

    #[test]
    fn updater_enforces_target_version_and_signature() {
        let updater = client("0.1.0");
        assert!(updater.restore_update(manifest("0.1.0")).unwrap().is_none());
        assert!(updater.restore_update(manifest("0.0.9")).unwrap().is_none());
        let mut wrong = manifest("0.1.1");
        wrong["platforms"] = json!({});
        assert!(updater.restore_update(wrong).is_err());
        let update = updater.restore_update(manifest("0.1.1")).unwrap().unwrap();
        assert!(update.verify(b"invalid").is_err());
        let mut state = Updates {
            phase: "ready",
            ready: Some((update, vec![])),
            ..Default::default()
        };
        let update = state.begin_replacement_check().unwrap();
        assert!(state.begin_replacement_check().is_none());
        assert!(state.ready.is_none());
        assert_eq!(restart_allowed(state.phase, false), Err("busy"));
        state.finish_replacement_check(update.clone(), false);
        assert_eq!(state.phase, "changed");
        assert!(state.installed.is_none());
        state.finish_replacement_check(update, true);
        assert_eq!(state.phase, "installed");
        assert_eq!(state.installed.unwrap().version, "0.1.1");
    }

    #[test]
    #[ignore = "requires a staged signed release, independent of PostgreSQL"]
    fn verify_staged_release() {
        let dir = PathBuf::from(env::var_os("FOCUS_RELEASE_DIR").expect("FOCUS_RELEASE_DIR"));
        let mut manifest: Value =
            serde_json::from_slice(&fs::read(dir.join("latest.json")).unwrap()).unwrap();
        let version = env!("CARGO_PKG_VERSION");
        assert_eq!(manifest["version"], version);
        let updater = client("0.1.0");
        let update = updater.restore_update(manifest.clone()).unwrap().unwrap();
        assert!(trusted(&update.download_url));
        assert_eq!(
            update.download_url.as_str(),
            format!(
                "https://github.com/solk3lly/focus/releases/download/v{version}/focus-linux-x86_64"
            )
        );
        let mut bytes = fs::read(dir.join("focus-linux-x86_64")).unwrap();
        assert!(native_update::compatible(&bytes));
        update
            .verify(&bytes)
            .expect("Signature must match the configured public key");
        // Exercise the external-replacement route with a real signed file, never the live install.
        let trial = env::temp_dir().join(format!("focus-replacement-{}", std::process::id()));
        fs::create_dir(&trial).unwrap();
        let replacement = trial.join("focus");
        fs::write(&replacement, &bytes).unwrap();
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&replacement, fs::Permissions::from_mode(0o700)).unwrap();
        let mut state = Updates {
            phase: "ready",
            ready: Some((update.clone(), Vec::new())),
            ..Default::default()
        };
        let candidate = state.begin_replacement_check().unwrap();
        let valid = native_update::valid_replacement(&replacement, &candidate);
        state.finish_replacement_check(candidate, valid);
        assert_eq!(state.phase, "installed");
        assert_eq!(state.installed.as_ref().unwrap().version, version);
        assert!(restart_allowed(state.phase, false).is_ok());
        assert_eq!(restart_allowed(state.phase, true), Err("timer"));
        fs::write(&replacement, &bytes[..bytes.len() - 1]).unwrap();
        assert!(!native_update::valid_replacement(
            &replacement,
            state.installed.as_ref().unwrap()
        ));
        fs::remove_file(&replacement).unwrap();
        fs::remove_dir(trial).unwrap();
        assert!(client(version)
            .restore_update(manifest.clone())
            .unwrap()
            .is_none());
        manifest["version"] = json!("999.0.0");
        assert!(updater
            .restore_update(manifest)
            .unwrap()
            .unwrap()
            .verify(&bytes)
            .is_err());
        bytes[63] ^= 1;
        assert!(update.verify(&bytes).is_err());
    }

    #[test]
    #[ignore = "requires the public GitHub release and local release directory"]
    fn verify_public_release() {
        let dir = PathBuf::from(env::var_os("FOCUS_RELEASE_DIR").expect("FOCUS_RELEASE_DIR"));
        let updater = client("0.1.6");
        let current = client(env!("CARGO_PKG_VERSION"));
        tauri::async_runtime::block_on(async {
            let mut update = updater
                .check()
                .await
                .expect("check public manifest")
                .expect("newer release for 0.1.6");
            assert_eq!(update.version, env!("CARGO_PKG_VERSION"));
            assert!(trusted(&update.download_url));
            let expected: Value =
                serde_json::from_slice(&fs::read(dir.join("latest.json")).unwrap()).unwrap();
            assert_eq!(update.raw_json, expected);
            update.timeout = Some(Duration::from_secs(180));
            let mut total = 0;
            let bytes = update
                .download(|chunk, _| total += chunk, || {})
                .await
                .expect("verified GitHub download");
            assert_eq!(total, bytes.len());
            assert!(native_update::compatible(&bytes));
            assert!(fs::read(dir.join("focus-linux-x86_64")).unwrap() == bytes);
            update.verify(&bytes).unwrap();
            native_update::rehearse_update(&dir, &update, &bytes);
            assert!(current.check().await.unwrap().is_none());
        });
    }
}
