# Focus

Focus is a study tracker for timing sessions, planning study tasks, and reviewing progress by subject across four views: **Timer**, **Calendar**, **Stats**, and **Progress**.

- **Try Web:** [focus-zeta-pink.vercel.app](https://focus-zeta-pink.vercel.app/) *(hosted deployment; exact deployed revision is not verified automatically from this repository).*
- **Desktop updates (existing Linux x86-64 installations):** [Latest release](https://github.com/solk3lly/focus/releases/latest) · [Desktop source (`desktop` branch)](https://github.com/solk3lly/focus/tree/desktop). Release assets are updates for existing installations requiring local PostgreSQL, not first-time installers. A clean fresh-install guide is not yet published.

## Web quickstart

Requires **Node.js 22.12 or newer** and zero runtime npm packages (fonts, SVG icons, and browser modules are self-hosted in `src/public/`).

```sh
git clone https://github.com/solk3lly/focus.git
cd focus
node server.mjs
```

Open `http://127.0.0.1:4327/`, go to **Timer**, and choose or add a subject to start a session.

Without a configured persistence backend, the local server keeps study history **in memory for that process only** — restarting clears it. The server listens on `127.0.0.1` and accepts `PORT` from `0` to `65535` (`0` picks an ephemeral port printed on startup). It reads `.env` at the repository root on startup (`STUDY_ENV_FILE` overrides the path; existing environment variables take precedence).

## Data storage and deployment

Web storage options on `main` are separate from Focus Desktop's local PostgreSQL database:

- **Online personal storage with Supabase (static web):**
  1. Sign in with `supabase login` (Supabase CLI v3), create or link a project (`supabase projects create Focus`, `supabase link <project-ref>`), preview with `supabase db push --remote --dry-run`, and apply with `supabase db push --remote`: [baseline schema](supabase/migrations/20261210_focus_schema.sql), [save-result function](supabase/migrations/20261211_save_practice_result.sql), [time zone and timer changes](supabase/migrations/20261212_user_timezone_and_active_timer.sql), and [workspace migration](supabase/migrations/20261213_workspace.sql). Review [migration and rollback notes](docs/ten-year-performance.md) first for an existing database.
  2. For personal use, disable **Allow new users to sign up** in Supabase Auth settings, create and confirm your user in **Authentication → Users**, and use **Sign in**. **Create account** requires public sign-ups to be enabled.
  3. For local runs against Supabase, set `SUPABASE_URL` and `SUPABASE_ANON_KEY` (publishable key) in `.env` and run `node server.mjs`.
  4. **Static build:** `node scripts/build-static.mjs` writes `dist`. Unlike `server.mjs`, `scripts/build-static.mjs` does **not** load `.env` — set `SUPABASE_URL` and `SUPABASE_ANON_KEY` in the deployment environment or export them before running the build. Set the Auth Site URL to your deployed origin.
- **Local JSON file:** set `STUDY_LOCAL_PATH=.focus/progress.json` in `.env` (one server process per file). `.focus/` is Git-ignored.
- **Local SQLite:** set `STUDY_SQLITE_PATH=.focus/history.sqlite` (keep outside the public directory and choose a single backend; JSON files are never imported automatically). See [performance and storage notes](docs/ten-year-performance.md).
- **GitHub persistence:** set `STUDY_GITHUB_REPO` (`owner/repo`) and `STUDY_GITHUB_TOKEN`. Reads and updates `data/progress.json` on `main` using commit-version CAS checks.
- **Access tokens:** set `STUDY_OWNER_TOKEN` for GitHub-backed owner management. If the retired `STUDY_IMPORT_TOKEN` is still set, keep it distinct from `STUDY_OWNER_TOKEN`.

Browser preferences and drafts (`focus:appearance`, `focus:shortcuts`, `focus:supabase:session`, `focus:timer-subject:<scope>`, `focus:timer:<scope>`, `focus:heartbeat:<scope>`) are stored per browser origin in `localStorage` on the Web app.

**Focus Desktop** (separate [`desktop` branch](https://github.com/solk3lly/focus/tree/desktop)) uses local PostgreSQL and stores desktop session tokens in the OS login keyring starting in `v0.1.4`.

### Recording practice results

Open **Progress → Add result**, pick an active subject (or **Add new subject...**), enter a title, date, and at least one score or answer count, then save. History paginates 50 records at a time with **Older** / **Newer**, month, subject, and Focus arc filters. The legacy image endpoint returns HTTP 410.

## Development and support

- **Web tests:** `main` has no tracked `tests/` directory. With the local test files present, run `node --test tests/*.test.mjs`.
- **Desktop tests:** tracked tests live on the [`desktop` branch](https://github.com/solk3lly/focus/tree/desktop) and run automatically in GitHub Actions on pushes to `desktop`.
- **Issues & feedback:** [GitHub Issues](https://github.com/solk3lly/focus/issues).

## Release history

See [CHANGELOG.md](CHANGELOG.md) for the curated product history and [GitHub Releases](https://github.com/solk3lly/focus/releases) for published Desktop update artifacts.

## License

This is a **public repository** with no repository-wide license file currently published on `main` or `desktop`. Focus Desktop includes component-level licenses and third-party notices (such as the Odd Subject MIT license and font OFL notices); those notices apply only to their respective components and do not grant a repository-wide license.
