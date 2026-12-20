import {
  clockLabel, dateLabel, dateRange, daysInMonthOf, duration, studyDuration, formatTimeOffset, formatTimeWithSecondsOffset,
  getActiveTimeZone, monthGrid, shiftDay, shiftMonth, studyDayClockOffset, timeZoneLabel,
} from "../../shared/data.mjs";
import {
  bestStreakCount, datesInPeriod, dayStart, displaySubject, durationsBySubject, findSubject,
  formatDday, goalForDay, heatmapLevel, heatmapThresholds, indexStudyData, streakCount,
  studyFor, subjectColors, timelineBlocks,
} from "../../shared/model.mjs";
import {
  arcDateSpan, dailyGoalProgress, practiceCount, formatSpanLabel, rangeSummary, weekOverWeek,
} from "../core/insights.mjs";
import {cards} from "../core/preferences.mjs";
import {renderWeekCalendar, resolveSubjectVisual} from "./week-calendar.mjs";
import {arcSelect, button, checked, empty, heading, html, icon, number, option, percent, plural, studyDayRangeLabel, subjectDot, taskIcons, taskLabels} from "./views.mjs";

const weekdayLabels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const sundayWeekdayLabels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const weekdayHeaders = weekStart => {
  const start = [0, 1, 6].includes(Number(weekStart)) ? Number(weekStart) : 1;
  return Array.from({length: 7}, (_, i) => sundayWeekdayLabels[(start + i) % 7]);
};
const sessionKinds = {manual: "Manual", timer: "Timer", legacy: "Imported"};
const studyDayMinutes = 24 * 60;
const targetMinutes = 48;
const clockOffset = minutes => studyDayClockOffset(minutes);
const dayLabel = {weekday: "long", month: "long", day: "numeric", year: "numeric"};

function categoriesPanel(data, days, emptyAction, index = null, durationFormat = "compact") {
  const subjects = durationsBySubject(data, days, index);
  const total = subjects.reduce((sum, [, seconds]) => sum + seconds, 0);
  const list = subjects.map(([name, seconds, color]) => {
    const share = total ? seconds / total : 0;
    return `<li data-color="${subjectColors.includes(color) ? color : "hijau"}">
      <div class="category-row"><span>${subjectDot(color)}${html(name)}</span>
        <strong class="tabular">${duration(seconds, durationFormat)} <small>${percent(share)}</small></strong></div>
      <div class="category-track" aria-hidden="true"><span style="width:${share * 100}%"></span></div>
    </li>`;
  }).join("");
  return `<section class="panel category-panel"><div class="panel-heading"><h2>Time by subject</h2></div>
    ${list ? `<ul class="category-list">${list}</ul>` : empty("No study time recorded", "Start a focus timer or log a study session to see your subject breakdown.", emptyAction)}</section>`;
}

function heatmapDuration(seconds) {
  const remainder = Math.floor(seconds % 60);
  return seconds >= 60 && remainder ? `${duration(seconds)} ${remainder}s` : duration(seconds);
}

function monthHeatmap(data, state, index) {
  const prefs = state.settings ?? state.preferences ?? {};
  const weekStart = [0, 1, 6].includes(Number(prefs.weekStart)) ? Number(prefs.weekStart) : 1;
  const calendarDay = state.calendarDay ?? state.today;
  const goalMinutes = data.settings?.dailyGoalMinutes ?? 240;
  const thresholds = heatmapThresholds(goalMinutes);
  const {t1, t2, t3} = thresholds;
  const taskDates = index?.taskDates ?? new Set((data.tasks ?? []).map(row => row.date));
  const durations = index?.durationByDay;
  let monthTotal = 0;
  const buttons = monthGrid(calendarDay, weekStart).map(({day, inMonth}) => {
    const durationSeconds = durations ? (durations.get(day) ?? 0) : studyFor(data, day, index).durationSeconds;
    const dayOff = index ? index.dayOffSet.has(day) : (data.dayOffs ?? []).includes(day);
    if (inMonth) monthTotal += durationSeconds;
    const today = day === state.today;
    const hasTasks = taskDates.has(day);
    const dayGoal = goalForDay(data.settings, prefs, day);
    const study = heatmapDuration(durationSeconds);
    const minutes = Math.floor(durationSeconds / 60);
    const shortTime = minutes ? `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}` : "&lt;1m";
    const label = [dateLabel(day, dayLabel), `${study} studied`, dayOff && "Day off", hasTasks && "Study plan tasks"].filter(Boolean).join(", ");
    return `<button type="button" class="calendar-date${inMonth ? "" : " is-outside"}" data-action="calendar-day" data-day="${day}"
      data-heat="${heatmapLevel(durationSeconds, dayGoal, dayGoal === goalMinutes ? thresholds : null)}" aria-pressed="${checked(calendarDay === day)}"${today ? ' aria-current="date"' : ""}
      aria-label="${html(label)}" title="${html(label)}">
      <span class="calendar-date-head"><strong>${Number(day.slice(8))}</strong>${hasTasks ? '<span class="calendar-task-dot" aria-hidden="true"></span>' : ""}</span>
      ${dayOff ? '<span class="calendar-day-off">Off</span>' : ""}
      ${durationSeconds ? `<small aria-hidden="true">${shortTime}</small>` : ""}
    </button>`;
  }).join("");
  const headers = weekdayHeaders(weekStart).map(day => `<span>${day}</span>`).join("");
  const [low, goal, high] = [t1, t2, t3].map(heatmapDuration);
  const legend = ["0", `under ${low}`, `${low} to ${goal}`, `${goal} to ${high}`, `${high} or more`].map((label, level) =>
    `<span><i data-heat="${level}" aria-hidden="true"></i>${label}</span>`).join("");
  const month = dateLabel(calendarDay, {month: "long", year: "numeric"});
  return `<section class="panel calendar-month${state.calendarPickerOpen ? " is-open" : ""}" id="calendar-month-picker" aria-label="Study heatmap for ${month}">
    <div class="panel-heading calendar-month-heading"><div><h2>${month}</h2><p>${duration(monthTotal, prefs.durationFormat)} studied</p></div>
      <div class="calendar-controls">
        ${button(icon("chevron-left"), "previous-month", 'aria-label="Previous month"', "button button-light calendar-icon-button")}
        ${button(icon("chevron-right"), "next-month", 'aria-label="Next month"', "button button-light calendar-icon-button")}
      </div>
    </div>
    <div class="calendar-weekdays" aria-hidden="true">${headers}</div>
    <div class="calendar-dates">${buttons}</div>
    <div class="calendar-heat-legend" aria-label="Study intensity scale">${legend}</div>
  </section>`;
}

