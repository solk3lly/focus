# Settings & Customization Backlog (Unimplemented Features)

**Recorded:** 2026-12-20 (prior to the v0.1.9 Unified Settings Overhaul)<br>
**Policy:** *No Fake Settings.* Every setting whose runtime engine or user interface does not yet exist end-to-end is recorded here and cleanly removed from the active Settings registry and codebase—never hidden behind flags. When any feature below is implemented end-to-end, re-introduce its keys into `src/shared/settings-registry.mjs`, `src/shared/settings-locales.mjs` (all 6 languages, zero abbreviations), and `src/public/views/settings-modal.mjs` with proper human controls and automated tests.

> **Backward Compatibility Note:** Existing user rows in `public.user_client_state.ui_preferences` or `reading_preferences` that contain any retired key below remain valid in PostgreSQL and are safely ignored on read; importing pre-v0.1.9 preferences JSON files skips retired keys with a summary notice. Already-applied SQL migrations (`20261227_day_start_hour.sql`, `20261228_reading_highlights.sql`, `20261229_customization_audit_fixes.sql`) remain untouched to preserve migration checksums.

---

## 1. Full Focus Workspace Localization (1 setting)

| Key | Storage | Default | Validation |
|---|---|---|---|
| `focusLocale` | `uiPreferences: focusLocale` | `"follow"` | `"follow" \| "en-GB" \| "en-US" \| "id-ID" \| "es-ES" \| "fr-FR" \| "ru-RU"` |

- **Why removed:** Previously only translated a single heading (`Stats`) in `src/public/views/planner-views.mjs`; ~200+ Focus workspace strings in `views.mjs`, `planner-views.mjs`, `insights-views.mjs`, `app.mjs`, and `app-handlers.mjs` remained hardcoded English.
- **To implement later:** Build a complete Focus workspace string catalogue across all 6 languages, replace hardcoded English strings across Timer, Calendar, Statistics, Progress, and dialogs, then restore `focusLocale` (or let `locale` drive Focus directly).

---

## 2. Timer Audio Cues & Ambient Soundscape (6 settings)

| Key | Storage | Default | Validation |
|---|---|---|---|
| `soundCue` | `uiPreferences` | `"off"` | `"off" \| "soft-bell" \| "chime" \| "beep"` |
| `soundCueVolume` | `uiPreferences` | `40` | Integer `0..100` |
| `ambientSound` | `uiPreferences` | `"off"` | `"off" \| "white" \| "pink" \| "rain"` |
| `ambientVolume` | `uiPreferences` | `25` | Integer `0..100` |
| `soundTick` | `uiPreferences` | `false` | Boolean |
| `soundMuted` | `uiPreferences` | `false` | Boolean |

- **Why removed:** The standalone Web Audio helper (`src/public/core/audio-engine.mjs`) was never imported or wired into `app.mjs` timer transitions, tick loop, or mute controls.
- **To implement later:** Recreate/wire a Web Audio engine into `app.mjs` (start, pause, finish, break, optional tick, ambient noise loop while active), add a mute/volume toggle on the Timer console, respect browser autoplay unlocking on user gesture, and test across desktop WebKitGTK and browsers.

---

## 3. Proactive Notification Scheduler & Custom Templates (4 settings)

| Key | Storage | Default | Validation |
|---|---|---|---|
| `notifyGoalReached` | `uiPreferences` | `true` | Boolean |
| `notifyStreakAtRisk` | `uiPreferences` | `true` | Boolean |
| `dailyReminder` | `uiPreferences` | `{enabled: false, time: "19:00", minMinutes: 15}` | `{enabled: boolean, time: HH:MM, minMinutes: 0..1440}` |
| `notificationTemplates` | `uiPreferences` | `{}` | Record of strings (`<= 180` chars each) supporting `{duration}`, `{subject}`, `{goal}`, `{streak}` |

- **Why removed:** No background timer/scheduler checked daily study totals against reminder times, goal-reached transitions, or streak-at-risk windows, and no template interpolation ran on live notifications.
- **To implement later:** Implement per-day deduplicated event triggers in Focus & Desktop (`timer.rs`) respecting `quietHours` and `dayStartHour`, plus a visual template editor with variable chips and live preview.

---

## 4. Weekly / Subject Goals & Streak Freeze Action (3 settings)

| Key | Storage | Default | Validation |
|---|---|---|---|
| `weeklyGoalMinutes` | `uiPreferences` | `0` | Integer `0..10080` |
| `subjectGoals` | `uiPreferences` | `{}` | Map `subjectId -> {daily?: >=0, weekly?: >=0}` |
| `streakFreezePerMonth` | `uiPreferences` | `1` | Integer `0..4` |

