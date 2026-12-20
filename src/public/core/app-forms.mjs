import {clockText, isValidIsoDate} from "../../shared/data.mjs";
import {MAX_TIMER_SESSION_MS} from "../../shared/commands.mjs";
import {studyTimestamp} from "../../shared/model.mjs";
import {practiceMetricNames, validatePracticeResult} from "../../shared/practice-result.mjs";
import {resolveDefaultProductHref} from "./project-routes.mjs";
import {sessionDefaults} from "../views/views.mjs";
export {resolveDefaultProductHref};

export function escapeAttr(value) {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") return CSS.escape(value);
  return String(value).replace(/["\\]/g, "\\$&");
}

export const PAGES = Object.freeze({
  timer: "Timer",
  calendar: "Calendar",
  stats: "Stats",
  progress: "Progress",
});

export function resolveRoute(hash = "", defaultView = "timer", hiddenNavTabs = [], navOrder = []) {
  const clean = String(hash ?? "").replace(/^#/, "").trim().toLowerCase();
  const nav = resolveNavState(navOrder, hiddenNavTabs);
  const visibleSet = new Set(nav.visible);
  if (Object.hasOwn(PAGES, clean) && visibleSet.has(clean)) return clean;
  if (Object.hasOwn(PAGES, defaultView) && visibleSet.has(defaultView)) return defaultView;
  return nav.visible[0] ?? "timer";
}

export function resolveNavState(order = [], hiddenTabs = []) {
  const all = Object.keys(PAGES);
  const validOrder = [...new Set([...(Array.isArray(order) ? order : []).filter(k => Object.hasOwn(PAGES, k)), ...all])];
  const hidden = new Set((Array.isArray(hiddenTabs) ? hiddenTabs : []).filter(k => Object.hasOwn(PAGES, k)));
  let visible = validOrder.filter(k => !hidden.has(k));
  if (!visible.length) visible = [validOrder[0]];
  return {order: validOrder, visible, hidden: validOrder.filter(k => !visible.includes(k))};
}

export function formatTabTitle({view = "timer", timer, reading, subjectName = ""}) {
  const pageTitle = Object.hasOwn(PAGES, view) ? PAGES[view] : PAGES.timer;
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

export const validDate = isValidIsoDate;

export function buildPracticeResultCommand(form, fields) {
  const numeric = value => typeof value === "string" && value.trim() ? Number(value) : null;
  const subject = fields.subjectChoice === "new"
    ? {newSubjectName: fields.newSubjectName}
    : {subjectId: fields.subjectChoice?.slice("subject:".length)};
  const durationMinutes = numeric(fields.durationMinutes);
  return validatePracticeResult({
    action: "practice-save", id: form.dataset.id, ...subject, title: fields.title, date: fields.date,
    ...Object.fromEntries(practiceMetricNames.map(name => [name, numeric(fields[name])])),
    durationSeconds: durationMinutes === null ? null : durationMinutes * 60,
  });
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

function editedSegments(session, fields, calendarDay) {
  const minutes = Number(fields.minutes);
  const original = session && sessionDefaults(session, calendarDay);
  const sameStart = original && fields.date === original.localDate && fields.startTime === original.startTime;
  if (sameStart && minutes === Number(original.minutes)) return null;
  if (!fields.startTime) throw new Error("Enter a start time to change the recorded time.");
  // A minute on the clock can represent two instants when daylight saving ends.
  const recordedStart = sameStart ? session.segments?.[0]?.[0] : null;
  const at = recordedStart ?? studyTimestamp(fields.date, fields.startTime);
  return [[at, at + Math.round(minutes * 60000)]];
}

export function buildSessionCommand(form, fields, {snapshot, calendarDay, randomId}) {
  const id = form.dataset.id;
  const session = snapshot.sessions.find(row => row.id === id);
  const segments = editedSegments(session, fields, calendarDay);
  if (!segments) return {action: "session-edit", id, subjectId: fields.subjectId, preserveTime: true};
  return {
    action: id ? "session-edit" : "session-save",
    id: id || randomId(),
    subjectId: fields.subjectId,
    kind: "manual",
    segments,
  };
}

export function buildPendingSessionPatch(fields, command) {
  if (!fields.subjectId) throw new Error("Select a subject before retrying.");
  const ms = Math.round(Number(fields.minutes) * 60000);
  if (!validDate(fields.date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(fields.startTime)
      || !Number.isFinite(ms) || ms < 1000 || ms > MAX_TIMER_SESSION_MS) {
    throw new Error("Enter a valid date, start time, and duration.");
  }
  const segments = editedSegments(command, fields) ?? command.segments;
  return {subjectId: fields.subjectId, segments};
}

export function buildOwnerCommand(formType, form, fields, randomId) {
  const id = form.dataset.id || randomId();
  switch (formType) {
    case "subject":
      return {action: form.dataset.id ? "subject-update" : "subject-create", id, name: fields.name, color: fields.color};
    case "task":
      return {action: "task-save", id, ...(fields.estimateMinutes && {estimateMinutes:Number(fields.estimateMinutes)}), ...(fields.topicId && {topicId:fields.topicId}), title: fields.title, subjectId: fields.subjectId || null, date: fields.date, status: fields.status};
    case "syllabus":
      return {action: "syllabus-save", id, subjectId: form.dataset.subjectId, parentId: fields.parentId || null, title: fields.title, stage: fields.stage, oddTopicId: fields.oddTopicId || null};
    case "arc":
      return {action: "season-save", id, name: fields.name, startDate: fields.startDate, endDate: fields.endDate || null, active: fields.active === "on"};
    case "dday":
      return {action: "dday-save", id, title: fields.title, date: fields.date};
    case "goal":
      return {
        action: "goal-update",
        dailyGoalMinutes: Number(fields.dailyGoalMinutes),
        streakMinMinutes: Number(fields.streakMinMinutes),
        ...(fields.timeZone ? {timeZone: fields.timeZone} : {}),
        ...(fields.dayStartHour !== undefined && fields.dayStartHour !== "" ? {dayStartHour: Number(fields.dayStartHour)} : {}),
      };
    default:
      return null;
  }
}