function blockTime(block, session, timeFormat = "24h") {
  if (session.kind === "legacy") return session.startTime ?? "";
  if ((timeFormat === "12h" || timeFormat === "system") && block.startMs != null && block.endMs != null) {
    return `${clockLabel(block.startMs, timeFormat)} to ${clockLabel(block.endMs, timeFormat)}`;
  }
  const start = block.startMs != null ? formatTimeWithSecondsOffset(block.startMs) : clockOffset(block.startMin);
  const end = block.endMs != null ? formatTimeWithSecondsOffset(block.endMs) : clockOffset(block.endMin);
  return start.slice(0, 5) === end.slice(0, 5) ? `${start} to ${end}` : `${start.slice(0, 5)} to ${end.slice(0, 5)}`;
}

const proportion = (value, total = studyDayMinutes) => `${(100 * value / total).toFixed(6)}%`;

function eventPositions(blocks, totalMinutes = studyDayMinutes) {
  const groups = [];
  let group;
  for (const block of blocks) {
    const start = Math.min(block.startMin, totalMinutes - targetMinutes);
    const end = Math.max(block.endMin, start + targetMinutes);
    if (!group || start >= group.end) {
      group = {end, lanes: [], events: []};
      groups.push(group);
    }
    group.end = Math.max(group.end, end);
    const freeLane = group.lanes.findIndex(until => until <= start);
    const lane = freeLane === -1 ? group.lanes.length : freeLane;
    group.lanes[lane] = end;
    group.events.push({block, start, end, lane});
  }
  return groups.flatMap(({lanes, events}) => events.map(({block, start, end, lane}) => {
    const span = end - start;
    const style = [
      `--event-start:${proportion(start, totalMinutes)}`, `--event-span:${proportion(span, totalMinutes)}`,
      `--event-left:${proportion(lane, lanes.length)}`, `--event-width:${proportion(1, lanes.length)}`,
      `--marker-start:${proportion(block.startMin - start, span)}`,
      `--marker-span:${proportion(block.endMin - block.startMin, span)}`,
    ].join(";");
    return {block, style};
  }));
}

function sessionEvent(data, session, block, style, index = null, prefs = {}) {
  const subject = findSubject(data, session.subjectId, index);
  const {subjectName, color} = block ?? {
    subjectName: displaySubject(data, session.subjectId, session.subjectName, index),
    color: subject?.color,
  };
  const visual = resolveSubjectVisual(subject, prefs.subjectVisuals);
  const safeColor = subjectColors.includes(color) ? color : "ungu";
  const when = block ? blockTime(block, session, prefs.timeFormat) : "";
  const length = duration(block?.durationSeconds ?? session.durationSeconds ?? 0, prefs.durationFormat);
  const kind = sessionKinds[session.kind] ?? "Session";
  const label = [subjectName, when, length, kind].filter(Boolean).join(", ");
  const accentStyle = visual.colorHex ? `--task-accent:${visual.colorHex}` : "";
  const combinedStyle = [style, accentStyle].filter(Boolean).join(";");
  const iconMarkup = visual.icon ? icon(visual.icon) : "";
  return `<li class="calendar-event" data-color="${safeColor}"${combinedStyle ? ` style="${combinedStyle}"` : ""}>
    ${button(`<strong class="calendar-event-subject">${iconMarkup}${html(subjectName)}</strong>
      <span class="calendar-event-when">${when ? html(when) : kind}</span>
      <span class="calendar-event-duration tabular">${length}</span>`,
      "session-detail", `data-id="${html(session.id)}"${block ? ` data-segment="${block.startMin}"` : ""} aria-haspopup="dialog" aria-label="${html(label)}" title="${html(label)}"`, "calendar-event-button")}
  </li>`;
}

function breaksSection(day, prefs = {}) {
  if (!day.breaks?.length) return "";
  const origin = dayStart(day.date);
  const cutoff = dayStart(shiftDay(day.date, 1));
  const timeFmt = prefs.timeFormat ?? "24h";
  const durFmt = prefs.durationFormat ?? "compact";
  const fmtMs = ms => (timeFmt === "12h" || timeFmt === "system") ? clockLabel(ms, timeFmt) : formatTimeOffset(ms);
  const rows = day.breaks.map(row => {
    const first = row.segments?.[0]?.[0];
    const last = row.segments?.at(-1)?.[1];
    const when = first != null && last != null
      ? `${fmtMs(Math.max(first, origin))} to ${fmtMs(Math.min(last, cutoff))}`
      : "Break";
    const length = duration(Math.round(row.durationSeconds ?? 0), durFmt);
    return `<li class="calendar-break-row">
      <div><strong>${row.kind === "manual" ? "Manual break" : "Timed break"}</strong><small class="tabular">${html(when)} · ${length}</small></div>
      ${button(icon("x"), "break-delete", `data-id="${html(row.id)}" aria-label="Delete break (${html(when)}, ${length})"`, "icon-button button-danger-subtle")}
    </li>`;
  }).join("");
  return `<section class="calendar-breaks" aria-label="Recorded breaks"><h3>Recorded breaks</h3><ul class="calendar-break-list">${rows}</ul></section>`;
}

