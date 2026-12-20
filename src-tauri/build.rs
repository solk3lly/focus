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
