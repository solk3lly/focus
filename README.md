# Focus Desktop

This branch holds the **Focus Desktop** source (Focus and Odd Subject bundled as one Tauri 2 / Rust Linux x86-64 desktop app with local PostgreSQL). For the Web app and quickstart, see the [`main` branch](https://github.com/solk3lly/focus/tree/main).

- **Updates (existing Linux x86-64 installations):** [Latest release](https://github.com/solk3lly/focus/releases/latest). Release assets (`focus-linux-x86_64`, `focus-linux-x86_64.sig`, `latest.json`) are updates requiring local PostgreSQL — not first-time installers. A clean fresh-install guide is not yet published.
- **Release history:** [CHANGELOG.md](CHANGELOG.md) · [GitHub Releases](https://github.com/solk3lly/focus/releases).
- **Workflow & migration notes:** [docs/study-workflows.md](docs/study-workflows.md). Desktop embeds the SQL migrations from `database/migrations/` and runs them automatically on startup after a validated `pg_dump` backup.
- **Issues & feedback:** [GitHub Issues](https://github.com/solk3lly/focus/issues).

## Updating & releasing

Pushes to `desktop` trigger [`.github/workflows/desktop-release.yml`](.github/workflows/desktop-release.yml). Only a stable `major.minor.patch` version in `src-tauri/Cargo.toml` higher than Latest triggers a build, sign, verify, and publish run.

- Editorial release notes live in [CHANGELOG.md](CHANGELOG.md). [`scripts/github-release.py`](scripts/github-release.py) pulls the matching `### vX.Y.Z` section into the GitHub Release body (falling back to the updater manifest's compatibility note if no section exists) and appends update compatibility, PostgreSQL requirement, and SHA-256 metadata.
- Shorter bilingual in-app highlights live in [`src-tauri/ui/settings.mjs`](src-tauri/ui/settings.mjs).

## Tracked tests

```sh
python3 tests/desktop-release.py
node --test tests/desktop-transport.test.mjs tests/study-workflows.test.mjs tests/workspace.test.mjs
```

Rust tests require the Linux WebKitGTK / AppIndicator / xdo build libraries; database integration tests (`--ignored`) require a separately provisioned `focus_web_check` database.

## License

This is a **public repository** with no repository-wide license file currently published on `main` or `desktop`. Component-level licenses and third-party notices remain in place (including [`src/public/odd-subject/LICENSE`](src/public/odd-subject/LICENSE), [`src/public/icons-LICENSE.txt`](src/public/icons-LICENSE.txt), font OFL files, and `src/public/study/reader-assets/licenses/`); they do not grant a repository-wide license.