function timelineAxisTicks(origin, end, timeFormat = "24h") {
  const totalMinutes = Math.max(60, Math.round((end - origin) / 60000));
  const ticks = [];
  const labelFor = ms => (timeFormat === "12h" || timeFormat === "system") ? clockLabel(ms, timeFormat) : formatTimeOffset(ms);
  for (let offset = 0; offset <= totalMinutes; offset += 30) {
    const ms = origin + offset * 60000;
    const raw = formatTimeOffset(ms);
    const hh = Number(raw.slice(0, 2));
    const mm = Number(raw.slice(3, 5));
    const isBoundary = offset === 0 || offset === totalMinutes;
    if (!isBoundary && (mm !== 0 || (hh !== 0 && hh % 2 === 0))) continue;
    ticks.push({offset, label: labelFor(ms), midnight: !isBoundary && hh === 0 && mm === 0});
  }
  if (ticks.at(-1)?.offset !== totalMinutes) {
    ticks.push({offset: totalMinutes, label: labelFor(end), midnight: false});
  }
  return ticks;
}

function timelinePanel(data, day, state, index = null) {
  const origin = dayStart(day.date);
  const end = dayStart(shiftDay(day.date, 1));
  const dayMinutes = Math.max(60, (end - origin) / 60000);
  const blocks = timelineBlocks(data, day, index);
  const byId = new Map(day.sessions.map(session => [session.id, session]));
  const withTime = new Set(blocks.map(block => block.id));
  const prefs = state.settings ?? state.preferences ?? {};
  const timed = eventPositions(blocks, dayMinutes).map(({block, style}) => sessionEvent(data, byId.get(block.id), block, style, index, prefs)).join("");
  const untimed = day.sessions.filter(session => !withTime.has(session.id)).map(session => sessionEvent(data, session, null, "", index, prefs)).join("");
  const marks = timelineAxisTicks(origin, end, prefs.timeFormat)
    .map(({offset, label, midnight}) => `<span class="calendar-axis-tick${midnight ? " calendar-midnight" : ""}" style="--tick-start:${proportion(offset, dayMinutes)}">${html(label)}</span>`)
    .join("");
  const nowMs = state.now ?? Date.now();
  const nowMin = (nowMs - origin) / 60000;
  const hasNowLine = Boolean(timed && day.date === state.today && nowMin >= 0 && nowMin <= dayMinutes);
  const nowLine = hasNowLine
    ? `<div class="calendar-now-line" style="--now-start:${proportion(nowMin, dayMinutes)}" aria-hidden="true"><span>Now</span></div>`
    : "";
  const timedList = timed ? `<ol class="calendar-events" aria-label="Timed study sessions">${timed}</ol>` : "";
  const untimedList = untimed ? `<section class="calendar-untimed"><h3>Untimed sessions</h3>
    <ul class="calendar-events">${untimed}</ul></section>` : "";
  const addAction = button(`${icon("plus")} Add session`, "session-create", 'aria-haspopup="dialog"', "button button-primary button-sm");
  const emptyTimeline = empty(
    untimed ? "No timed sessions" : "No sessions logged",
    untimed ? "Log a session with a start time or use Timer to show blocks on the timeline." : "Completed timers and manual sessions appear here.",
    addAction,
  );
  return `<section class="panel calendar-day" aria-labelledby="calendar-day-heading">
    <div class="panel-heading calendar-day-heading"><div>
      <h2 id="calendar-day-heading"><span class="calendar-wide-title">Study timeline</span><span class="calendar-narrow-title">Agenda</span></h2>
      <p class="calendar-day-context"><span>${studyDayRangeLabel(day.date)}</span>${day.dayOff ? '<span class="day-off-label">Day off</span>' : ""}</p></div>
      ${button(day.dayOff ? "Remove day off" : "Mark day off", "dayoff-toggle", `data-day="${day.date}"`)}</div>
    <dl class="calendar-totals"><div><dt>Study</dt><dd class="tabular">${duration(day.durationSeconds ?? 0, prefs.durationFormat)}</dd></div>
      <div><dt>Breaks</dt><dd class="tabular">${duration(day.breakSeconds ?? 0, prefs.durationFormat)}</dd></div></dl>
    <div class="calendar-schedule${timed ? "" : " is-empty"}${untimed ? " has-untimed" : ""}${hasNowLine ? " has-now" : ""}" data-start-hour="${Number.isInteger(prefs.calendarStartHour) ? prefs.calendarStartHour : 5}">
      ${timed ? `<div class="calendar-schedule-frame"><div class="calendar-axis" aria-hidden="true">${marks}${nowLine}</div>${timedList}</div>` : `<div class="calendar-axis" aria-hidden="true">${marks}${nowLine}</div>${emptyTimeline}`}
    </div>
    ${untimedList}
    ${breaksSection(day, prefs)}
  </section>`;
}

