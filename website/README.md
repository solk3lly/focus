# FocusRoom

A **YeolPumTa (YPT)-style** study tracker with per-subject timers, separate break tracking, a 4-level YPT study heatmap, a 05:00–04:59 daily timeline, study plans, D-Day countdowns, Day Off tracking, and Desk Studio.

Focus Timer, Calendar, Stats, and Progress share one subject catalog for any course you study. The optional `utbk-progress` AI agent skill records verified UTBK practice and exam results.

## Running Locally

```sh
node website/server.mjs
```

Open [http://127.0.0.1:4327/](http://127.0.0.1:4327/) on any device or viewport size. Node.js 22+ is sufficient with zero external dependencies. Set `PORT` if `4327` is already in use. When no GitHub repository is configured, the server starts with a clean empty **Local session** (no sample data) kept in memory while the process runs.

To persist data to GitHub `main`, set the following environment variables on the server process:

| Variable | Purpose |
| --- | --- |
| `STUDY_GITHUB_REPO` *(fallback: `UTBK_GITHUB_REPO`)* | Target repository in `owner/repo` format with an existing `main` branch. |
| `STUDY_GITHUB_TOKEN` *(fallback: `UTBK_GITHUB_TOKEN`)* | Server token with read/write Contents permission on the repository. |
| `STUDY_OWNER_TOKEN` | Separate secret for owner actions (managing subjects, sessions, and planner items). Entered via **Owner Access** in the UI. |
| `STUDY_IMPORT_TOKEN` | Separate secret for AI agents or CLI scripts posting to `/api/import`. Does not grant archive or delete permissions. |
| `STUDY_OCR_LANG` | Tesseract language model. Defaults to `ind+eng`. |

Install Tesseract OCR with the configured language models on the host to verify real photos/screenshots. Offline CLI documentation is available via the [Tesseract guide](../skills/utbk-progress/references/tesseract-ocr.md).

Desk Studio can play the categorized Undertone catalog from the same FocusRoom server. The server defaults to the `undertone/` directory in this repository. Set `UNDERTONE_DIR` to use a different Undertone directory. If the catalog references a separate audio directory, Undertone also respects `UNDERTONE_AUDIO_ROOT`. Desk Studio and the study timer work with or without the catalog.

## Core YPT-Style & Studio Features

- **Focus Timer, Spark 5 & Recovery Pulse:** Launch focus sessions directly from any subject's play button (`▶`), view today's accumulated duration and Mastery Map percentage per subject, choose Stopwatch, **Spark 5** (a 5-minute anti-procrastination warm-up that rolls seamlessly into open focus), `25 / 5 min`, `50 / 10 min`, or **Custom** Pomodoro durations, play offline **Ambient Sound** (Brown/Pink/White noise), and record **Breaks** separately (1 second – 3 hours). **Recovery Pulse** suggests proportional recovery breaks after long sessions, alerts you after 90+ minutes without a break, and detects idle/sleep gaps on open-ended timers.
- **Desk Studio:** The same active timer with switchable clock faces and optional Undertone audio. Play audio separately from the timer.
- **Calendar & Planner:** Monthly **4-level YPT intensity heatmap** (`< 4h`, `4–7h`, `7–10h`, `≥ 10h`), **Day Off** toggle, day timeline on wide screens and a chronological agenda on narrow screens (**05:00–04:59 UTC+8**), session add/edit/delete, **Study Plan**, and **D-Day Targets**.
- **Stats, Pace Echo, Focus Arcs & Focus Capsule:** Reorderable metrics, **Pace Echo** week-over-week comparison overlay, **Focus Arcs** for scoping stats and progress by named academic terms or study eras, automated weekly/monthly **Focus Capsule** summary cards downloadable as SVG, daily study goal progress, streak tracking, and customizable themes (`Paper`, `Lavender`, `Neutral Light`, `Dark`) and accents (`Green`, `Purple`, `Blue`, `YPT Orange`). Paper and Green are the defaults for a new profile.
- **Mastery Map:** Per-subject chapter and subtopic syllabus tree (`Untouched → Learning → Practiced → Mastered`) accessible from every subject row and inside **Progress**.

## UTBK AI Skill & Deletion Consent

- Connect your AI assistant to the [UTBK evidence import skill](../skills/utbk-progress/SKILL.md). Valid evidence for a new UTBK subtest adds the subtest to the subject catalog and records the result in one conditional commit to `main` when GitHub storage is configured.
- **No subject can be archived or permanently deleted without explicit user consent:**
  - **Archive** (`subject-archive`) and **Restore** (`subject-restore`) require a single-use server-issued confirmation token from `/api/confirmation`.
  - **Permanently Delete** (`subject-delete`) requires both the confirmation token and typing the exact subject name plus checking explicit consent in the dialog. Past sessions and progress records keep the subject's name for historical reference.
  - The AI import route (`/api/import`) and `STUDY_IMPORT_TOKEN` can never archive, restore, or delete subjects.

The interface uses [Lucide SVG icons](public/icons.svg). See the [included license](public/icons-LICENSE.txt) for attribution.
