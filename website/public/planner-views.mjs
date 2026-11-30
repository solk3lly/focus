import {dateLabel, duration, monthGrid} from "./data.mjs";
import {
  datesInPeriod, displaySubject, durationsBySubject, findSubject, formatDday, heatmapLevel,
  insightsFor, streakCount, studyFor, subjectColors, timelineBlocks,
} from "./model.mjs";
import {arcDateSpan, weekOverWeek} from "./insights.mjs";
import {cards} from "./preferences.mjs";
import {arcSelect, button, checked, empty, heading, html, icon, number, option, percent, plural, subjectDot} from "./views.mjs";

const weekdayLabels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const taskIcons = {todo: "circle", half: "circle-dashed", done: "check"};
const taskLabels = {todo: "To do", half: "In progress", done: "Done"};
const sessionKinds = {manual: "Manual", timer: "Timer", legacy: "Imported"};
const studyDayMinutes = 24 * 60;
const targetMinutes = 48; // The 720px axis gives a 24px pointer target.
const clockOffset = minutes => new Date(Math.round(minutes * 60000) + 5 * 3600000).toISOString().slice(11, 19);
const dayLabel = {weekday: "long", month: "long", day: "numeric", year: "numeric"};

function categoriesPanel(data, days) {
  const list = durationsBySubject(data, days).map(([name, seconds, color]) =>
    `<li><div>${subjectDot(color)}<span>${html(name)}</span></div><strong>${duration(seconds)}</strong></li>`).join("");
  return `<section class="panel category-panel"><h2>Time by Subject</h2>
    ${list ? `<ul class="category-list">${list}</ul>` : empty("No study time recorded", "Start a focus timer or log a manual session to see your subject breakdown.")}</section>`;
}

function monthHeatmap(data, state) {
  const taskDates = new Set((data.tasks ?? []).map(row => row.date));
  const buttons = monthGrid(state.calendarDay).map(({day, inMonth}) => {
    const info = studyFor(data, day);
    const today = day === state.today;
    const hasTasks = taskDates.has(day);
    const study = duration(info.durationSeconds);
    const label = [dateLabel(day, dayLabel), `${study} studied`, info.dayOff && "Day Off", hasTasks && "Study Plan tasks"].filter(Boolean).join(", ");
    return `<button type="button" class="calendar-date${inMonth ? "" : " is-outside"}" data-action="calendar-day" data-day="${day}"
      data-heat="${heatmapLevel(info.durationSeconds)}" aria-pressed="${checked(state.calendarDay === day)}"${today ? ' aria-current="date"' : ""}
      aria-label="${html(label)}" title="${html(label)}">
      <span class="calendar-date-head"><strong>${Number(day.slice(8))}</strong>${hasTasks ? '<span class="calendar-task-dot" aria-hidden="true"></span>' : ""}</span>
      ${info.dayOff ? '<span class="calendar-day-off">Off</span>' : ""}
      ${info.durationSeconds ? `<small>${study}</small>` : ""}
    </button>`;
  }).join("");
  const headers = weekdayLabels.map(day => `<span>${day}</span>`).join("");
  const legend = ["0", "&lt; 4h", "4–7h", "7–10h", "≥ 10h"].map((label, level) =>
    `<span><i data-heat="${level}" aria-hidden="true"></i>${label}</span>`).join("");
  const month = dateLabel(state.calendarDay, {month: "long", year: "numeric"});
  return `<section class="panel calendar-month${state.calendarPickerOpen ? " is-open" : ""}" id="calendar-month-picker" aria-label="Study Heatmap for ${month}">
    <div class="panel-heading calendar-month-heading"><h2>${month}</h2>
      <div class="calendar-controls">
        ${button(icon("chevron-left"), "previous-month", 'aria-label="Previous month"', "button button-light calendar-icon-button")}
        ${button(icon("chevron-right"), "next-month", 'aria-label="Next month"', "button button-light calendar-icon-button")}
      </div>
    </div>
    <div class="calendar-weekdays" aria-hidden="true">${headers}</div>
    <div class="calendar-dates">${buttons}</div>
    <div class="calendar-heat-legend" aria-label="YPT intensity scale">${legend}</div>
  </section>`;
}

function blockTime(block, session) {
  if (session.kind === "legacy") return session.startTime;
  const start = clockOffset(block.startMin);
  const end = clockOffset(block.endMin);
  return start.slice(0, 5) === end.slice(0, 5) ? `${start}–${end}` : `${start.slice(0, 5)}–${end.slice(0, 5)}`;
}

