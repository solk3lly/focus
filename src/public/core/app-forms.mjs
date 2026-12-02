import {clockText} from "../../shared/data.mjs";
import {studyTimestamp} from "../../shared/model.mjs";
import {sessionDefaults} from "../views/views.mjs";
import {STORAGE_PREF_ERROR, writeStudioChecked} from "./timer-session.mjs";

export const PAGES = Object.freeze({
  timer: "Timer",
  studio: "Studio",
  calendar: "Calendar",
  stats: "Stats",
  progress: "Progress",
});

export const HASH_ALIASES = Object.freeze({
  audio: "studio",
  desk: "studio",
  kalender: "calendar",
  ringkasan: "stats",
  progres: "progress",
  latihan: "progress",
});

export const NOISE_ORDER = Object.freeze(["brown", "pink", "white"]);

export function resolveRoute(hash = "") {
  const clean = String(hash ?? "").replace(/^#/, "").trim().toLowerCase();
  const mapped = HASH_ALIASES[clean] ?? clean;
  return Object.hasOwn(PAGES, mapped) ? mapped : "timer";
}

export function combinedAudioSources(categories = []) {
  const catalog = (categories ?? []).map(item => ({kind: "catalog", categoryId: item.id, label: item.label}));
  const noises = NOISE_ORDER.map(noise => ({kind: "noise", noise}));
  return [...catalog, ...noises];
}

export function sourceForShortcut(categories, position) {
  if (!Number.isInteger(position) || position < 1) return null;
  const entry = combinedAudioSources(categories)[position - 1];
  if (!entry) return null;
  return entry.kind === "catalog"
    ? {kind: "catalog", categoryId: entry.categoryId}
    : {kind: "noise", noise: entry.noise};
}

export function nextVolumeFromDelta(currentFraction, deltaPercent) {
  const fraction = Number(currentFraction);
  const base = Number.isFinite(fraction) ? Math.round(Math.max(0, Math.min(1, fraction)) * 100) : 75;
  const clamped = Math.max(0, Math.min(100, base + Number(deltaPercent || 0)));
  return clamped / 100;
}

export function formatTabTitle({view = "timer", timer, reading, subjectName = ""}) {
  const pageTitle = PAGES[view] ?? PAGES.timer;
  if (!timer || (!timer.active && !timer.rest) || !reading) return `Focus, ${pageTitle}`;
  const clock = clockText(reading.seconds);
  if (timer.rest) return `Break ${clock}, Focus`;
  if (timer.active?.started === null) return `Paused ${clock}, Focus`;
  return subjectName ? `${clock}, ${subjectName}, Focus` : `${clock}, Focus`;
}

export function buildDeleteCommand(form, fields) {
  const command = {action: form.dataset.actionName, id: form.dataset.id, consent: fields.consent};
  if (command.action === "subject-delete") {
    command.confirmName = fields.confirmName;
    command.agreed = fields.agreed === "on" || fields.agreed === true;
  }
  return command;
}

export function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? "")) return false;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}

export function parseRoutineFields(fields, {id, existingRoutines}) {
  const name = String(fields.name ?? "").trim();
  if (!name || name.length > 20) throw new Error("Enter a routine name between 1 and 20 characters.");
  const durationMinutes = Number(fields.durationMinutes);
  if (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 240) {
    throw new Error("Enter a countdown duration between 1 and 240 minutes.");
  }
  const volume = Number(fields.volume);
  if (!Number.isInteger(volume) || volume < 0 || volume > 100) {
    throw new Error("Enter a volume percent between 0 and 100.");
  }
  const existing = existingRoutines.some(item => item.id === id);
  if (!existing && existingRoutines.length >= 3) {
    throw new Error("Three routines are saved. Remove one to add another.");
  }
  const clockMode = fields.clockMode === "stopwatch" ? "stopwatch" : "countdown";
  const endAction = ["fade", "sleep-fade", "keep-playing"].includes(fields.endAction) ? fields.endAction : "fade";
  const categoryId = fields.categoryId ? String(fields.categoryId) : null;
  const autoStart = fields.autoStart === "on" || fields.autoStart === true;
  return {
    existing,
    routine: {id, name, categoryId, clockMode, durationMinutes, volume, endAction, autoStart, requiresEdit: false},
  };
}

