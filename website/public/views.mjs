import {clockText, dateLabel, duration} from "./data.mjs";
import {
  displaySubject, findSubject, formatDday, formatResultSummary, primaryDday,
  streakCount, studyDay, studyFor, subjectColorLabels, subjectColors,
} from "./model.mjs";
import {accentNames, cards, noiseNames, themeNames} from "./preferences.mjs";
import {timerReading} from "./timer.mjs";
import {arcDateSpan, subjectMastery} from "./insights.mjs";

const symbols = {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"};
export const html = value => String(value ?? "").replace(/[&<>"']/g, char => symbols[char]);
const num = new Intl.NumberFormat("en-US");
export const number = value => value == null ? "—" : num.format(value);
const percentage = new Intl.NumberFormat("en-US", {style: "percent", maximumFractionDigits: 1});
export const percent = value => value == null ? "—" : percentage.format(value);
export const plural = (count, singular, many) => `${num.format(count)} ${count === 1 ? singular : many}`;
const selected = (value, expected) => value === expected ? " selected" : "";
export const checked = condition => condition ? "true" : "false";
export const icon = name => `<svg class="icon" aria-hidden="true" focusable="false"><use href="/icons.svg#${html(name)}"></use></svg>`;

export function heading(title, description, controls = "") {
  return `<div class="page-heading"><div><h1>${title}</h1><p>${description}</p></div>${controls}</div>`;
}

export function empty(title, message) {
  return `<div class="empty-state"><h3>${title}</h3><p>${message}</p></div>`;
}

export function button(label, action, attributes = "", css = "button button-light") {
  return `<button class="${css}" type="button" data-action="${action}" ${attributes}>${label}</button>`;
}

export function option(value, label, current) {
  return `<option value="${html(value)}"${selected(value, current)}>${html(label)}</option>`;
}

export function subjectOptions(data, current, includeArchived = false) {
  return data.subjects.filter(subject => includeArchived || !subject.archived || current === subject.id)
    .map(subject => option(subject.id, subject.name, current)).join("");
}

export function subjectDot(color) {
  const safe = subjectColors.includes(color) ? color : "ungu";
  return `<span class="subject-dot" data-color="${safe}" aria-hidden="true"></span>`;
}

export function timerStatus(timer, reading = timerReading(timer, Date.now())) {
  if (timer.rest) return timer.rest.until != null ? "On timed break" : "On break";
  if (!timer.active) return timer.preset === "spark5" ? "Spark 5 ready. Open focus follows." : "Ready to focus";
  if (timer.active.started === null) return "Paused";
  if (reading.sparkPhase === "warmup") return "Spark 5 warm-up";
  if (reading.sparkPhase === "ignited") return "Open focus";
  return "Focusing";
}

export function timerControls(timer, available) {
  if (timer.rest) return button("End Break", "end-rest", "", "button button-lime");
  if (!timer.active) {
    const startBtn = button(`${icon("play")} Start Focus`, "timer-toggle", available ? "" : "disabled", "button button-lime");
    const sparkBtn = timer.preset === "spark5" ? "" : button("Start Spark 5", "spark-start", available ? "" : "disabled", "button button-spark");
    const restBtn = timer.nextRest
      ? button(`Start ${Math.round(timer.nextRest / 60000)}m Break`, "start-rest", "", "button button-on-dark")
      : button("Take a Break", "manual-rest", "", "button button-on-dark");
    return startBtn + sparkBtn + restBtn;
  }
  const paused = timer.active.started === null;
  return button(`${icon(paused ? "play" : "pause")} ${paused ? "Resume" : "Pause"}`, "timer-toggle", "", "button button-lime")
    + button("Finish", "timer-finish", "", "button button-on-dark")
    + button("Discard", "timer-discard", "", "button button-ghost-dark");
}

export function sessionFeedback({pending = [], pendingMessage, syncing, lastSavedStudyDay}) {
  const waiting = pending.length ? `<div class="pending-notice"><span role="status">${html(pendingMessage || `${plural(pending.length, "record", "records")} waiting to sync.`)}</span>
    ${button("Retry Sync", "sync-pending", syncing ? "disabled" : "")}</div>` : "";
  const saved = lastSavedStudyDay ? `<div class="pending-notice saved-notice"><span role="status">${icon("check")} Session saved</span>
    ${button("View in Calendar", "calendar-day", `data-day="${html(lastSavedStudyDay)}"`)}</div>` : "";
  return waiting + saved;
}

function todayPanel(data, state, todayData) {
  const goalSec = (data.settings?.dailyGoalMinutes ?? 240) * 60;
  const pct = Math.min(100, Math.round((todayData.durationSeconds / goalSec) * 100));
  const streak = streakCount(data, state.today);
  const dday = primaryDday(data.ddays, state.today);
  const tasks = (data.tasks ?? []).filter(task => task.date === state.today && task.status !== "done");
  const plan = tasks.length
    ? `<ul class="today-plan">${tasks.slice(0, 3).map(task => `<li>${icon(task.status === "half" ? "circle-dashed" : "circle")}${html(task.title)}</li>`).join("")}</ul>`
    : `<p class="today-plan-empty">No open tasks today.</p>`;
  return `<section class="panel today-panel" aria-labelledby="today-heading">
    <div class="panel-heading"><h2 id="today-heading">Today</h2>
      ${button(`${icon("calendar")} Calendar`, "calendar-day", `data-day="${html(state.today)}"`, "button button-light button-sm")}
    </div>
    <div class="today-total">
      <span>Study time</span><strong data-today-total>${clockText(Math.round(todayData.durationSeconds))}</strong>
      <div class="goal-track" role="progressbar" aria-label="Daily goal progress" aria-valuenow="${pct}"><span class="goal-fill" style="width:${pct}%"></span></div>
      <button type="button" class="text-button" data-action="goal-edit">Goal ${duration(goalSec)}</button>
    </div>
    <dl class="today-ledger">
      <div><dt>Break time<small>Separate from study time</small></dt><dd>${duration(Math.round(todayData.breakSeconds))}</dd></div>
      <div><dt>Study streak<small>Min. ${duration((data.settings?.streakMinMinutes ?? 60) * 60)}/day</small></dt><dd>${plural(streak, "day", "days")}</dd></div>
    </dl>
    <div class="today-agenda"><h3>Study Plan</h3>${plan}</div>
    <div class="today-target"><h3>D-Day Countdown</h3>${dday
      ? button(`<span>${html(dday.title)}</span><strong>${formatDday(dday.date, state.today)}</strong>`, "dday-create", `data-id="${html(dday.id)}"`, "target-button")
      : button(`${icon("plus")} Add Target`, "dday-create", "", "button button-light button-sm")}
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
    ["custom", `Custom (${timer.customWork}/${timer.customRest})`],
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
  const reading = timerReading(timer, Date.now());
  const faceState = timer.rest ? "break" : timer.active ? (timer.active.started === null ? "paused" : "running") : "idle";
  const phase = `<div class="timer-face">${subjectPill}<strong data-timer-clock>${clockText(reading.seconds)}</strong><span data-timer-status>${timerStatus(timer, reading)}</span></div>`;
  const subjectSelect = available || locked ? `<label class="timer-subject">Subject
    <select data-control="subject" aria-label="Subject" ${locked || !available ? "disabled" : ""}>
      ${available || timer.active ? subjectOptions(data, currentSubjectId) : option("", "Add a subject to begin", "")}
    </select></label>` : "";
  const noiseSelect = `<label class="noise-picker"><span>Ambient Sound</span>
    <select data-control="noise" aria-label="Ambient Sound">
      ${Object.entries(noiseNames).map(([id, label]) => option(id, label, state.preferences.noise)).join("")}
    </select></label>`;
  const customEdit = timer.preset === "custom" && !locked ? button("Set Durations", "custom-timer", "", "button button-light button-sm") : "";
  const toolsBar = `<div class="timer-tools">${noiseSelect}${customEdit}
    ${button(`${icon("monitor")} Desk Studio`, "desk-open", 'aria-haspopup="dialog"', "button button-light button-sm")}
  </div>`;
  const addSubject = (className) => button(`${icon("plus")} Add Subject`, "subject-create", 'aria-haspopup="dialog"', className);
  const needsSubject = !available && !locked;
  const registry = `<section class="panel subject-panel"><div class="panel-heading"><h2>Subjects</h2>${needsSubject ? "" : addSubject("button button-light")}</div>
    ${subjectRows(data, state, todayData)}
  </section>`;
  return `${heading("Focus Timer", `<time datetime="${state.today}">${dateLabel(state.today, {weekday: "long", month: "long", day: "numeric"})}</time>`)}
    ${sessionFeedback(state)}
    <div class="timer-grid">
      <section class="timer-panel" aria-label="Study timer">
        <div class="timer-options" role="group" aria-label="Timer mode">${options}</div>
        <div class="timer-display" data-timer-state="${faceState}">${phase}</div>
        <div class="timer-console${needsSubject ? " is-setup" : ""}">${subjectSelect}
          ${needsSubject ? `<p class="timer-setup">Choose what to study first.</p>${addSubject("button button-primary")}` : ""}
          <div class="timer-actions">${timerControls(timer, available)}</div>
        </div>
        ${pulseMarkup}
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
  return `${rows ? `<ul class="subject-list">${rows}</ul>` : empty("No subjects yet", "Add a subject to start a study session.")}
    ${retired ? `<details class="archived-subjects"><summary>Archived (${archived.length})</summary><ul class="subject-list">${retired}</ul></details>` : ""}`;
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
  const actions = subject.archived ? [
    button("Restore Subject", "subject-restore", id),
  ] : [
    button("Edit Subject", "subject-edit", id),
    button("Open Mastery Map", "mastery-open", id),
    button(`${icon("arrow-up")} Move Up`, "subject-up", `${id} ${index <= 0 ? "disabled" : ""}`),
    button(`${icon("arrow-down")} Move Down`, "subject-down", `${id} ${index >= active.length - 1 ? "disabled" : ""}`),
    button("Archive Subject", "subject-archive", `${id} ${lock}`),
  ];
  actions.push(button("Permanently Delete", "subject-delete", `${id} ${lock}`, "button button-danger-subtle"));
  return `<div class="subject-management">${actions.join("")}</div>`;
}

const evidenceLabel = confirmation => confirmation === "source" ? "Source verified" : "Recorded from photo";
const metricLabels = {correct: "Correct", wrong: "Incorrect", blank: "Unanswered", total: "Total", completed: "Completed", score: "Score"};

function attemptsTable(data, rows) {
  if (!rows.length) {
    return empty("No imported results yet", "Use the UTBK import guide to record a verified practice result.");
  }
  const body = rows.map(attempt => `<tr><th scope="row">${button(html(attempt.title), "attempt",
    `data-id="${html(attempt.id)}"`, "record-link")}</th>
    <td>${attempt.results.map(row => html(displaySubject(data, row.subjectId, row.subjectName))).join(", ")}</td>
    <td>${dateLabel(attempt.date)}</td>
    <td class="figure-cell">${html(formatResultSummary(attempt.results))}</td>
    <td><span class="evidence">${evidenceLabel(attempt.verification)}</span></td></tr>`).join("");
  return `<div class="table-scroll"><table><thead><tr><th scope="col">Result</th><th scope="col">Subject</th>
    <th scope="col">Date</th><th scope="col">Outcome</th><th scope="col">Evidence</th></tr></thead><tbody>${body}</tbody></table></div>`;
}

function reportVolumes(reports) {
  if (!reports?.length) return "";
  const body = reports.map(report => `<details><summary>${html(report.source)} (${dateLabel(report.startDate)}–${dateLabel(report.endDate)})</summary>
    <ul>${report.categories.map(category => `<li>${html(category.name)} (${plural(category.count, "question", "questions")})</li>`).join("")}</ul></details>`).join("");
  return `<section class="panel volume-panel"><h2>Reported Question Volume</h2>${body}</section>`;
}

export function arcSelect(data, current) {
  const arcs = data.seasons ?? [];
  return `<label><span class="sr-only">Filter by Focus Arc</span><select data-control="arc">
    ${option("all", "All time", current)}${arcs.map(arc => option(arc.id, arc.active ? `${arc.name} (Current)` : arc.name, current)).join("")}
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
  const controls = `<div class="calendar-controls">${button("Focus Arcs", "arcs-manage")}${button("UTBK import guide", "about")}</div>`;
  return `${heading("Progress", "Mastery Maps and verified practice results.", controls)}
    ${masteryMarkup}
    <section class="panel records-panel"><div class="panel-heading"><div><h2>Result History</h2><p>${plural(rows.length, "record", "records")}</p></div>${filter}</div>
    ${attemptsTable(data, rows)}</section>${reportVolumes(data.practiceVolume)}`;
}

export function attemptDetail(data, attempt) {
  return `<p class="detail-meta"><span>${evidenceLabel(attempt.verification)}</span><span>${dateLabel(attempt.date)}</span><span>Duration ${duration(attempt.durationSeconds)}</span></p>
    ${attempt.results.map(row => `<section class="result-detail"><h3>${html(displaySubject(data, row.subjectId, row.subjectName))}</h3><dl class="receipt-data">
      ${Object.entries(metricLabels).map(([key, label]) => `<div><dt>${label}</dt><dd>${number(row[key])}${key === "score" && row.scoreMax != null ? ` / ${number(row.scoreMax)}` : ""}</dd></div>`).join("")}
    </dl></section>`).join("")}`;
}

export function subjectForm(subject) {
  return `<form data-form="subject" data-id="${html(subject?.id)}" class="editor-form">
    <label>Subject name<input name="name" maxlength="100" value="${html(subject?.name)}" placeholder="e.g., Mathematics, Physics, Organic Chemistry" required></label>
    <label>Color<select name="color">${subjectColors.map(color => option(color, subjectColorLabels[color], subject?.color)).join("")}</select></label>
    <p class="form-error" role="alert"></p><button class="button button-primary" type="submit">Save Subject</button></form>`;
}

export function helpMarkup() {
  return `<p class="help-intro">FocusRoom tracks study time for the subjects you add. The <code>utbk-progress</code> AI skill imports verified <strong>UTBK</strong> practice and assessment results from a photo or screenshot.</p>
    <h3 class="help-heading">Step-by-step workflow</h3>
    <ol class="help-steps">
      <li><strong>Capture clear evidence.</strong> Take a PNG, JPEG, or WebP image (up to 8 MB) showing the <strong>UTBK subtest</strong> and at least one <strong>measurable result</strong>, such as correct, incorrect, or unanswered counts, a score, or accuracy.</li>
      <li><strong>Send it to your AI assistant.</strong> Attach the image in a chat with an AI assistant configured with the <code>utbk-progress</code> skill and connected to this running server (with <code>STUDY_IMPORT_TOKEN</code> and Tesseract OCR available), then ask it to record your progress.</li>
      <li><strong>Review the import receipt.</strong> The server re-reads the image via OCR, checks for duplicate files, and returns a <strong>16-character receipt code</strong> with a status: <code>saved</code>, <code>duplicate</code>, <code>review</code>, <code>needs-evidence</code>, or <code>unconfirmed</code>.</li>
      <li><strong>Refresh FocusRoom.</strong> Once the AI reports <code>saved</code>, use <strong>Refresh data</strong> in the top bar. The entry appears in <strong>Progress</strong>, and any new subtest appears in the subject catalog.</li>
    </ol>
    <h3 class="help-heading">Rules &amp; safeguards</h3>
    <ul class="help-rules">
      <li><strong>Automatic subject expansion:</strong> Unlisted subjects are created automatically when valid evidence is saved. If a matching subject is currently archived, the import pauses (<code>review</code>) until you restore it here.</li>
      <li><strong>No duplicate counting:</strong> Uploading an identical image again returns <code>duplicate</code> without inflating stats. Timer-only duration screenshots do not create Progress entries—log study time via <strong>Focus Timer</strong> or <strong>Calendar</strong>.</li>
      <li><strong>Explicit consent for removal:</strong> Study sessions and breaks are always tracked separately. Neither the AI nor the import token can archive or delete subjects; only the website owner can do so through on-screen confirmation.</li>
    </ul>`;
}

export function consentForm(action, id, name, token) {
  const isDelete = action === "subject-delete";
  const isArchive = action === "subject-archive";
  const submitLabel = isDelete ? "Permanently Delete" : isArchive ? "Archive Subject" : "Restore Subject";
  const description = isDelete
    ? "Permanently remove this subject from your catalog? Past sessions and progress records will keep its name for historical reference."
    : isArchive
      ? "Hide this subject from your active list? All past sessions and progress records remain intact, and you can restore it anytime."
      : "Return this subject to your active subject list?";
  const strictFields = isDelete ? `
    <label>Type <strong>${html(name)}</strong> exactly to confirm permanent deletion
      <input name="confirmName" autocomplete="off" placeholder="${html(name)}" required>
    </label>
    <label class="consent-check"><input type="checkbox" name="agreed" required><span>I understand and consent to permanently deleting this subject.</span></label>` : "";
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
  const deleteBtn = session ? button("Delete Session", "session-delete", `data-id="${html(session.id)}"`, "button button-danger-subtle") : "";
  return `<form data-form="session" data-id="${html(session?.id)}" class="editor-form">
    <label>Subject<select name="subjectId" required>${subjectOptions(data, session?.subjectId ?? subjectId)}</select></label>
    <label>Study day<input type="date" name="date" value="${html(defaults.localDate)}" required></label>
    <label>Start time (05:00–04:59 UTC+8)<input type="time" name="startTime" value="${html(defaults.startTime)}" ${session?.kind === "legacy" && !defaults.startTime ? "" : "required"}></label>
    <label>Duration (minutes)<input type="number" name="minutes" min="0.016666" max="1440" step="any" value="${defaults.minutes}" required></label>
    ${session?.kind === "timer" ? '<p class="section-note">Changing the study day, start time, or duration replaces the timer intervals with one manual interval.</p>' : ""}
    <p class="form-error" role="alert"></p>
    <div class="calendar-controls"><button class="button button-primary" type="submit">Save Session</button>${deleteBtn}</div></form>`;
}

export function taskForm(data, subjectId, date, task) {
  const states = [["todo", "To do (○)"], ["half", "In progress (△)"], ["done", "Done (✓)"]];
  return `<form data-form="task" data-id="${html(task?.id)}" class="editor-form">
    <label>Task title<input name="title" maxlength="160" value="${html(task?.title)}" placeholder="e.g., Complete 20 practice problems" required></label>
    <label>Subject<select name="subjectId">${option("", "General", task?.subjectId ?? subjectId ?? "")}${subjectOptions(data, task?.subjectId ?? subjectId)}</select></label>
    <label>Date<input type="date" name="date" value="${html(task?.date ?? date)}" required></label>
    <label>Status<select name="status">${states.map(([k, v]) => option(k, v, task?.status ?? "todo")).join("")}</select></label>
    <p class="form-error" role="alert"></p><button class="button button-primary" type="submit">Save Task</button></form>`;
}

export function ddayForm(dday, today) {
  const deleteBtn = dday ? button("Delete D-Day", "dday-delete", `data-id="${html(dday.id)}"`, "button button-danger-subtle") : "";
  return `<form data-form="dday" data-id="${html(dday?.id)}" class="editor-form">
    <label>Milestone or exam name<input name="title" maxlength="100" value="${html(dday?.title)}" placeholder="e.g., Final Exam" required></label>
    <label>Target date<input type="date" name="date" value="${html(dday?.date ?? today)}" required></label>
    <p class="form-error" role="alert"></p>
    <div class="calendar-controls"><button class="button button-primary" type="submit">Save D-Day</button>${deleteBtn}</div></form>`;
}

export function goalForm(current) {
  return `<form data-form="goal" class="editor-form">
    <label>Daily study goal (minutes, 15–1440)<input type="number" name="dailyGoalMinutes" min="15" max="1440" value="${current?.dailyGoalMinutes ?? 240}" required></label>
    <label>Minimum daily time for streak (minutes, 5–720)<input type="number" name="streakMinMinutes" min="5" max="720" value="${current?.streakMinMinutes ?? 60}" required></label>
    <p class="form-error" role="alert"></p><button class="button button-primary" type="submit">Save Goals</button></form>`;
}

export function customTimerForm(preferences) {
  return `<form data-form="custom-timer" class="editor-form">
    <label>Focus duration (minutes, 1–240)<input type="number" name="customWork" min="1" max="240" value="${preferences.customWork}" required></label>
    <label>Break duration (minutes, 0–180)<input type="number" name="customRest" min="0" max="180" value="${preferences.customRest}" required></label>
    <p class="form-error" role="alert"></p><button class="button button-primary" type="submit">Apply Custom Timer</button></form>`;
}

export function themeForm(preferences) {
  return `<form data-form="theme" class="editor-form">
    <label>Theme<select name="theme">${Object.entries(themeNames).map(([key, value]) => option(key, value, preferences.theme)).join("")}</select></label>
    <label>Accent color<select name="accent">${Object.entries(accentNames).map(([key, value]) => option(key, value, preferences.accent)).join("")}</select></label>
    <span class="editor-label">Stats Metric Order</span>
    <ol class="theme-order">${preferences.order.map((id, index) => `<li>${cards[id]}
      <div>${button(icon("arrow-up"), "card-up", `data-id="${id}" aria-label="Move ${cards[id]} up" ${index === 0 ? "disabled" : ""}`)}
      ${button(icon("arrow-down"), "card-down", `data-id="${id}" aria-label="Move ${cards[id]} down" ${index === preferences.order.length - 1 ? "disabled" : ""}`)}</div></li>`).join("")}</ol>
    <p class="form-error" role="alert"></p>
    <div class="calendar-controls"><button class="button button-primary" type="submit">Save Appearance</button>
    ${button("Reset Defaults", "theme-reset")}${button("Cancel", "close")}</div></form>`;
}