const proportion = (value, total = studyDayMinutes) => `${(100 * value / total).toFixed(6)}%`;

function eventPositions(blocks) {
  const groups = [];
  let group;
  for (const block of blocks) {
    const start = Math.min(block.startMin, studyDayMinutes - targetMinutes);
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
      `--event-start:${proportion(start)}`, `--event-span:${proportion(span)}`,
      `--event-left:${proportion(lane, lanes.length)}`, `--event-width:${proportion(1, lanes.length)}`,
      `--marker-start:${proportion(block.startMin - start, span)}`,
      `--marker-span:${proportion(block.endMin - block.startMin, span)}`,
    ].join(";");
    return {block, style};
  }));
}

function sessionEvent(data, session, block, style) {
  const {subjectName, color} = block ?? {
    subjectName: displaySubject(data, session.subjectId, session.subjectName),
    color: findSubject(data, session.subjectId)?.color,
  };
  const safeColor = subjectColors.includes(color) ? color : "ungu";
  const when = block ? blockTime(block, session) : "";
  const length = duration(block?.durationSeconds ?? session.durationSeconds);
  const kind = sessionKinds[session.kind];
  const label = [subjectName, when, length, kind].filter(Boolean).join(", ");
  return `<li class="calendar-event" data-color="${safeColor}"${style ? ` style="${style}"` : ""}>
    ${button(`<strong class="calendar-event-subject">${html(subjectName)}</strong>
      <span class="calendar-event-when">${when ? html(when) : kind}</span>
      <span class="calendar-event-duration">${length}</span>`,
      "session-detail", `data-id="${html(session.id)}"${block ? ` data-segment="${block.startMin}"` : ""} aria-haspopup="dialog" aria-label="${html(label)}" title="${html(label)}"`, "calendar-event-button")}
  </li>`;
}

function timelinePanel(data, day) {
  const blocks = timelineBlocks(data, day);
  const byId = new Map(day.sessions.map(session => [session.id, session]));
  const withTime = new Set(blocks.map(block => block.id));
  const timed = eventPositions(blocks).map(({block, style}) => sessionEvent(data, byId.get(block.id), block, style)).join("");
  const untimed = day.sessions.filter(session => !withTime.has(session.id)).map(session => sessionEvent(data, session)).join("");
  const ticks = [0, 120, 240, 360, 480, 600, 720, 840, 960, 1080, 1140, 1200, 1320, 1440];
  const marks = ticks.map(offset => `<span class="calendar-axis-tick${offset === 1140 ? " calendar-midnight" : ""}" style="--tick-start:${proportion(offset)}">${clockOffset(offset).slice(0, 5)}</span>`).join("");
  const timedList = timed ? `<ol class="calendar-events" aria-label="Timed study sessions">${timed}</ol>` : "";
  const untimedList = untimed ? `<section class="calendar-untimed"><h3>Untimed sessions</h3>
    <ul class="calendar-events">${untimed}</ul></section>` : "";
  const emptyTimeline = empty(untimed ? "No timed sessions" : "No sessions logged", untimed ? "" : "Completed timers and manual sessions appear here.");
  return `<section class="panel calendar-day" aria-labelledby="calendar-day-heading">
    <div class="panel-heading calendar-day-heading"><div>
      <h2 id="calendar-day-heading"><span class="calendar-wide-title">Study Timeline</span><span class="calendar-narrow-title">Agenda</span></h2>
      <p class="calendar-day-context"><span>05:00–04:59 UTC+8</span>${day.dayOff ? '<span class="day-off-label">Day Off</span>' : ""}</p></div>
      ${button(day.dayOff ? "Remove Day Off" : "Mark Day Off", "dayoff-toggle", `data-day="${day.date}"`)}</div>
    <dl class="calendar-totals"><div><dt>Study</dt><dd>${duration(day.durationSeconds)}</dd></div>
      <div><dt>Breaks</dt><dd>${duration(day.breakSeconds)}</dd></div></dl>
    <div class="calendar-schedule${timed ? "" : " is-empty"}${untimed ? " has-untimed" : ""}">
      <div class="calendar-axis" aria-hidden="true">${marks}</div>
      ${timedList || emptyTimeline}
    </div>
    ${untimedList}
  </section>`;
}

