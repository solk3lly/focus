//! Google Drive `drive.appdata` OAuth PKCE flow, OS keychain tokens, and snapshot sync.

use std::path::Path;
use std::time::Duration;

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use chrono::Utc;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::net::TcpListener;
use url::{form_urlencoded, Url};

use super::config::{
    gdrive_client_credentials, load_sync_config, save_sync_config, update_sync_config,
    BackupSyncStatus,
};
use super::{
    build_sync_status, decompress_snapshot_bytes, is_supported_snapshot_name, snapshot_device_type,
    Snapshot, LOCAL_ROTATION_KEEP, MAX_COMPRESSED_SNAPSHOT_BYTES,
};

const GDRIVE_SCOPE: &str = "https://www.googleapis.com/auth/drive.appdata";
const KEYRING_SERVICE: &str = "com.focus.app";
const KEYRING_USER: &str = "gdrive_refresh_token";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GdriveSnapshotInfo {
    pub id: String,
    pub name: String,
    pub modified_time: Option<String>,
    pub size_bytes: Option<u64>,
    pub device_type: String,
}

/// Selects Desktop-owned Google Drive snapshot IDs beyond `keep` for rotation.
/// Never selects Android (`*-android.*`) or unknown snapshot files.
pub fn select_desktop_gdrive_prune_ids(
    snapshots: &[GdriveSnapshotInfo],
    keep: usize,
) -> Vec<String> {
    snapshots
        .iter()
        .filter(|s| s.device_type == "Desktop")
        .skip(keep)
        .filter(|s| validate_gdrive_file_id(&s.id).is_ok())
        .map(|s| s.id.clone())
        .collect()
}

fn keyring_entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER).map_err(|e| e.to_string())
}

fn save_refresh_token(token: &str) -> Result<(), String> {
    keyring_entry()?
        .set_password(token)
        .map_err(|e| format!("OS keychain error saving refresh token: {e}"))
}

/// Why the saved Google Drive sign-in could not be read.
#[derive(Debug)]
pub(crate) enum RefreshTokenError {
    /// The keychain works but holds no token, so the user has to reconnect.
    Missing,
    /// The keychain could not be read (locked, denied, unavailable). The token may still be there.
    Unavailable(String),
}

impl From<keyring::Error> for RefreshTokenError {
    fn from(err: keyring::Error) -> Self {
        match err {
            keyring::Error::NoEntry => Self::Missing,
            other => Self::Unavailable(other.to_string()),
        }
    }
}

pub(crate) fn load_refresh_token() -> Result<String, RefreshTokenError> {
    Ok(keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER)?.get_password()?)
}

/// Disconnects Google Drive only if the token is really gone, and returns the message to show.
fn handle_refresh_token_error(app_data_dir: &Path, err: RefreshTokenError) -> String {
    match err {
        RefreshTokenError::Missing => {
            mark_gdrive_disconnected(app_data_dir);
            "Google Drive sign-in was not found on this device. Please reconnect Google Drive."
                .to_string()
        }
        RefreshTokenError::Unavailable(detail) => {
            format!("Could not read the Google Drive sign-in from the system keychain: {detail}")
        }
    }
}

pub fn clear_refresh_token() {
    if let Ok(entry) = keyring_entry() {
        let _ = entry.delete_credential();
    }
}

pub fn open_url_in_os(url: &str) -> Result<(), String> {
    let parsed = Url::parse(url.trim()).map_err(|_| "Invalid URL".to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("Only http:// and https:// URLs can be opened externally.".to_string());
    }
    let clean = parsed.as_str();
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::ffi::OsStrExt;
        extern "system" {
            fn ShellExecuteW(
                hwnd: isize,
                lp_operation: *const u16,
                lp_file: *const u16,
                lp_parameters: *const u16,
                lp_directory: *const u16,
                n_show_cmd: i32,
            ) -> isize;
        }
        let op: Vec<u16> = std::ffi::OsStr::new("open")
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        let file: Vec<u16> = std::ffi::OsStr::new(clean)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        let res = unsafe {
            ShellExecuteW(
                0,
                op.as_ptr(),
                file.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                1,
            )
        };
        if res <= 32 {
            return Err(format!(
                "Failed to open URL in browser (ShellExecuteW code {res})"
            ));
        }
        Ok(())
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(clean)
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(clean)
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
}

