# Focus Feature Guide

A complete reference to every feature in **Focus**—how it works under the hood and how to use it day to day.

---

## 1. Today & Focus Timer

The **Today** view is split by a `1px` hairline into an unboxed **Focus Timer** on the left and a scrollable **Today's plan** rail on the right.

### Timer Modes & Safeguards
- **Focus:** Countdown timer (default 25 min, configurable in **Settings → Focus**, or click the idle timer clock on **Today** to adjust Focus/Break presets live). When a block completes while minimized or unfocused, Focus fires a native OS notification and slim in-app toast (bottom left) plus an optional WebAudio completion chime.
- **Pomodoro:** Alternates between Focus work blocks and Break intervals (Focus → Break starts automatically; Break → next Focus is controlled by **Start the next focus round when a break ends**). Includes a **Skip break** button directly in the main timer control row.
- **Continuous:** Open-ended count-up stopwatch for deep work without a fixed cutoff (`MM:SS`, switching to `HH:MM:SS` at `1h+`).
- **Reset Safeguard (`Discard` vs `Stop & Log`):** **Reset** needs two separate clicks. The first turns the button red and says what the second will do (`Discard Xm?` after `60s+` of focus). It goes back to **Reset** after 4 seconds, and a double-click never confirms. **Stop & Log** saves the session instead.
- **Streak Progress Indicator:** When titlebar streak visibility is enabled, **Today** shows `Xm left for streak` (or `Streak safe`) beside the date based on your active daily minimum.
- **Studying line:** The line above the timer says what the session is about. Click it to search every unchecked topic of your active roadmaps, by topic, milestone or roadmap name (`↑`/`↓`, `Enter`, `Esc`). To study something that is not in a roadmap, type its name and choose **Study “…” without a roadmap**.
- **Fixed timer buttons:** Every timer button keeps its place, and the ones that do not apply are greyed out.
- **Quick length changes:** Before a session starts, scroll over the clock or press `↑`/`↓` on **Today** to change the length by your timer increment (`Shift` + `↑`/`↓` for 1 minute), or click the clock to type it. Changes on **Today** last for one session; your usual length is in **Settings**.

### Strict Focus (Fullscreen Sanctuary)
- **Fullscreen:** Opens the timer across the entire screen, before or during a session, from **Today** or the widget. Press `Esc` to leave without stopping the timer. Includes a quick **Light / Dark theme switcher** in the top-right bar.
- **Strict focus (Settings → Focus):** Starting a Focus or Pomodoro session on **Today** opens fullscreen by itself, and leaving or stopping early asks you to confirm. Switching to another window is counted as an interruption in your log. It does not block other apps, and using the widget does not count.

### Monotonic Crash-Recovery Checkpoints
- **How it works:** Active timer state is persisted to SQLite (`timer_checkpoint`) using monotonic timestamps. If the app closes unexpectedly or your computer restarts mid-session, Focus recovers your elapsed time on next launch and lets you resume or log the session without losing study minutes.
- **Adjusting time before start:** Clicking `+5 min` / `+10 min` (configurable quick increment) before starting adjusts the session duration immediately and preserves that duration when you click **Start session**.

### One-Off Tasks, `.ics` Classes & Auto-Cleanup
- **Always the same three sections:** Today's plan shows **Schedule**, **Tasks** and **Roadmap goals**, with a short line when one is empty. **+ Add a task** is always in its header.
- **Schedule:** Displays manual `Class` / `Event` routines and today's expanded `.ics` calendar classes chronologically in a bounded scroll container (all-day events first, `.ics` items shown read-only, finished items subtly struck through).
- **Tasks:** Combines dated one-off tasks with `Task`, `Study`, and `Work` timetable routines in one place. Add quick daily tasks with **Smart Time Input** (`9`, `930`, `1430`, `230p`) directly inside **Today's plan** or from **Timetable → Add → One-off task**, edit them inline, see `Overdue` on late one-off tasks and tasks added by date, and `Missed` on other routines that ended unchecked, move individual tasks or **Move unfinished to tomorrow**, and undo accidental single deletes within 8 seconds.
- **Adding several tasks:** The add form stays open after each task. Click elsewhere to close it while it is empty, or press `Esc` to discard what you typed.
- **Completed:** Finished tasks of both kinds collapse into **Completed (N)** at the bottom of the Tasks list. Untick one to move it back.
- **Manual cleanup:** Click `×` on a finished task, or **Clear** to do it for all of them. One-off tasks are deleted. Repeating tasks are only hidden for today: they stay ticked in the Timetable and return on their next day. Both offer an 8-second **Undo**.
- **Automatic cleanup:** In **Settings → General**, set **Auto-clear completed tasks** to `Next day` (default), `After 7 days`, or `Never`. Cleanup runs automatically on startup and day rollover in your configured timezone, strictly scoped to completed one-off tasks (never touching Roadmap topics or Timetable classes).