export function sessionDetailMarkup(data, date, id) {
  const day = studyFor(data, date);
  const session = day.sessions.find(item => item.id === id);
  if (!session) return null;
  const color = findSubject(data, session.subjectId)?.color;
  const name = displaySubject(data, session.subjectId, session.subjectName);
  const blocks = timelineBlocks(data, {...day, sessions: [session]});
  const times = blocks.map(block => `<li><span>${html(blockTime(block, session))}</span><strong>${duration(block.durationSeconds)}</strong></li>`).join("");
  return `<div class="calendar-session-detail">
    <h3>${subjectDot(color)}${html(name)}</h3>
    <p>${dateLabel(date, dayLabel)} (${sessionKinds[session.kind]})</p>
    <dl class="calendar-totals"><div><dt>Study</dt><dd>${duration(session.durationSeconds)}</dd></div></dl>
    ${times ? `<ul class="calendar-session-times" aria-label="Study intervals (UTC+8)">${times}</ul>` : '<p>Start time unavailable</p>'}
    ${button("Edit Session", "session-edit", `data-id="${html(id)}"`, "button button-light")}
  </div>`;
}

function tasksPanel(data, day) {
  const items = (data.tasks ?? []).filter(row => row.date === day.date);
  const done = items.filter(row => row.status === "done").length;
  const list = items.map(task => {
    const subjectLabel = task.subjectId ? displaySubject(data, task.subjectId, task.subjectName) : "General";
    return `<li class="task-row is-${task.status}">
      <button type="button" class="task-state" data-action="task-toggle" data-id="${html(task.id)}" aria-label="Cycle status for ${html(task.title)} (currently ${taskLabels[task.status]})">${icon(taskIcons[task.status])}</button>
      <div class="task-body"><strong class="task-title">${html(task.title)}</strong><small><span>${html(subjectLabel)}</span><span>${taskLabels[task.status]}</span></small></div>
      <div class="task-actions">${button("Edit", "task-edit", `data-id="${html(task.id)}"`)}${button(icon("x"), "task-delete", `data-id="${html(task.id)}" aria-label="Delete task"`, "button button-danger-subtle")}</div>
    </li>`;
  }).join("");
  return `<section class="panel tasks-panel">
    <div class="panel-heading"><div><h2>Study Plan</h2>${items.length ? `<p>${done} of ${items.length} done</p>` : ""}</div>${button("Add Task", "task-create")}</div>
    ${list ? `<ul class="task-list">${list}</ul>` : empty("No tasks planned", "Add study tasks by subject and track them as to do, in progress, or done.")}
  </section>`;
}

function ddaysPanel(data, today) {
  const items = [...(data.ddays ?? [])].sort((a, b) => a.date.localeCompare(b.date));
  const list = items.map(item => `<li>
    <div><strong>${html(item.title)}</strong><small>${dateLabel(item.date, {month: "short", day: "numeric", year: "numeric"})}</small></div>
    <div class="dday-right"><span class="dday-badge">${formatDday(item.date, today)}</span>${button("Edit", "dday-create", `data-id="${html(item.id)}"`)}</div>
  </li>`).join("");
  return `<section class="panel ddays-panel">
    <div class="panel-heading"><h2>D-Day Targets</h2>${button("Add D-Day", "dday-create")}</div>
    ${list ? `<ul class="dday-list">${list}</ul>` : empty("No D-Day targets yet", "Add an exam or milestone date to track a live countdown.")}
  </section>`;
}

export function renderCalendar(data, state) {
  const day = studyFor(data, state.calendarDay);
  const controls = `<div class="calendar-controls calendar-page-controls">
    ${button("Today", "this-week")}
    ${button(`${icon("calendar")}Month`, "calendar-picker",
      `aria-expanded="${checked(state.calendarPickerOpen)}" aria-controls="calendar-month-picker"`, "button button-light calendar-picker-toggle")}
    ${button(`${icon("plus")}Add Session`, "session-create", 'aria-haspopup="dialog"', "button button-primary")}
  </div>`;
  const selected = `<time datetime="${day.date}">${dateLabel(day.date, dayLabel)}</time>`;
  return `<div class="calendar-page">
    ${heading("Calendar &amp; Planner", selected, controls)}
    <div class="calendar-layout">
      ${monthHeatmap(data, state)}
      ${timelinePanel(data, day)}
      <div class="calendar-planner">
        ${tasksPanel(data, day)}
        ${categoriesPanel(data, [day])}
        ${ddaysPanel(data, state.today)}
      </div>
    </div>
  </div>`;
}