#[derive(Deserialize)]
struct OAuthTokenResponse {
    access_token: String,
    refresh_token: Option<String>,
}

#[derive(Deserialize)]
struct DriveAboutResponse {
    user: Option<DriveUser>,
}

#[derive(Deserialize)]
struct DriveUser {
    #[serde(rename = "emailAddress")]
    email_address: Option<String>,
}

#[derive(Deserialize)]
struct DriveFileListResponse {
    files: Vec<DriveFileItem>,
}

#[derive(Deserialize)]
struct DriveFileItem {
    id: String,
    name: String,
    #[serde(rename = "modifiedTime")]
    modified_time: Option<String>,
    #[serde(default)]
    size: Option<serde_json::Value>,
}

/// Parses Google Drive `files(id,name,modifiedTime,size)` JSON into sorted snapshot metadata.
pub fn parse_gdrive_snapshot_list(bytes: &[u8]) -> Result<Vec<GdriveSnapshotInfo>, String> {
    let parsed = serde_json::from_slice::<DriveFileListResponse>(bytes)
        .map_err(|e| format!("Invalid Google Drive file list: {e}"))?;
    let snapshots = parsed
        .files
        .into_iter()
        .filter(|f| is_supported_snapshot_name(&f.name))
        .map(|f| {
            let size_bytes = match f.size {
                Some(serde_json::Value::Number(n)) => n.as_u64(),
                Some(serde_json::Value::String(s)) => s.parse::<u64>().ok(),
                _ => None,
            };
            let device_type = snapshot_device_type(&f.name).to_string();
            GdriveSnapshotInfo {
                id: f.id,
                name: f.name,
                modified_time: f.modified_time,
                size_bytes,
                device_type,
            }
        })
        .collect();
    Ok(snapshots)
}

fn build_http_client(read_timeout_secs: u64) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(read_timeout_secs))
        .build()
        .map_err(|e| e.to_string())
}

pub(crate) fn clear_gdrive_auth_state(app_data_dir: &Path) {
    clear_refresh_token();
    mark_gdrive_disconnected(app_data_dir);
}

fn mark_gdrive_disconnected(app_data_dir: &Path) {
    let mut cfg = load_sync_config(app_data_dir);
    if cfg.gdrive_connected || cfg.gdrive_account_email.is_some() {
        cfg.gdrive_connected = false;
        cfg.gdrive_account_email = None;
        let _ = save_sync_config(app_data_dir, &cfg);
    }
}

fn is_auth_revoked_response(status: reqwest::StatusCode, body: &str) -> bool {
    status == reqwest::StatusCode::UNAUTHORIZED
        || (status == reqwest::StatusCode::BAD_REQUEST && body.contains("invalid_grant"))
}

async fn exchange_auth_code(
    client: &reqwest::Client,
    client_id: &str,
    client_secret: &str,
    code: &str,
    code_verifier: &str,
    redirect_uri: &str,
) -> Result<OAuthTokenResponse, String> {
    let body = form_urlencoded::Serializer::new(String::new())
        .append_pair("client_id", client_id)
        .append_pair("client_secret", client_secret)
        .append_pair("code", code)
        .append_pair("code_verifier", code_verifier)
        .append_pair("redirect_uri", redirect_uri)
        .append_pair("grant_type", "authorization_code")
        .finish();

    let resp = client
        .post("https://oauth2.googleapis.com/token")
        .header("Content-Type", "application/x-www-form-urlencoded")
        .body(body)
        .send()
        .await
        .map_err(|e| format!("Token request failed: {e}"))?;

    let status = resp.status();
    let bytes = resp.bytes().await.map_err(|e| e.to_string())?;
    if !status.is_success() {
        let msg = String::from_utf8_lossy(&bytes);
        return Err(format!(
            "Google OAuth token exchange failed ({status}): {msg}"
        ));
    }
    serde_json::from_slice::<OAuthTokenResponse>(&bytes)
        .map_err(|e| format!("Invalid OAuth token JSON: {e}"))
}