- **Why removed:** `weeklyGoalMinutes` and `subjectGoals` had an unused helper (`subjectGoalProgress`) with no UI display on Statistics/Today/Subjects. `streakFreezePerMonth` has existing PostgreSQL table `public.streak_freezes` + quota trigger `enforce_streak_freeze_quota()` (`20261227` & `20261229`), but no frontend or RPC action exists to apply or revoke a streak freeze.
- **To implement later:** Add weekly & per-subject goal progress bars to Statistics and Subject rows, and add an explicit "Use Streak Freeze" action in Calendar/Today with quota counter before restoring these settings.

---

## 5. Recurring Tasks & Unfinished Task Rollover (2 settings)

| Key | Storage | Default | Validation |
|---|---|---|---|
| `recurringTasks` | `uiPreferences` | `[]` | Array (`<= 32`) of `{id, title, subjectId?, weekdays?, estimateMinutes?}` |
| `unfinishedTaskPolicy` | `uiPreferences` | `"keep"` | `"keep" \| "ask" \| "carry-tomorrow"` |

- **Why removed:** `materializeRecurringTasks()` injected synthetic `rec-<id>-<date>` tasks into DOM without persisting them in `public.tasks`, causing `404 Task not found` errors when toggling, editing, rescheduling, or deleting them. `applyUnfinishedTaskPolicy()` was never invoked anywhere.
- **To implement later:** Add a real database-backed recurring-task materializer (or dedicated table/RPC) so materialized instances are real `tasks` rows, and add a daily rollover prompt/handler on day boundary changes for `unfinishedTaskPolicy`.

---

## 6. Practice Result Templates & Custom Mastery Labels (4 settings)

| Key | Storage | Default | Validation |
|---|---|---|---|
| `resultTemplates` | `uiPreferences` | `[]` | Named list (`<= 16`) with `subtests: [{code, scoreMax > 0}]` (`<= 16`) |
| `practiceColumns` | `uiPreferences` | `["score","correct","wrong","blank","total"]` | Array length `1..8` |
| `subjectScoreTargets` | `uiPreferences` | `{}` | Map `subjectId -> {target >= 0, max > 0}` |
| `stageLabels` | `uiPreferences` | `{}` | Map `{untouched, learning, practiced, mastered} -> string (<=40)` |

- **Why removed:** None of `practiceResultForm()`, `attemptsTable()`, `attemptDetail()`, or `renderMasteryMapPanel()` read these keys.
- **To implement later:** Build a template picker inside `practiceResultForm()`, dynamic column rendering in `attemptsTable()`, target score progress indicators per subject, and localized/custom stage chip labels in Mastery Map.

---

## 7. Odd Subject Advanced Reader & Roadmap Graph (8 settings + 3 unexposed reader fields)

| Key | Storage | Default | Validation |
|---|---|---|---|
| `reading.highlightColor` | `readingPreferences: highlightColor` | `"#fde68a"` | `#rrggbb` |
| `reading.highlightStyle` | `readingPreferences: highlightStyle` | `"background"` | `"background" \| "underline" \| "border"` |
| `reading.readingRuler` | `readingPreferences: readingRuler` | `"off"` | `"off" \| "line" \| "band"` |
| `reading.autoScrollWpm` | `readingPreferences: autoScrollWpm` | `0` | Integer `0..600` |
| `reading.renderMath` | `readingPreferences: renderMath` | `true` | Boolean |
| `reading.ttsRate` | `readingPreferences: ttsRate` | `1` | Number `0.5..2.0` (step `0.1`) |
| `masteryLabels` | `uiPreferences` | `{}` | Map `{unlearned, learning, practicing, reviewing, mastered} -> string (<=40)` |
| `roadmapViewMode` | `uiPreferences` | `"outline"` | `"outline" \| "graph"` |
| *(unexposed)* `readingRulerOpacity` | `readingPreferences` | `0.25` | Number `0.05..1.0` |
| *(unexposed)* `ttsVoice` | `readingPreferences` | `""` | String (`<= 120`) |
| *(unexposed)* `ttsPitch` | `readingPreferences` | `1` | Number `0.5..2.0` |

