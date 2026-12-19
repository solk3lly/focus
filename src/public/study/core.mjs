import {
  newLearning,
  validateLearning,
  validateTaskExtras,
} from './learning-model.mjs';
import { LocalisedError, validCivilDate } from './i18n.mjs';
import {
  newAcademic,
  validateAcademic,
  validateContext,
} from './academic-model.mjs';
export const LIMITS = Object.freeze({
  subjects: 100,
  tasks: 20000,
  sessions: 100000,
});
export const COLORS = [
  '#3d3d3d',
  '#616161',
  '#747474',
  '#505050',
  '#858585',
  '#969696',
];
export const uid = () => globalThis.crypto.randomUUID();
export const dayKey = (v = new Date()) => {
  const d = new Date(v);
  return `${String(d.getFullYear()).padStart(4, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const parseDay = (s) => new Date(`${s}T00:00:00`);
export const addDays = (v, n) => {
  const source = new Date(v),
    civil = new Date(0);
  civil.setUTCFullYear(
    source.getFullYear(),
    source.getMonth(),
    source.getDate() + n,
  );
  const result = new Date(source);
  result.setHours(0, 0, 0, 0);
  result.setFullYear(
    civil.getUTCFullYear(),
    civil.getUTCMonth(),
    civil.getUTCDate(),
  );
  result.setHours(0, 0, 0, 0);
  // A skipped civil day must not make backwards iteration repeat the same day.
  if (n < 0 && dayKey(result) === dayKey(source)) {
    civil.setUTCDate(civil.getUTCDate() - 1);
    result.setFullYear(
      civil.getUTCFullYear(),
      civil.getUTCMonth(),
      civil.getUTCDate(),
    );
    result.setHours(0, 0, 0, 0);
  }
  return result;
};
// Civil calendar slots retain a placeholder for dates skipped by a time-zone change.
export function calendarDays(v, count) {
  const source = new Date(v);
  return Array.from({ length: count }, (_, i) => {
    const civil = new Date(0);
    civil.setUTCFullYear(
      source.getFullYear(),
      source.getMonth(),
      source.getDate() + i,
    );
    const date = addDays(source, i);
    return date.getFullYear() === civil.getUTCFullYear() &&
      date.getMonth() === civil.getUTCMonth() &&
      date.getDate() === civil.getUTCDate()
      ? date
      : null;
  });
}
export const clock = (ms) => {
  const s = Math.floor(Math.max(0, ms) / 1000);
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60]
    .map((v) => String(v).padStart(2, '0'))
    .join(':');
};
export const duration = (ms) => {
  const m = Math.floor(Math.max(0, ms) / 60000);
  return m >= 60 ? `${Math.floor(m / 60)}j ${m % 60}m` : `${m}m`;
};
export const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ],
  );
export function mixHex(a, b, ratio) {
  const channels = (hex) =>
    [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const first = channels(a),
    second = channels(b);
  return (
    '#' +
    first
      .map((v, i) =>
        Math.round(v * (1 - ratio) + second[i] * ratio)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}
export function contrastRatio(a, b) {
  const luminance = (hex) =>
    [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const x = luminance(a),
    y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
export function newState(now = Date.now()) {
  return {
    version: 3,
    subjects: [],
    tasks: [],
    sessions: [],
    timer: { subjectId: '', elapsedMs: 0, startedAt: null, runId: uid() },
    settings: {
      goal: 240,
      theme: 'light',
      themeKey: 'olive',
      interfaceStyle: 'studio',
    },
    academic: newAcademic(),
    learning: newLearning(),
    updatedAt: now,
  };
}
export function restoreLocalState(raw, now = Date.now()) {
  if (!raw) return { state: newState(now), reset: false };
  const saved = JSON.parse(raw);
  return { state: validateState(saved), reset: false };
}
export const hasActiveSession = (s) =>
  s.timer.startedAt !== null || s.timer.elapsedMs > 0;
// Finish a running timer in the copy used for guest recovery.
function pauseTimer(s, now = Date.now()) {
  if (s.timer.startedAt === null) return 0;
  const ms = Math.max(0, now - s.timer.startedAt);
  if (ms > 0 && s.sessions.length >= LIMITS.sessions)
    throw new LocalisedError('error.sessionLimitUnchanged');
  if (ms > 0)
    s.sessions.push({
      id: uid(),
      runId: s.timer.runId,
      subjectId: s.timer.subjectId,
      start: s.timer.startedAt,
      end: s.timer.startedAt + ms,
      durationMs: ms,
      ...(s.timer.context ? { context: structuredClone(s.timer.context) } : {}),
    });
  s.timer.elapsedMs += ms;
  s.timer.startedAt = null;
  return ms;
}
function finishTimer(s, now = Date.now()) {
  pauseTimer(s, now);
  const ms = s.timer.elapsedMs;
  s.timer.elapsedMs = 0;
  s.timer.runId = uid();
  delete s.timer.context;
  return ms;
}
function invalidState() {
  throw new LocalisedError('error.backupFormat');
}
const validId = (id) =>
  typeof id === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(id);
const validTime = (time) =>
  Number.isSafeInteger(time) && time >= 0 && time <= 8640000000000000;

function validateEnvelope(value) {
  if (!value || ![1, 2, 3].includes(value.version)) invalidState();
  validateCollectionLimits(value);
  if (!value.timer || !value.settings) invalidState();
  if (value.version === 3 && !value.academic) invalidState();
  if (value.demo === true) throw new LocalisedError('error.demoBackup');
}
function validateCollectionLimits(value) {
  for (const field of ['subjects', 'tasks', 'sessions'])
    if (!Array.isArray(value[field]) || value[field].length > LIMITS[field])
      invalidState();
}
function claimId(record, ids) {
  if (!record) invalidState();
  if (!validId(record.id) || ids.has(record.id)) invalidState();
  ids.add(record.id);
}
function validateText(value, maximum) {
  if (typeof value !== 'string') invalidState();
  if (!value.trim() || value.length > maximum)
    invalidState();
}
function validatedSubjects(records) {
  const ids = new Set();
  return records.map((record) => {
    claimId(record, ids);
    validateText(record.name, 80);
    if (!/^#[0-9a-f]{6}$/i.test(record.color)) invalidState();
    if (record.archived !== undefined && typeof record.archived !== 'boolean')
      invalidState();
    return { id: record.id, name: record.name.trim(), color: record.color, archived: !!record.archived };
  });
}
function validatedTasks(records, subjects) {
  const ids = new Set();
  return records.map((record) => {
    claimId(record, ids);
    validateText(record.title, 300);
    if (typeof record.done !== 'boolean' || !validCivilDate(record.date))
      invalidState();
    if (record.subjectId && !subjects.has(record.subjectId)) invalidState();
    return {
      id: record.id, title: record.title.trim(), date: record.date,
      done: record.done, subjectId: record.subjectId || '',
      ...(record.context ? { context: validateContext(record.context) } : {}),
      ...validateTaskExtras(record),
    };
  });
}
function validateSessionTime(record) {
  if (!validTime(record.start) || !validTime(record.end)) invalidState();
  if (record.end < record.start) invalidState();
  if (!Number.isSafeInteger(record.durationMs)) invalidState();
  if (record.durationMs !== record.end - record.start) invalidState();
}
function validatedSessions(records, subjects) {
  const ids = new Set(), runSubjects = new Map();
  const sessions = records.map((record) => {
    claimId(record, ids);
    if (!validId(record.runId) || !subjects.has(record.subjectId)) invalidState();
    validateSessionTime(record);
    if (runSubjects.has(record.runId) && runSubjects.get(record.runId) !== record.subjectId)
      invalidState();
    runSubjects.set(record.runId, record.subjectId);
    return {
      id: record.id, runId: record.runId, subjectId: record.subjectId,
      start: record.start, end: record.end, durationMs: record.durationMs,
      ...(record.context ? { context: validateContext(record.context) } : {}),
    };
  });
  return { sessions, runSubjects };
}
function validateTimerShape(timer, subjects) {
  if (!Number.isSafeInteger(timer.elapsedMs) || timer.elapsedMs < 0) invalidState();
  if (!validId(timer.runId)) invalidState();
  if (timer.subjectId && !subjects.some((subject) => subject.id === timer.subjectId)) invalidState();
  if (timer.startedAt === null) return;
  if (!validTime(timer.startedAt) || timer.startedAt > Date.now() + 60000) invalidState();
}
function validateTimerSubject(timer, subjects) {
  if (timer.startedAt !== null || timer.elapsedMs > 0) {
    const subject = subjects.find((item) => item.id === timer.subjectId);
    if (!subject || subject.archived) invalidState();
  }
}
function validateTimerHistory(timer, sessions, runSubjects) {
  const savedElapsed = sessions.filter((item) => item.runId === timer.runId)
    .reduce((sum, item) => sum + item.durationMs, 0);
  if (savedElapsed !== timer.elapsedMs) invalidState();
  if (runSubjects.has(timer.runId) && runSubjects.get(timer.runId) !== timer.subjectId)
    invalidState();
}
function validatedTimer(timer, subjects, sessions, runSubjects) {
  validateTimerShape(timer, subjects);
  validateTimerSubject(timer, subjects);
  validateTimerHistory(timer, sessions, runSubjects);
  return {
    subjectId: timer.subjectId || '', elapsedMs: timer.elapsedMs,
    startedAt: timer.startedAt, runId: timer.runId,
    ...(timer.context ? { context: validateContext(timer.context) } : {}),
  };
}
function validateIntervals(sessions, timer) {
  // One stopwatch cannot record overlapping intervals, including across subjects.
  const intervals = sessions.filter((item) => item.end > item.start)
    .map((item) => ({ start: item.start, end: item.end }));
  if (timer.startedAt !== null)
    intervals.push({ start: timer.startedAt, end: Infinity });
  intervals.sort((a, b) => a.start - b.start);
  let previousEnd = -Infinity;
  for (const item of intervals) {
    if (item.start < previousEnd) throw new LocalisedError('error.overlap');
    previousEnd = item.end;
  }
}
function validatedSettings(settings) {
  if (!Number.isInteger(settings.goal)) invalidState();
  if (settings.goal < 15 || settings.goal > 1440)
    invalidState();
  if (!['light', 'dark', 'system'].includes(settings.theme)) invalidState();
  if (typeof settings.themeKey !== 'string' || !/^[-a-z0-9]{1,100}$/.test(settings.themeKey))
    invalidState();
  if (!['studio', 'opaline'].includes(settings.interfaceStyle)) invalidState();
  return {
    goal: settings.goal, theme: settings.theme, themeKey: settings.themeKey,
    interfaceStyle: settings.interfaceStyle,
  };
}
export function validateState(value) {
  validateEnvelope(value);
  const subjects = validatedSubjects(value.subjects);
  const subjectIds = new Set(subjects.map((subject) => subject.id));
  const academic = validateAcademic(value.academic);
  if (Object.values(academic.subjectLinks).some((id) => !subjectIds.has(id)))
    invalidState();
  const tasks = validatedTasks(value.tasks, subjectIds);
  const { sessions, runSubjects } = validatedSessions(value.sessions, subjectIds);
  const timer = validatedTimer(value.timer, subjects, sessions, runSubjects);
  validateIntervals(sessions, timer);
  return {
    version: 3, academic, learning: validateLearning(value.learning, value.tasks),
    subjects, tasks, sessions, timer, settings: validatedSettings(value.settings),
    updatedAt: Number.isFinite(value.updatedAt) ? value.updatedAt : Date.now(),
  };
}

export function backupState(s, now = Date.now()) {
  const copy = structuredClone(s);
  finishTimer(copy, now);
  return validateState(copy);
}
