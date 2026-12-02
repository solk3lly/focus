import {clockText, dateLabel, duration} from "../../shared/data.mjs";
import {
  displaySubject, findSubject, formatDday, formatResultSummary, primaryDday,
  streakCount, studyDay, studyFor, subjectColorLabels, subjectColors,
} from "../../shared/model.mjs";
import {accentNames, appearanceNames, cards, noiseNames} from "../core/preferences.mjs";
import {timerReading} from "../core/timer.mjs";
import {timerNoiseSelection} from "../core/timer-session.mjs";
import {arcDateSpan, subjectMastery} from "../core/insights.mjs";
import {buildImportPrompt} from "../core/import-prompt.mjs";

const symbols = {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"};
export const html = value => String(value ?? "").replace(/[&<>"']/g, char => symbols[char]);
const num = new Intl.NumberFormat("en-US");
export const number = value => value == null ? "None" : num.format(value);
const percentage = new Intl.NumberFormat("en-US", {style: "percent", maximumFractionDigits: 1});
export const percent = value => value == null ? "None" : percentage.format(value);
export const plural = (count, singular, many) => `${num.format(count)} ${count === 1 ? singular : many}`;
const selected = (value, expected) => value === expected ? " selected" : "";
export const checked = condition => condition ? "true" : "false";
export const icon = name => `<svg class="icon" aria-hidden="true" focusable="false"><use href="/icons.svg#${html(name)}"></use></svg>`;

export function heading(title, description, controls = "") {
  return `<div class="page-heading"><div><h1>${title}</h1>${description ? `<p>${description}</p>` : ""}</div>${controls}</div>`;
}

export function empty(title, message, action = "") {
  return `<div class="empty-state"><h3>${title}</h3><p>${message}</p>${action}</div>`;
}

export function button(label, action, attributes = "", css = "button button-light") {
  const extra = attributes ? ` ${attributes}` : "";
  return `<button class="${css}" type="button" data-action="${action}"${extra}>${label}</button>`;
}

export function option(value, label, current) {
  return `<option value="${html(value)}"${selected(value, current)}>${html(label)}</option>`;
}

export function subjectOptions(data, current, includeArchived = false) {
  return data.subjects
    .filter(subject => includeArchived || !subject.archived || current === subject.id)
    .map(subject => option(subject.id, subject.name, current))
    .join("");
}

export function subjectDot(color) {
  const safe = subjectColors.includes(color) ? color : "hijau";
  return `<span class="subject-dot" data-color="${safe}" aria-hidden="true"></span>`;
}

export function timerStatus(timer, reading = timerReading(timer, Date.now())) {
  if (timer.rest) return timer.rest.until != null ? "On timed break" : "On break";
  if (!timer.active) return timer.preset === "spark5" ? "Spark 5 is ready. Open focus begins after 5 minutes." : "Ready to focus";
  if (timer.active.started === null) return "Paused";
  if (reading.sparkPhase === "warmup") return "Spark 5 warm-up";
  if (reading.sparkPhase === "ignited") return "Open focus";
  return "Focusing";
}

export function timerControls(timer, available) {
  if (timer.rest) return button("End break", "end-rest", "", "button button-lime");
  if (!timer.active) {
    const startAttrs = `${available ? "" : "disabled "}data-tooltip="Start or pause study timer" data-shortcut-key="S" aria-keyshortcuts="s"`;
    const startBtn = button(`${icon("play")} Start focus`, "timer-toggle", startAttrs, "button button-lime");
    const sparkBtn = timer.preset === "spark5"
      ? ""
      : button(`${icon("sparkles")} Start Spark 5`, "spark-start", available ? "" : "disabled", "button button-spark");
    const restBtn = timer.nextRest
      ? button(`Start ${Math.round(timer.nextRest / 60000)} min break`, "start-rest", "", "button button-on-dark")
      : button("Start break", "manual-rest", "", "button button-on-dark");
    return startBtn + sparkBtn + restBtn;
  }
  const paused = timer.active.started === null;
  const toggleLabel = paused ? "Resume focus" : "Pause focus";
  return button(`${icon(paused ? "play" : "pause")} ${toggleLabel}`, "timer-toggle", 'data-tooltip="Start or pause study timer" data-shortcut-key="S" aria-keyshortcuts="s"', "button button-lime")
    + button("Finish session", "timer-finish", "", "button button-on-dark")
    + button("Discard session", "timer-discard", "", "button button-ghost-dark");
}

export function sessionFeedback({pending = [], pendingErrors = {}, pendingMessage, storageWarning, syncing, lastSavedStudyDay}) {
  const storageAlert = storageWarning
    ? `<div class="pending-notice storage-warning" role="alert"><span>${html(storageWarning)}</span></div>`
    : "";
  const blocked = pending.filter(row => pendingErrors?.[row.id]?.blocked);
  const blockedRows = blocked.map(row => {
    const reason = pendingErrors[row.id]?.message || "Could not sync this pending entry.";
    const editBtn = row.action === "session-save"
      ? button("Edit time", "pending-edit", `data-id="${html(row.id)}"`, "button button-light button-sm")
      : "";
    const discardBtn = button("Discard pending", "pending-discard", `data-id="${html(row.id)}"`, "button button-danger-subtle button-sm");
    return `<div class="pending-notice pending-blocked" role="alert">
      <span>${html(reason)}</span>
      <div class="calendar-controls">${editBtn}${discardBtn}</div>
    </div>`;
  }).join("");
  const waiting = pending.length
    ? `<div class="pending-notice"><span role="status">${html(pendingMessage || `${plural(pending.length, "record", "records")} waiting to sync.`)}</span>
      ${button("Retry sync", "sync-pending", syncing ? "disabled" : "")}</div>`
    : "";
  const saved = lastSavedStudyDay
    ? `<div class="pending-notice saved-notice"><span role="status">${icon("check")} Session saved</span>
      ${button("Open in Calendar", "calendar-day", `data-day="${html(lastSavedStudyDay)}"`)}</div>`
    : "";
  return storageAlert + waiting + blockedRows + saved;
}

function todayPanel(data, state, todayData) {
  const goalSec = (data.settings?.dailyGoalMinutes ?? 240) * 60;
  const pct = Math.min(100, Math.round((todayData.durationSeconds / goalSec) * 100));
  const streak = streakCount(data, state.today);
  const dday = primaryDday(data.ddays, state.today);
  const tasks = (data.tasks ?? []).filter(task => task.date === state.today && task.status !== "done");
  const plan = tasks.length
    ? `<ul class="today-plan">${tasks.slice(0, 3).map(task => `<li>${icon(task.status === "half" ? "circle-dashed" : "circle")}${html(task.title)}</li>`).join("")}</ul>`
    : `<p class="today-plan-empty">No tasks due today.</p>`;
  return `<section class="panel today-panel" aria-labelledby="today-heading">
    <div class="panel-heading"><h2 id="today-heading">Today</h2>
      ${button(`${icon("calendar")} Calendar`, "calendar-day", `data-day="${html(state.today)}"`, "button button-light button-sm")}
    </div>
    <div class="today-total">
      <span>Study time</span><strong data-today-total>${clockText(Math.round(todayData.durationSeconds))}</strong>
      <div class="goal-track" role="progressbar" aria-label="Daily goal progress" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><span class="goal-fill" style="width:${pct}%"></span></div>
      <button type="button" class="text-button" data-action="goal-edit">Goal ${duration(goalSec)}</button>
    </div>
    <dl class="today-ledger">
      <div><dt>Break time<small>Tracked separately from study</small></dt><dd>${duration(Math.round(todayData.breakSeconds))}</dd></div>
      <div><dt>Study streak<small>Minimum ${duration((data.settings?.streakMinMinutes ?? 60) * 60)} per day</small></dt><dd>${plural(streak, "day", "days")}</dd></div>
    </dl>
    <div class="today-agenda"><h3>Study plan</h3>${plan}</div>
    <div class="today-target"><h3>D-Day countdown</h3>${dday
      ? button(`<span>${html(dday.title)}</span><strong>${formatDday(dday.date, state.today)}</strong>`, "dday-create", `data-id="${html(dday.id)}"`, "target-button")
      : button(`${icon("plus")} Add D-Day target`, "dday-create", "", "button button-light button-sm")}
    </div>
  </section>`;
}

export function renderTimer(data, state, pulseMarkup = "") {
  const {timer} = state;
  const todayData = studyFor(data, state.today);
  const available = data.subjects.some(subject => !subject.archived);
  const locked = Boolean(timer.active || timer.rest);
  const presetsUi = [
    ["stopwatch", "Stopwatch"],
    ["spark5", "Spark 5"],
    ["focus25", "25 / 5 min"],
    ["focus50", "50 / 10 min"],
    ["custom", `Custom ${timer.customWork}/${timer.customRest} min`],
  ];
  const options = presetsUi.map(([id, label]) => button(
    label, "timer-preset",
    `data-preset="${id}" aria-pressed="${checked(id === timer.preset)}" ${locked ? "disabled" : ""}`,
    "timer-option",
  )).join("");
  const currentSubjectId = timer.active?.subjectId ?? state.subjectId;
  const currentSubject = findSubject(data, currentSubjectId);
  const subjectPill = currentSubject && !timer.rest
    ? `<div class="timer-active-pill">${subjectDot(currentSubject.color)}<span>${html(currentSubject.name)}</span></div>`
    : "";
  const reading = timerReading(timer, state.now ?? Date.now());
  const faceState = timer.rest ? "break" : timer.active ? (timer.active.started === null ? "paused" : "running") : "idle";
  const phase = `<div class="timer-face">${subjectPill}<strong data-timer-clock>${clockText(reading.seconds)}</strong><span data-timer-status>${timerStatus(timer, reading)}</span></div>`;
  const subjectSelect = available || locked ? `<label class="timer-subject"><span>Subject</span>
    <select data-control="subject" aria-label="Subject" ${locked || !available ? "disabled" : ""}>
      ${available || timer.active ? subjectOptions(data, currentSubjectId) : option("", "Add a subject to begin", "")}
    </select></label>` : "";
  const activeNoise = state.audio
    ? timerNoiseSelection(state.audio)
    : (state.preferences?.noise ?? "off");
  const noiseSelect = `<label class="noise-picker"><span>Ambient noise</span>
    <select data-control="noise" aria-label="Ambient noise">
      ${Object.entries(noiseNames).map(([id, label]) => option(id, label, activeNoise)).join("")}
    </select></label>`;
  const customEdit = timer.preset === "custom" && !locked
    ? button("Set custom durations", "custom-timer", "", "button button-light button-sm")
    : "";
  const toolsBar = `<div class="timer-tools">${noiseSelect}${customEdit}
    <a class="button button-light button-sm studio-jump" href="#studio" data-view-link="studio">${icon("headphones")} Open Studio</a>
  </div>`;
  const addSubject = className => button(`${icon("plus")} Add subject`, "subject-create", 'aria-haspopup="dialog"', className);
  const needsSubject = !available && !locked;
  const registry = `<section class="panel subject-panel"><div class="panel-heading"><h2>Subjects</h2>${needsSubject ? "" : addSubject("button button-light")}</div>
    ${subjectRows(data, state, todayData)}
  </section>`;
  return `${heading("Timer", `<time datetime="${state.today}">${dateLabel(state.today, {weekday: "long", month: "long", day: "numeric"})}</time>`)}
    ${sessionFeedback(state)}
    <div class="timer-grid">
      <section class="timer-panel" aria-label="Study timer">
        <div class="timer-options" role="group" aria-label="Timer mode">${options}</div>
        <div class="timer-display" data-timer-state="${faceState}">${phase}</div>
        <div class="timer-console${needsSubject ? " is-setup" : ""}">${subjectSelect}
          ${needsSubject ? `<p class="timer-setup">Add a subject to begin.</p>${addSubject("button button-primary")}` : ""}
          <div class="timer-actions">${timerControls(timer, available)}</div>
        </div>
        <div data-recovery-slot>${pulseMarkup}</div>
        ${toolsBar}
      </section>
      ${registry}
      ${todayPanel(data, state, todayData)}
    </div>`;
}

function subjectRows(data, state, todayData) {
  const active = data.subjects.filter(subject => !subject.archived);
  const archived = data.subjects.filter(subject => subject.archived);
  const locked = Boolean(state.timer.active || state.timer.rest);
  const context = {data, activeTimer: state.timer.active, locked, todayData};
  const rows = active.map(subject => subjectRow(subject, context)).join("");
  const retired = archived.map(subject => subjectRow(subject, context)).join("");
  const emptyAction = button(`${icon("plus")} Add subject`, "subject-create", 'aria-haspopup="dialog"', "button button-primary button-sm");
  return `${rows ? `<ul class="subject-list">${rows}</ul>` : empty("No subjects yet", "Add a subject to start a study session.", emptyAction)}
    ${retired ? `<details class="archived-subjects"><summary>Archived, ${archived.length}</summary><ul class="subject-list">${retired}</ul></details>` : ""}`;
}

function subjectRow(subject, ctx) {
  const {data, activeTimer, locked, todayData} = ctx;
  const id = `data-id="${html(subject.id)}"`;
  const seconds = todayData.totals.get(subject.id) ?? 0;
  const mastery = subjectMastery(data, subject.id);
  const running = subject.id === activeTimer?.subjectId;
  const playing = running && activeTimer.started !== null;
  const actionLabel = playing ? "Pause" : running ? "Resume" : "Start";
  const playBtn = subject.archived ? "" : button(
    icon(playing ? "pause" : "play"),
    "subject-play",
    `${id} aria-label="${actionLabel} timer for ${html(subject.name)}" ${locked && !running ? "disabled" : ""}`,
    `play-button${running ? " is-running" : ""}`,
  );
  return `<li class="${running ? "is-active-subject" : ""}">
    <div class="subject-main">${playBtn}<div class="subject-meta"><div class="subject-name">${subjectDot(subject.color)}<strong>${html(subject.name)}</strong></div>
    <div class="subject-today"><span>${seconds > 0 ? clockText(Math.round(seconds)) : "No sessions today"}</span>${mastery.total > 0 ? `<span>Mastery ${mastery.percent}%</span>` : ""}</div></div></div>
    ${button(icon("ellipsis"), "subject-manage", `${id} aria-label="Manage ${html(subject.name)}" aria-haspopup="dialog"`, "icon-button subject-menu-button")}
  </li>`;
}

export function subjectManagementMarkup(data, state, subject) {
  const id = `data-id="${html(subject.id)}"`;
  const active = data.subjects.filter(row => !row.archived);
  const index = active.indexOf(subject);
  const lock = state.timer.active?.subjectId === subject.id ? "disabled" : "";
  const primaryActions = subject.archived ? [
    button("Restore subject", "subject-restore", id, "button button-primary"),
  ] : [
    button("Edit subject", "subject-edit", id),
    button("Open mastery map", "mastery-open", id),
    button(`${icon("arrow-up")} Move subject up`, "subject-up", `${id} ${index <= 0 ? "disabled" : ""}`),
    button(`${icon("arrow-down")} Move subject down`, "subject-down", `${id} ${index >= active.length - 1 ? "disabled" : ""}`),
  ];
  const dangerActions = [];
  if (!subject.archived) {
    dangerActions.push(button("Archive subject", "subject-archive", `${id} ${lock}`));
  }
  dangerActions.push(button("Delete subject permanently", "subject-delete", `${id} ${lock}`, "button button-danger-subtle"));
  return `<div class="editor-form">
    <div class="subject-management">${primaryActions.join("")}</div>
    <div class="danger-zone">
      <h3>Danger zone</h3>
      <div class="subject-management">${dangerActions.join("")}</div>
    </div>
  </div>`;
}

function hasUserReported(attempt) {
  const attemptProv = attempt?.provenance ? Object.values(attempt.provenance) : [];
  if (attemptProv.includes("user-reported")) return true;
  return (attempt?.results ?? []).some(row => row?.provenance && Object.values(row.provenance).includes("user-reported"));
}

function evidenceLabel(attempt) {
  const verification = typeof attempt === "string" ? attempt : attempt?.verification;
  if (verification === "source") return "Source verified";
  return typeof attempt === "object" && hasUserReported(attempt) ? "Photo + confirmed details" : "Recorded from photo";
}

function provenanceSuffix(source) {
  if (source === "user-reported") return ' <span class="provenance-tag">(user-reported)</span>';
  if (source === "derived") return ' <span class="provenance-tag">(derived)</span>';
  return "";
}

const metricLabels = {correct: "Correct", wrong: "Incorrect", blank: "Unanswered", total: "Total", completed: "Completed", score: "Score"};

function attemptsTable(data, rows) {
  if (!rows.length) {
    return empty(
      "No imported results yet",
      "Use the Import guide to record a verified practice result.",
      button(`${icon("book-open")} Open import guide`, "about", "", "button button-primary button-sm"),
    );
  }
  const body = rows.map(attempt => `<tr><th scope="row">${button(html(attempt.title), "attempt",
    `data-id="${html(attempt.id)}"`, "record-link")}</th>
    <td>${attempt.results.map(row => html(displaySubject(data, row.subjectId, row.subjectName))).join(", ")}</td>
    <td>${dateLabel(attempt.date)}</td>
    <td class="figure-cell numeric-col">${html(formatResultSummary(attempt.results))}</td>
    <td><span class="evidence">${evidenceLabel(attempt)}</span></td></tr>`).join("");
  return `<div class="table-scroll"><table><thead><tr><th scope="col">Result</th><th scope="col">Subject</th>
    <th scope="col">Date</th><th scope="col" class="numeric-col">Outcome</th><th scope="col">Evidence</th></tr></thead><tbody>${body}</tbody></table></div>`;
}

function reportVolumes(reports) {
  if (!reports?.length) return "";
  const body = reports.map(report => `<details><summary>${html(report.source)}, ${dateLabel(report.startDate)} to ${dateLabel(report.endDate)}</summary>
    <ul>${report.categories.map(category => `<li><span>${html(category.name)}</span><strong class="tabular">${plural(category.count, "question", "questions")}</strong></li>`).join("")}</ul></details>`).join("");
  return `<section class="panel volume-panel"><h2>Reported question volume</h2>${body}</section>`;
}

export function arcSelect(data, current) {
  const arcs = data.seasons ?? [];
  return `<label><span class="sr-only">Filter by Focus arc</span><select data-control="arc">
    ${option("all", "All time", current)}${arcs.map(arc => option(arc.id, arc.active ? `${arc.name}, current` : arc.name, current)).join("")}
  </select></label>`;
}

export function renderProgress(data, state, masteryMarkup = "") {
  const arc = (data.seasons ?? []).find(row => row.id === state.arcId) ?? null;
  const arcDates = arc ? new Set(arcDateSpan(arc, state.today).dates) : null;
  const rows = data.practice
    .filter(attempt => state.filter === "all" || attempt.results.some(row => row.subjectId === state.filter))
    .filter(attempt => !arcDates || (attempt.date && arcDates.has(attempt.date)))
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
  const filter = `<div class="calendar-controls">${arcSelect(data, state.arcId ?? "all")}
    <label><span class="sr-only">Filter by subject</span><select data-control="filter">
      ${option("all", "All subjects", state.filter)}${subjectOptions(data, state.filter, true)}</select></label></div>`;
  const controls = `<div class="calendar-controls">${button("Focus arcs", "arcs-manage")}${button("Import guide", "about")}</div>`;
  return `${heading("Progress", "Track mastery maps and verified practice results.", controls)}
    ${masteryMarkup}
    <section class="panel records-panel"><div class="panel-heading"><div><h2>Result history</h2><p>${plural(rows.length, "record", "records")}</p></div>${filter}</div>
    ${attemptsTable(data, rows)}</section>${reportVolumes(data.practiceVolume)}`;
}

export function attemptDetail(data, attempt) {
  const dateText = `${dateLabel(attempt.date)}${provenanceSuffix(attempt.provenance?.date)}`;
  const durationText = attempt.durationSeconds == null
    ? "Not recorded"
    : `${attempt.durationApproximate ? "~" : ""}${duration(attempt.durationSeconds)}${provenanceSuffix(attempt.provenance?.durationSeconds)}`;
  const titleText = attempt.provenance?.title === "user-reported"
    ? `<p class="detail-subtitle">Activity title: ${html(attempt.title)}${provenanceSuffix(attempt.provenance.title)}</p>`
    : "";
  return `<p class="detail-meta"><span>${evidenceLabel(attempt)}</span><span>${dateText}</span><span>Duration ${durationText}</span></p>
    ${titleText}
    ${attempt.results.map(row => `<section class="result-detail"><h3>${html(displaySubject(data, row.subjectId, row.subjectName))}${provenanceSuffix(row.provenance?.subject)}</h3>
      ${row.evidenceLabel ? `<p class="detail-subtitle">Screenshot label: ${html(row.evidenceLabel)}</p>` : ""}
      <dl class="receipt-data">
      ${Object.entries(metricLabels).map(([key, label]) => `<div><dt>${label}</dt><dd>${number(row[key])}${key === "score" && row.scoreMax != null ? ` / ${number(row.scoreMax)}` : ""}${provenanceSuffix(row.provenance?.[key])}</dd></div>`).join("")}
    </dl></section>`).join("")}`;
}

export function subjectForm(subject) {
  return `<form data-form="subject" data-id="${html(subject?.id)}" class="editor-form">
    <label>Subject name<input name="name" maxlength="100" value="${html(subject?.name)}" placeholder="Mathematics, Physics, or Organic Chemistry" required></label>
    <label>Color<select name="color">${subjectColors.map(color => option(color, subjectColorLabels[color], subject?.color ?? "hijau")).join("")}</select></label>
    <p class="form-error" role="alert"></p><button class="button button-primary" type="submit">Save subject</button></form>`;
}

export function helpMarkup(data = {subjects: []}) {
  const subjects = (data?.subjects ?? []).filter(subject => subject && !subject.archived);
  const subjectChoices = [
    option("auto", "Auto-detect from screenshot", "auto"),
    ...subjects.map(subject => option(`subject:${subject.id}`, subject.name, "auto")),
    option("custom", "New or custom subject...", "auto"),
  ].join("");
  const initialPrompt = buildImportPrompt({subjects});
  return `<p class="help-intro">Focus tracks study time and practice progress for any course or subject. The <code>progress</code> skill imports OCR-verified practice and assessment results from original screenshots.</p>
    <form class="editor-form prompt-builder" data-prompt-builder>
      <label>Subject / Course
        <select name="subjectMode" data-control="import-prompt">${subjectChoices}</select>
      </label>
      <label data-custom-subject-wrap hidden>Custom subject name
        <input type="text" name="customSubject" maxlength="100" data-control="import-prompt" placeholder="e.g., Calculus II, Civics">
      </label>
      <label class="consent-check" data-active-subjects-wrap${subjects.length ? "" : " hidden"}>
        <input type="checkbox" name="includeActiveSubjects" data-control="import-prompt" checked>
        <span>Include active Focus subject names when auto-detecting</span>
      </label>
      <details class="prompt-optional">
        <summary>Optional context</summary>
        <div class="prompt-optional-grid">
          <label>Screenshot label
            <input type="text" name="screenshotLabel" maxlength="100" data-control="import-prompt" placeholder="e.g., Quiz Chapter 3, Drill Summary">
          </label>
          <label>Source / activity
            <input type="text" name="sourceActivity" maxlength="100" list="import-source-suggestions" data-control="import-prompt" placeholder="e.g., AI-graded PDF practice">
            <datalist id="import-source-suggestions">
              <option value="AI-graded PDF practice"></option>
              <option value="LMS / online quiz"></option>
              <option value="UTBK / exam drill"></option>
              <option value="Graded paper worksheet"></option>
            </datalist>
          </label>
          <label>Result date (optional)
            <input type="date" name="resultDate" data-control="import-prompt">
          </label>
          <label>Scope / notes
            <textarea name="notes" rows="2" maxlength="300" data-control="import-prompt" placeholder="e.g., Only record today's sessions"></textarea>
          </label>
        </div>
      </details>
      <div class="prompt-code-card">
        <div class="prompt-code-bar">
          <span class="prompt-code-title">Prompt for AI agent</span>
          <div class="prompt-code-actions">
            <span class="prompt-copy-status" data-copy-status aria-live="polite"></span>
            <button class="button button-primary button-sm" type="button" data-action="import-copy">Copy prompt</button>
          </div>
        </div>
        <textarea readonly class="prompt-preview" data-import-prompt rows="14" aria-label="Generated prompt for AI agent">${html(initialPrompt)}</textarea>
      </div>
    </form>
    <h3 class="help-heading">Import workflow</h3>
    <ol class="help-steps">
      <li><strong>Capture clear evidence.</strong> Take a PNG, JPEG, or WebP screenshot up to 8 MB showing at least one measurable assessment metric such as correct, wrong, unanswered, total, completed, score, or accuracy.</li>
      <li><strong>Copy the prompt above and send it with your screenshot.</strong> Paste into an AI agent configured with the <code>progress</code> skill while this local server runs with <code>STUDY_IMPORT_TOKEN</code> and Tesseract OCR available.</li>
      <li><strong>Confirm missing or unclear details when asked.</strong> The agent asks in one grouped message for any absent or unreadable subject, elapsed duration, or question counts, and discards EXP, ratings, levels, and badges.</li>
      <li><strong>Check the receipt and refresh Focus.</strong> The server returns a 16-character receipt code with status <code>saved</code>, <code>duplicate</code>, <code>review</code>, <code>needs-evidence</code>, or <code>unconfirmed</code>. Select Refresh data to view the record in Progress.</li>
    </ol>
    <h3 class="help-heading">Rules and safeguards</h3>
    <ul class="help-rules">
      <li><strong>Automatic subject creation.</strong> Unlisted subjects appear automatically after valid evidence saves. If a matching subject is archived, the import returns <code>review</code> until you restore that subject.</li>
      <li><strong>Duplicate protection.</strong> Re-uploading an identical image returns <code>duplicate</code> without inflating totals. User-reported dates, estimates, or titles never override OCR evidence or bypass duplicate review.</li>
      <li><strong>Owner-only removal.</strong> Study sessions and breaks stay separate. The import token cannot archive or delete subjects. Only the owner can archive or delete a subject through on-screen confirmation.</li>
    </ul>`;
}

export function consentForm(action, id, name, token) {
  const isDelete = action === "subject-delete";
  const isArchive = action === "subject-archive";
  const submitLabel = isDelete ? "Delete subject permanently" : isArchive ? "Archive subject" : "Restore subject";
  const description = isDelete
    ? "Delete this subject permanently from your catalog. Past sessions and progress records keep its name for historical reference."
    : isArchive
      ? "Hide this subject from your active list. Past sessions and progress records stay intact, and you can restore the subject later."
      : "Return this subject to your active list.";
  const strictFields = isDelete ? `
    <label>Type <strong>${html(name)}</strong> exactly to confirm permanent deletion
      <input name="confirmName" autocomplete="off" placeholder="${html(name)}" required>
    </label>
    <label class="consent-check"><input type="checkbox" name="agreed" required><span>I understand and consent to deleting this subject permanently.</span></label>` : "";
  return `<form data-form="consent" data-action-name="${action}" data-id="${html(id)}" class="editor-form">
    <p><strong>${html(name)}</strong></p>
    <p>${description}</p>
    ${strictFields}
    <input type="hidden" name="consent" value="${html(token)}">
    <p class="form-error" role="alert"></p>
    <div class="calendar-controls">
      <button type="button" class="button button-light" data-action="close" autofocus>Cancel</button>
      <button type="submit" class="button ${isDelete ? "button-danger" : "button-primary"}">${submitLabel}</button>
    </div></form>`;
}

export function discardForm(subjectName = "") {
  const detail = subjectName
    ? `Discard the active session for ${html(subjectName)}. Unsaved time will be cleared.`
    : "Discard the active study session. Unsaved time will be cleared.";
  return `<form data-form="discard" class="editor-form">
    <p>${detail}</p>
    <div class="calendar-controls">
      <button type="button" class="button button-light" data-action="close" autofocus>Keep studying</button>
      <button type="submit" class="button button-danger">Discard session</button>
    </div></form>`;
}

export function ownerForm(unlocked) {
  return `<form data-form="owner" class="editor-form">
    <label>Owner token<input type="password" name="token" autocomplete="off" placeholder="Enter STUDY_OWNER_TOKEN" required></label>
    <p class="section-note">${unlocked ? "Owner access is active in this browser session." : "Enter the local owner token to save sessions, edit plans, and manage subjects."}</p>
    <p class="form-error" role="alert"></p>
    <div class="calendar-controls">
      <button type="submit" class="button button-primary">Unlock owner access</button>
      ${button("Cancel", "close")}
    </div></form>`;
}

function inputTime(timestamp) {
  return new Date(timestamp + 8 * 3600000).toISOString().slice(11, 16);
}

const numberForInput = value => String(Number(value.toFixed(4)));

function sessionSeconds(session) {
  if (!session) return 0;
  if (session.segments) return session.segments.reduce((total, [a, b]) => total + (b - a) / 1000, 0);
  return session.durationSeconds ?? 0;
}

export function sessionDefaults(session, date) {
  const seconds = sessionSeconds(session);
  const minutes = seconds ? numberForInput(seconds / 60) : "";
  const start = session?.segments?.[0]?.[0];
  if (start != null) {
    return {localDate: studyDay(start), startTime: inputTime(start), minutes};
  }
  return {localDate: session?.date ?? date, startTime: session?.startTime ?? "", minutes};
}

export function sessionForm(data, subjectId, date, session) {
  const defaults = sessionDefaults(session, date);
  const danger = session
    ? `<div class="danger-zone"><h3>Danger zone</h3><div class="calendar-controls">${button("Delete session", "session-delete", `data-id="${html(session.id)}"`, "button button-danger-subtle")}</div></div>`
    : "";
  return `<form data-form="session" data-id="${html(session?.id)}" class="editor-form">
    <label>Subject<select name="subjectId" required>${subjectOptions(data, session?.subjectId ?? subjectId)}</select></label>
    <label>Study day<input type="date" name="date" value="${html(defaults.localDate)}" required></label>
    <label>Start time, 05:00 to 04:59 UTC+8<input type="time" name="startTime" value="${html(defaults.startTime)}" ${session?.kind === "legacy" && !defaults.startTime ? "" : "required"}></label>
    <label>Duration in minutes<input type="number" name="minutes" min="0.016666" max="1440" step="any" value="${defaults.minutes}" required></label>
    ${session?.kind === "timer" ? '<p class="section-note">Changing the study day, start time, or duration replaces timer intervals with one manual interval.</p>' : ""}
    <p class="form-error" role="alert"></p>
    <div class="calendar-controls"><button class="button button-primary" type="submit">Save session</button>${button("Cancel", "close")}</div>
    ${danger}</form>`;
}

export function pendingSessionForm(data, command, date) {
  const defaults = sessionDefaults(command, date);
  return `<form data-form="pending-session" data-id="${html(command.id)}" class="editor-form">
    <p class="section-note">Adjust this pending session so it does not overlap saved history, or discard it without changing saved records.</p>
    <label>Subject<select name="subjectId" required>${subjectOptions(data, command.subjectId)}</select></label>
    <label>Study day<input type="date" name="date" value="${html(defaults.localDate)}" required></label>
    <label>Start time, 05:00 to 04:59 UTC+8<input type="time" name="startTime" value="${html(defaults.startTime)}" required></label>
    <label>Duration in minutes<input type="number" name="minutes" min="1" max="720" step="1" value="${Math.max(1, Math.round(Number(defaults.minutes || 1)))}" required></label>
    <p class="form-error" role="alert"></p>
    <div class="calendar-controls">
      <button class="button button-primary" type="submit">Update and retry</button>
      ${button("Discard pending", "pending-discard", `data-id="${html(command.id)}"`, "button button-danger-subtle")}
      ${button("Cancel", "close")}
    </div></form>`;
}

export function taskForm(data, subjectId, date, task) {
  const states = [["todo", "To do"], ["half", "In progress"], ["done", "Done"]];
  return `<form data-form="task" data-id="${html(task?.id)}" class="editor-form">
    <label>Task title<input name="title" maxlength="160" value="${html(task?.title)}" placeholder="Complete 20 practice problems" required></label>
    <label>Subject<select name="subjectId">${option("", "General", task?.subjectId ?? subjectId ?? "")}${subjectOptions(data, task?.subjectId ?? subjectId)}</select></label>
    <label>Date<input type="date" name="date" value="${html(task?.date ?? date)}" required></label>
    <label>Status<select name="status">${states.map(([k, v]) => option(k, v, task?.status ?? "todo")).join("")}</select></label>
    <p class="form-error" role="alert"></p>
    <div class="calendar-controls"><button class="button button-primary" type="submit">Save task</button>${button("Cancel", "close")}</div></form>`;
}

export function ddayForm(dday, today) {
  const danger = dday
    ? `<div class="danger-zone"><h3>Danger zone</h3><div class="calendar-controls">${button("Delete D-Day target", "dday-delete", `data-id="${html(dday.id)}"`, "button button-danger-subtle")}</div></div>`
    : "";
  return `<form data-form="dday" data-id="${html(dday?.id)}" class="editor-form">
    <label>Milestone or exam name<input name="title" maxlength="100" value="${html(dday?.title)}" placeholder="Final exam" required></label>
    <label>Target date<input type="date" name="date" value="${html(dday?.date ?? today)}" required></label>
    <p class="form-error" role="alert"></p>
    <div class="calendar-controls"><button class="button button-primary" type="submit">Save D-Day target</button>${button("Cancel", "close")}</div>
    ${danger}</form>`;
}

export function goalForm(current) {
  return `<form data-form="goal" class="editor-form">
    <label>Daily study goal in minutes, 15 to 1440<input type="number" name="dailyGoalMinutes" min="15" max="1440" value="${current?.dailyGoalMinutes ?? 240}" required></label>
    <label>Minimum daily study for streak in minutes, 5 to 720<input type="number" name="streakMinMinutes" min="5" max="720" value="${current?.streakMinMinutes ?? 60}" required></label>
    <p class="form-error" role="alert"></p>
    <div class="calendar-controls"><button class="button button-primary" type="submit">Save study goals</button>${button("Cancel", "close")}</div></form>`;
}

export function customTimerForm(preferences) {
  return `<form data-form="custom-timer" class="editor-form">
    <label>Focus duration in minutes, 1 to 240<input type="number" name="customWork" min="1" max="240" value="${preferences.customWork}" required></label>
    <label>Break duration in minutes, 0 to 180<input type="number" name="customRest" min="0" max="180" value="${preferences.customRest}" required></label>
    <p class="form-error" role="alert"></p>
    <div class="calendar-controls"><button class="button button-primary" type="submit">Apply custom durations</button>${button("Cancel", "close")}</div></form>`;
}

const appearanceIcons = {auto: "monitor", light: "sun", dark: "moon"};

export function themeForm(preferences) {
  const currentAppearance = preferences.appearance ?? "auto";
  const currentAccent = preferences.accent ?? "spruce";
  const order = preferences.order ?? Object.keys(cards);
  const modeButtons = Object.entries(appearanceNames).map(([key, label]) => button(
    `${icon(appearanceIcons[key] ?? "monitor")}<span>${html(label)}</span>`,
    "appearance-mode",
    `role="radio" data-appearance="${html(key)}" aria-checked="${checked(key === currentAppearance)}" tabindex="${key === currentAppearance ? "0" : "-1"}"`,
    "button button-light appearance-choice",
  )).join("");
  const accentButtons = Object.entries(accentNames).map(([key, label]) => button(
    `<span class="accent-swatch-dot" data-accent="${html(key)}" aria-hidden="true"></span><span>${html(label)}</span>`,
    "accent-choice",
    `role="radio" data-accent="${html(key)}" aria-checked="${checked(key === currentAccent)}" tabindex="${key === currentAccent ? "0" : "-1"}"`,
    "button button-light accent-swatch",
  )).join("");
  return `<form data-form="theme" class="editor-form">
    <input type="hidden" name="appearance" value="${html(currentAppearance)}">
    <input type="hidden" name="accent" value="${html(currentAccent)}">
    <span class="editor-label">Appearance mode</span>
    <div class="calendar-controls" role="radiogroup" aria-label="Appearance mode">${modeButtons}</div>
    <span class="editor-label">Accent color</span>
    <div class="accent-swatches" role="radiogroup" aria-label="Accent color">${accentButtons}</div>
    <span class="editor-label">Stats metric order</span>
    <ol class="theme-order">${order.map((id, index) => `<li><span>${html(cards[id])}</span>
      <div>${button(icon("arrow-up"), "card-up", `data-id="${html(id)}" aria-label="Move ${html(cards[id])} up" ${index === 0 ? "disabled" : ""}`, "icon-button")}
      ${button(icon("arrow-down"), "card-down", `data-id="${html(id)}" aria-label="Move ${html(cards[id])} down" ${index === order.length - 1 ? "disabled" : ""}`, "icon-button")}</div></li>`).join("")}</ol>
    <p class="form-error" role="alert"></p>
    <div class="calendar-controls"><button class="button button-primary" type="submit">Save appearance</button>
    ${button("Reset defaults", "theme-reset")}${button("Cancel", "close")}</div></form>`;
}

export function shortcutsListMarkup(shortcutsEnabled = true) {
  const rows = [
    ["P", "Play or pause audio", false],
    ["M", "Mute or unmute audio", false],
    ["- / = / +", "Step volume by 5 percent", false],
    ["[ / ]", "Step volume by 1 percent", false],
    ["1 to 5", "Select audio source", false],
    ["S", "Start or pause study timer", false],
    ["Z", "Toggle audio-only Zen mode in Studio", false],
    ["I", "Focus session intention in Studio", false],
    ["?", "Open or close keyboard shortcuts", false],
    ["Esc", "Close dialog or blur intention", true],
  ];
  return `<div class="shortcut-list" data-shortcut-list data-disabled="${checked(!shortcutsEnabled)}">${rows.map(([key, label, always]) =>
    `<div class="shortcut-row"${always ? ' data-always-available="true"' : ""}><span>${label}</span><kbd class="keycap">${key}</kbd></div>`
  ).join("")}</div>`;
}