export function sessionDetailMarkup(data, date, id, index = null, prefs = {}) {
  const day = studyFor(data, date, index);
  const session = day.sessions.find(item => item.id === id);
  if (!session) return null;
  const {context} = session;
  const noteText = context?.note || session.note || "";
  const notes = context
    ? [context.intention, noteText, plural(Number(context.interruptions || 0), "pause", "pauses")]
    : (noteText ? [noteText] : []);
  const reflection = context?.reflection;
  const responses = reflection ? [reflection.difficulty, reflection.understanding, reflection.next] : [];
  const color = findSubject(data, session.subjectId, index)?.color;
  const name = displaySubject(data, session.subjectId, session.subjectName, index);
  const blocks = timelineBlocks(data, {...day, sessions: [session]}, index);
  const zone = getActiveTimeZone();
  const timeFmt = prefs.timeFormat ?? "24h";
  const durFmt = prefs.durationFormat ?? "compact";
  const times = blocks.map(block => {
    const startZone = timeZoneLabel(zone, block.startMs);
    const endZone = timeZoneLabel(zone, block.endMs ?? block.startMs);
    const when = startZone === endZone
      ? `${blockTime(block, session, timeFmt)} ${startZone}`
      : `${(timeFmt === "12h" || timeFmt === "system") ? clockLabel(block.startMs, timeFmt) : formatTimeOffset(block.startMs)} ${startZone} to ${(timeFmt === "12h" || timeFmt === "system") ? clockLabel(block.endMs, timeFmt) : formatTimeOffset(block.endMs)} ${endZone}`;
    return `<li><span>${html(when)}</span><strong class="tabular">${duration(block.durationSeconds ?? 0, durFmt)}</strong></li>`;
  }).join("");
  return `<div class="calendar-session-detail">
    <h3>${subjectDot(color)}${html(name)}</h3>
    ${[notes, responses].map(parts => parts.filter(Boolean).join(" · ")).filter(Boolean)
      .map(text => `<p>${html(text)}</p>`).join("")}
    <p>${dateLabel(date, dayLabel)}, ${sessionKinds[session.kind] ?? "Session"}</p>
    <dl class="calendar-totals"><div><dt>Study</dt><dd class="tabular">${duration(session.durationSeconds ?? 0, durFmt)}</dd></div></dl>
    ${times ? `<ul class="calendar-session-times" aria-label="Study intervals">${times}</ul>` : "<p>Start time unavailable.</p>"}
    ${globalThis.focusDesktop?.bridge ? `<button class="button button-light" data-dd-kind="session" data-dd-id="${html(id)}" data-dd-title="${html(name)}">Dot &amp; Dash · Related notes</button>` : ""}
    ${button("Edit session", "session-edit", `data-id="${html(id)}"`, "button button-light")}
  </div>`;
}

function tasksPanel(data, day, today, index = null) {
  const items = index?.tasksByDay ? (index.tasksByDay.get(day.date) ?? []) : (data.tasks ?? []).filter(row => row.date === day.date);
  const done = items.filter(row => row.status === "done").length;
  const list = items.map(task => {
    const subjectLabel = task.subjectId ? displaySubject(data, task.subjectId, task.subjectName, index) : "General";
    const tomorrowBtn = day.date === today && task.status !== "done" ? button("Tomorrow", "task-reschedule",
      `data-id="${html(task.id)}" data-day="${day.date}" aria-label="Move ${html(task.title)} to tomorrow"`, "button button-light button-sm") : "";
    const statusKey = Object.hasOwn(taskLabels, task.status) ? task.status : "todo";
    const statusLabel = taskLabels[statusKey];
    const statusIcon = taskIcons[statusKey];
    return `<li class="task-row is-${html(statusKey)}">
      <button type="button" class="task-state" data-action="task-toggle" data-id="${html(task.id)}" aria-label="Cycle status for ${html(task.title)}, currently ${html(statusLabel)}">${icon(statusIcon)}</button>
      <div class="task-body"><strong class="task-title">${html(task.title)}</strong><small><span>${html(subjectLabel)}</span><span>${html(statusLabel)}</span></small></div>
      <div class="task-actions">${tomorrowBtn}${button("Edit", "task-edit", `data-id="${html(task.id)}"`)}${button(icon("x"), "task-delete", `data-id="${html(task.id)}" aria-label="Delete ${html(task.title)}"`, "icon-button button-danger-subtle")}</div>
    </li>`;
  }).join("");
  const emptyAction = button(`${icon("plus")} Add task`, "task-create", 'aria-haspopup="dialog"', "button button-primary button-sm");
  return `<section class="panel tasks-panel" aria-labelledby="calendar-plan-heading">
    <div class="panel-heading"><div><h2 id="calendar-plan-heading" tabindex="-1">Study plan</h2>${items.length ? `<p>${done} of ${items.length} done</p>` : ""}</div>${list ? button(`${icon("plus")} Add task`, "task-create", 'aria-haspopup="dialog"') : ""}</div>
    ${list ? `<ul class="task-list">${list}</ul>` : empty("No tasks planned", "Add study tasks by subject and track them as to do, in progress, or done.", emptyAction)}
  </section>`;
}

function ddaysPanel(data, today) {
  const items = [...(data.ddays ?? [])].sort((a, b) => a.date.localeCompare(b.date));
  const list = items.map(item => `<li>
    <div><strong>${html(item.title)}</strong><small>${dateLabel(item.date, {month: "short", day: "numeric", year: "numeric"})}</small></div>
    <div class="dday-right"><span class="dday-badge tabular">${formatDday(item.date, today)}</span>${button("Edit", "dday-create", `data-id="${html(item.id)}"`)}</div>
  </li>`).join("");
  const emptyAction = button(`${icon("plus")} Add target`, "dday-create", 'aria-haspopup="dialog"', "button button-primary button-sm");
  return `<section class="panel ddays-panel">
    <div class="panel-heading"><h2>D-Day targets</h2>${list ? button(`${icon("plus")} Add target`, "dday-create", 'aria-haspopup="dialog"') : ""}</div>
    ${list ? `<ul class="dday-list">${list}</ul>` : empty("No D-Day targets yet", "Add an exam or milestone date to track a live countdown.", emptyAction)}
  </section>`;
}

