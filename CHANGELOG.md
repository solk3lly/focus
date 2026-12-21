# Changelog

Release history is organized by product, newest first. All publication timestamps use **UTC** (note that `v0.1.4` and `v0.1.5` fall on `2026-12-20` in `UTC+08:00`).

GitHub branches have separate histories. `main` tracks the Web app, `desktop` tracks Focus Desktop, and `improvements/study-workflows` points to `v0.1.4` (`88921a2`).

## Focus Desktop

Desktop release assets (`focus-linux-x86_64`, `focus-linux-x86_64.sig`, `latest.json`) are updates for **existing Linux x86-64 installations** requiring local PostgreSQL. They are not first-time installers. Automatic GitHub source archives are repository snapshots, not Desktop installers.

### v0.2.1 — 2026-12-21 UTC

**Dot & Dash now opens notes and documents in separate tabs.**

- Arrange nine Home widgets, search files with Quick Open and run commands from the command palette.
- Edit code and text, read PDFs and EPUBs, preview Office documents and spreadsheets, and play local media offline.
- Restore tabs without duplicates and keep drafts, sessions and EPUB reading positions separate for each account and folder.
- Fixed automatic titles for notes with long Unicode names or incomplete Markdown, inconsistent file sorting, and subtitle lookup in folders with dots in their names.
- Improved handling of damaged folder metadata, incomplete Parquet reads and deeply nested ODT documents.

**Before updating**, save any open drafts. Older drafts and sessions without account information remain on disk and are not imported automatically. Accounts that open the same folder still share its files, saved version history and library.

### v0.2.0 — 2026-12-20 UTC

**Dot & Dash brings local Markdown notes to Focus Desktop.**

- Open a folder, search by text or tag, follow backlinks and switch between source, live preview and reading views. Preview equations and local images, then export a PDF.
- Pair a folder with a study account to save passages from Odd Subject Reader with a link to the source. Revisit notes from Focus session details and Daily Notes.
- Open Quick Capture from the tray even when desktop shortcuts are unavailable. Keep a draft if the destination folder is missing.
- Local notes and Settings work while PostgreSQL is offline. Focus and Odd Subject still require the local database.
- Fixed Appearance and Themes across all 71 theme packs: readable light-mode sidebar/chrome, accent, raised surface, danger, and Ruang control-border contrast; Settings `.button-light:hover` override; stretched color/search/icon button heights; `themeId` reset preserving custom themes; `customCss` inline precedence; `separateModeThemes` hiding global hex overrides; Odd Subject light/dark preview switching; live contrast warning banner; Theme Studio validation and 24-theme limit handling; live picker/hex sync and error clearing; `reduceMotion: "off"`, `contentFont`/`contentFontScale`, ring `timerFontScale`, and Settings `glassOpacity`; plus `theme-boot.js` on Odd Subject.

Existing web notes stay where they are. Back up your files before using the optional offline migration tool.

### v0.1.9 — 2026-12-20 UTC

**Unified Settings overhaul across Focus, Odd Subject, and Focus Desktop with human-usable controls, full 6-language copy, end-to-end logic fixes, and complete dead-code removal.**

#### Upgrade notes
- Upgrading from v0.1.8 automatically creates a validated `pg_dump` backup before applying migration `20261230_settings_overhaul.sql` (relaxes `user_client_state.timer_preset` to accept custom preset IDs, honors `streakRestDays` in SQL streak calculation, and loads the full 7-day calendar week in `workspace_base`).
- Existing accounts, study sessions, subjects, tasks, and active preferences are preserved; retired v0.1.8 keys in imported settings bundles are cleanly skipped with a notice.

#### New
- Unified `settings-controller.mjs`, `settings-controls.mjs`, `settings-modal.mjs`, and `settings-modal.css` shared identically across Focus, Odd Subject, and Focus Desktop with draft state, live preview, exact dirty tracking, inline validation, step-by-step undo, inline discard/reset-all confirmations, live category reset counts, and responsive desktop sidebar + mobile horizontal pill navigation using Lucide icons (`src/public/icons.svg`).
- Dedicated human-usable controls for every complex setting (visual theme gallery and Theme Studio color editor, per-mode 4-color overrides, rest-day toggle chips, interactive shortcut key recorder with live conflict detection, native quiet-hours time pickers, 7-day weekday goal grid, searchable time zone picker, custom timer preset builder, subject color/icon editor, metric card & navigation tab visibility/reorder managers, reader surface swatches, and 4-grade spaced repetition multiplier grid).
- Complete 6-language localization (`en-GB`, `en-US`, `id-ID`, `es-ES`, `fr-FR`, `ru-RU`) with zero abbreviations across all 12 Settings categories, Desktop update/autostart/shortcut controls, and default notification messages.
- Recorded all 40 retired unimplemented settings and 3 unexposed reader fields in `docs/settings-backlog.md` before removing dead settings and 17 dead modules/tests.