function periodControl(period, disabled) {
  const periods = [["hari", "Today"], ["minggu", "Last 7 days"], ["bulan", "This month"]];
  return `<label><span class="sr-only">Stats period</span><select data-control="period" ${disabled ? "disabled" : ""}>${periods.map(([id, name]) => option(id, name, period)).join("")}</select></label>`;
}

function summaryStats(data, days, insights, state) {
  const dates = new Set(days.map(day => day.date));
  const values = {
    duration: duration(insights.totalStudy),
    sessions: number(insights.sessionCount),
    days: number(insights.activeDays),
    streak: plural(streakCount(data, state.today), "day", "days"),
    avgDay: duration(insights.avgWithoutDayOff),
    progress: number(data.practice.filter(attempt => dates.has(attempt.date)).length),
  };
  return `<section class="metrics" aria-label="Period statistics">${state.preferences.order.map(id =>
    `<div class="metric"><span>${cards[id]}</span><strong>${values[id]}</strong></div>`).join("")}</section>`;
}

function paceEchoBadge(wow) {
  const hasActivity = Boolean(wow) && (wow.currentTotal > 0 || wow.priorTotal > 0);
  if (!hasActivity) return "";
  if (wow.deltaSeconds === 0) return `<span class="echo-badge">Same pace as prior week</span>`;
  const sign = wow.deltaSeconds > 0 ? "+" : "-";
  const pctText = wow.deltaPercent != null ? ` (${wow.deltaPercent > 0 ? "+" : ""}${wow.deltaPercent}%)` : "";
  const tone = wow.deltaSeconds > 0 ? "is-up" : "is-down";
  return `<span class="echo-badge ${tone}">Pace Echo: ${sign}${duration(Math.abs(wow.deltaSeconds))}${pctText} vs. prior week</span>`;
}

function chartCeiling(highest) {
  const step = highest > 10800 ? 3600 : 1200;
  return Math.max(3, Math.ceil(highest / (step * 3)) * 3) * step;
}

function chartPlot(bars, dayCount, hasActivity, ceiling) {
  const ticks = [ceiling, ceiling * 2 / 3, ceiling / 3, 0].map(seconds => `<span>${duration(seconds)}</span>`).join("");
  return `<div class="chart-plot">
    <div class="chart-scale" aria-hidden="true">${ticks}</div>
    <div class="chart-scroll${dayCount > 7 ? " has-many-days" : ""}" style="--chart-days:${dayCount}">
      <div class="chart-columns">${bars}</div>
      ${hasActivity ? "" : '<p class="chart-empty">No focus time logged for this period.</p>'}
    </div>
  </div>`;
}

function echoChart(wow, enabled) {
  const ceiling = chartCeiling(Math.max(0, ...wow.pairs.flatMap(row => enabled ? [row.currentSeconds, row.priorSeconds] : [row.currentSeconds])));
  const bars = wow.pairs.map(row => {
    const label = dateLabel(row.date, {weekday: "short"});
    const echoBar = enabled
      ? `<span class="bar-echo${row.priorSeconds === 0 ? " is-zero" : ""}" style="--bar-height:${(row.priorSeconds / ceiling) * 100}%" title="Prior week: ${duration(row.priorSeconds)}"></span>`
      : "";
    return `<button type="button" class="bar-day${row.dayOff ? " is-dayoff" : ""}" data-action="calendar-day" data-day="${row.date}"
      aria-label="${dateLabel(row.date)}, ${duration(row.currentSeconds)} (prior week ${duration(row.priorSeconds)})">
      <span class="bar-track bar-pair">${echoBar}<span class="bar-fill" style="--bar-height:${(row.currentSeconds / ceiling) * 100}%"></span></span>
      <span class="bar-label" aria-hidden="true">${label}</span></button>`;
  }).join("");
  const toggle = button(
    enabled ? "Pace Echo: On" : "Pace Echo: Off",
    "pace-echo-toggle",
    `aria-pressed="${checked(enabled)}"`,
    "button button-light button-sm",
  );
  return `<section class="panel chart-panel"><div class="panel-heading"><div><h2>Study Time by Day</h2>
    <p>${dateLabel(wow.pairs[0].date)} – ${dateLabel(wow.pairs.at(-1).date)}</p></div>
    <div class="calendar-controls">${enabled ? paceEchoBadge(wow) : ""}${toggle}</div></div>
    ${chartPlot(bars, wow.pairs.length, wow.currentTotal > 0 || (enabled && wow.priorTotal > 0), ceiling)}
    ${enabled ? '<div class="echo-legend"><span><i class="swatch-echo"></i>Prior week</span><span><i class="swatch-now"></i>This week</span></div>' : ""}
  </section>`;
}

