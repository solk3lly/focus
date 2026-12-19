fn main() {
    for dir in [
        "ui",
        "prepare.mjs",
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