- **Why removed:** `reader-ui.mjs` never rendered highlight controls, reading ruler overlay, auto-scroll loop, MathJax toggle, or speech synthesis (`reader-tts.mjs` was unimported). `library-views.mjs` never rendered `roadmap-graph.mjs` or custom `masteryLabels`. Note: PostgreSQL table `public.reading_highlights` and cap trigger `enforce_reading_highlight_cap()` (`20261228` & `20261229`) remain intact for future use.
- **To implement later:** Implement text-selection highlight CRUD against `reading_highlights`, pointer/keyboard-tracking reading ruler overlay, WPM auto-scroll controller, MathJax bypass toggle, speech synthesis transport bar in Reader, interactive SVG dependency graph in Roadmaps, and Odd Subject mastery label overrides.

---

## 8. Today Dashboard Custom Widget Layout (1 setting)

| Key | Storage | Default | Validation |
|---|---|---|---|
| `todayWidgets` | `uiPreferences` | `["study-summary","tasks","reviews","dday","subjects","streak-mini","quick-timer"]` | Array length `1..7` |

- **Why removed:** The Timer/Today screen currently renders two fixed overview panels (`todayPanel` and `todayPlan`), not a 7-widget modular layout.
- **To implement later:** Refactor the Today overview column into 7 discrete, reorderable/toggleable widget components before restoring a visual widget layout manager in Settings.

---

## 9. Settings Profiles, Command Palette & Study Automation (4 settings)

| Key | Storage | Default | Validation |
|---|---|---|---|
| `activeProfileId` | `uiPreferences` | `""` | Identifier or empty string |
| `profiles` | `uiPreferences` | `[]` | Named list (`<= 12`) with `{id, name, overrides, schedule?}` |
| `automationRules` | `uiPreferences` | `[]` | Array (`<= 24`) validated by rule schema |
| `studyPlanTemplates` | `uiPreferences` | `[]` | Array (`<= 24`) of `{id, title, items}` |

- **Why removed:** No profile switcher UI or schedule evaluator ran in the app (`STARTER_PROFILES` also referenced unwired `soundCue`). Neither `automation-rules.mjs`, `study-templates.mjs`, nor `command-palette.mjs` (`Ctrl+K`) was imported or executed in `app.mjs`.
- **To implement later:** Build a real profile switcher & schedule runner (with clean explicit-override storage separate from default equality checks), an event-bus rule engine for session/break automation, a study-plan template applier UI in Calendar, and a mounted `Ctrl+K` command palette.

---

## 10. Automatic Scheduled Backups & Multi-Format Data Export (3 settings)

| Key | Storage | Default | Validation |
|---|---|---|---|
| `autoBackupEnabled` | `uiPreferences` | `false` | Boolean |
| `autoBackupIntervalDays` | `uiPreferences` | `7` | Integer `1..30` |
| `backupRetentionCount` | `uiPreferences` | `10` | Integer `3..50` |

- **Why removed:** Neither client nor server ran scheduled backups or automatic retention pruning, and `src/shared/export-format.mjs` (CSV/JSON area export) had no UI trigger.
- **To implement later:** Add a client/server periodic backup scheduler calling `create_user_backup('full', ...)` plus server-side pruning that protects manual backups (`kind = 'manual'`), and wire area-scoped CSV/JSON downloads into the Data & Backup panel.

---

## 11. Desktop Mini-Window Options & Custom Global Shortcut Triggers (4 settings)

| Key | Storage | Default | Validation |
|---|---|---|---|
| `compactOpacity` | `uiPreferences` | `100` | Integer `40..100` |
| `compactCorner` | `uiPreferences` | `"top-right"` | `"top-left" \| "top-right" \| "bottom-left" \| "bottom-right"` |
| `autoCompactOnStart` | `uiPreferences` | `false` | Boolean |
| `desktopShortcuts` | `uiPreferences` | `{show: "CTRL+ALT+f", timer: "CTRL+ALT+s"}` | `{show: trigger, timer: trigger}` (`[A-Za-z0-9+_-]{1,40}`) |

- **Why removed:** `set_compact_options` in `src-tauri/src/window_controls.rs` was never called from JS and did not apply window opacity or screen-corner positioning; `autoCompactOnStart` was never hooked into timer start; `src-tauri/src/shortcuts.rs` hardcoded `CTRL+ALT+f` and `CTRL+ALT+s` and ignored `desktopShortcuts`.
- **To implement later:** Implement monitor work-area corner calculation and GTK/WebKit opacity (where Wayland/X11 allows), hook `autoCompactOnStart` into `startOrToggleSubject()`, and pass validated `desktopShortcuts` into `shortcuts_enable` when binding the XDG GlobalShortcuts portal.