export function renderCalendar(data, state, index = null) {
  const idx = index ?? indexStudyData(data);
  const day = studyFor(data, state.calendarDay ?? state.today, idx);
  const prefs = state.settings ?? state.preferences ?? {};
  const isWeekView = (state.calendarView ?? prefs.defaultCalendarView) === "week";
  const viewSwitch = `<div class="calendar-view-toggle" role="group" aria-label="Calendar view">
    <button type="button" data-action="calendar-view" data-calendar-view="day" aria-pressed="${checked(!isWeekView)}">Day</button>
    <button type="button" data-action="calendar-view" data-calendar-view="week" aria-pressed="${checked(isWeekView)}">Week</button>
  </div>`;
  const dayStepper = `<div class="calendar-day-nav">
    ${button(icon("chevron-left"), "previous-day", 'aria-label="Previous day" data-tooltip="Previous day"', "button button-light calendar-icon-button")}
    ${button("Today", "this-week")}
    ${button(icon("chevron-right"), "next-day", 'aria-label="Next day" data-tooltip="Next day"', "button button-light calendar-icon-button")}
  </div>`;
  const controls = `<div class="calendar-controls calendar-page-controls">
    ${viewSwitch}
    ${dayStepper}
    ${button(`${icon("calendar")} ${state.calendarPickerOpen ? "Hide month" : "Browse month"}`, "calendar-picker",
      `aria-expanded="${checked(state.calendarPickerOpen)}" aria-controls="calendar-month-picker"`, "button button-light calendar-picker-toggle")}
    ${button("Add task", "task-create", 'aria-haspopup="dialog"')}
    ${button(`${icon("plus")} Log session`, "session-create", 'aria-haspopup="dialog"', "button button-primary")}
  </div>`;
  const selected = `<time datetime="${day.date}">${dateLabel(day.date, dayLabel)}</time>`;
  const daySessionAction = button(`${icon("plus")} Add session`, "session-create", 'aria-haspopup="dialog"', "button button-primary button-sm");
  const mainPanel = isWeekView
    ? renderWeekCalendar(data, day.date, {
      weekStart: prefs.weekStart,
      calendarStartHour: prefs.calendarStartHour,
      calendarHideWeekends: prefs.calendarHideWeekends,
      subjectVisuals: prefs.subjectVisuals,
      durationFormat: prefs.durationFormat,
      timeFormat: prefs.timeFormat,
      index: idx,
    })
    : timelinePanel(data, day, state, idx);
  return `<div class="calendar-page">
    ${heading("Calendar", selected, controls)}
    <div class="calendar-layout">
      ${monthHeatmap(data, state, idx)}
      ${mainPanel}
      <div class="calendar-planner">
        ${tasksPanel(data, day, state.today, idx)}
        ${categoriesPanel(data, [day], daySessionAction, idx, prefs.durationFormat)}
        ${ddaysPanel(data, state.today)}
      </div>
    </div>
  </div>`;
}

function periodControl(period, disabled) {
  const periods = [["hari", "Day"], ["minggu", "7 days"], ["bulan", "Month"]];
  return `<label><span class="sr-only">Stats period</span><select data-control="period" ${disabled ? "disabled" : ""}>${periods.map(([id, name]) => option(id, name, period)).join("")}</select></label>`;
}

function summaryStats(data, span, insights, state, index) {
  const prefs = state.settings ?? state.preferences ?? {};
  const baseOrder = state.preferences?.order?.length ? state.preferences.order : Object.keys(cards);
  const order = filterVisibleCards(baseOrder, prefs.hiddenCards);
  const fmt = prefs.durationFormat ?? "compact";
  const streakOpts = prefs.streakRestDays?.length ? {restDays: prefs.streakRestDays} : null;
  const values = {
    duration: duration(insights.totalStudy ?? 0, fmt),
    sessions: number(insights.sessionCount),
    days: number(insights.activeDays),
    streak: plural(streakCount(data, state.today, index, streakOpts), "day", "days"),
    avgDay: duration(insights.avgWithoutDayOff ?? 0, fmt),
    progress: number(practiceCount(data, span, index)),
  };
  const maskAttr = prefs.privacyMode ? ' data-private="mask"' : "";
  return `<section class="metrics" aria-label="Period statistics">${order.map(id =>
    `<div class="metric"><span>${html(cards[id])}</span><strong class="tabular"${maskAttr}>${values[id]}</strong></div>`).join("")}</section>`;
}

function paceEchoBadge(wow, windowDays = 7) {
  const hasActivity = Boolean(wow) && (wow.currentTotal > 0 || wow.priorTotal > 0);
  if (!hasActivity) return "";
  if (wow.deltaSeconds === 0) return `<span class="echo-badge tabular">Same pace as the previous ${windowDays} days</span>`;
  const sign = wow.deltaSeconds > 0 ? "+" : "-";
  const pctText = wow.deltaPercent != null ? `, ${wow.deltaPercent > 0 ? "+" : ""}${wow.deltaPercent}%` : "";
  const tone = wow.deltaSeconds > 0 ? "is-up" : "is-down";
  return `<span class="echo-badge ${tone} tabular">Pace echo ${sign}${duration(Math.abs(wow.deltaSeconds))}${pctText} versus the previous ${windowDays} days</span>`;
}