### Keyboard & Mouse Shortcuts
- `Ctrl+K` — Open **Search** for instant navigation (`Today`, `Roadmaps`, `Timetable`, `Analytics`, `Logs`, `Settings`) and quick timer actions.
- `Ctrl+Shift+Space` — Toggle between **Main Window** and **Floating Companion Widget** (customizable via Click-to-Record in **Settings → System → Widget**).
- `Ctrl/Cmd + =` or `Ctrl/Cmd + Scroll Up` — Zoom in (up to `150%`).
- `Ctrl/Cmd + -` or `Ctrl/Cmd + Scroll Down` — Zoom out (down to `80%`).
- `Ctrl/Cmd + 0` — Reset native WebView zoom to `100%`.

---

## 2. Floating Companion Widget

Focus uses a **mutually exclusive `Main <-> Widget` mode** so the full workspace and compact widget never clutter your screen at the same time.

- **Switching modes:** Click the **Widget** icon in the top-right titlebar tab, use the System Tray menu, or press `Ctrl+Shift+Space`. The main window hides (preserving its exact state and scroll position) and the always-on-top **Companion Widget** appears.
- **Returning to Main:** Click `×` on the widget header or press `Ctrl+Shift+Space` again to dock back into the main window.
- **Compact state:** Opens top-right on your active monitor (DPI-aware) and remembers its dragged position during the session. Shows the live monospace timer, a `2px` elapsed progress bar, what you are **Studying** with its roadmap color, **Play / Pause**, and **Stop & Log**.
- **Checklist:** Click the chevron to open today's **Tasks** and **Roadmap goals**. Ticking one off also updates the main window. Near the bottom of the screen, the widget moves up to make room.
- **Choosing what to study:** Before a session starts, point at a goal and click **Focus** to start the timer on it, as on Home. Click **Studying** or use the search beside **Roadmap goals** to find any unfinished topic of your active roadmaps (`Enter` starts the first result), or type a name and choose **Study “…” without a roadmap**. The `×` goes back to personal study.
- **Fullscreen:** The fullscreen icon opens the fullscreen timer straight from the widget, and leaving it brings you back to the widget.
- **Theme switcher & Tray:** Use the contrast icon in the widget header to flip themes on the fly. Closing or minimizing to the tray keeps Focus running quietly in the background (**Start hidden in the tray** and **Open Focus when the computer starts** are in **Settings → System**).

---

## 3. Roadmaps, Per-Topic Notes & Study Sheet