#### Fixed
- End-to-end wiring for custom `timerPresets` selection and persistence, live active session note input and `sessionDetailMarkup` display, `autoStartNextFocus`, `overtimeMode = "notify"`, Web & Desktop quiet hours (honoring Focus time zone and overnight windows), Desktop `trayMode`, `navOrder` DOM reordering, Day/Week Calendar switching and `calendarStartHour` scroll anchoring, `defaultTaskEstimateMinutes`, `dayStartHour` preservation in `goalForm`, `arcLabel`, `durationFormat`/`timeFormat`, `streakRestDays` in both JS and SQL, Odd Subject default classic palette preservation + separate `oddThemeMode`/`oddThemeId`, `defaultProduct` cold-boot routing, and `client-state.mjs` `safePart` TDZ hydration when loading saved `ui_preferences`.

### v0.1.8 — 2026-12-20 UTC

**Apply saved customization preferences across Focus and harden backup, DST, and sync integrity.**

#### Upgrade notes
- Upgrading from v0.1.7 automatically creates a validated `pg_dump` backup before applying migrations `20261225`–`20261229` in a single transaction.
- Existing accounts, study sessions, subjects, and tasks are preserved.

#### New
- Wired user customization across Timer (style, custom presets, warm-up length, strict mode, overtime, required notes, minimum duration, long breaks, count-up, favicon off), Stats (hidden cards, decimal durations, comparison windows, privacy masking, custom arc labels, focus locale), Calendar (week start, week view, weekday goals, 12-hour clock, subject visuals, recurring tasks), navigation (default tab, hidden tabs), custom shortcuts, and study day-start hour.
- Added safe-mode initialization flag (`--safe-mode`) and desktop tray/compact/shortcut validation helpers.

#### Fixed
- Defaulted `day_start_hour` for legacy writers and pre-column backup restores; aligned SQL `focus_split_at` fall-back DST resolution with JS; included `streak_freezes` in SQL streak calculation; enforced monthly freeze quotas and the 1,000-row `reading_highlights` cap.
- Protected manual backups from auto-backup pruning, enforced fail-closed export areas and RFC 4180 CRLF CSV output, prevented UTBK deterministic UUID collisions, aligned review Hard/Good multipliers with the registry, validated clock times and overnight profile schedules, and fixed heatmap preview cleanup and `.calendar-page` CSS overrides.
- Removed 8 unreferenced legacy files in `src/public/study/` (6,299 lines) and added focused client-state/duration/recurrence regression tests.

### v0.1.7 — 2026-12-20 UTC

**Follow updates from download through restart in Focus and Odd Subject.**

#### Upgrade notes
- Open **Settings → Desktop app & updates** and choose **Check for Updates**. The new indicators appear on subsequent updates once v0.1.7 is running.
- If an older window says to open your installed copy, save your work, choose **Quit Focus** from the tray and reopen Focus Desktop first.
- Upgrading from v0.1.6 keeps the existing database and requires no migration.

#### New
- A download bar shows the percentage and transferred size. If the server omits the file size, Focus shows the amount received and a moving indicator.
- A small ring accompanies the status while Focus checks, verifies, installs and restarts. The indicators respect the system's reduced motion setting.

#### Fixed
- **Restart now** appears when the latest signed release has already replaced the running executable at its original installation path. Focus verifies the file again before restarting and keeps the existing safeguards for active timers and pending saves.

### v0.1.6 — 2026-12-20 03:10:23 UTC

**Focus fits smaller windows and preserves recorded study intervals when you retry a save.**

#### Upgrade notes
- Finish any active timer or break and let pending saves complete before restarting.
- This update keeps your existing local PostgreSQL database and account settings. Upgrading from v0.1.5 requires no database migration.

#### Fixed
- **Timer** keeps fullscreen controls visible in short windows. Shortcut hints no longer repeat visible navigation keys, cover the pause status or linger after scrolling.
- **Calendar** keeps task actions together, gives short sessions readable labels and shows time zone changes in session details.
- **Stats** keeps chart labels clear of the bottom navigation and combines intervals from the same session across study days within the selected period.
- **Progress and Settings** use available space more efficiently for filters, result dates, scores and appearance controls.
- **Session editing** preserves pauses and exact timestamps when only the subject changes, including when retrying a pending save.