async fn refresh_access_token(
    app_data_dir: &Path,
    client: &reqwest::Client,
    client_id: &str,
    client_secret: &str,
    refresh_token: &str,
) -> Result<String, String> {
    let body = form_urlencoded::Serializer::new(String::new())
        .append_pair("client_id", client_id)
        .append_pair("client_secret", client_secret)
        .append_pair("refresh_token", refresh_token)
        .append_pair("grant_type", "refresh_token")
        .finish();

    let resp = client
        .post("https://oauth2.googleapis.com/token")
        .header("Content-Type", "application/x-www-form-urlencoded")
        .body(body)
        .send()
        .await
        .map_err(|e| format!("Token refresh failed: {e}"))?;

    let status = resp.status();
    let bytes = resp.bytes().await.map_err(|e| e.to_string())?;
    if !status.is_success() {
        let msg = String::from_utf8_lossy(&bytes);
        if is_auth_revoked_response(status, &msg) {
            clear_gdrive_auth_state(app_data_dir);
            return Err(
                "Google Drive authorization expired or was revoked. Please reconnect Google Drive."
                    .to_string(),
            );
        }
        return Err(format!("Google Drive session expired ({status}): {msg}"));
    }
    let parsed = serde_json::from_slice::<OAuthTokenResponse>(&bytes)
        .map_err(|e| format!("Invalid OAuth refresh JSON: {e}"))?;
    Ok(parsed.access_token)
}

async fn fetch_gdrive_user_email(client: &reqwest::Client, access_token: &str) -> Option<String> {
    let resp = client
        .get("https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)")
        .bearer_auth(access_token)
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let bytes = resp.bytes().await.ok()?;
    serde_json::from_slice::<DriveAboutResponse>(&bytes)
        .ok()
        .and_then(|a| a.user)
        .and_then(|u| u.email_address)
}