### Creating & Organizing Roadmaps
- Switch between **Active**, **Archived**, and **Create** sub-tabs on the **Roadmaps** screen.
- **Create → Manual:** Set roadmap name, target days, description, first milestone topics, color, and sidebar pinning in a 2-column layout.
- **Create → From a table:** Copy the built-in 5-column prompt (`Start Day | Milestone | Objective | Topics | Duration`), paste a Markdown table on the left, and inspect the live **Parsed Milestones Preview** on the right before creating (`Target days` auto-calculates from the milestone `Duration` column).
- Pin key roadmaps to the sidebar for 1-click access and live progress tracking.
- **Row icons:** Click a roadmap to open it. The icons beside it, the same on the roadmap page, are **Pin**, **Export** and **Archive**, or **Restore**, **Export** and **Delete permanently** for archived roadmaps. **Export** saves a Markdown file as a **Fresh copy** (nothing ticked) or **With my progress**.
- **Icon labels:** Every icon says what it does on hover and on keyboard focus.
- **Select:** On Roadmaps, Logs and Timetable, the count and the actions open beside the **Select** button, and nothing below moves.
- **Archive first, delete later:** Archiving takes a roadmap off the active list and the sidebar, with **Undo** (which also restores the pin). Permanent delete is only offered in **Archived**: the first click shows what will be lost, the second deletes. Logged sessions stay.
- **Select** several roadmaps to archive, restore, or delete them together.
- **Add time:** Tick a topic without the timer and its row offers **Add time** for a few seconds (`15m`, `30m`, `1h` or `Custom`), so offline study still counts toward Analytics and streaks. **Undo time** removes only the time, and unticking the box undoes the topic. Topics ticked together on a roadmap page share one total, saved to the roadmap. It is not offered during a session or right after one was logged for that topic. For other days, use **Log a past session** in **Logs**.
- **Messages:** One at a time, at the bottom left. The same action done several times shares one message and one **Undo**.

### Per-Topic Notes & Resources Drawer
- Inside any opened Roadmap, each topic row includes a thin right-edge action tray with monochrome **Note** and **Resource** icons (accented when populated, muted when empty).
- Clicking either icon slides open the right-side **Topic Drawer**:
  - **Write / Preview Markdown Editor:** Supports headings, lists, theme-aware syntax-highlighted fenced code blocks (`python`, `rust`, `js`/`ts`, `c`/`cpp`, `java`, `go`, `sql`, `bash`, `json`, `html`/`css`), clickable `http://` / `https://` links (opening in your default OS browser), and **offline KaTeX math** (`$inline$` and `$$block$$` equations rendered locally with bundled `.woff2` fonts).
  - **Resources Manager:** Attach and remove titled external links (docs, papers, videos, repos) per topic.

### Roadmap `Notes & Resources` & `Study Sheet`
- Toggle between **List**, **Notes & Resources**, and **Study Sheet** at the top of any Roadmap detail view.
- **List:** Edit a milestone's title, objective and duration, or reorder and delete milestones, with the icons beside the title. Every topic action is in its **…** menu (**Rename**, **Move up**, **Move down**, **Move to milestone…**, **Remove**). Point at a topic to get icons for the common ones; small windows and touchscreens only show the menu. Topics and milestones show their logged time.
- **Notes & Resources:** Edit the **Roadmap Scratchpad** (`Write | Preview` with Markdown & KaTeX) and manage **Roadmap Resources** (icons for `Link`, `Video`, `YouTube`, `Book`, `Doc`, or inline `Custom…` labels, inline **Edit**, external browser open, and 8-second **Undo** delete).
- **Study Sheet:** Automatically compiles the roadmap scratchpad, roadmap resources, every topic's Markdown/KaTeX notes, and all attached resource links in milestone order into one clean, readable document.
- Click **Export study sheet** to open the native **Save As** dialog and write the `.md` file to your chosen folder (the saved path is shown in the confirmation toast).

---

## 4. Timetable, Analytics & Logs

### Timetable (`Schedule` · `Add` · `Calendars`)
- **Schedule:** Full-width weekly grid with a `7 days / 5 days` toggle, `← Prev | Today | Next →` navigation, **Select** multi-select bulk delete, and narrower tracks for open days. Clicking any manual block opens the bottom inspector with **Mark complete**, inline **Edit** (including weekday/date switching), **Move to tomorrow** (for one-off tasks), and 8-second **Undo** delete.
- **Add:** Create routines (`Class`, `Study`, `Task`, `Event`, `Work`) or dated one-off tasks with live helper descriptions.
  - **Every week:** the same weekdays every week.
  - **By date:** a single date, or one that repeats every 2 weeks, every month, every 2 months, or a custom number of days, weeks, or months, with an optional end date. The form previews the next dates. A monthly routine on the 29th–31st uses the last day of shorter months.
  - **Skip this date:** Select a repeating block to skip only that date, for a holiday or a cancelled class. It leaves Today and sends no reminder. The timetable keeps it, crossed out and marked `Skipped`, so you can restore it.
  - A `Task` added by date stays on **Today** as `Overdue` until you tick it or its next date arrives. Other routines are only shown on their day.