### v0.1.5 — 2026-12-19 17:06:58 UTC

**Categorized Settings in Focus and Odd Subject, plus preference sync fixes.**

#### Upgrade notes
- After installing, choose **Restart now** in Settings (or **Quit Focus** from the tray and reopen if updating from a version older than `v0.1.3`).
- Existing `v0.1.4` desktop sessions stay signed in across the restart.

#### New
- **App language in Focus Settings** (applies to Odd Subject, sign-in, notifications, and desktop settings; Focus views stay in English).
- **Focus accent color in Odd Subject Settings** (applies to Focus and primary desktop buttons; Odd Subject keeps its own palette).
- **Auto-start suggested break** and **Single-key shortcuts** toggles in Focus Settings.
- Dedicated **Data & backup** and **Account** sections in both Focus and Odd Subject Settings (including signed-in email and **Sign out** inside Focus Settings).

#### Improved
- Reorganized Settings in both apps into clear categories: **Appearance & language**, **Study goals & timer**, **Stats & display**, **Controls & safeguards**, **Notifications**, **Desktop app & updates**, **Data & backup**, and **Account**.
- Separated **Launch at login** from **Notifications** and added **Version & updates** and **Global shortcuts** sub-headings.
- Clarified the leave-page safeguard label on Desktop (closing hides to the tray; quitting waits for pending saves).
- Renamed Focus's reset action to **Reset display defaults** so it only resets appearance, accent, metric order, Pace echo, and the leave warning.
- Styled checkboxes in **Session setup** with switches.

#### Fixed
- Partial preference saves in account mode so updating one setting no longer overwrites concurrent changes to others.
- Cross-window sync for `pace_echo`, `custom_work`, `custom_rest`, `card_order`, `warn_on_close`, `locale`, and `shortcuts_enabled`, plus mirroring the two shortcuts toggles.
- Updating drafted controls in place on card reorder or reset so live desktop controls and update prompts stay mounted.
- Blocking `Enter` inside notification text inputs from submitting Focus's outer Settings form, removing DOM/retry-queue mismatch on failed notification saves, reverting `launch_at_login` on error, and syncing Focus's timer immediately after notification changes.
- Keeping specific update installation failure messages visible instead of masking them with `Action failed.`, and saving language changes immediately with live label refresh.