function chartCeiling(highest) {
  const step = highest > 10800 ? 3600 : 1200;
  return Math.max(3, Math.ceil(highest / (step * 3)) * 3) * step;
}

function chartPlot(bars, dayCount, hasActivity, ceiling, {compact = false} = {}) {
  const ticks = [ceiling, ceiling * 2 / 3, ceiling / 3, 0].map(seconds => `<span>${duration(seconds)}</span>`).join("");
  return `<div class="chart-plot">
    <div class="chart-scale" aria-hidden="true">${ticks}</div>
    <div class="chart-scroll${dayCount > 7 ? " has-many-days" : ""}${compact ? " is-compact" : ""}" style="--chart-days:${dayCount}">
      <div class="chart-columns">${bars}</div>
      ${hasActivity ? "" : '<p class="chart-empty">No focus time logged for this period.</p>'}
    </div>
  </div>`;
}

function echoChart(wow, enabled, offset = 0, windowDays = 7) {
  const ceiling = chartCeiling(Math.max(0, ...wow.pairs.flatMap(row => enabled ? [row.currentSeconds, row.priorSeconds] : [row.currentSeconds])));
  const bars = wow.pairs.map(row => {
    const label = dateLabel(row.date, {weekday: "short"});
    const echoBar = enabled
      ? `<span class="bar-echo${row.priorSeconds === 0 ? " is-zero" : ""}" style="--bar-height:${(row.priorSeconds / ceiling) * 100}%" title="Previous period ${duration(row.priorSeconds ?? 0)}"></span>`
      : "";
    const comparison = enabled ? `, previous period ${duration(row.priorSeconds ?? 0)}` : "";
    return `<button type="button" class="bar-day${row.dayOff ? " is-dayoff" : ""}" data-action="calendar-day" data-day="${row.date}"
      aria-label="${dateLabel(row.date)}, ${duration(row.currentSeconds ?? 0)}${comparison}">
      <span class="bar-track bar-pair">${echoBar}<span class="bar-fill" style="--bar-height:${(row.currentSeconds / ceiling) * 100}%"></span></span>
      <span class="bar-label" aria-hidden="true">${label}</span></button>`;
  }).join("");
  const toggle = button(
    enabled ? "Pace echo on" : "Pace echo off",
    "pace-echo-toggle",
    `aria-pressed="${checked(enabled)}"`,
    "button button-light button-sm",
  );
  const priorLegend = offset < 0 ? `Prior ${windowDays} days` : `Previous ${windowDays} days`;
  const currentLegend = offset < 0 ? `Selected ${windowDays} days` : `Last ${windowDays} days`;
  return `<section class="panel chart-panel"><div class="panel-heading"><div><h2>Study time by day</h2>
    <p>${dateLabel(wow.pairs[0]?.date)} to ${dateLabel(wow.pairs.at(-1)?.date)}</p></div>
    <div class="calendar-controls">${enabled ? paceEchoBadge(wow, windowDays) : ""}${toggle}</div></div>
    ${chartPlot(bars, wow.pairs.length, wow.currentTotal > 0 || (enabled && wow.priorTotal > 0), ceiling)}
    ${enabled ? `<div class="echo-legend"><span><i class="swatch-echo"></i>${priorLegend}</span><span><i class="swatch-now"></i>${currentLegend}</span></div>` : ""}
  </section>`;
}

function buildChartSeries(span, recordedDays, index) {
  const {start, end, days: totalDays} = span;
  const crossYear = start.slice(0, 4) !== end.slice(0, 4);
  if (totalDays <= 90) {
    const byDate = new Map(recordedDays.map(day => [day.date, day]));
    const multiMonth = start.slice(0, 7) !== end.slice(0, 7);
    const buckets = dateRange(start, totalDays).map(date => {
      const durationSeconds = byDate.get(date)?.durationSeconds ?? 0;
      const ariaDate = crossYear ? dateLabel(date, {month: "short", day: "numeric", year: "numeric"}) : dateLabel(date);
      return {
        day: date,
        durationSeconds,
        dayOff: index.dayOffSet.has(date),
        tickLabel: multiMonth ? dateLabel(date, {month: "short", day: "numeric"}) : dateLabel(date, {day: "numeric"}),
        ariaLabel: `${ariaDate}, ${duration(durationSeconds)}`,
      };
    });
    return {title: "Study time by day", buckets};
  }
  const buckets = [];
  let cursorIdx = 0;
  const collect = bEnd => {
    let total = 0;
    let activeDay = null;
    while (cursorIdx < recordedDays.length && recordedDays[cursorIdx].date <= bEnd) {
      const row = recordedDays[cursorIdx++];
      total += row.durationSeconds;
      if (row.durationSeconds > 0) activeDay = row.date;
    }
    return {total, activeDay};
  };
  if (totalDays <= 540) {
    let cursor = start;
    while (cursor <= end) {
      const dow = (new Date(`${cursor}T00:00:00Z`).getUTCDay() + 6) % 7;
      const weekEnd = shiftDay(cursor, 6 - dow);
      const bEnd = weekEnd > end ? end : weekEnd;
      const {total, activeDay} = collect(bEnd);
      buckets.push({
        day: activeDay ?? cursor,
        durationSeconds: total,
        dayOff: false,
        tickLabel: dateLabel(cursor, crossYear ? {month: "short", year: "2-digit"} : {month: "short", day: "numeric"}),
        ariaLabel: `${formatSpanLabel(cursor, bEnd, {includeYear: crossYear})}, ${duration(total)}`,
      });
      cursor = shiftDay(bEnd, 1);
    }
    return {title: "Study time by week", buckets};
  }
  if (totalDays <= 3660) {
    let cursor = `${start.slice(0, 7)}-01`;
    while (cursor <= end) {
      const bStart = cursor < start ? start : cursor;
      const monthEnd = `${cursor.slice(0, 7)}-${String(daysInMonthOf(cursor)).padStart(2, "0")}`;
      const bEnd = monthEnd > end ? end : monthEnd;
      const {total, activeDay} = collect(bEnd);
      buckets.push({
        day: activeDay ?? bStart,
        durationSeconds: total,
        dayOff: false,
        tickLabel: dateLabel(cursor, {month: "short", year: "2-digit"}),
        ariaLabel: `${dateLabel(cursor, {month: "long", year: "numeric"})}, ${duration(total)}`,
      });
      cursor = shiftMonth(cursor, 1);
    }
    return {title: "Study time by month", buckets};
  }
  const startYear = Number(start.slice(0, 4));
  const endYear = Number(end.slice(0, 4));
  const yearSpan = endYear - startYear + 1;
  const groupYears = yearSpan > 100 ? Math.ceil(yearSpan / 60) : 1;
  for (let year = startYear; year <= endYear; year += groupYears) {
    const yEnd = Math.min(endYear, year + groupYears - 1);
    const bStart = year === startYear ? start : `${String(year).padStart(4, "0")}-01-01`;
    const bEnd = yEnd === endYear ? end : `${String(yEnd).padStart(4, "0")}-12-31`;
    const {total, activeDay} = collect(bEnd);
    const label = year === yEnd ? String(year) : `${year} to ${yEnd}`;
    buckets.push({
      day: activeDay ?? bStart,
      durationSeconds: total,
      dayOff: false,
      tickLabel: String(year),
      ariaLabel: `${label}, ${duration(total)}`,
    });
  }
  return {title: "Study time by year", buckets};
}