/// Runs desktop OAuth 2.0 PKCE with a temporary `127.0.0.1` loopback listener,
/// stores the refresh token in the OS keychain, and updates `backup_sync_config.json`.
pub async fn connect_google_drive(app_data_dir: &Path) -> Result<BackupSyncStatus, String> {
    let (client_id, client_secret) = gdrive_client_credentials().ok_or_else(|| {
        "Google Drive OAuth credentials are not configured in this build.".to_string()
    })?;

    let mut verifier_bytes = [0u8; 32];
    rand::rng().fill_bytes(&mut verifier_bytes);
    let code_verifier = URL_SAFE_NO_PAD.encode(verifier_bytes);

    let mut state_bytes = [0u8; 16];
    rand::rng().fill_bytes(&mut state_bytes);
    let expected_state = URL_SAFE_NO_PAD.encode(state_bytes);

    let challenge_digest = Sha256::digest(code_verifier.as_bytes());
    let code_challenge = URL_SAFE_NO_PAD.encode(challenge_digest);

    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| format!("Failed to start OAuth loopback listener: {e}"))?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let redirect_uri = format!("http://127.0.0.1:{port}/callback");

    let mut auth_url =
        Url::parse("https://accounts.google.com/o/oauth2/v2/auth").map_err(|e| e.to_string())?;
    auth_url
        .query_pairs_mut()
        .append_pair("client_id", &client_id)
        .append_pair("redirect_uri", &redirect_uri)
        .append_pair("response_type", "code")
        .append_pair("scope", GDRIVE_SCOPE)
        .append_pair("code_challenge", &code_challenge)
        .append_pair("code_challenge_method", "S256")
        .append_pair("state", &expected_state)
        .append_pair("access_type", "offline")
        .append_pair("prompt", "consent");

    open_url_in_os(auth_url.as_str())?;

    let deadline = tokio::time::Instant::now() + Duration::from_secs(180);
    let mut callback_result: Option<(tokio::net::TcpStream, Url)> = None;

    while tokio::time::Instant::now() < deadline {
        let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
        let (mut stream, _) = tokio::time::timeout(remaining, listener.accept())
            .await
            .map_err(|_| "Google Drive sign-in timed out after 3 minutes.".to_string())?
            .map_err(|e| format!("Loopback connection error: {e}"))?;

        let mut request_line = String::new();
        {
            use tokio::io::AsyncReadExt;
            let mut limited = BufReader::new((&mut stream).take(8192));
            let read_res = tokio::time::timeout(
                Duration::from_secs(10),
                limited.read_line(&mut request_line),
            )
            .await;
            if !matches!(read_res, Ok(Ok(n)) if n > 0) {
                continue;
            }
        }

        let raw_target = request_line.split_whitespace().nth(1).unwrap_or("/");
        let Ok(parsed_url) = Url::parse(&format!("http://127.0.0.1:{port}{raw_target}")) else {
            continue;
        };
        if parsed_url.path() != "/callback" {
            let _ = stream
                .write_all(
                    b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                )
                .await;
            continue;
        }
        callback_result = Some((stream, parsed_url));
        break;
    }

    let (mut stream, callback_url) = callback_result
        .ok_or_else(|| "Google Drive sign-in timed out waiting for OAuth callback.".to_string())?;

    let mut code: Option<String> = None;
    let mut state: Option<String> = None;
    let mut oauth_error: Option<String> = None;
    for (k, v) in callback_url.query_pairs() {
        match k.as_ref() {
            "code" => code = Some(v.into_owned()),
            "state" => state = Some(v.into_owned()),
            "error" => oauth_error = Some(v.into_owned()),
            _ => {}
        }
    }

    let html_ok = "<!doctype html><html><body style=\"font-family:system-ui,sans-serif;background:#161615;color:#ECEAE4;padding:48px;text-align:center\"><h2>Focus Connected</h2><p>Google Drive (appData) authorization succeeded. You can close this browser tab and return to Focus.</p></body></html>";
    let html_err = "<!doctype html><html><body style=\"font-family:system-ui,sans-serif;background:#161615;color:#ECEAE4;padding:48px;text-align:center\"><h2>Authorization Cancelled</h2><p>You can close this tab and try again from Focus Settings.</p></body></html>";

    if let Some(err_name) = oauth_error {
        let resp = format!(
            "HTTP/1.1 400 Bad Request\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{html_err}",
            html_err.len()
        );
        let _ = stream.write_all(resp.as_bytes()).await;
        return Err(format!("Google sign-in returned error: {err_name}"));
    }

    let state_matches = state.as_deref().is_some_and(|s| {
        let a = s.as_bytes();
        let b = expected_state.as_bytes();
        if a.len() != b.len() {
            return false;
        }
        let mut diff = 0_u8;
        for (x, y) in a.iter().zip(b.iter()) {
            diff |= x ^ y;
        }
        diff == 0
    });
    if !state_matches {
        let resp = format!(
            "HTTP/1.1 400 Bad Request\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{html_err}",
            html_err.len()
        );
        let _ = stream.write_all(resp.as_bytes()).await;
        return Err("OAuth state mismatch; please retry sign-in.".to_string());
    }

    let auth_code = code.ok_or_else(|| "Missing OAuth authorization code".to_string())?;
    let resp_http = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{html_ok}",
        html_ok.len()
    );
    let _ = stream.write_all(resp_http.as_bytes()).await;
    drop(listener);

    let client = build_http_client(20)?;

    let token_res = exchange_auth_code(
        &client,
        &client_id,
        &client_secret,
        &auth_code,
        &code_verifier,
        &redirect_uri,
    )
    .await?;

    let refresh_token = token_res.refresh_token.ok_or_else(|| {
        "Google did not return a refresh token. Revoke Focus access in your Google Account and reconnect.".to_string()
    })?;
    save_refresh_token(&refresh_token)?;

    let email = fetch_gdrive_user_email(&client, &token_res.access_token).await;
    let mut cfg = load_sync_config(app_data_dir);
    cfg.gdrive_connected = true;
    cfg.gdrive_account_email = email;
    // This may be a different account, which has none of the earlier snapshots.
    cfg.last_daily_gdrive_date = None;
    cfg.last_gdrive_fingerprint = None;
    save_sync_config(app_data_dir, &cfg)?;

    Ok(build_sync_status(app_data_dir))
}

