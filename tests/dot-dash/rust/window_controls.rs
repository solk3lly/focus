use super::*;
include!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/src/mock_window_controls.rs"
));
#[test]
fn timer_auth() {
    use tauri::Manager;
    let app = tauri::test::mock_app();
    app.manage(View::default());
    app.manage(crate::AuthState::default());
    let w = tauri::WebviewWindowBuilder::new(&app, "test", Default::default())
        .build()
        .unwrap();
    for mode in ["compact", "fullscreen", "normal"] {
        let r = timer_view(w.clone(), app.state(), app.state(), mode.into());
        if mode == "normal" {
            assert!(r.is_ok())
        } else {
            assert_eq!(r, Err("Sign in required".into()))
        }
    }
}