function standardChart(span, recordedDays, index) {
  const {title, buckets} = buildChartSeries(span, recordedDays, index);
  const ceiling = chartCeiling(Math.max(0, ...buckets.map(row => row.durationSeconds)));
  const step = Math.max(1, Math.ceil(buckets.length / 8));
  const minEndGap = Math.max(1, Math.ceil(step * 0.6));
  const bars = buckets.map(({day, durationSeconds, dayOff, tickLabel, ariaLabel}, i) => {
    const isLast = i === buckets.length - 1;
    const isStep = i % step === 0 && (buckets.length - 1 - i) >= minEndGap;
    const marker = buckets.length <= 7 || isStep || isLast ? tickLabel : "";
    return `<button type="button" class="bar-day${dayOff ? " is-dayoff" : ""}" data-action="calendar-day" data-day="${day}"
      aria-label="${html(ariaLabel)}">
      <span class="bar-track"><span class="bar-fill" style="--bar-height:${(durationSeconds / ceiling) * 100}%"></span></span>
      <span class="bar-label" aria-hidden="true">${html(marker)}</span></button>`;
  }).join("");
  const subtitle = formatSpanLabel(span.start, span.end, {includeYear: span.start.slice(0, 4) !== span.end.slice(0, 4)});
  return `<section class="panel chart-panel"><div class="panel-heading"><div><h2>${title}</h2>
    <p>${subtitle}</p></div></div>
    ${chartPlot(bars, buckets.length, buckets.some(row => row.durationSeconds > 0), ceiling, {compact: buckets.length > 31})}</section>`;
}

function insightsPanel(data, insights, todayData, hit, index, state = {}) {
  const prefs = state.settings ?? state.preferences ?? {};
  const fmt = prefs.durationFormat ?? "compact";
  const {goalSeconds, percent: pct} = dailyGoalProgress(data, todayData.durationSeconds, prefs, state.today ?? "");
  const streakOpts = prefs.streakRestDays?.length ? {restDays: prefs.streakRestDays} : null;
  const bestStreak = bestStreakCount(data, index, streakOpts);
  return `<section class="panel insights-panel">
    <div class="panel-heading"><h2>Study insights</h2>${button("Edit study goals", "goal-edit")}</div>
    <dl class="receipt-data">
      <div><dt>Daily goal progress</dt><dd class="tabular numeric-col">${duration(todayData.durationSeconds, fmt)} of ${duration(goalSeconds, fmt)}, ${pct}%</dd></div>
      <div><dt>Goal hit rate</dt><dd class="tabular numeric-col">${hit.hitDays} of ${plural(hit.eligibleDays, "day", "days")}, ${hit.percent}%</dd></div>
      <div><dt>Best streak</dt><dd class="tabular numeric-col">${plural(bestStreak, "day", "days")}</dd></div>
      <div><dt>Daily average excluding days off</dt><dd class="tabular numeric-col">${duration(insights.avgWithoutDayOff ?? 0, fmt)}</dd></div>
      <div><dt>Daily average across all days</dt><dd class="tabular numeric-col">${duration(insights.avgAllDays ?? 0, fmt)}, ${plural(insights.dayOffCount, "day off", "days off")}</dd></div>
      <div><dt>Average session length</dt><dd class="tabular numeric-col">${duration(insights.avgSession ?? 0, fmt)}</dd></div>
      <div><dt>Break time and share</dt><dd class="tabular numeric-col">${duration(insights.totalBreak ?? 0, fmt)}, ${percent(insights.breakShare)}</dd></div>
    </dl>
  </section>`;
}

