use crate::{
    backend::{Backend, Reply, Request},
    database::Database,
};
use rand_core::{OsRng, RngCore};
use serde_json::{json, Value};

fn call(app: &mut Backend, method: &str, path: &str, body: Value, status: u16) -> Reply {
    let r = app
        .handle(Request {
            method: method.into(),
            path: path.into(),
            session: app.session.clone(),
            body,
            ..Default::default()
        })
        .unwrap_or_else(|e| e);
    assert_eq!(r.status, status, "{method} {path}");
    r
}

#[test]
#[ignore = "requires local focus_web_check"]
fn desktop_account_flow() {
    let db = Database::local("focus_web_check".into()).unwrap();
    db.migrate().unwrap();
    let profile = OsRng.next_u64();
    let open = || {
        Backend::with_store(
            db.clone(),
            crate::session_store::SessionStore::isolated(db.name(), profile),
        )
    };
    let app = &mut open();
    let credentials = json!({"email":format!("{}@example.invalid",OsRng.next_u64()),"password":format!("{:016x}{:016x}",OsRng.next_u64(),OsRng.next_u64())});
    call(app, "GET", "/api/catalog", json!({}), 401);
    let signup = call(app, "POST", "/api/account/signup", credentials.clone(), 200);
    let first = signup.body["sessionId"].clone();
    let uid = signup.body["user"]["id"].clone();
    *app = open();
    let restored = call(app, "GET", "/auth/session", json!({}), 200);
    assert!(restored.body["sessionId"] == first);
    call(app, "POST", "/api/account/signup", credentials.clone(), 409);
    let session = call(
        app,
        "POST",
        "/auth/session",
        json!({"sessionId":first}),
        200,
    );
    assert_eq!(session.body["seen"], false);
    call(app, "POST", "/desktop/seen", json!({}), 204);
    call(app, "GET", "/api/data/auth.users", json!({}), 400);
    call(
        app,
        "POST",
        "/api/data/subjects",
        json!({"user_id":"elsewhere"}),
        403,
    );
    call(
        app,
        "POST",
        "/api/data/subjects",
        json!({"id":"math","name":"Math","color":"biru","archived":false,"pinned":false,"sort_order":1}),
        204,
    );
    call(
        app,
        "PATCH",
        "/api/data/subjects?id=eq.math",
        json!({"pinned":true}),
        204,
    );
    let subjects = call(app, "GET", "/api/data/subjects", json!({}), 200);
    assert_eq!(subjects.range.as_deref(), Some("0-0/1"));
    assert_eq!(subjects.body[0]["pinned"], true);
    call(
        app,
        "POST",
        "/api/data/rpc/focus_order_subjects",
        json!({"p_ids":["math"]}),
        200,
    );
    call(
        app,
        "POST",
        "/api/data/rpc/focus_workspace",
        json!({"p_request":{"view":"timer","day":"2026-12-15"}}),
        200,
    );
    call(
        app,
        "POST",
        "/api/data/rpc/focus_topic_seconds",
        json!({}),
        200,
    );
    call(
        app,
        "POST",
        "/api/data/rpc/save_user_client_state",
        json!({"p_patch":{"locale":"en-GB"}}),
        200,
    );
    for stamp in [100, 200] {
        let result=app.handle(Request{
            method:"POST".into(), path:"/api/data/active_timer".into(), session:app.session.clone(),
            prefer:Some("resolution=merge-duplicates".into()),
            body:json!({"user_id":uid,"draft":{"updatedAt":stamp},"updated_at":"2026-12-15T00:00:00Z"}),
            ..Default::default()
        }).unwrap();
        assert_eq!(result.status, 204);
    }
    let draft = call(app, "GET", "/api/data/active_timer", json!({}), 200);
    assert_eq!(draft.body[0]["draft"]["updatedAt"], 200);
    let data = json!({"version":1,"ownerId":uid,"updatedAt":1,"subjects":[{"id":"math","title":"Math"}],"topics":[{"id":"sets","subjectId":"math","title":"Sets"}],"collections":[],"mastery":[{"topicId":"sets","level":"practicing","updatedAt":1}],"roadmaps":[],"tryouts":[],"resources":[],"notes":[],"legacy":{"importFingerprint":null,"snapshot":null,"stageRecords":[],"tryoutIds":[],"timerDecision":null}});
    let save = json!({"p_data":data,"p_expected_revision":0,"p_expected_user_id":uid});
    call(
        app,
        "POST",
        "/api/data/rpc/save_odd_library",
        save.clone(),
        200,
    );
    call(app, "POST", "/api/data/rpc/save_odd_library", save, 409);
    let interval = json!({"p_row":{"id":"session","subject_id":"math","topic_id":"sets","kind":"timer","segments":[[10000,70000]]},"p_edit":false,"p_break":false});
    call(
        app,
        "POST",
        "/api/data/rpc/focus_save_interval",
        interval.clone(),
        200,
    );
    call(
        app,
        "POST",
        "/api/data/rpc/focus_save_interval",
        interval,
        200,
    );
    let history = call(app, "GET", "/api/data/study_sessions", json!({}), 200);
    assert_eq!(history.body.as_array().unwrap().len(), 1);
    let linked = call(
        app,
        "GET",
        "/api/data/study_sessions?id=eq.session",
        json!({}),
        200,
    );
    assert_eq!(linked.body[0]["started"], 10000);
    assert_eq!(
        call(
            app,
            "GET",
            "/api/data/study_sessions?id=eq.absent",
            json!({}),
            200
        )
        .body,
        json!([])
    );
    let reading = json!({"p_position":{"materialId":"sets","contentVersion":"v1","pageId":"p1","anchorId":"","offset":0.5,"clientUpdatedAt":1},"p_expected_revision":0,"p_expected_user_id":uid});
    call(
        app,
        "POST",
        "/api/data/rpc/save_reading_position",
        reading.clone(),
        200,
    );
    call(
        app,
        "POST",
        "/api/data/rpc/save_reading_position",
        reading,
        409,
    );
    call(
        app,
        "GET",
        "/api/data/reading_positions?material_id=eq.sets",
        json!({}),
        200,
    );
    call(
        app,
        "POST",
        "/api/data/rpc/save_reflection",
        json!({"p_id":"session","p_reflection":{"next":"Practice"}}),
        200,
    );
    let history = call(
        app,
        "POST",
        "/api/data/rpc/topic_history",
        json!({"p_topic_id":"sets"}),
        200,
    );
    assert_eq!(history.body["totalSeconds"].as_f64(), Some(60.0));
    let backup = call(
        app,
        "POST",
        "/api/data/rpc/create_user_backup",
        json!({"p_kind":"full","p_label":"Desktop test"}),
        200,
    );
    call(
        app,
        "POST",
        "/api/data/rpc/restore_study_backup",
        json!({"p_id":backup.body["id"],"p_checksum":backup.body["checksum"]}),
        200,
    );
    call(app, "GET", "/api/catalog?id=roadmap-math", json!({}), 200);
    call(app, "DELETE", "/auth/session", json!({}), 204);
    call(app, "GET", "/api/data/subjects", json!({}), 401);
    call(app, "POST", "/api/account/login", credentials, 200);
    call(
        app,
        "POST",
        "/auth/session",
        json!({"sessionId":first}),
        401,
    );
    let session = call(app, "GET", "/auth/session", json!({}), 200);
    assert_eq!(session.body["seen"], true);
    assert_eq!(session.body["state"]["locale"], "en-GB");
    call(app, "DELETE", "/auth/session", json!({}), 204);
}