fn validate_gdrive_file_id(id: &str) -> Result<&str, String> {
    if !id.is_empty()
        && id.len() <= 256
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        Ok(id)
    } else {
        Err("Invalid Google Drive file identifier.".to_string())
    }
}

/// Best-effort revocation of a Google OAuth refresh token on disconnect.
pub async fn revoke_refresh_token(refresh_token: &str) {
    let Ok(client) = build_http_client(5) else {
        return;
    };
    let body = form_urlencoded::Serializer::new(String::new())
        .append_pair("token", refresh_token)
        .finish();
    let _ = tokio::time::timeout(
        Duration::from_secs(5),
        client
            .post("https://oauth2.googleapis.com/revoke")
            .header("Content-Type", "application/x-www-form-urlencoded")
            .body(body)
            .send(),
    )
    .await;
}

/// Uploads `snapshot` to Google Drive and remembers what was saved.
pub async fn save_gdrive_snapshot(app_data_dir: &Path, snapshot: &Snapshot) -> Result<(), String> {
    upload_snapshot_to_gdrive(app_data_dir, &snapshot.filename, &snapshot.gz_bytes).await?;
    update_sync_config(app_data_dir, |cfg| {
        cfg.last_gdrive_synced_at = Some(Utc::now().to_rfc3339());
        cfg.last_gdrive_fingerprint = Some(snapshot.fingerprint.clone());
    })
    .map(|_| ())
}

/// Uploads a compressed snapshot to the hidden `appDataFolder` on Google Drive
/// and prunes older snapshots beyond the latest 7.
async fn upload_snapshot_to_gdrive(
    app_data_dir: &Path,
    filename: &str,
    gz_bytes: &[u8],
) -> Result<(), String> {
    let (client_id, client_secret) = gdrive_client_credentials()
        .ok_or_else(|| "Google Drive OAuth credentials are not configured.".to_string())?;
    let refresh_token =
        load_refresh_token().map_err(|e| handle_refresh_token_error(app_data_dir, e))?;

    let client = build_http_client(25)?;
    let access_token = refresh_access_token(
        app_data_dir,
        &client,
        &client_id,
        &client_secret,
        &refresh_token,
    )
    .await?;

    let boundary = "focus_appdata_boundary_7f9a";
    let metadata_json = serde_json::json!({
        "name": filename,
        "parents": ["appDataFolder"]
    })
    .to_string();

    let mut body = Vec::with_capacity(metadata_json.len() + gz_bytes.len() + 256);
    body.extend_from_slice(
        format!(
            "--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{metadata_json}\r\n--{boundary}\r\nContent-Type: application/gzip\r\n\r\n"
        )
        .as_bytes(),
    );
    body.extend_from_slice(gz_bytes);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());

    let upload_resp = client
        .post("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart")
        .bearer_auth(&access_token)
        .header(
            "Content-Type",
            format!("multipart/related; boundary={boundary}"),
        )
        .body(body)
        .send()
        .await
        .map_err(|e| format!("Google Drive upload failed: {e}"))?;

    let status = upload_resp.status();
    if !status.is_success() {
        let msg = upload_resp.text().await.unwrap_or_default();
        if is_auth_revoked_response(status, &msg) {
            clear_gdrive_auth_state(app_data_dir);
            return Err(
                "Google Drive authorization expired or was revoked. Please reconnect Google Drive."
                    .to_string(),
            );
        }
        return Err(format!("Google Drive upload error ({status}): {msg}"));
    }

    // Rotate Desktop-owned remote snapshots inside appDataFolder, keeping latest 7 Desktop files.
    // Never prunes Android (`*-android.*`) snapshots.
    if let Ok(list_resp) = client
        .get("https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&fields=files(id,name)&orderBy=modifiedTime%20desc&pageSize=30")
        .bearer_auth(&access_token)
        .send()
        .await
    {
        if list_resp.status().is_success() {
            if let Ok(bytes) = list_resp.bytes().await {
                if let Ok(snapshots) = parse_gdrive_snapshot_list(&bytes) {
                    for old_id in select_desktop_gdrive_prune_ids(&snapshots, LOCAL_ROTATION_KEEP) {
                        let _ = client
                            .delete(format!(
                                "https://www.googleapis.com/drive/v3/files/{old_id}"
                            ))
                            .bearer_auth(&access_token)
                            .send()
                            .await;
                    }
                }
            }
        }
    }

    Ok(())
}

