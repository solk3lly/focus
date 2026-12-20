import {clockLabel, dateLabel, dateRange, duration, shiftDay} from "../../shared/data.mjs";
import {displaySubject, studyFor} from "../../shared/model.mjs";
import {normalizeHex} from "../../shared/color-contrast.mjs";

export const ALLOWED_SUBJECT_ICONS = Object.freeze(new Set([
  "book-open-text", "bookmark", "calendar", "chart-no-axes-column", "compass",
  "flag", "globe", "library-big", "list", "lock", "orbit", "sparkles", "target", "timer", "trending-up",
]));

const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, c => (
  {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]
));

export function resolveSubjectVisual(subject, subjectVisuals = {}) {
  const entry = subject && subjectVisuals && typeof subjectVisuals === "object" ? subjectVisuals[subject.id] : null;
  const colorHex = entry?.colorHex ? normalizeHex(entry.colorHex) : null;
  const icon = entry?.icon && ALLOWED_SUBJECT_ICONS.has(entry.icon) ? entry.icon : null;
  return {colorHex, icon, fallbackColor: subject?.color ?? "ungu"};
}

export function renderWeekCalendar(data, anchorDate, options = {}) {
  const weekStart = [0, 1, 6].includes(Number(options.weekStart)) ? Number(options.weekStart) : 1;
  const rawStart = options.calendarStartHour;
  const parsedStart = rawStart === "" || rawStart == null ? NaN : Number(rawStart);
  const startHour = Math.max(0, Math.min(23, Math.trunc(Number.isFinite(parsedStart) ? parsedStart : 5)));
  const hideWeekends = Boolean(options.calendarHideWeekends);
  const durationFormat = options.durationFormat ?? "compact";
  const timeFormat = options.timeFormat ?? "24h";
  const index = options.index ?? null;

  const dow = new Date(anchorDate + "T00:00:00Z").getUTCDay();
  const delta = (dow - weekStart + 7) % 7;
  const startDate = shiftDay(anchorDate, -delta);
  const days = dateRange(startDate, 7).filter(date => {
    if (!hideWeekends) return true;
    const d = new Date(date + "T00:00:00Z").getUTCDay();
    return d !== 0 && d !== 6;
  });

  const safeData = {sessions: [], breaks: [], subjects: [], tasks: [], dayOffs: [], studyDays: [], settings: {}, ...(data && typeof data === "object" ? data : {})};
  const tasks = Array.isArray(safeData.tasks) ? safeData.tasks : [];
  const visuals = options.subjectVisuals ?? {};
  const subjectsById = new Map((safeData.subjects ?? []).map(s => [s.id, s]));

  const columns = days.map(day => {
    const dayData = studyFor(safeData, day, index);
    const daySessions = (dayData.sessions ?? []).map(session => {
      const subject = subjectsById.get(session.subjectId);
      const visual = resolveSubjectVisual(subject, visuals);
      const swatch = visual.colorHex ? ` style="--task-accent:${visual.colorHex}"` : "";
      const iconRef = visual.icon
        ? `<svg class="icon" aria-hidden="true" focusable="false"><use href="/icons.svg#${escapeHtml(visual.icon)}"></use></svg>`
        : "";
      const name = displaySubject(safeData, session.subjectId, session.subjectName, index);
      const firstMs = session.segments?.[0]?.[0];
      const timeStr = firstMs != null ? clockLabel(firstMs, timeFormat) : (session.startTime ?? "");
      const durStr = duration(session.durationSeconds ?? 0, durationFormat);
      return `<li class="week-session"${swatch}>
        <span>${iconRef}<strong>${escapeHtml(name)}</strong></span>
        <span class="week-session__meta">${timeStr ? `${escapeHtml(timeStr)} · ` : ""}${escapeHtml(durStr)}</span>
      </li>`;
    }).join("");

    const dayTasks = tasks.filter(t => t.date === day).map(task => {
      const visual = resolveSubjectVisual(subjectsById.get(task.subjectId), visuals);
      const swatch = visual.colorHex ? ` style="--task-accent:${visual.colorHex}"` : "";
      const iconRef = visual.icon
        ? `<svg class="icon" aria-hidden="true" focusable="false"><use href="/icons.svg#${escapeHtml(visual.icon)}"></use></svg>`
        : "";
      return `<li class="week-task" data-status="${escapeHtml(task.status)}"${swatch}>${iconRef}<span>${escapeHtml(task.title)}</span></li>`;
    }).join("");

    const dayHeader = dateLabel(day, {weekday: "short", day: "numeric"});
    const totalBadge = dayData.durationSeconds > 0
      ? `<span class="week-col__total">${escapeHtml(duration(dayData.durationSeconds, durationFormat))}</span>`
      : "";
    const content = daySessions || dayTasks
      ? `<ul class="week-col__list">${daySessions}${dayTasks}</ul>`
      : `<p class="week-col__empty">No activity</p>`;

    return `<section class="week-col${day === anchorDate ? " is-selected" : ""}" data-week-day="${day}">
      <header class="week-col__head">
        <button type="button" class="week-col__day-btn" data-action="calendar-day" data-day="${day}">${escapeHtml(dayHeader)}</button>
        ${totalBadge}
      </header>
      ${content}
    </section>`;
  }).join("");

  return `<section class="panel week-calendar-panel" aria-label="Weekly schedule">
    <div class="week-calendar" data-start-hour="${startHour}" data-week-start="${weekStart}">${columns}</div>
  </section>`;
}