export function saveRoutineRecord(fields, {id, studio, storage}) {
  const {existing, routine} = parseRoutineFields(fields, {id, existingRoutines: studio.routines});
  const routines = existing
    ? studio.routines.map(item => (item.id === id ? routine : item))
    : [...studio.routines, routine];
  const {ok, value} = writeStudioChecked({routines}, {current: studio, storage});
  if (!ok) throw new Error(STORAGE_PREF_ERROR);
  return value;
}

export function deleteRoutineRecord(routineId, {studio, storage}) {
  const routines = studio.routines.filter(item => item.id !== routineId);
  const {ok, value} = writeStudioChecked({routines}, {current: studio, storage});
  return {ok, studio: ok ? value : studio, error: ok ? "" : STORAGE_PREF_ERROR};
}

export function parseCustomTimerFields(fields) {
  const work = Number(fields.customWork);
  const rest = Number(fields.customRest);
  if (!Number.isInteger(work) || work < 1 || work > 240) {
    throw new Error("Enter a focus duration between 1 and 240 minutes.");
  }
  if (!Number.isInteger(rest) || rest < 0 || rest > 180) {
    throw new Error("Enter a break duration between 0 and 180 minutes.");
  }
  return {customWork: work, customRest: rest};
}

export function buildSessionCommand(form, fields, {snapshot, calendarDay, randomId}) {
  const id = form.dataset.id;
  const minutes = Number(fields.minutes);
  const session = snapshot.sessions.find(row => row.id === id);
  if (session) {
    const original = sessionDefaults(session, calendarDay);
    const unchanged = fields.date === original.localDate
      && fields.startTime === original.startTime
      && minutes === Number(original.minutes);
    if (unchanged) return {action: "session-edit", id, subjectId: fields.subjectId, preserveTime: true};
  }
  if (!fields.startTime) throw new Error("Enter a start time to change the recorded time.");
  const at = studyTimestamp(fields.date, fields.startTime);
  const end = at + Math.round(minutes * 60000);
  return {
    action: id ? "session-edit" : "session-save",
    id: id || randomId(),
    subjectId: fields.subjectId,
    kind: "manual",
    segments: [[at, end]],
  };
}

export function buildPendingSessionPatch(fields) {
  const minutes = Number(fields.minutes);
  if (!fields.startTime || !Number.isFinite(minutes) || minutes < 1 || minutes > 720) {
    throw new Error("Enter a valid date, start time, and duration.");
  }
  const at = studyTimestamp(fields.date, fields.startTime);
  const end = at + Math.round(minutes * 60000);
  return {subjectId: fields.subjectId, segments: [[at, end]]};
}

export function buildOwnerCommand(formType, form, fields, randomId) {
  const id = form.dataset.id || randomId();
  switch (formType) {
    case "subject":
      return {action: form.dataset.id ? "subject-update" : "subject-create", id, name: fields.name, color: fields.color};
    case "task":
      return {action: "task-save", id, title: fields.title, subjectId: fields.subjectId || null, date: fields.date, status: fields.status};
    case "syllabus":
      return {action: "syllabus-save", id, subjectId: form.dataset.subjectId, parentId: fields.parentId || null, title: fields.title, stage: fields.stage};
    case "arc":
      return {action: "season-save", id, name: fields.name, startDate: fields.startDate, endDate: fields.endDate || null, active: fields.active === "on"};
    case "dday":
      return {action: "dday-save", id, title: fields.title, date: fields.date};
    case "goal":
      return {action: "goal-update", dailyGoalMinutes: Number(fields.dailyGoalMinutes), streakMinMinutes: Number(fields.streakMinMinutes)};
    default:
      return null;
  }
}