/// Lists recent Focus snapshots stored in Google Drive `appDataFolder`.
pub async fn list_gdrive_snapshots(app_data_dir: &Path) -> Result<Vec<GdriveSnapshotInfo>, String> {
    let (client_id, client_secret) = gdrive_client_credentials()
        .ok_or_else(|| "Google Drive OAuth credentials are not configured.".to_string())?;
    let refresh_token =
        load_refresh_token().map_err(|e| handle_refresh_token_error(app_data_dir, e))?;

    let client = build_http_client(25)?;
    let access_token = refresh_access_token(
        app_data_dir,
        &client,
        &client_id,
        &client_secret,
        &refresh_token,
    )
    .await?;

    let list_resp = client
        .get("https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&orderBy=modifiedTime%20desc&pageSize=15&fields=files(id,name,modifiedTime,size)")
        .bearer_auth(&access_token)
        .send()
        .await
        .map_err(|e| format!("Failed to list Google Drive backups: {e}"))?;

    let status = list_resp.status();
    let bytes = list_resp.bytes().await.map_err(|e| e.to_string())?;
    if !status.is_success() {
        let msg = String::from_utf8_lossy(&bytes);
        if is_auth_revoked_response(status, &msg) {
            clear_gdrive_auth_state(app_data_dir);
            return Err(
                "Google Drive authorization expired or was revoked. Please reconnect Google Drive."
                    .to_string(),
            );
        }
        return Err(format!("Google Drive list error ({status}): {msg}"));
    }

    parse_gdrive_snapshot_list(&bytes)
}

