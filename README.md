# Focus-Web

Focus-Web tracks study time by subject, logs sessions and study tasks on a calendar, summarizes study stats and arcs, and tracks assessment progress across four views: **Timer**, **Calendar**, **Stats**, and **Progress**.

## Run locally

Use Node.js 22.12 or newer. From the repository root:

```sh
node server.mjs
```

Open `http://127.0.0.1:4327/`. The server listens on `127.0.0.1`. `PORT` accepts a whole number from `0` to `65535` (`0` selects an ephemeral port printed on startup).

Focus-Web requires zero runtime npm packages. Fonts, SVG icons, and browser modules are self-hosted in `src/public/`.

The server reads `.env` at the repository root on startup. Existing environment variables take precedence, and `STUDY_ENV_FILE` can point to an alternate configuration file. `.env` is Git-ignored.

## Data storage

Without Supabase, local JSON, SQLite, or GitHub configuration, the local server keeps study history in memory for the current process.

- **Online personal storage with Supabase (zero-dependency static web):**
  1. From this directory, sign in with `supabase login` using Supabase CLI v3. For a new project, run `supabase projects create Focus`, then run `supabase link <project-ref>` with its project reference. Preview the ordered SQL migrations with `supabase db push --remote --dry-run`, then apply them with `supabase db push --remote`. They include the [baseline schema](supabase/migrations/20261210_focus_schema.sql), the [save-result function](supabase/migrations/20261211_save_practice_result.sql), the [time zone and timer changes](supabase/migrations/20261212_user_timezone_and_active_timer.sql), and the [workspace migration](supabase/migrations/20261213_workspace.sql). Review the [migration and rollback notes](docs/ten-year-performance.md) first for an existing database.
  2. For personal use, turn off **Allow new users to sign up** in Supabase Authentication settings. In **Authentication → Users**, create and confirm your email/password user, then use **Sign in** in Focus-Web. The **Create account** form requires public sign-ups to be enabled.
  3. For local development against the hosted database, put the project URL in `SUPABASE_URL` and its publishable API key in `SUPABASE_ANON_KEY` in `.env`. Run `node server.mjs`.
  4. For a static deployment at a domain root, set those two variables on the host, build with `node scripts/build-static.mjs`, and publish `dist`. Set the Auth Site URL to your deployed origin so confirmation and recovery links return to Focus-Web.
- **Local persistence:** set `STUDY_LOCAL_PATH=.focus/progress.json` in `.env` (use one server process per file). `.focus/` is Git-ignored.
- **Optional local SQLite** uses `STUDY_SQLITE_PATH=.focus/history.sqlite`. Choose a single backend and keep the file outside the public directory. A new path creates an empty workspace. Existing JSON files are never imported or modified automatically. See [performance and storage notes](docs/ten-year-performance.md) for supported Node flags and rollout checks.
- **GitHub persistence:** set `STUDY_GITHUB_REPO` (`owner/repo`) and `STUDY_GITHUB_TOKEN`. The server reads and updates `data/progress.json` on `main` using commit-version CAS checks.
- **Access tokens**
  Set `STUDY_OWNER_TOKEN` for GitHub-backed owner management. If the retired `STUDY_IMPORT_TOKEN` is still configured, keep it distinct from the owner token. Owner routes reject the retired token.

Appearance preferences (`focus:appearance`), keyboard shortcut toggle (`focus:shortcuts`), Supabase session (`focus:supabase:session`), selected subject (`focus:timer-subject:<scope>`), timer drafts (`focus:timer:<scope>`), and lightweight clock checkpoints (`focus:heartbeat:<scope>`) are stored per browser origin in `localStorage`.

## Record practice results

Open **Progress → Add result**. Select an active subject or choose **Add new subject…** and enter a name. Enter a title, date, and at least one score or answer count, then choose **Save result**. Leave unknown values blank. An optional duration appears in the result detail.

History shows up to 50 records at a time. Choose **Older** or **Newer**, or filter by month, subject or Focus arc. Clear the month filter to include undated records. Saving a backdated result opens the page containing that result.

The legacy image endpoint returns HTTP 410. Existing photo and source records are available in **Result history**.

## Tests

The test suite is local and excluded from this repository. With the local test files available, run the following command.

```sh
node --test tests/*.test.mjs
```
