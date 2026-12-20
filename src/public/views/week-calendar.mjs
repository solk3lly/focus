import {dateRange, shiftDay} from "../../shared/data.mjs";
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
  const dow = new Date(anchorDate + "T00:00:00Z").getUTCDay();
  const delta = (dow - weekStart + 7) % 7;
  const startDate = shiftDay(anchorDate, -delta);
  const days = dateRange(startDate, 7).filter(date => {
    if (!hideWeekends) return true;
    const d = new Date(date + "T00:00:00Z").getUTCDay();
    return d !== 0 && d !== 6;
  });
  const tasks = Array.isArray(data?.tasks) ? data.tasks : [];
  const visuals = options.subjectVisuals ?? {};
  const subjectsById = new Map((data?.subjects ?? []).map(s => [s.id, s]));
  const columns = days.map(day => {
    const dayTasks = tasks.filter(t => t.date === day).map(task => {
      const visual = resolveSubjectVisual(subjectsById.get(task.subjectId), visuals);
      const swatch = visual.colorHex ? ` style="--task-accent:${visual.colorHex}"` : "";
      const iconRef = visual.icon ? `<svg class="icon" aria-hidden="true" focusable="false"><use href="/icons.svg#${escapeHtml(visual.icon)}"></use></svg>` : "";
      return `<li class="week-task" data-status="${escapeHtml(task.status)}"${swatch}>${iconRef}${escapeHtml(task.title)}</li>`;
    }).join("");
    return `<section class="week-col" data-week-day="${day}"><header><strong>${day.slice(5)}</strong></header><ul>${dayTasks}</ul></section>`;
  }).join("");
  return `<div class="week-calendar" data-start-hour="${startHour}" data-week-start="${weekStart}">${columns}</div>`;
}

export function materializeRecurringTasks(existingTasks = [], templates = [], date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date)) || !Array.isArray(templates)) return [];
  const existingIds = new Set(existingTasks.map(t => t.id));
  const dow = new Date(date + "T00:00:00Z").getUTCDay();
  const created = [];
  for (const tpl of templates) {
    if (!tpl?.id || !tpl?.title) continue;
    if (Array.isArray(tpl.weekdays) && !tpl.weekdays.includes(dow)) continue;
    const id = `rec-${tpl.id}-${date}`;
    if (existingIds.has(id)) continue;
    existingIds.add(id);
    created.push({
      id,
      subjectId: tpl.subjectId ?? null,
      title: String(tpl.title).trim().slice(0, 160),
      date,
      status: "todo",
      estimateMinutes: Math.max(1, Math.min(1440, Math.trunc(Number(tpl.estimateMinutes) || 30))),
    });
  }
  return created;
}

export function applyUnfinishedTaskPolicy(tasks = [], today, policy = "keep") {
  if (policy !== "carry-tomorrow") return [];
  const yesterday = shiftDay(today, -1);
  return tasks
    .filter(task => task && task.date === yesterday && (task.status === "todo" || task.status === "half"))
    .map(task => ({...task, date: today}));
}
