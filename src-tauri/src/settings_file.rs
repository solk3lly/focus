use crate::notes::{
    files::{atomic, hash, private_dir},
    picker,
};
use serde_json::{json, Value};
use std::{
    fs,
    io::{Error, Result},
    path::PathBuf,
    sync::Mutex,
};
pub struct Profile(pub Mutex<PathBuf>);
// Acknowledging a successful study update changes only device metadata.
fn portable(raw: &str) -> Result<Value> {
    let mut data: Value = serde_json::from_str(raw)?;
    if let Some(obj) = data.as_object_mut() {
        obj.remove("device");
    }
    Ok(data)
}
fn profile(dir: &std::path::Path, op: &str, args: &Value) -> Result<Value> {
    if op == "recent" {
        let recent = dir.join("last-project");
        let previous = fs::read_to_string(&recent).unwrap_or_default();
        if let Some(id @ ("focus" | "odd-subject" | "dot-dash")) = args["id"].as_str() {
            private_dir(dir)?;
            atomic(&recent, id.as_bytes(), !recent.try_exists()?)?;
        }
        return Ok(json!(previous));
    }
    let file = dir.join("focus-settings.json");
    let backup = dir.join("focus-settings.previous.json");
    let path = if op == "backup" { &backup } else { &file };
    let old = if path.try_exists()? {
        Some(fs::read_to_string(path)?)
    } else {
        None
    };
    let revision = hash(old.as_deref().unwrap_or("").as_bytes());
    if op == "read" || op == "backup" {
        return Ok(json!({"text":old,"revision":revision}));
    }
    let text = args["text"]
        .as_str()
        .ok_or_else(|| Error::other("Missing profile"))?;
    if text.len() > 262144 || serde_json::from_str::<Value>(text)?["version"] != 2 {
        return Err(Error::other("Invalid profile"));
    }
    match op {
        "write" => {
            if args["revision"] != revision {
                return Err(Error::other(
                    "Settings changed on disk. Reopen before saving.",
                ));
            }
            private_dir(dir)?;
            if let Some(ref current) = old {
                if args["recover"] == true {
                    atomic(
                        &dir.join(format!("damaged-{revision}.json")),
                        current.as_bytes(),
                        true,
                    )?
                } else if portable(current)? != portable(text)? {
                    atomic(&backup, current.as_bytes(), !backup.try_exists()?)?
                }
            }
            atomic(&file, text.as_bytes(), old.is_none())?;
        }
        "export" => {
            if let Some(dest) = picker("export")? {
                if dest.extension().is_none_or(|e| e != "json") {
                    return Err(Error::other("Choose a JSON file"));
                }
                atomic(&dest, text.as_bytes(), !dest.try_exists()?)?;
            }
        }
        _ => return Err(Error::other("Invalid operation")),
    }
    Ok(json!({"revision":hash(text.as_bytes())}))
}
#[tauri::command]
pub async fn settings_profile(
    app: tauri::AppHandle,
    op: String,
    args: Value,
) -> std::result::Result<Value, String> {
    use tauri::Manager;
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Profile>();
        let dir = state.0.lock().unwrap();
        let account = args["account"].as_str().unwrap_or("");
        let directory = if account.is_empty() {
            dir.clone()
        } else {
            dir.join("profiles").join(hash(account.as_bytes()))
        };
        profile(&directory, &op, &args).map_err(|e| e.to_string())
    })
    .await
    .map_err(|_| "Settings unavailable".to_string())?
}
#[test]
fn settings_file_revisions() {
    let dir = tempfile::tempdir().unwrap();
    let run = |op: &str, args: Value| profile(dir.path(), op, &args);
    let base = run("read", Value::Null).unwrap();
    let first = json!({"text":"{\"version\":2}","revision":base["revision"]});
    let saved = run("write", first.clone()).unwrap();
    assert!(run("write", first.clone()).is_err());
    run(
        "write",
        json!({"text":"{\"version\":2,\"x\":1}","revision":saved["revision"]}),
    )
    .unwrap();
    let state = run("read", Value::Null).unwrap();
    run("write", json!({"text":"{\"version\":2,\"x\":1,\"device\":{\"pending\":false}}","revision":state["revision"]})).unwrap();
    assert_eq!(run("backup", Value::Null).unwrap()["text"], first["text"]);
    let restored = tempfile::tempdir().unwrap();
    let target = restored.path();
    let blank = profile(target, "read", &Value::Null).unwrap();
    let backup = run("backup", Value::Null).unwrap();
    profile(
        target,
        "write",
        &json!({"text":backup["text"],"revision":blank["revision"]}),
    )
    .unwrap();
    assert_eq!(
        profile(target, "read", &Value::Null).unwrap()["text"],
        first["text"]
    );
}