function studyAdvice(data,state,span,idx) {
  const review = data.viewMeta?.review;
  const days = count => Array.from({length:count},(_,i)=>shiftDay(state.today,-i)).filter(day=>(idx.durationByDay.get(day) || 0)>0).length;
  const week = days(7);
  const latest = review?.subjects || {};
  const candidate = data.subjects.filter(s=>!s.archived).sort((a,b)=>(latest[a.id] || "").localeCompare(latest[b.id] || ""))[0];
  const stale = review && candidate && (!latest[candidate.id] || latest[candidate.id]<=shiftDay(span.end,-7));
  const suggestion = stale ? `Revisit ${html(candidate.name)}. ${latest[candidate.id] ? "Last studied "+html(latest[candidate.id])+"." : "No sessions through this period."}` :
    review?.accuracy != null && review.accuracy<75 ? "Retry missed questions before adding new material." :
      week<4 ? "Try one short block today to build a regular routine." : "Keep your rhythm with a scheduled review.";
  return `<section class="panel study-advice"><h2>Next study block</h2>
    <p>${suggestion}</p>
    <div class="calendar-controls">${stale ? button("Plan "+html(candidate.name),"plan-subject",`data-id="${html(candidate.id)}"`) : button("Plan today","task-create",`data-day="${state.today}"`)}
    <a href="/?view=mastery#reviews">Review topics</a></div>
    <p>Active days through today · ${week}/7 · ${days(28)}/28</p>
    ${review?.peakHour != null ? `<p>Most common session start · ${String(Number(review.peakHour)).padStart(2,"0")}:00–${String((Number(review.peakHour)+1)%24).padStart(2,"0")}:00</p>` : ""}
    ${review ? `<p>Selected period · ${Number(review.done)}/${Number(review.tasks)} tasks done · ${Number(review.planned)} min planned · ${studyDuration(data.viewMeta.sessionSeconds)} studied · ${plural(Number(review.interruptions),"pause","pauses")}${review.accuracy==null ? "" : " · "+Number(review.accuracy)+"% practice accuracy"}</p>` : ""}
    </section>`;
}

export function filterVisibleCards(order, hiddenCards = []) {
  const hidden = new Set(Array.isArray(hiddenCards) ? hiddenCards : []);
  const visible = (Array.isArray(order) ? order : []).filter(key => !hidden.has(key));
  return visible.length ? visible : [(Array.isArray(order) && order[0]) || "duration"];
}

export function renderSummary(data, state, index = null) {
  const idx = index ?? indexStudyData(data);
  const prefs = state.settings ?? state.preferences ?? {};
  const period = state.period ?? "minggu";
  const offset = Math.min(0, Math.trunc(Number(state.statsOffset) || 0));
  const paceEcho = state.preferences?.paceEcho ?? true;
  const windowDays = [7, 14, 30].includes(Number(prefs.paceEchoDays)) ? Number(prefs.paceEchoDays) : 7;
  const arc = (data.seasons ?? []).find(row => row.id === state.arcId) ?? null;
  const span = arc
    ? arcDateSpan(arc, state.today)
    : (() => {
        const dates = datesInPeriod(state.today, period, offset);
        return {start: dates[0], end: dates.at(-1), days: dates.length};
      })();
  const {recordedDays, insights, hitRate} = rangeSummary(data, span.start, span.end, idx, prefs);
  const todayDuration = idx.durationByDay ? (idx.durationByDay.get(state.today) ?? 0) : studyFor(data, state.today, idx).durationSeconds;
  const todayData = {durationSeconds: todayDuration};
  const rangeText = span.days === 1
    ? dateLabel(span.start, dayLabel)
    : formatSpanLabel(span.start, span.end, {includeYear: true});
  const subtitle = arc ? `${html(arc.name)} · ${rangeText}` : rangeText;
  const showEcho = !arc && period === "minggu";
  const chartMarkup = showEcho
    ? echoChart(weekOverWeek(data, state.today, offset, idx, windowDays), paceEcho, offset, windowDays)
    : standardChart(span, recordedDays, idx);
  const periodNav = arc ? "" : `<div class="calendar-day-nav">
    ${button(icon("chevron-left"), "stats-prev", 'aria-label="Previous period" data-tooltip="Previous period"', "button button-light calendar-icon-button")}
    ${button(icon("chevron-right"), "stats-next", `aria-label="Next period" data-tooltip="Next period"${offset >= 0 ? " disabled" : ""}`, "button button-light calendar-icon-button")}
  </div>`;
  const timerLink = `<a class="button button-primary button-sm" href="#timer">Open Timer</a>`;
  const arcLabel = typeof prefs.arcLabel === "string" && prefs.arcLabel.trim() ? prefs.arcLabel.trim() : "Focus arc";
  const arcManageLabel = `${arcLabel}s`;
  return `${heading(
    "Stats",
    subtitle,
    button("Focus capsule", "capsule-open", 'aria-haspopup="dialog"', "button button-primary"),
  )}
    <div class="stats-toolbar calendar-controls">
      <div class="calendar-controls">${periodControl(period, Boolean(arc))}${periodNav}${arcSelect(data, state.arcId ?? "all", `All ${arcLabel.toLowerCase()}s`, arcLabel)}</div>
      <div class="calendar-controls">${button(html(arcManageLabel), "arcs-manage")}${button("Metrics", "theme", 'data-section="statistics"')}</div>
    </div>
    ${summaryStats(data, span, insights, state, idx)}
    <div class="dashboard-grid">
      <div class="main-stack">${chartMarkup}${studyAdvice(data,state,span,idx)}${insightsPanel(data, insights, todayData, hitRate, idx, state)}</div>
      <div class="side-stack">${categoriesPanel(data, recordedDays, timerLink, idx, prefs.durationFormat)}</div>
    </div>`;
}