- **Calendars:** Subscribe to remote `.ics` calendar URLs or import local `.ics` files. Focus expands `RRULE` recurrences locally in Rust (`focus-core`), shows moved or cancelled dates and multi-day events on the right days, understands Outlook time zone names, skips events it cannot read (and says how many), lets you edit feed names/colors/URLs or toggle visibility anytime, and automatically refreshes active URL feeds ~15s after startup and every **60 minutes** (keeping cached events untouched offline).

### Notifications & Reminders (**Settings → Focus**, **Streaks**, & **System**)
- **Class & `.ics` event pre-reminders:** `Off | 5 min | 10 min | 15 min` (default `10 min` before start).
- **Task and study block reminders:** Optional native notification at the scheduled time of one-off tasks and of repeating tasks and study blocks.
- **Daily streak reminder:** Optional native notification at a chosen time (default `20:00`, off by default) if you haven't met your daily streak minimum yet.
- Built-in 30-second ticker with `(local_date, item_id, kind, trigger_time)` deduplication and a `[0..=2 min]` wake-from-sleep guard so waking a device never blasts stale reminders.

### Streaks, Earned Freezes & Consistency
- Your active study streak and earned freeze bank appear in the top-right titlebar pill (with monochrome flame/snowflake icons).
- **Modes & Anti-Gaming Policy (`Settings → Streaks`):**
  - **Standard:** Earn `1` freeze per `7` consecutive qualified days (max `3` banked), bridging up to `2` missed non-rest days; supports `0–1` scheduled rest day/week.
  - **Strict:** `0` freezes and `0` rest days.
  - **Flexible:** Up to `2` scheduled rest days/week and `1` max banked freeze.
  - **Daily Qualifying Threshold:** Configurable `minDailyMinutes` (default `15m`, floor `10m`) prevents 1-minute streak farming while still recording short sessions in Logs & Analytics.
  - **Forward-Only History (`streak_policy_history`):** Loosening rules (lower threshold, looser mode, or adding rest days) takes effect **tomorrow**, and historical policy snapshots ensure past streaks never break retroactively when your schedule changes.
- Titlebar visibility toggles (**Streak** / **Freezes**) are UI-only and never alter backend streak math.

### Analytics (`Overview` · `Patterns` · `Roadmaps`)
- **Overview:** Focus Rhythm contribution heatmap (`3M | 6M | 1Y`, dynamically derived from your active theme accent), Active Days / Best Month strip, **30-day consistency %** across planned non-rest days, daily and yearly goal progress, this month vs. last month, and Completed (`Roadmaps | Milestones | Topics`).
- **Patterns:** Peak Hours vertical stem chart, Mon–Sun Weekly Pattern dot matrix, Session Quality duration distribution (`0-15m`, `15-30m`, `30-60m`, `60m+`), and **Planned and studied**.
- **Roadmaps:** Per-roadmap breakdown bars and **Pace** (estimated completion date and ahead/behind pace), with unlinked personal study time summarized cleanly below the table.

### Logs (`All` · `Personal` · `Roadmaps`)
- High-density hairline table with aligned dates and durations, inline `Today` and `Past 7 days` summary strip, category filtering, **`+ Log session`** manual backfill, inline **Edit** (recomputing local dates and streaks), **Select** bulk delete, **Export** (spreadsheet or document) via native Save As, and 8-second **Undo** on single-session deletes.

---

## 5. Themes & Appearance Studio

Customize Focus directly inside **Settings → Appearance** across three focused sub-views—**Themes**, **Theme Studio**, and **Display**—without allowing raw CSS injection, so layouts and the titlebar always remain crisp.

