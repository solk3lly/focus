import {renderSettingsSections} from "./settings-view.mjs";
import {ODD_HOME} from "../core/project-routes.mjs";
import {
  COMMON_TIMEZONES, clockText, dateLabel, duration, studyDuration, formatTimeOffset, getActiveDayStartHour, getActiveTimeZone, shiftDay, timeZoneLabel,
} from "../../shared/data.mjs";
import {
  dayStart, displaySubject, durationsBySubject, findSubject, formatDday, formatResultSummary, indexStudyData,
  numberFormat, percentFormat, primaryDday, streakCount, studyDay, studyFor, studyTimestamp,
  subjectColorLabels, subjectColors,
} from "../../shared/model.mjs";
import {accentNames, appearanceNames, cards} from "../core/preferences.mjs";
import {LOCALE_OPTIONS} from "../core/client-state.mjs";
import {presetDurations, timerReading} from "../core/timer.mjs";
import {arcDateSpan, dailyGoalProgress, dateInSpan, subjectMastery} from "../core/insights.mjs";

const symbols = {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"};
export const html = value => String(value ?? "").replace(/[&<>"']/g, char => symbols[char]);
export const number = value => value == null ? "None" : numberFormat.format(value);
export const percent = value => value == null ? "None" : percentFormat.format(value);
export const plural = (count, singular, many) => `${numberFormat.format(count)} ${count === 1 ? singular : many}`;
const selected = (value, expected) => value === expected ? " selected" : "";
export const checked = condition => condition ? "true" : "false";
export const icon = name => `<svg class="icon" aria-hidden="true" focusable="false"><use href="/icons.svg#${html(name)}"></use></svg>`;
export const taskIcons = {todo: "circle", half: "circle-dashed", done: "check"};
export const taskLabels = {todo: "To do", half: "In progress", done: "Done"};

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

function customPresetMinutes(timer) {
  const {work, rest} = presetDurations({...timer, preset: "custom"});
  return {workMin: Math.round(work / 60000), restMin: Math.round(rest / 60000)};
}

export function timerStatus(timer, reading = timerReading(timer, Date.now())) {
  if (timer.rest) return timer.rest.until != null ? "On timed break" : "On break";
  if (!timer.active) {
    if (timer.preset === "spark5") return "5-minute warm-up · then Flow";
    if (timer.preset === "focus25") return "Sprint · 25m focus, 5m break";
    if (timer.preset === "focus50") return "Deep · 50m focus, 10m break";
    if (timer.preset === "custom") {
      const {workMin, restMin} = customPresetMinutes(timer);
      return `Custom · ${workMin}m focus, ${restMin > 0 ? `${restMin}m break` : "no break"}`;
    }
    return "Flow · count up, no limit";
  }
  if (timer.active.started === null) return "Paused";
  if (reading.sparkPhase === "warmup") return "Warming up";
  if (reading.sparkPhase === "ignited" || timer.preset === "stopwatch") return "In Flow";
  return "Focusing";
}

export function timerControls(timer, available) {
  if (timer.rest) {
    return button("End break", "end-rest", 'data-tooltip="End current break" data-shortcut-key="B" aria-keyshortcuts="b"', "button button-lime");
  }
  if (!timer.active) {
    const startAttrs = `${available ? "" : "disabled "}data-tooltip="Start or pause study timer" data-shortcut-key="S" aria-keyshortcuts="s"`;
    const startBtn = button(`${icon("play")} Start focus`, "timer-toggle", startAttrs, "button button-lime");
    const sparkBtn = timer.preset === "spark5"
      ? ""
      : button(
        `${icon("sparkles")} 5-minute warm-up`,
        "spark-start",
        `${available ? "" : "disabled "}data-tooltip="5 min warm-up into Flow"`,
        "button button-ghost-dark",
      );
    const breakAttrs = 'data-tooltip="Start a study break" data-shortcut-key="B" aria-keyshortcuts="b"';
    const restBtn = button(`Start ${Math.round(timer.nextRest / 60000)} min break`, "start-rest", breakAttrs, "button button-on-dark");
    if (!available) return "";
    return startBtn + (timer.nextRest ? restBtn : sparkBtn);
  }
  const paused = timer.active.started === null;
  const toggleLabel = paused ? "Resume focus" : "Pause focus";
  return button(`${icon(paused ? "play" : "pause")} ${toggleLabel}`, "timer-toggle", 'data-tooltip="Start or pause study timer" data-shortcut-key="S" aria-keyshortcuts="s"', "button button-lime")
    + button("Finish session", "timer-finish", "", "button button-on-dark")
    + `<details class="session-menu"><summary>More</summary>
        ${button("Discard session", "timer-discard", 'aria-haspopup="dialog"', "button button-ghost-dark")}
      </details>`;
}

export function sessionFeedback({lastSession, pending = [], pendingErrors = {}, pendingMessage, storageWarning, syncing, lastSavedStudyDay, lastSavedTopicId, locale}) {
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
    ? `<div class="pending-notice"><span role="status">${syncing ? "Saving…" : html(pendingMessage || `${plural(pending.length, "record", "records")} waiting to sync.`)}</span>
      ${syncing ? "" : button("Retry sync", "sync-pending")}</div>`
    : "";
  const saved = !pending.length && lastSavedStudyDay
    ? `<div class="pending-notice saved-notice"><span role="status">${icon("check")} Session saved</span>
      <div class="calendar-controls">${lastSavedTopicId ? `<a class="button button-primary" href="${ODD_HOME}?view=library&amp;topic=${encodeURIComponent(lastSavedTopicId)}">${locale === "id" ? "Kembali ke topik" : "Return to topic"} ${icon("arrow-up")}</a>` : ""}${lastSavedTopicId ? `<a class="button button-light" href="/?view=mastery#review-${encodeURIComponent(lastSavedTopicId)}">Schedule review</a>` : ""}
        ${lastSession ? button("Reflect","reflect")+button("Add result","practice-add") : ""}
        ${button("Open in Calendar", "calendar-day", `data-day="${html(lastSavedStudyDay)}"`)}</div></div>`
    : "";
  return storageAlert + waiting + blockedRows + saved;
}

function todayPanel(data, state, todayData, index) {
  const subjects = durationsBySubject(data, [todayData], index).filter(([, seconds]) => seconds > 0);
  const {goalSeconds, percent: pct} = dailyGoalProgress(data, todayData.durationSeconds, state.settings ?? state.preferences, state.today);
  const studySeconds = Math.floor(todayData.durationSeconds);
  const streak = streakCount(data, state.today, index);
  return `<section class="panel today-panel" aria-labelledby="today-heading">
    <div class="panel-heading"><h2 id="today-heading">Today</h2></div>
    <div class="today-total">
      <div class="today-total-head"><span>Study time</span><span>${pct === 100 ? "Goal reached" : `${pct}% of goal`}</span></div>
      <strong data-today-total>${studySeconds ? duration(studySeconds) : "0m"}</strong>
      <div class="goal-track" role="progressbar" aria-label="Daily goal progress" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><span class="goal-fill" style="width:${pct}%"></span></div>
      ${button(`${icon("sliders")} Daily goal · ${duration(goalSeconds)}`, "goal-edit", 'aria-haspopup="dialog"', "text-button")}
    </div>
    ${subjects.length ? `<ul class="today-subjects">${subjects.map(([name, seconds, color]) => {
        return `<li>${color ? subjectDot(color) : ""}<span>${html(name)}</span><strong>${duration(seconds)}</strong></li>`;
      }).join("")}</ul>` : ""}
    <dl class="today-ledger">
      <div><dt>Study streak</dt><dd>${plural(streak, "day", "days")}</dd></div>
      <div><dt>Break time</dt><dd>${duration(Math.round(todayData.breakSeconds))}</dd></div>
    </dl>
  </section>`;
}

function todayPlan(data, today, index = null) {
  const tasks = index?.tasksByDay ? (index.tasksByDay.get(today) ?? []) : (data.tasks ?? []).filter(task => task.date === today);
  const done = tasks.filter(task => task.status === "done");
  const preview = [...tasks.filter(task => task.status !== "done"), ...done].slice(0, 3);
  const dday = primaryDday(data.ddays, today);
  const plan = tasks.length
    ? `<ul class="today-plan">${preview.map(task => {
      const statusIcon = Object.hasOwn(taskIcons, task.status) ? taskIcons[task.status] : taskIcons.todo;
      const statusLabel = Object.hasOwn(taskLabels, task.status) ? taskLabels[task.status] : taskLabels.todo;
      return `<li data-status="${html(task.status)}">
      ${icon(statusIcon)}<span class="sr-only">${html(statusLabel)}</span><div class="plan-entry"><strong>${html(task.title)}</strong>
        <small>${studyDuration(data.viewMeta?.taskSeconds?.[task.id])} studied${task.estimateMinutes ? ` · ${Number(task.estimateMinutes)} min planned` : ""}</small>
        <div class="calendar-controls">
          ${task.status==="done" ? "" : button("Start","task-play",`data-id="${html(task.id)}"`,"text-button")+
            button("Done","task-toggle",`data-id="${html(task.id)}" data-status="done"`,"text-button")+
            button("Tomorrow","task-reschedule",`data-id="${html(task.id)}" data-day="${today}"`,"text-button")}
          ${button("Edit","task-edit",`data-id="${html(task.id)}"`,"text-button")}
        </div></div>
    </li>`;
    }).join("")}</ul>`
    : `<p class="today-plan-empty">No tasks planned for today.</p>`;
  return `<section class="panel plan-panel" aria-labelledby="plan-heading">
    <div class="panel-heading"><h2 id="plan-heading">Study plan</h2></div>
    ${tasks.length ? `<p class="plan-count">${done.length} of ${tasks.length} complete</p>` : ""}
    ${plan}
    <div class="calendar-controls">${button("Add task","task-create",`data-day="${today}"`,"text-button")}
      <a class="text-button" href="/?view=mastery#reviews">Review topics${data.viewMeta?.dueCount ? " · "+Number(data.viewMeta.dueCount)+" due" : ""}</a>
      ${!tasks.length && data.subjects.some(s=>!s.archived) ? button("Start a 5-minute warm-up","spark-start","","text-button") : ""}
    </div>
    ${button(`${icon("calendar")} View plan`, "calendar-day", `data-day="${html(today)}" data-calendar-section="plan"`, "text-button")}
    <div class="today-target">${dday
      ? button(`<span>${html(dday.title)}</span><strong>${formatDday(dday.date, today)}</strong>`, "dday-create", `data-id="${html(dday.id)}" aria-haspopup="dialog"`, "target-button")
      : button(`${icon("plus")} Add countdown`, "dday-create", 'aria-haspopup="dialog"', "button button-light button-sm")}
    </div>
  </section>`;
}

export function renderTimer(data, state, pulseMarkup = "", index = null) {
  const {timer} = state;
  const idx = index ?? indexStudyData(data);
  const todayData = studyFor(data, state.today, idx);
  const available = data.subjects.some(subject => !subject.archived);
  const locked = Boolean(timer.active || timer.rest);
  const {workMin, restMin} = customPresetMinutes(timer);
  const customHint = `Custom: ${workMin} min focus, ${restMin > 0 ? `${restMin} min break` : "no break"}`;
  const timerOpts = state.settings ?? {};
  const warmupMinutes = Math.max(1, Math.min(30, Number(timerOpts.sparkWarmupMinutes) || 5));
  const presetsUi = [
    ["stopwatch", "Flow", "Flow: count up with no limit"],
    ["spark5", "Warm-up", `Warm-up: ${warmupMinutes} minutes into Flow`],
    ["focus25", "Sprint", "Sprint: 25 min focus, 5 min break"],
    ["focus50", "Deep", "Deep: 50 min focus, 10 min break"],
    ["custom", "Custom", customHint],
    ...(Array.isArray(timerOpts.timerPresets) ? timerOpts.timerPresets
      .filter(p => p && typeof p.id === "string" && typeof p.name === "string" && p.name.trim())
      .map(p => [p.id, html(p.name), html(`${p.name}: ${p.workMinutes} min focus, ${p.restMinutes > 0 ? `${p.restMinutes} min break` : "no break"}`)]) : []),
  ];
  const options = presetsUi.map(([id, label, hint]) => button(
    label, "timer-preset",
    `data-preset="${html(id)}" aria-pressed="${checked(id === timer.preset)}" aria-label="${hint}" data-tooltip="${hint}"${locked ? " disabled" : ""}`,
    "timer-option",
  )).join("");
  const currentSubjectId = timer.active?.subjectId ?? state.subjectId;
  const currentSubject = findSubject(data, currentSubjectId, idx);
  const reading = timerReading(timer, state.now ?? Date.now(), timerOpts);
  const faceState = timer.rest ? "break" : timer.active ? (timer.active.started === null ? "paused" : "running") : "idle";
  const hasProgress = reading.progress != null && Boolean(timer.active || timer.rest);
  const orbitProgress = hasProgress ? Number(reading.progress.toFixed(4)) : 0;
  const candidateStyle = state.timerStyle ?? timerOpts.timerStyle;
  const timerStyle = ["digits", "ring", "minimal", "split"].includes(candidateStyle) ? candidateStyle : "digits";
  const formattedClock = clockText(reading.seconds);
  const ringCircumference = 2 * Math.PI * 52;
  const ringOffset = Number((ringCircumference * (1 - orbitProgress)).toFixed(2));
  const ringSvg = timerStyle === "ring"
    ? `<svg class="timer-ring" data-timer-ring viewBox="0 0 120 120" aria-hidden="true"><circle class="timer-ring-track" cx="60" cy="60" r="52" fill="none"/><circle class="timer-ring-arc" cx="60" cy="60" r="52" fill="none" stroke-dasharray="${ringCircumference.toFixed(2)}" stroke-dashoffset="${ringOffset}"/></svg>`
    : "";
  const clockMarkup = timerStyle === "split"
    ? `<strong data-timer-clock class="timer-split">${formattedClock.split(":").map(part => `<span class="timer-split-card">${part}</span>`).join('<span class="timer-split-sep" aria-hidden="true">:</span>')}</strong>`
    : `<strong data-timer-clock>${formattedClock}</strong>`;
  const phase = `<div class="timer-face">${ringSvg}<span class="timer-orbit" data-timer-orbit data-has-progress="${hasProgress ? "true" : "false"}" data-progress="${orbitProgress}" style="--orbit-progress:${orbitProgress}" aria-hidden="true"></span>
    ${clockMarkup}
    ${locked ? `<span class="timer-phase"><span data-timer-status>${timerStatus(timer, reading)}</span></span>` : ""}
    </div>`;
  const subjectSelect = !timer.rest && (available || locked) ? `<label class="timer-subject">${currentSubject ? subjectDot(currentSubject.color) : ""}<span class="sr-only">Subject</span>
    <select data-control="subject" aria-label="Subject" ${!available ? "disabled" : ""}>
      ${available || timer.active ? subjectOptions(data, currentSubjectId) : option("", "Add a subject to begin", "")}
    </select></label>` : "";
  const idLocale = state.locale === "id";
  const needsConfirm = state.focusHandoff && !state.focusSubjectConfirmed && !locked;
  const focusHandoff = state.focusHandoff?.verified ? `<section class="focus-handoff" aria-label="Odd Subject">
    <div><strong>${html(state.focusHandoff.topicTitle)}</strong>
      <p>Odd Subject · ${html(state.focusHandoff.subjectTitle)}</p>
      ${locked ? `<small>${idLocale ? "Selesaikan sesi ini dahulu." : "Finish the current session first."}</small>` : ""}
    </div>
    ${button(idLocale ? "Batalkan" : "Cancel", "focus-topic-cancel", "", "button button-light button-sm")}
  </section>` : "";
  const confirmSubject = needsConfirm && available
    ? button(idLocale ? "Gunakan subjek ini" : "Use this subject", "focus-topic-confirm",
      state.focusHandoff.verified && state.subjectId ? "" : "disabled", "button button-lime") : "";
  const customEdit = timer.preset === "custom" && !locked
    ? button("Set custom durations", "custom-timer", "", "button button-light button-sm")
    : "";
  const toolsBar = customEdit ? `<div class="timer-tools">${customEdit}</div>` : "";
  const addSubject = className => button(`${icon("plus")} Add subject`, "subject-create", 'aria-haspopup="dialog"', className);
  const needsSubject = !available && !locked;
  const rows = subjectRows(data, state, todayData, idx);
  const registry = rows.trim() || locked ? `<section class="panel subject-panel">
    <div class="panel-heading"><h2>Subjects</h2>${needsSubject ? "" : addSubject("button button-light")}</div>
    ${rows}
  </section>` : "";
  return `${heading("Study timer", `<time datetime="${state.today}">${dateLabel(state.today, {weekday: "long", month: "long", day: "numeric"})}</time>`)}
    ${sessionFeedback(state)}${focusHandoff}
    ${state.draftFailed ? `<p class="pending-notice" role="alert">Timer changes unsaved. Keep this window open. ${button("Retry","retry-timer")}</p>`:""}
    <div class="timer-grid" data-session="${locked ? "active" : "idle"}">
      <section class="timer-panel" aria-label="Study timer">
        <div class="timer-stage">
          <div class="timer-views">
            ${!locked && available ? button("Session setup","session-setup","","button button-ghost-dark") : ""}
            ${globalThis.focusDesktop ? button("Compact","timer-view",'data-mode="compact"',"button button-ghost-dark") : ""}
            ${button("Fullscreen","timer-view",'data-mode="fullscreen"',"button button-ghost-dark")}
            ${button("Exit","timer-view",'data-mode="normal"',"button button-ghost-dark")}
          </div>
          ${subjectSelect}
          ${timer.active?.intention || state.intention ? `<p class="timer-intention">${html(timer.active?.intention || state.intention)}</p>` : ""}
          ${timer.active?.interruptions ? `<p class="timer-intention">${plural(Number(timer.active.interruptions), "pause", "pauses")}</p>` : ""}
          <div class="timer-display" data-timer-state="${faceState}" data-timer-style="${timerStyle}">${phase}</div>
          <details class="mode-picker"${locked || needsSubject ? " hidden" : ""}>
            <summary><span data-timer-status>${timerStatus(timer, reading)}</span> ${icon("chevron-right")}</summary>
            <div class="timer-options" role="group" aria-label="Timer mode">${options}</div>
            ${!timer.nextRest ? button("Start break", "manual-rest", 'aria-keyshortcuts="b"', "button button-ghost-dark") : ""}
          </details>
          <div class="timer-console${needsSubject ? " is-setup" : ""}">
            ${needsSubject ? `<div class="empty-state"><p>No subjects yet. Add one to start.</p>${addSubject("button button-lime")}</div>` : ""}
            <div class="timer-actions">${confirmSubject || timerControls(timer, available)}</div>
          </div>
        </div>
        <div data-recovery-slot>${pulseMarkup}</div>
        ${toolsBar}
        ${lastSessionMarkup(data, idx)}
      </section>
      <div class="timer-overview side-stack">${todayPanel(data, state, todayData, idx)}${todayPlan(data, state.today, idx)}</div>
      ${registry}
    </div>`;
}

function lastSessionMarkup(data, index = null) {
  let latest = index ? index.latestSession : undefined;
  if (latest === undefined) {
    latest = null;
    for (const session of data.sessions) {
      const end = session.segments?.at(-1)?.[1];
      const timed = Number.isFinite(end);
      let order = end - 1;
      if (!timed) {
        order = dayStart(session.date);
        if (session.startTime) {
          const estimatedEnd = studyTimestamp(session.date, session.startTime) + sessionSeconds(session) * 1000;
          if (Number.isFinite(estimatedEnd)) order = Math.min(estimatedEnd, order + 24 * 3600000 - 1);
        }
      }
      if (Number.isFinite(order) && (!latest || order >= latest.order)) latest = {session, timed, order};
    }
  }
  if (!latest) return "";
  const {session, timed, order} = latest;
  const day = timed ? studyDay(order) : session.date;
  const subject = displaySubject(data, session.subjectId, session.subjectName, index);
  return `<section class="timer-last-session">
    <div><h2>Last session</h2>
    <p><strong>${html(subject)}</strong> <time datetime="${html(day)}">${dateLabel(day, {month: "short", day: "numeric", year: "numeric"})}</time></p></div>
    <div class="timer-last-session-actions">
      <strong class="tabular">${clockText(Math.floor(sessionSeconds(session)))}</strong>
      ${button("Repeat","repeat-session",`data-id="${html(session.id)}"`,"button button-light button-sm")}
      ${button("Edit session", "session-edit", `data-id="${html(session.id)}" aria-haspopup="dialog"`, "button button-light button-sm")}
    </div>
  </section>`;
}

function subjectRows(data, state, todayData, index = null) {
  const active = data.subjects.filter(subject => !subject.archived)
    .sort((a, b) => Number(b.pinned === true) - Number(a.pinned === true));
  const archived = data.subjects.filter(subject => subject.archived);
  const locked = Boolean(state.timer.active || state.timer.rest);
  const context = {data, activeTimer: state.timer.active, locked, todayData, index};
  const rows = active.map(subject => subjectRow(subject, context)).join("");
  const retired = archived.map(subject => subjectRow(subject, context)).join("");
  return `${rows ? `<ul class="subject-list">${rows}</ul>` : ""}
    ${retired ? `<details class="archived-subjects"><summary>Archived, ${archived.length}</summary><ul class="subject-list">${retired}</ul></details>` : ""}`;
}

function subjectRow(subject, ctx) {
  const {data, activeTimer, locked, todayData, index} = ctx;
  const id = `data-id="${html(subject.id)}"`;
  const seconds = todayData.totals.get(subject.id) ?? 0;
  const mastery = subjectMastery(data, subject.id, index);
  const running = subject.id === activeTimer?.subjectId;
  const playing = running && activeTimer.started !== null;
  const actionLabel = playing ? "Pause" : running ? "Resume" : "Start";
  const playBtn = subject.archived ? "" : button(
    icon(playing ? "pause" : "play"),
    "subject-play",
    `${id} aria-label="${actionLabel} timer for ${html(subject.name)}" ${locked && !running ? "disabled" : ""}`,
    `play-button${running ? " is-running" : ""}`,
  );
  const pinned = subject.pinned === true;
  const pinBtn = subject.archived ? "" : button(
    icon("bookmark"), "subject-pin",
    `${id} aria-label="Pin ${html(subject.name)} as favorite" aria-pressed="${checked(pinned)}" data-tooltip="${pinned ? "Unpin favorite" : "Pin as favorite"}"`,
    "icon-button subject-pin-button",
  );
  return `<li class="${running ? "is-active-subject" : ""}">
    <div class="subject-main">${playBtn}<div class="subject-meta"><div class="subject-name">${subjectDot(subject.color)}<strong title="${html(subject.name)}">${html(subject.name)}</strong></div>
    <div class="subject-today"><span>${seconds > 0 ? clockText(seconds) : "No sessions today"}</span>${mastery.total > 0 ? `<span>Mastery ${mastery.percent}%</span>` : ""}</div></div></div>
    <div class="subject-row-actions">${pinBtn}
      ${button(icon("ellipsis"), "subject-manage", `${id} aria-label="Manage ${html(subject.name)}" aria-haspopup="dialog"`, "icon-button subject-menu-button")}
    </div>
  </li>`;
}

export function subjectManagementMarkup(data, state, subject) {
  const id = `data-id="${html(subject.id)}"`;
  const active = data.subjects.filter(row => !row.archived && (row.pinned === true) === (subject.pinned === true));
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
  if (verification === "manual") return "";
  if (verification === "source") return "Source verified";
  return typeof attempt === "object" && hasUserReported(attempt) ? "Photo + confirmed details" : "Recorded from photo";
}

function provenanceSuffix(source) {
  if (source === "user-reported") return ' <span class="provenance-tag">(user-reported)</span>';
  if (source === "derived") return ' <span class="provenance-tag">(derived)</span>';
  return "";
}

const metricLabels = {correct: "Correct", wrong: "Incorrect", blank: "Unanswered", total: "Total", completed: "Completed", score: "Score"};

function attemptsTable(data, rows, index = null) {
  if (!rows.length) {
    if (data.practice.length || data.viewMeta?.hasPractice) return '<p class="section-note">No results match these filters.</p>';
    return empty(
      "No results yet",
      "Record a score or answer counts to start tracking practice.",
      button("Add result", "practice-add", 'aria-haspopup="dialog"', "button button-primary button-sm"),
    );
  }
  const byId = index?.subjectsById ?? new Map((data.subjects ?? []).map(s => [s.id, s]));
  const body = rows.map(attempt => {
    const origin = evidenceLabel(attempt);
    return `<tr>
    <th scope="row">${button(html(attempt.title), "attempt", `data-id="${html(attempt.id)}" aria-haspopup="dialog"`, "record-link")}
      <span class="record-meta">${attempt.results.map(row => html(byId.get(row.subjectId)?.name ?? row.subjectName ?? "No subject")).join(", ")}</span>
      <time class="record-meta"${attempt.date ? ` datetime="${html(attempt.date)}"` : ""}>${dateLabel(attempt.date, {year:"numeric", month:"short", day:"numeric"})}</time>
    </th>
    <td class="figure-cell numeric-col">${html(formatResultSummary(attempt.results))}
      ${origin ? `<span class="evidence">${origin}</span>` : ""}
    </td>
  </tr>`;
  }).join("");
  return `<table class="results-table"><thead><tr><th scope="col">Result</th>
    <th scope="col" class="numeric-col">Outcome</th></tr></thead><tbody>${body}</tbody></table>`;
}

function reportVolumes(reports) {
  if (!reports?.length) return "";
  const body = reports.map(report => `<details><summary>${html(report.source)}, ${dateLabel(report.startDate)} to ${dateLabel(report.endDate)}</summary>
    <ul>${report.categories.map(category => `<li><span>${html(category.name)}</span><strong class="tabular">${plural(category.count, "question", "questions")}</strong></li>`).join("")}</ul></details>`).join("");
  return `<section class="panel volume-panel"><h2>Reported question volume</h2>${body}</section>`;
}

export function arcSelect(data, current, unfilteredLabel = "All time") {
  const arcs = data.seasons ?? [];
  return `<label><span class="sr-only">Filter by Focus arc</span><select data-control="arc">
    ${option("all", unfilteredLabel, current)}${arcs.map(arc => option(arc.id, arc.active ? `${arc.name}, current` : arc.name, current)).join("")}
  </select></label>`;
}

const PAGE_ROWS = 50;

export function historySlice(data, state, index = null) {
  if (data.viewMeta?.view === "progress") {
    return {rows: data.practice, page: data.viewMeta.page, total: data.viewMeta.total};
  }
  const arc = (data.seasons ?? []).find(row => row.id === state.arcId);
  const month = state.historyMonth || "";
  const key = JSON.stringify([state.filter, arc, state.today, month]);
  const cache = index ?? {};
  if (cache.history?.source !== data.practice) {
    // Append to date buckets in source order so equal dates keep their original order.
    const byDate = new Map();
    for (const row of data.practice) {
      const date = row.date ?? "";
      if (!byDate.has(date)) byDate.set(date, []);
      byDate.get(date).push(row);
    }
    const ordered = [];
    for (const date of [...byDate.keys()].sort().reverse()) {
      for (const row of byDate.get(date)) ordered.push(row);
    }
    cache.history = {source: data.practice, ordered};
  }
  const history = cache.history;
  if (history.key !== key) {
    const span = arc && arcDateSpan(arc, state.today);
    history.rows = !month && !span && state.filter === "all" ? history.ordered : history.ordered.filter(row =>
      (!month || row.date?.startsWith(month)) && (!span || dateInSpan(span, row.date))
      && (state.filter === "all" || row.results.some(r => r.subjectId === state.filter)));
    history.key = key;
  }
  const total = history.rows.length;
  const anchor = state.historyAnchor ? history.rows.findIndex(row => row.id === state.historyAnchor) : -1;
  const page = anchor >= 0 ? Math.floor(anchor / PAGE_ROWS)
    : Math.max(0, Math.min(state.historyPage || 0, Math.ceil(total / PAGE_ROWS) - 1));
  return {page, total, rows: history.rows.slice(page * PAGE_ROWS, (page + 1) * PAGE_ROWS)};
}

export function renderProgress(data, state, masteryMarkup = "", index = null) {
  const {page, total, rows} = historySlice(data, state, index);
  const pager = total > PAGE_ROWS ? `<nav class="history-pager" aria-label="Result history pages">
    ${button("Newer", "history-newer", page ? "" : "disabled")}
    <span class="tabular" aria-live="polite">${page * PAGE_ROWS + 1}–${page * PAGE_ROWS + rows.length} of ${total}</span>
    ${button("Older", "history-older", (page + 1) * PAGE_ROWS >= total ? "disabled" : "")}
  </nav>` : "";
  const filter = `<div class="calendar-controls">${arcSelect(data, state.arcId ?? "all")}
    <label><span class="sr-only">Filter by subject</span><select data-control="filter">
      ${option("all", "All subjects", state.filter)}${subjectOptions(data, state.filter, true)}</select></label>
    <label class="history-month"><span>Month</span><input type="month" aria-label="Filter by month" data-control="history-month" value="${html(state.historyMonth || "")}"></label>
    ${state.historyMonth ? button("All months", "history-clear") : ""}</div>`;
  const controls = `<div class="calendar-controls">${button("Focus arcs", "arcs-manage")}${button(`${icon("plus")} Add result`, "practice-add", 'aria-haspopup="dialog"', "button button-primary")}</div>`;
  return `${heading("Progress", "Practice results and subject mastery", controls)}
    <div class="main-stack">
      <section class="panel records-panel"><div class="panel-heading"><div><h2>Result history</h2><p>${plural(total, "record", "records")}</p></div>${filter}</div>
      ${pager}${attemptsTable(data, rows, index)}</section>
      <div data-mastery-slot>${masteryMarkup}</div>
    </div>${reportVolumes(data.practiceVolume)}`;
}

export function attemptDetail(data, attempt) {
  const dateText = `${dateLabel(attempt.date)}${provenanceSuffix(attempt.provenance?.date)}`;
  const durationText = attempt.durationSeconds == null
    ? "Not recorded"
    : `${attempt.durationApproximate ? "~" : ""}${duration(attempt.durationSeconds)}${provenanceSuffix(attempt.provenance?.durationSeconds)}`;
  const titleText = attempt.provenance?.title === "user-reported"
    ? `<p class="detail-subtitle">Activity title: ${html(attempt.title)}${provenanceSuffix(attempt.provenance.title)}</p>`
    : "";
  const origin = evidenceLabel(attempt);
  return `<p class="detail-meta">${origin ? `<span>${origin}</span>` : ""}<span>${dateText}</span><span>Duration ${durationText}</span></p>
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

export function practiceResultForm(data, {id, date, subjectId} = {}) {
  const subjects = data.subjects.filter(subject => !subject.archived);
  const current = subjects.length ? (subjects.some(subject => subject.id === subjectId) ? `subject:${subjectId}` : "") : "new";
  const newSubject = current === "new";
  const countFields = ["correct", "wrong", "blank", "total", "completed"].map(name =>
    `<label>${metricLabels[name]}<input type="number" name="${name}" min="0" max="1000000" step="1" inputmode="numeric"></label>`,
  ).join("");
  return `<form class="editor-form practice-form" data-form="practice-save" data-id="${html(id)}">
    <label>Subject
      <select name="subjectChoice" data-control="practice-subject" required>
        ${subjects.length ? option("", "Select a subject", current) : ""}
        ${subjects.map(subject => option(`subject:${subject.id}`, subject.name, current)).join("")}
        ${option("new", "Add new subject…", current)}
      </select>
    </label>
    <label data-new-subject${newSubject ? "" : " hidden"}>Subject name
      <input type="text" name="newSubjectName" maxlength="100"${newSubject ? " required" : " disabled"}>
    </label>
    <label>Title<input type="text" name="title" maxlength="120" placeholder="e.g., Optics quiz" required></label>
    <div class="practice-fields practice-fields-pair">
      <label>Date<input type="date" name="date" value="${html(date)}" required></label>
      <label>Duration in minutes (optional)<input type="number" name="durationMinutes" min="1" max="16666" step="1" inputmode="numeric"></label>
    </div>
    <fieldset class="practice-metrics" aria-describedby="practice-metrics-hint">
      <legend>Result</legend>
      <p id="practice-metrics-hint">Enter at least one metric. Leave unknown values blank.</p>
      <div class="practice-fields practice-fields-pair">
        <label>Score<input type="number" name="score" min="0" max="1000000" step="any" inputmode="decimal"></label>
        <label>Score scale (optional)<input type="number" name="scoreMax" min="0" max="1000000" step="any" inputmode="decimal"></label>
      </div>
      <div class="practice-fields practice-counts">${countFields}</div>
    </fieldset>
    <p class="form-error" role="alert"></p>
    <button class="button button-primary" type="submit">Save result</button>
  </form>`;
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
  return formatTimeOffset(timestamp);
}

// Five decimal places in minutes round-trip to the nearest millisecond.
const numberForInput = value => String(Number(value.toFixed(5)));

function sessionSeconds(session) {
  if (!session) return 0;
  if (session.segments) return session.segments.reduce((total, [a, b]) => total + (b - a), 0) / 1000;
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

export function studyDayRangeLabel(date) {
  const zone = getActiveTimeZone();
  const startHour = getActiveDayStartHour();
  const openLabel = `${String(startHour).padStart(2, "0")}:00`;
  const closeLabel = `${String((startHour + 23) % 24).padStart(2, "0")}:59`;
  const opening = timeZoneLabel(zone, dayStart(date));
  const closing = timeZoneLabel(zone, dayStart(shiftDay(date, 1)) - 1);
  return opening === closing ? `${openLabel} to ${closeLabel} ${opening}` : `${openLabel} ${opening} to ${closeLabel} ${closing}`;
}

function sessionSubjectOptions(data, session, defaultId) {
  if (session && !findSubject(data, session.subjectId)) {
    const previous = session.subjectName ? ` (${session.subjectName} was removed)` : "";
    return option("", `Choose a subject${previous}`, "") + subjectOptions(data, "");
  }
  return subjectOptions(data, session ? session.subjectId : defaultId);
}

export function sessionForm(data, subjectId, date, session) {
  const defaults = sessionDefaults(session, date);
  const danger = session
    ? `<div class="danger-zone"><h3>Danger zone</h3><div class="calendar-controls">${button("Delete session", "session-delete", `data-id="${html(session.id)}"`, "button button-danger-subtle")}</div></div>`
    : "";
  return `<form data-form="session" data-id="${html(session?.id)}" class="editor-form">
    <label>Subject<select name="subjectId" required>${sessionSubjectOptions(data, session, subjectId)}</select></label>
    <label>Study day<input type="date" name="date" value="${html(defaults.localDate)}" required></label>
    <label>Start time, ${studyDayRangeLabel(defaults.localDate)}<input type="time" name="startTime" value="${html(defaults.startTime)}" ${session?.kind === "legacy" && !defaults.startTime ? "" : "required"}></label>
    <label>Duration in minutes<input type="number" name="minutes" min="0.016666" max="1440" step="any" value="${defaults.minutes}" required></label>
    ${session?.kind === "timer" ? '<p class="section-note">Changing the study day, start time, or duration replaces timer intervals with one manual interval.</p>' : ""}
    <p class="form-error" role="alert"></p>
    <div class="calendar-controls"><button class="button button-primary" type="submit">Save session</button>${button("Cancel", "close")}</div>
    ${danger}</form>`;
}

export function pendingSessionForm(data, command, date) {
  const defaults = sessionDefaults(command, date);
  return `<form data-form="pending-session" data-id="${html(command.id)}" class="editor-form">
    <p class="section-note">Changing the subject keeps all recorded intervals. Changing the study day, start time, or duration replaces them with one interval.</p>
    <label>Subject<select name="subjectId" required>${sessionSubjectOptions(data, command)}</select></label>
    <label>Study day<input type="date" name="date" value="${html(defaults.localDate)}" required></label>
    <label>Start time, ${studyDayRangeLabel(defaults.localDate)}<input type="time" name="startTime" value="${html(defaults.startTime)}" required></label>
    <label>Duration in minutes<input type="number" name="minutes" min="0.016666" max="720" step="any" value="${defaults.minutes}" required></label>
    <p class="form-error" role="alert"></p>
    <div class="calendar-controls">
      <button class="button button-primary" type="submit">Update and retry</button>
      ${button("Discard pending", "pending-discard", `data-id="${html(command.id)}"`, "button button-danger-subtle")}
      ${button("Cancel", "close")}
    </div></form>`;
}

export function taskForm(data, subjectId, date, task, topics = []) {
  const currentSubjectId = (task ? task.subjectId : subjectId) ?? "";
  const states = [["todo", "To do"], ["half", "In progress"], ["done", "Done"]];
  return `<form data-form="task" data-id="${html(task?.id)}" class="editor-form">
    <label>Task title<input name="title" maxlength="160" value="${html(task?.title)}" placeholder="Complete 20 practice problems" required></label>
    <label>Subject<select name="subjectId">${option("", "General", currentSubjectId)}${subjectOptions(data, currentSubjectId)}</select></label>
    <label>Estimated minutes<input type="number" name="estimateMinutes" min="1" max="1440" value="${html(task?.estimateMinutes)}"></label>
    ${topics.length || task?.topicId ? `<label>Odd Subject topic<select name="topicId">${option("","No topic",task?.topicId || "")}
      ${task?.topicId && !topics.some(row=>row.id===task.topicId) ? option(task.topicId,"Current topic",task.topicId) : ""}
      ${topics.map(row=>option(row.id,row.subjectTitle+" · "+row.title,task?.topicId)).join("")}</select></label>` : ""}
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
  const currentTz = current?.timeZone || getActiveTimeZone();
  const hasCurrent = COMMON_TIMEZONES.some(([zone]) => zone === currentTz);
  const zones = hasCurrent ? COMMON_TIMEZONES : [[currentTz, `${currentTz} (${timeZoneLabel(currentTz)})`], ...COMMON_TIMEZONES];
  return `<form data-form="goal" class="editor-form">
    <label>Daily study goal in minutes, 15 to 1440<input type="number" name="dailyGoalMinutes" min="15" max="1440" value="${current?.dailyGoalMinutes ?? 240}" required></label>
    <label>Minimum daily study for streak in minutes, 5 to 720<input type="number" name="streakMinMinutes" min="5" max="720" value="${current?.streakMinMinutes ?? 60}" required></label>
    <label><span class="field-label-inline">${icon("globe")}Study time zone</span>
      <select name="timeZone">${zones.map(([zone, label]) => option(zone, label, currentTz)).join("")}</select>
    </label>
    <p class="section-note">Your Focus study day runs from 05:00 to 04:59 in the selected time zone.</p>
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

export function metricOrderMarkup(order) {
  return order.map((id, index) => `<li><span>${html(cards[id])}</span>
      <div>${button(icon("arrow-up"), "card-up", `data-id="${html(id)}" aria-label="Move ${html(cards[id])} up" ${index === 0 ? "disabled" : ""}`, "icon-button")}
      ${button(icon("arrow-down"), "card-down", `data-id="${html(id)}" aria-label="Move ${html(cards[id])} down" ${index === order.length - 1 ? "disabled" : ""}`, "icon-button")}</div></li>`).join("");
}

export function themeForm(preferences, context = {}) {
  const currentAppearance = preferences.appearance ?? "auto";
  const currentAccent = preferences.accent ?? "spruce";
  const order = preferences.order ?? Object.keys(cards);
  const paceEcho = preferences.paceEcho !== false;
  const desktop = Boolean(context.desktop ?? globalThis.focusDesktop);
  const accountMode = Boolean(context.accountMode);
  const currentLocale = context.locale || "en-GB";
  const customWork = context.customWork ?? preferences.customWork ?? 45;
  const customRest = context.customRest ?? preferences.customRest ?? 10;
  const goalSummary = context.settings
    ? `${numberFormat.format(context.settings.dailyGoalMinutes ?? 240)} min goal, ${numberFormat.format(context.settings.streakMinMinutes ?? 60)} min streak`
    : "Daily goal, streak minimum, and time zone";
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
  const localeSelect = accountMode ? `<label class="settings-field"><span class="editor-label">App language</span>
      <select name="locale" data-control="settings-locale">${LOCALE_OPTIONS.map(([code, label]) => option(code, label, currentLocale)).join("")}</select>
      <span class="section-note">Applies to Odd Subject, sign-in, notifications, and desktop settings. Focus views stay in English.</span></label>` : "";
  const autoBreakRow = accountMode ? `<label class="switch">
      <input class="switch__input" type="checkbox" name="autoBreak" data-control="auto-break"${context.autoBreak ? " checked" : ""}>
      <span class="switch__track" aria-hidden="true"></span>
      <span>Auto-start suggested break after saving a session</span>
    </label>` : "";
  const shortcutsRow = `<div class="settings-row">
      <label class="switch">
        <input class="switch__input" type="checkbox" data-control="shortcuts-enabled-settings"${context.shortcutsEnabled === false ? "" : " checked"}>
        <span class="switch__track" aria-hidden="true"></span>
        <span>Enable single-key shortcuts</span>
      </label>
      ${button("View shortcuts", "shortcuts-open", 'aria-haspopup="dialog"', "button button-light button-sm")}
    </div>`;
  const warnLabel = desktop
    ? "Warn before reloading or leaving Focus while timer is running"
    : "Warn before closing tab while timer is running";
  const warnNote = desktop
    ? '<span class="section-note">Closing the window hides Focus to the system tray. Quitting from the tray always waits for pending saves.</span>'
    : "";
  const desktopSections = desktop ? `
    <fieldset class="settings-section">
      <legend>Notifications</legend>
      <focus-preferences section="notifications"></focus-preferences>
    </fieldset>
    <fieldset class="settings-section">
      <legend>Desktop app &amp; updates</legend>
      <focus-preferences section="startup"></focus-preferences>
      <focus-desktop-settings></focus-desktop-settings>
    </fieldset>` : "";
  const accountSection = accountMode ? `
    <fieldset class="settings-section">
      <legend>Account</legend>
      <div class="settings-row">
        <span class="settings-account">${icon("mail")}<span>${html(context.email || "Signed in")}</span></span>
        ${button("Sign out", "account-signout", "", "button button-light button-sm")}
      </div>
    </fieldset>` : "";
  return `<form data-form="theme" class="editor-form settings-form">
    <input type="hidden" name="appearance" value="${html(currentAppearance)}">
    <input type="hidden" name="accent" value="${html(currentAccent)}">
    <fieldset class="settings-section">
      <legend>Appearance &amp; language</legend>
      <div class="settings-field">
        <span class="editor-label">Appearance mode</span>
        <div class="calendar-controls" role="radiogroup" aria-label="Appearance mode">${modeButtons}</div>
      </div>
      <div class="settings-field">
        <span class="editor-label">Accent color</span>
        <div class="accent-swatches" role="radiogroup" aria-label="Accent color">${accentButtons}</div>
      </div>
      ${localeSelect}
    </fieldset>
    <fieldset class="settings-section">
      <legend>Study goals &amp; timer</legend>
      <div class="settings-row">
        <div><strong>Study goals &amp; time zone</strong><p class="section-note">${html(goalSummary)}</p></div>
        ${button("Edit goals", "goal-edit", 'aria-haspopup="dialog"', "button button-light button-sm")}
      </div>
      <div class="settings-row">
        <div><strong>Default custom timer</strong><p class="section-note">${numberFormat.format(customWork)} min focus, ${numberFormat.format(customRest)} min break</p></div>
        ${button("Edit durations", "custom-timer", 'aria-haspopup="dialog"', "button button-light button-sm")}
      </div>
      ${autoBreakRow}
    </fieldset>
    <fieldset class="settings-section">
      <legend>Stats &amp; display</legend>
      <label class="switch">
        <input class="switch__input" type="checkbox" name="paceEcho" data-control="pace-echo-draft"${paceEcho ? " checked" : ""}>
        <span class="switch__track" aria-hidden="true"></span>
        <span>Show previous 7-day comparison (Pace echo)</span>
      </label>
      <div class="settings-field">
        <span class="editor-label">Stats metric order</span>
        <ol class="theme-order" data-theme-order>${metricOrderMarkup(order)}</ol>
      </div>
    </fieldset>
    <fieldset class="settings-section">
      <legend>Controls &amp; safeguards</legend>
      ${shortcutsRow}
      <label class="switch">
        <input class="switch__input" type="checkbox" name="warnOnClose" data-control="warn-on-close"${preferences.warnOnClose ? " checked" : ""}>
        <span class="switch__track" aria-hidden="true"></span>
        <span>${warnLabel}</span>
      </label>
      ${warnNote}
    </fieldset>
    ${desktopSections}
    ${context.resolved?renderSettingsSections({...context,quickControls:true}):""}
    <fieldset class="settings-section">
      <legend>Data &amp; backup</legend>
      <div class="calendar-controls">${button("Backup to database", "backup-db")}${button("Restore backup", "restore-backup")}</div>
    </fieldset>
    ${accountSection}
    <p class="form-error" role="alert"></p>
    <div class="settings-footer">
      <p class="section-note">Changes to language, break, shortcuts, notifications, and desktop controls apply immediately.</p>
      <div class="calendar-controls">
        <button class="button button-primary" type="submit">Save settings</button>
        ${button("Reset display defaults", "theme-reset")}
        ${button("Cancel", "close")}
      </div>
    </div></form>`;
}

function passwordInput(name, labelText, {autocomplete = "current-password", placeholder = "", minLength = null} = {}) {
  const minAttr = minLength ? ` minlength="${minLength}" maxlength="128"` : "";
  return `<label><span class="field-label-inline">${icon("lock")}${labelText}</span>
    <span class="password-field">
      <input type="password" name="${html(name)}" autocomplete="${html(autocomplete)}" placeholder="${html(placeholder)}"${minAttr} required>
      <button class="icon-button password-toggle" type="button" data-action="toggle-password" aria-label="Show password" aria-pressed="false">${icon("eye")}</button>
    </span>
  </label>`;
}

const AUTH_COPY = {
  signin: {
    heading: "Welcome back",
    lead: "Sign in to resume your study session.",
  },
  signup: {
    heading: "Create your account",
    lead: "Use the same account for Focus and Odd Subject.",
  },
};

export function renderAccountAuth({mode = "signin", email = "", error = "", notice = ""} = {}) {
  const safeMode = Object.hasOwn(AUTH_COPY, mode) ? mode : "signin";
  const copy = AUTH_COPY[safeMode];
  const emailField = `<label><span class="field-label-inline">${icon("mail")}Email</span>
    <input type="email" name="email" autocomplete="email" value="${html(email)}" placeholder="you@example.com" required></label>`;
  const passwordHint = '<p class="auth-hint">Minimum 8 characters. Letters only, numbers only, or any mix with symbols are all allowed.</p>';
  const noticeBox = notice ? `<div class="auth-notice" role="status">${icon("check")}<span>${html(notice)}</span></div>` : "";
  let formMarkup = "";
  let footerMarkup = "";
  if (safeMode === "signin") {
    formMarkup = `<form data-form="account-signin" class="editor-form">
      ${emailField}
      ${passwordInput("password", "Password", {autocomplete: "current-password", placeholder: "Enter your password"})}
      <p class="form-error" role="alert">${html(error)}</p>
      <button class="button button-primary auth-submit" type="submit">Sign in</button>
    </form>`;
    footerMarkup = `<p class="auth-switch">New to Focus? ${button("Create an account", "auth-mode", 'data-mode="signup"', "text-button")}</p>`;
  } else if (safeMode === "signup") {
    formMarkup = `<form data-form="account-signup" class="editor-form">
      ${emailField}
      ${passwordInput("password", "Password", {autocomplete: "new-password", placeholder: "At least 8 characters", minLength: 8})}
      ${passwordInput("confirmPassword", "Confirm password", {autocomplete: "new-password", placeholder: "Re-enter your password", minLength: 8})}
      ${passwordHint}
      <p class="form-error" role="alert">${html(error)}</p>
      <button class="button button-primary auth-submit" type="submit">Create account</button>
    </form>`;
    footerMarkup = `<p class="auth-switch">Already have an account? ${button("Sign in", "auth-mode", 'data-mode="signin"', "text-button")}</p>`;
  }

  return `<section class="auth-shell" aria-labelledby="auth-heading">
    <div class="auth-panel">
      <div class="auth-panel-head">
        <h1 id="auth-heading">${copy.heading}</h1>
        <p>${copy.lead}</p>
      </div>
      ${noticeBox}
      ${formMarkup}
      ${footerMarkup}
    </div>
  </section>`;
}