Links: [Release](https://github.com/solk3lly/focus/releases/tag/v0.1.5) · [Commit `a950b7e`](https://github.com/solk3lly/focus/commit/a950b7e8049a3dcd24dabc98d6bcba167a1f2f7a) · [Diff `v0.1.4..v0.1.5`](https://github.com/solk3lly/focus/compare/v0.1.4...v0.1.5) · [In-app notes](https://github.com/solk3lly/focus/blob/v0.1.5/src-tauri/ui/settings.mjs)

### v0.1.4 — 2026-12-19 16:48:00 UTC

**Persistent desktop sign-in, cross-workspace timer controls, and connected Focus/Odd Subject study workflows.**

#### Upgrade notes
- **Sign in once after updating from `v0.1.3`:** earlier versions did not store a session token in the OS keyring. After signing in once on `v0.1.4`, Desktop remembers your session across restarts, quits, and future updates until you choose **Sign out**.
- **PostgreSQL schema update (`20261224_study_workflows.sql`):** Desktop embeds the migrations and applies them automatically on startup (after a validated `pg_dump` backup). **Do not run SQL manually for Desktop.** Separately managed server/database deployments must keep server, desktop, and database versions aligned.
- After installing, choose **Restart now** in Settings (or **Quit Focus** from the tray and reopen if updating from a version older than `v0.1.3`).

#### New
- Persistent desktop sessions stored in the OS login keyring via Secret Service, with explicit messaging when the keyring is locked or Secret Service is unavailable.
- Pause and resume timers from either Focus or Odd Subject, plus **Compact** and **Fullscreen** timer views in Focus.
- Tray clock readout and guarded quit that waits for pending saves.
- Topic discovery, spaced review scheduling in Mastery, and study history on topic pages in Odd Subject.
- Custom completion notification messages and **Launch at login** preference in Settings.

#### Improved
- Single mastery record owned by Odd Subject for linked topics (unlinking restores the prior Focus stage) and linked study context across Today, Stats, and history.
- Preserved active timers and pending writes across retries, plus safe study-data backup restoration.

Links: [Release](https://github.com/solk3lly/focus/releases/tag/v0.1.4) · [Commit `88921a2`](https://github.com/solk3lly/focus/commit/88921a238876b947c2597ca62d66a1f9cbe4af5c) · [Diff `v0.1.3..v0.1.4`](https://github.com/solk3lly/focus/compare/v0.1.3...v0.1.4) · [Workflow & migration notes](https://github.com/solk3lly/focus/blob/v0.1.4/docs/study-workflows.md) · [In-app notes](https://github.com/solk3lly/focus/blob/v0.1.4/src-tauri/ui/settings.mjs)

### v0.1.3 — 2026-12-19 03:43:58 UTC

**Guarded in-app restart from Settings in both Focus and Odd Subject.**

#### Upgrade notes
- When updating **to** `v0.1.3` from an older version, choose **Quit Focus** from the tray and reopen Focus Desktop. Starting with `v0.1.3`, future updates can use **Restart now** in Settings.
- Finish your study session before restarting. On `v0.1.3`, you need to sign in again after restarting.

#### New
- **Restart app** and post-install **Restart now** controls with confirmation in Settings in both Focus and Odd Subject.

#### Improved
- Restart is guarded while a timer is active, an update is busy, or saves are pending, and re-verifies the replaced executable before restarting.

Links: [Release](https://github.com/solk3lly/focus/releases/tag/v0.1.3) · [Commit `2a059ae`](https://github.com/solk3lly/focus/commit/2a059ae5267c523c1b9c7e57fe9719f682f29a0b) · [Diff `v0.1.2..v0.1.3`](https://github.com/solk3lly/focus/compare/v0.1.2...v0.1.3) · [In-app notes](https://github.com/solk3lly/focus/blob/v0.1.3/src-tauri/ui/settings.mjs)

### v0.1.2 — 2026-12-19 03:26:01 UTC

**Automated GitHub Actions builds, signing, verification, and publishing for Focus Desktop.**

#### Upgrade notes
- After installing, choose **Quit Focus** from the tray and reopen Focus Desktop. Closing the window keeps the previous process running.
- You need to sign in again after restarting (persistent keyring sessions arrived in `v0.1.4`).
- `v0.1.2` (`22f8468`) is a root commit starting the public `desktop` branch separately from `main` and `v0.1.1`; there is no valid Desktop source diff to `v0.1.1`.

#### Improved
- GitHub Actions now builds, signs, verifies, and publishes Desktop updates for Linux x86-64 on `desktop` version bumps.
- Update checks at startup and in Settings were already documented in `v0.1.1`.

Links: [Release](https://github.com/solk3lly/focus/releases/tag/v0.1.2) · [Commit `22f8468`](https://github.com/solk3lly/focus/commit/22f84681f95a4878225c3a75917c4ad34e3ec71e) · [In-app notes](https://github.com/solk3lly/focus/blob/v0.1.2/src-tauri/ui/settings.mjs)

### v0.1.1 — 2026-12-19 03:14:57 UTC

**In-app updater checks, background downloads, and verified update review for Focus Desktop.**

#### Upgrade notes
- After installing, choose **Quit Focus** from the tray and reopen Focus Desktop. Closing the window keeps the existing process running.
- GitHub tag `v0.1.1` points to Web commit `1381647` (created `2026-12-12T04:53:00Z`), so the release body and in-app notes are the primary record and the tag source archives contain Web source.

#### New
- Check for updates on startup or from Settings, and download updates in the background.
- Review the verified version before installing.
- Separate messages for an unavailable release, an incompatible platform, or an installation failure.

Links: [Release](https://github.com/solk3lly/focus/releases/tag/v0.1.1)

### v0.1.0 — in-app history only (no public tag or GitHub Release)

The in-app release notes archived at `v0.1.2` describe Focus and Odd Subject sharing one Desktop app, closing the window to run in the background with tray access, and managing global shortcuts and update checks in Settings. No public tag, release record, or publication date is verified.

Links: [Archived in-app notes](https://github.com/solk3lly/focus/blob/v0.1.2/src-tauri/ui/settings.mjs)

## Focus Web

Deployment dates for the hosted Web app are not verified in this repository. The current `main` baseline is `1381647` (`Optimize Focus-Web for ten years of study history`, committed `2026-12-12`).