### Themes (12 Built-In Themes & Quick Accent Override)
- **Built-in library:** Keep the classic defaults—**Warm Carbon** (Dark) and **Warm Alabaster** (Light)—or pick from 5 soft Light/Dark pastel pairs: **Matcha Cream / Matcha Slate**, **Lavender Mist / Lavender Dusk**, **Peach Milk / Rose Cocoa**, **Sky Paper / Starlight Blue**, and **Butter Linen / Honey Espresso**.
- **CSS mini-cards & filters:** Filter the gallery by **All**, **Light**, **Dark**, or **Custom**. Each live CSS-rendered mini-card previews the theme's sidebar, timer clock, accent pill, Light/Dark tag, active badge, and 8-color swatch palette. Custom theme cards also offer quick **Edit** and **Duplicate** actions.
- **Instant apply + optional live preview:** Clicking a theme card applies and saves immediately (clearing any accent override so the app matches the card). Turning on **Preview before applying** lets you test themes across the running app with an **Apply theme** / **Cancel** bar; pressing `Esc`, toggling preview off, or leaving Appearance reverts cleanly to the saved state.
- **Independent accent color override:** Pick **Theme default**, one of 8 curated pastel accent presets (**Matcha**, **Lavender**, **Peach**, **Sky**, **Honey**, **Rose**, **Mint**, **Periwinkle**—automatically calibrated for Light and Dark bases), or a custom color picker / `#RRGGBB` hex value. Clicking a different theme card clears the override, while flipping Light ↔ Dark preserves it.
- **Dark and light toggle pair:** Choose your preferred **Dark mode theme** and **Light mode theme** (updated automatically when you select a theme). The titlebar contrast toggle, Floating Companion Widget, Fullscreen Sanctuary, and `Ctrl+K` switch directly between them, with `Ctrl+K` displaying the target theme's actual name.

### Theme Studio (In-App Custom Theme Editor)
- **Create & manage inside Focus:** Create, edit, rename, duplicate, and delete named custom themes without editing external JSON files—starting from any of the 12 built-in themes, **Blank Dark** / **Blank Light**, or a saved custom theme.
- **Identity, Core colors & 8 swatches:** Set the theme **Name**, optional **Author**, and Dark/Light **Base polarity**; edit all 11 grouped core color tokens (surfaces, borders, text, and accent) with a color picker, hex field, and per-token reset; and customize the 8-color palette with a **Generate matching pastels** helper.
- **Live color preview & contrast checks:** A pinned preview panel renders a miniature workspace (sidebar, timer clock, primary/secondary buttons, checkbox, 5-step Focus rhythm ramp, all 8 swatches, and syntax-highlighted code) alongside live WCAG 2.1 contrast readouts (`AAA` / `AA` / `Low`) for Primary Text, Muted Text, Accent Button Ink, and Accent on Canvas. Toggle **Preview across whole app** to test unsaved edits full-window; cancelling or leaving Theme Studio reverts cleanly.
- **Optional `.focustheme` import/export:** Quiet **Import** and **Export** buttons load or share portable `.focustheme` JSON files (`<= 100 KB`).

### Display (Offline Typography & Surfaces)
- **100% offline typography:** Choose a **UI font** (`Inter`, `Plus Jakarta Sans`, `Nunito`, `Lora`, or `System`) and a **Timer clock font** (`JetBrains Mono`, `IBM Plex Mono`, or `Match UI font`, always rendered with `tabular-nums`). All font assets are bundled locally via `@fontsource` with zero remote network requests.
- **Layout & surfaces:** Adjust **Interface density** (`Compact`, `Comfortable`, `Spacious`), **Surface contrast** (`Soft`, `Default`, `Crisp`), and **Sidebar style** (`Tinted`, `Flat`).
- **Interface zoom:** Existing native WebView zoom controls (`80%`–`150%`, `Ctrl` and `+` / `−`, **Reset**).

