fn main() {
    for dir in [
        "ui",
        "prepare.mjs",
        "notes-ui/package-lock.json",
        "notes-ui/build.mjs",
        "notes-ui/editor.jsx",
        "notes-ui/preview.jsx",
        "notes-ui/print.css",
        "notes-ui/context.mjs",
        "notes-ui/index.mjs",
        "notes-ui/capture.jsx",
        "notes-ui/markdown.mjs",
        "notes-ui/library.jsx",
        "notes-ui/viewers",
        "notes-ui/vendor",
        "notes-ui/command-palette.jsx",
        "notes-ui/commands.mjs",
        "notes-ui/quick-open.jsx",
        "notes-ui/zoom.jsx",
        "notes-ui/zoom.mjs",
        "notes-ui/home.jsx",
        "notes-ui/sidebar.jsx",
        "notes-ui/inspector.jsx",
        "notes-ui/tab-bar.jsx",
        "notes-ui/tabs.mjs",
        "notes-ui/auto-title.mjs",
        "notes-ui/folder-scan.jsx",
        "notes-ui/search.mjs",

        "notes-ui/app.jsx",
        "notes-ui/progress.jsx",
        "../src/public",
        "../src/shared",
        "../src/catalog",
        "../ops/local/auth.sql",
        "../database/migrations",
        "../src/server/member-catalog.mjs",
        "Cargo.toml",
    ] {
        println!("cargo:rerun-if-changed={dir}");
    }
    let status = std::process::Command::new("node")
        .arg("prepare.mjs")
        .status()
        .expect("Node.js is required to prepare static assets");
    assert!(status.success(), "Failed to prepare desktop resources");
    tauri_build::build()
}