#[test]
fn navigation_allowed_gates_focus_and_odd_subject() {
    let u = |p: &str| url::Url::parse(&format!("tauri://localhost{p}")).unwrap();
    // Unauthenticated users may only open Dot & Dash and Auth pages.
    assert!(crate::navigation_allowed(&u("/dot-dash/"), false));
    assert!(crate::navigation_allowed(&u("/dot-dash/?launch=1"), false));
    assert!(crate::navigation_allowed(&u("/dot-dash/index.html"), false));
    assert!(crate::navigation_allowed(&u("/auth"), false));
    assert!(crate::navigation_allowed(&u("/auth.html"), false));
    assert!(crate::navigation_allowed(&u("/auth?next=%2Ffocus%2F"), false));
    assert!(!crate::navigation_allowed(&u("/"), false));
    assert!(!crate::navigation_allowed(&u("/focus/"), false));
    assert!(!crate::navigation_allowed(&u("/focus"), false));
    assert!(!crate::navigation_allowed(&u("/focus/index.html"), false));
    assert!(!crate::navigation_allowed(&u("/odd-subject/"), false));
    assert!(!crate::navigation_allowed(&u("/odd-subject"), false));
    assert!(!crate::navigation_allowed(&u("/odd-subject/index.html"), false));
    // Encoded traversal or backslash inside /dot-dash/ must be denied unauthenticated.
    assert!(!crate::navigation_allowed(&u("/dot-dash/%2e%2e/focus/"), false));
    assert!(!crate::navigation_allowed(&u("/dot-dash/..%2ffocus/"), false));
    assert!(!crate::navigation_allowed(&u("/dot-dash/..%5cfocus/"), false));
    assert!(!crate::navigation_allowed(&u("/dot-dash/../focus/"), false));
    assert!(crate::navigation_allowed(&url::Url::parse("about:srcdoc").unwrap(), false));
    for raw in ["about:srcdoc?next=/focus/", "blob:tauri://localhost/example", "data:text/html,hi"] {
        assert!(!crate::navigation_allowed(&url::Url::parse(raw).unwrap(), false));
    }
    // External origins are always blocked regardless of auth.
    let ext = url::Url::parse("https://example.com/dot-dash/").unwrap();
    assert!(!crate::navigation_allowed(&ext, false));
    assert!(!crate::navigation_allowed(&ext, true));
    // Authenticated users can navigate all internal routes.
    assert!(crate::navigation_allowed(&u("/"), true));
    assert!(crate::navigation_allowed(&u("/focus/"), true));
    assert!(crate::navigation_allowed(&u("/odd-subject/"), true));
    assert!(crate::navigation_allowed(&u("/dot-dash/"), true));
    assert!(crate::navigation_allowed(&u("/auth"), true));
}