### Contrast, Swatches, Storage & Sync
- **Automatic contrast:** Primary button text (`--btn-primary-ink` / `--accent-text`), checkbox ticks, and selected text (`::selection`) automatically pick dark (`#161615`) or light (`#FFFFFF`) ink for maximum readability against any accent. Accent-colored text, links, and timer digits (`--accent-fg`) adjust automatically toward primary text when needed to stay readable on the canvas.
- **Theme-reactive swatches:** Roadmaps, timetable routines, and calendar sources keep their 8 canonical color hexes in SQLite while mapping dynamically in the UI to the active theme's 8 swatches.
- **Dedicated SQLite storage & migration:** Appearance preferences (`appearance_settings`) and custom themes (`custom_theme`) live in isolated SQLite tables separate from study data and user files. Existing legacy `.focustheme` files and prior theme selections migrate into SQLite once on startup.
- **First launch & multi-window sync:** A new installation starts light or dark to match your computer; thereafter Focus keeps your saved appearance. Pre-paint initialization (`theme-init.js`) restores cached appearance tokens synchronously before React mounts to prevent startup flashes. Changes stay synchronized across the main window, Fullscreen Sanctuary, and Floating Companion Widget (the widget can read appearance settings and toggle Dark/Light, while creating, editing, deleting, and importing custom themes remain restricted to the main window).

---

## 6. Data, Diagnostics & Dual Automatic Backup

### Manual Backup (**Settings → Data & Backup**) & Diagnostics (**Settings → System → If something goes wrong**)
- **Export a backup / Import a backup:** Export your entire SQLite database (including roadmaps, topic notes, resources, sessions, routines, streak policy history, and settings) to JSON via the native **Save As** dialog, or restore a Focus JSON backup (`focus-1.0`) with a pre-restore diff preview to merge with or replace local data (see [docs/SYNC_AND_PRIVACY.md](docs/SYNC_AND_PRIVACY.md)).
- **Clear all data:** Saves a safety copy (bring it back with **Undo last replace**), then deletes your study data and disconnects Google Drive. Custom themes and appearance settings stay unless you tick **Also delete custom themes**. Automatic folder backup is paused so new backups do not replace older ones; click **Turn back on** when you are ready. Until then, **Sync now** asks first if it would replace your oldest backup.
- **Optional Theme Sync:** Toggle **Include my themes** (enabled by default). When on, your custom themes (stored in SQLite), active theme, and appearance preferences are bundled into manual backups (`focus-1.0`) and Local/Google Drive snapshots—merging custom themes non-destructively on restore while staying compatible with older backups; device-specific settings like local sync paths and window positions always stay local.
- **Local Logging & Crash Reporting:** Runtime startup, sync, timer, and notification events are written to `logs/focus.log`, and sanitized panic logs (OS, app version, panic backtrace—zero personal study data) are saved alongside them. Use **Open logs folder** or **Export logs** if troubleshooting an issue.
- **Signed In-App Updates:** When an updater endpoint and signing key are configured, Focus checks for a new version after startup and about once a day, and tells you once about each one. Turn that off with **Tell me about new versions** in **Settings → General → About**, or check there yourself, with download progress and a **Restart to install** action for signed desktop builds. *(On Linux, in-app self-updates apply to `.AppImage`; `.deb` and `.rpm` installs update via package download. On macOS, unsigned/un-notarized builds must be placed in `/Applications` and may require a manual `.dmg` fallback if Gatekeeper blocks in-place replacement.)*

### Automatic Snapshot Backup (Local Sync + Google Drive)
Automatic backups are strictly **Snapshot Backups**—Focus never silently overwrites your local SQLite database on startup; restoring always requires an explicit **Restore latest** (folder) or **Preview latest** (Google Drive) action.

- **Local Sync Folder:** Pick any local directory (auto-suggesting detected OneDrive, iCloud Drive, Google Drive Desktop, or Dropbox folders). Focus writes compressed snapshots on app exit and/or daily after completed sessions, automatically rotating to keep the latest 7 files.
- **Google Drive (`drive.appdata`):** Uses desktop OAuth 2.0 PKCE with a temporary `127.0.0.1` loopback listener, scoped strictly to Google Drive's hidden `drive.appdata` folder. Refresh tokens are stored in your OS keychain (`keyring`). Supports **Connect Google Drive**, **Sync now**, **Preview latest**, **History**, and **Disconnect**.