function standardChart(days) {
  const ceiling = chartCeiling(Math.max(0, ...days.map(day => day.durationSeconds)));
  const step = Math.max(1, Math.ceil(days.length / 8));
  const bars = days.map(({date, durationSeconds, dayOff}, index) => {
    const label = dateLabel(date, {day: "numeric"});
    const marker = days.length <= 7 || index % step === 0 || index === days.length - 1 ? label : "";
    return `<button type="button" class="bar-day${dayOff ? " is-dayoff" : ""}" data-action="calendar-day" data-day="${date}"
      aria-label="${dateLabel(date)}, ${duration(durationSeconds)}">
      <span class="bar-track"><span class="bar-fill" style="--bar-height:${(durationSeconds / ceiling) * 100}%"></span></span>
      <span class="bar-label" aria-hidden="true">${marker}</span></button>`;
  }).join("");
  return `<section class="panel chart-panel"><div class="panel-heading"><div><h2>Study Time by Day</h2>
    <p>${dateLabel(days[0].date)} – ${dateLabel(days.at(-1).date)}</p></div></div>
    ${chartPlot(bars, days.length, days.some(day => day.durationSeconds > 0), ceiling)}</section>`;
}

function insightsPanel(data, insights, todayData) {
  const goalSec = (data.settings?.dailyGoalMinutes ?? 240) * 60;
  const pct = Math.min(100, Math.round((todayData.durationSeconds / goalSec) * 100));
  return `<section class="panel insights-panel">
    <div class="panel-heading"><h2>Study Insights</h2>${button("Edit Goals", "goal-edit")}</div>
    <dl class="receipt-data">
      <div><dt>Today's daily goal</dt><dd>${duration(todayData.durationSeconds)} / ${duration(goalSec)} (${pct}%)</dd></div>
      <div><dt>Daily average (excl. days off)</dt><dd>${duration(insights.avgWithoutDayOff)}</dd></div>
      <div><dt>Daily average (all days)</dt><dd>${duration(insights.avgAllDays)} (${plural(insights.dayOffCount, "day off", "days off")})</dd></div>
      <div><dt>Average session length</dt><dd>${duration(insights.avgSession)}</dd></div>
      <div><dt>Total &amp; share of breaks</dt><dd>${duration(insights.totalBreak)} (${percent(insights.breakShare)})</dd></div>
    </dl>
  </section>`;
}

export function renderSummary(data, state) {
  const arc = (data.seasons ?? []).find(row => row.id === state.arcId) ?? null;
  const dateList = arc ? arcDateSpan(arc, state.today).dates : datesInPeriod(state.today, state.period);
  const days = dateList.map(date => studyFor(data, date));
  const insights = insightsFor(data, days);
  const todayData = studyFor(data, state.today);
  const subtitle = arc
    ? `Focus Arc: ${html(arc.name)} (${dateLabel(dateList[0])} – ${dateLabel(dateList.at(-1), {month: "short", day: "numeric", year: "numeric"})})`
    : dateLabel(state.today, {weekday: "long", month: "long", day: "numeric", year: "numeric"});
  const showEcho = !arc && state.period === "minggu";
  const chartMarkup = showEcho ? echoChart(weekOverWeek(data, state.today), state.preferences.paceEcho) : standardChart(days);
  return `${heading(
    "Stats",
    subtitle,
    `<div class="calendar-controls">${arcSelect(data, state.arcId ?? "all")}${periodControl(state.period, Boolean(arc))}${button("Focus Arcs", "arcs-manage")}${button("Focus Capsule", "capsule-open", "", "button button-primary")}${button("Customize", "theme")}</div>`,
  )}
    ${summaryStats(data, days, insights, state)}
    <div class="dashboard-grid">
      <div class="main-stack">${chartMarkup}${insightsPanel(data, insights, todayData)}</div>
      <div class="side-stack">${categoriesPanel(data, days)}</div>
    </div>`;
}