/// Downloads a specific (or latest) snapshot JSON from Google Drive `appDataFolder` without mutating SQLite.
pub async fn download_gdrive_snapshot_json(
    app_data_dir: &Path,
    file_id: Option<&str>,
) -> Result<(String, String), String> {
    let (client_id, client_secret) = gdrive_client_credentials()
        .ok_or_else(|| "Google Drive OAuth credentials are not configured.".to_string())?;
    let refresh_token =
        load_refresh_token().map_err(|e| handle_refresh_token_error(app_data_dir, e))?;

    let client = build_http_client(25)?;
    let access_token = refresh_access_token(
        app_data_dir,
        &client,
        &client_id,
        &client_secret,
        &refresh_token,
    )
    .await?;

    let (target_id, target_name) = match file_id {
        Some(id) if !id.trim().is_empty() => {
            (validate_gdrive_file_id(id.trim())?.to_string(), None)
        }
        _ => {
            let list_resp = client
                .get("https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&orderBy=modifiedTime%20desc&pageSize=10&fields=files(id,name,modifiedTime,size)")
                .bearer_auth(&access_token)
                .send()
                .await
                .map_err(|e| format!("Failed to list Google Drive backups: {e}"))?;

            let status = list_resp.status();
            let bytes = list_resp.bytes().await.map_err(|e| e.to_string())?;
            if !status.is_success() {
                let msg = String::from_utf8_lossy(&bytes);
                if is_auth_revoked_response(status, &msg) {
                    clear_gdrive_auth_state(app_data_dir);
                    return Err(
                        "Google Drive authorization expired or was revoked. Please reconnect Google Drive."
                            .to_string(),
                    );
                }
                return Err(format!("Google Drive list error ({status}): {msg}"));
            }

            let latest = parse_gdrive_snapshot_list(&bytes)?
                .into_iter()
                .next()
                .ok_or_else(|| {
                    "No Focus backup snapshots found in Google Drive.".to_string()
                })?;
            (latest.id, Some(latest.name))
        }
    };

    let mut dl_resp = client
        .get(format!(
            "https://www.googleapis.com/drive/v3/files/{target_id}?alt=media"
        ))
        .bearer_auth(&access_token)
        .send()
        .await
        .map_err(|e| format!("Failed to download Google Drive snapshot: {e}"))?;

    let dl_status = dl_resp.status();
    if let Some(len) = dl_resp.content_length() {
        if len > MAX_COMPRESSED_SNAPSHOT_BYTES as u64 {
            return Err(format!(
                "Google Drive snapshot exceeds maximum size of {} MB.",
                MAX_COMPRESSED_SNAPSHOT_BYTES / (1024 * 1024)
            ));
        }
    }
    let mut dl_bytes = Vec::new();
    while let Some(chunk) = dl_resp.chunk().await.map_err(|e| e.to_string())? {
        if dl_bytes.len().saturating_add(chunk.len()) > MAX_COMPRESSED_SNAPSHOT_BYTES {
            return Err(format!(
                "Google Drive snapshot exceeds maximum size of {} MB.",
                MAX_COMPRESSED_SNAPSHOT_BYTES / (1024 * 1024)
            ));
        }
        dl_bytes.extend_from_slice(&chunk);
    }
    if !dl_status.is_success() {
        let msg = String::from_utf8_lossy(&dl_bytes);
        if is_auth_revoked_response(dl_status, &msg) {
            clear_gdrive_auth_state(app_data_dir);
            return Err(
                "Google Drive authorization expired or was revoked. Please reconnect Google Drive."
                    .to_string(),
            );
        }
        return Err(format!("Google Drive download error ({dl_status}): {msg}"));
    }

    let json = decompress_snapshot_bytes(&dl_bytes)?;
    Ok((target_name.unwrap_or(target_id), json))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::backup_sync::config::BackupSyncConfig;

    fn connected_config(dir: &Path) {
        let cfg = BackupSyncConfig {
            gdrive_connected: true,
            gdrive_account_email: Some("student@example.com".into()),
            ..Default::default()
        };
        save_sync_config(dir, &cfg).unwrap();
    }

    #[test]
    fn unreadable_keychain_keeps_google_drive_connected() {
        let tmp = tempfile::tempdir().unwrap();
        connected_config(tmp.path());
        let err = keyring::Error::NoStorageAccess("keychain is locked".into());

        let msg = handle_refresh_token_error(tmp.path(), err.into());

        assert!(msg.contains("system keychain"));
        assert!(load_sync_config(tmp.path()).gdrive_connected);
    }

    #[test]
    fn missing_token_disconnects_google_drive() {
        let tmp = tempfile::tempdir().unwrap();
        connected_config(tmp.path());

        let msg = handle_refresh_token_error(tmp.path(), keyring::Error::NoEntry.into());

        assert!(msg.contains("reconnect"));
        let cfg = load_sync_config(tmp.path());
        assert!(!cfg.gdrive_connected);
        assert_eq!(cfg.gdrive_account_email, None);
    }
}
