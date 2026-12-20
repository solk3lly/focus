# Focus Desktop

**Focus Desktop** bundles Focus, Odd Subject and Dot & Dash in one Tauri 2 application for Linux x86-64. Focus and Odd Subject use local PostgreSQL. Dot & Dash opens local Markdown files and the shared Settings panel even when PostgreSQL is unavailable. For the Web app and quickstart, see the [`main` branch](https://github.com/solk3lly/focus/tree/main).

- **Updates (existing Linux x86-64 installations):** [Latest release](https://github.com/solk3lly/focus/releases/latest). Release assets (`focus-linux-x86_64`, `focus-linux-x86_64.sig`, `latest.json`) are updates requiring local PostgreSQL — not first-time installers. A clean fresh-install guide is not yet published.
- **Release history:** [CHANGELOG.md](CHANGELOG.md) · [GitHub Releases](https://github.com/solk3lly/focus/releases).
- **Workflow & migration notes:** [docs/study-workflows.md](docs/study-workflows.md). Desktop embeds the SQL migrations from `database/migrations/` and runs them when starting the study service after a validated `pg_dump` backup.
- **Issues & feedback:** [GitHub Issues](https://github.com/solk3lly/focus/issues).

## Developing the desktop app

Use Node.js 22.12 or later, npm, Rust and the Linux build libraries listed below. The native file and folder dialogs require Zenity at `/usr/bin/zenity`. Run from the repository root.

```sh
npm ci --ignore-scripts --prefix src-tauri/notes-ui
cargo build --locked --manifest-path src-tauri/Cargo.toml
```

The build generates `src-tauri/web/` from local sources and includes third-party notices in `dot-dash/notices.txt`. Edit the sources in `src-tauri/notes-ui/` and `src-tauri/ui/`. No sibling checkout or web server is required.

In Dot & Dash, use **Open Folder** (Ctrl+Shift+O) or **Open File** (Ctrl+O). Saving uses the original Markdown file. Unsupported encodings and files over 16 MiB open as a read-only preview of the first 64 KiB. Reopen a folder and choose **Recover drafts** to find interrupted edits, including drafts whose file was renamed outside the app. For a single file, reopen its parent folder. **Compare** lets you save a separate copy without overwriting another file.

The desktop configuration directory contains `focus-settings.json` and its previous revision. Use the JSON export in Settings for a portable copy. It excludes account identifiers, active sessions, folder permissions and recent locations. Reopen folders on each device. Drafts and version history are local to the device and workspace path. Trash is created under `.dotdash-trash/` on first use.

### Notes and study sessions

Open a folder in Dot & Dash. Use **Ctrl+K** for Quick Open, the sidebar to search text or `#tags`, and **Links** for the outline, backlinks and study context. Switch between **Source**, **Live Preview** and **Reading** without converting the Markdown file. **PDF** prints a separate reading view with local KaTeX fonts. Choose a new filename.

Pair the folder with your study account before linking notes. In Reader, select a passage and choose **Send selection**. Review its source and Inbox destination before saving. **Quick Capture** is also available from the tray. After finishing a session, use **Related notes** in its Calendar detail or open **Daily** to see that day's linked notes. Cancelled sessions leave their notes in the Inbox.

See [Desktop data transition](docs/desktop-data-transition.md) for the offline export format, staging, backup verification, test evidence and remaining release checks.

## Updating & releasing

Pushes to `desktop` trigger [`.github/workflows/desktop-release.yml`](.github/workflows/desktop-release.yml). Only a stable `major.minor.patch` version in `src-tauri/Cargo.toml` higher than Latest triggers a build, sign, verify, and publish run.

- Editorial release notes live in [CHANGELOG.md](CHANGELOG.md). [`scripts/github-release.py`](scripts/github-release.py) pulls the matching `### vX.Y.Z` section into the GitHub Release body (falling back to the updater manifest's compatibility note if no section exists) and appends update compatibility, PostgreSQL requirement, and SHA-256 metadata.
- Shorter bilingual in-app highlights live in [`src-tauri/ui/settings.mjs`](src-tauri/ui/settings.mjs).

## Tracked tests

```sh
python3 tests/desktop-release.py
node --test tests/desktop-transport.test.mjs tests/study-workflows.test.mjs tests/workspace.test.mjs
node --test tests/{desktop-profile,project-host,folder-job,note-documents}.test.mjs
node --test tests/notes-*.test.mjs tests/pondasi-akhir.test.mjs tests/dot-dash-migration.test.mjs
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

Rust tests require the Linux WebKitGTK / AppIndicator / xdo build libraries; database integration tests (`--ignored`) require a separately provisioned `focus_web_check` database.

## License

This is a **public repository** with no repository-wide license file currently published on `main` or `desktop`. Component-level licenses and third-party notices remain in place (including [`src/public/odd-subject/LICENSE`](src/public/odd-subject/LICENSE), [`src/public/icons-LICENSE.txt`](src/public/icons-LICENSE.txt), font OFL files, and `src/public/study/reader-assets/licenses/`); they do not grant a repository-wide license.
