import {
  topicIds,
  agendaIds,
  civilDate,
} from './academic-model.mjs';
import { LocalisedError } from './i18n.mjs';

export const CLOUD_WORKSPACE_BYTES = 3 * 1024 * 1024;
export const TEXT_BYTES = 64 * 1024;
const idOK = (x) => typeof x === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(x);
const fail = (key = 'error.backupFormat') => {
  throw new LocalisedError(key);
};
const bytes = (s) => new TextEncoder().encode(s).byteLength;
const textOK = (s, n) =>
  typeof s === 'string' &&
  s.length <= n &&
  !s.includes('\0') &&
  (s.isWellFormed?.() ?? true);
const int = (n, a, b) => Number.isInteger(n) && n >= a && n <= b;
export function assertCloudCapacity(data) {
  if (bytes(JSON.stringify(data)) > CLOUD_WORKSPACE_BYTES)
    fail('learn.cloudCapacity');
}
export function newLearning() {
  return {
    version: 1,
    calendarId: '',
    planner: {
      weekdays: [1, 2, 3, 4, 5],
      minutesPerDay: 90,
      sessionMinutes: 45,
      estimates: {},
    },
    notes: [],
    resources: [],
    occurrences: {},
    timeEdits: [],
    reminders: { enabled: false, time: '09:00', minutesBefore: 30 },
  };
}
export function validateTaskExtras(task) {
  const out = {};
  if (task.recurrence) {
    const r = task.recurrence;
    if (
      !['daily', 'weekly', 'monthly'].includes(r.frequency) ||
      !int(r.interval, 1, 30) ||
      (r.until && (!civilDate(r.until) || r.until < task.date))
    )
      fail();
    out.recurrence = {
      frequency: r.frequency,
      interval: r.interval,
      until: r.until || '',
    };
  }
  if (task.minutes !== undefined) {
    if (!int(task.minutes, 1, 1440)) fail();
    out.minutes = task.minutes;
  }
  if (task.body !== undefined) {
    if (
      !textOK(task.body, TEXT_BYTES) ||
      bytes(task.body) > TEXT_BYTES ||
      !['md', 'txt'].includes(task.format)
    )
      fail();
    out.body = task.body;
    out.format = task.format;
  }
  return out;
}
export function validatePlanner(p) {
  if (
    !p ||
    !Array.isArray(p.weekdays) ||
    !p.weekdays.length ||
    p.weekdays.length > 7 ||
    p.weekdays.some((x) => !int(x, 0, 6)) ||
    !int(p.minutesPerDay, 1, 1440) ||
    !int(p.sessionMinutes, 1, 1440) ||
    !p.estimates ||
    typeof p.estimates !== 'object' ||
    Array.isArray(p.estimates)
  )
    fail();
  for (const [id, minutes] of Object.entries(p.estimates))
    if (!agendaIds.has(id) || !int(minutes, 1, 1440)) fail();
  return {
    weekdays: [...new Set(p.weekdays)].sort(),
    minutesPerDay: p.minutesPerDay,
    sessionMinutes: p.sessionMinutes,
    estimates: { ...p.estimates },
  };
}
export function validateLearning(value, tasks = []) {
  if (value === undefined) return newLearning();
  if (!value || value.version !== 1) fail();
  const out = newLearning();
  if (
    value.calendarId !== undefined &&
    value.calendarId !== '' &&
    !idOK(value.calendarId)
  )
    fail();
  out.calendarId = value.calendarId || '';
  out.planner = validatePlanner(value.planner);
  for (const field of ['notes', 'resources']) {
    if (!Array.isArray(value[field]) || value[field].length > 2000) fail();
    const ids = new Set();
    out[field] = value[field].map((x) => {
      if (
        !x ||
        !idOK(x.id) ||
        ids.has(x.id) ||
        !topicIds.has(x.topicId) ||
        !textOK(x.title, 160) ||
        !x.title.trim() ||
        !textOK(x.body, TEXT_BYTES) ||
        bytes(x.body) > TEXT_BYTES ||
        !['md', 'txt'].includes(x.format) ||
        !Number.isSafeInteger(x.updatedAt) ||
        x.updatedAt < 0
      )
        fail();
      ids.add(x.id);
      if (field === 'resources' && x.url) {
        if (!textOK(x.url, 2000)) fail();
        try {
          const url = new URL(x.url);
          if (
            !['http:', 'https:'].includes(url.protocol) ||
            x.url.length > 2000 ||
            url.username ||
            url.password
          )
            fail();
        } catch {
          fail();
        }
      }
      return {
        id: x.id,
        topicId: x.topicId,
        title: x.title.trim(),
        body: x.body,
        format: x.format,
        updatedAt: x.updatedAt,
        ...(field === 'resources' ? { url: x.url || '' } : {}),
      };
    });
  }
  if (
    !value.occurrences ||
    typeof value.occurrences !== 'object' ||
    Array.isArray(value.occurrences) ||
    Object.keys(value.occurrences).length > 50000
  )
    fail();
  const taskIds = new Set(tasks.map((x) => x.id));
  for (const [key, status] of Object.entries(value.occurrences)) {
    const split = key.lastIndexOf('@'),
      id = key.slice(0, split),
      date = key.slice(split + 1);
    if (
      !idOK(id) ||
      !civilDate(date) ||
      (typeof status !== 'boolean' && status !== 'skipped')
    )
      fail();
    // Deleted series do not leave an unbounded collection of orphan exceptions.
    if (taskIds.has(id)) out.occurrences[key] = status;
  }
  if (!Array.isArray(value.timeEdits) || value.timeEdits.length > 500) fail();
  const auditIds = new Set();
  out.timeEdits = value.timeEdits.map((x) => {
    if (
      !x ||
      !idOK(x.id) ||
      auditIds.has(x.id) ||
      !Number.isSafeInteger(x.at) ||
      x.at < 0 ||
      x.at > 8640000000000000 ||
      !textOK(x.reason, 300) ||
      !x.reason.trim()
    )
      fail();
    auditIds.add(x.id);
    for (const record of [x.before, x.after])
      if (
        record !== null &&
        (!record ||
          !idOK(record.id) ||
          !idOK(record.runId) ||
          !idOK(record.subjectId) ||
          !Number.isSafeInteger(record.start) ||
          !Number.isSafeInteger(record.end) ||
          record.start < 0 ||
          record.end < record.start ||
          record.durationMs !== record.end - record.start)
      )
        fail();
    if (!x.before && !x.after) fail();
    return {
      id: x.id,
      at: x.at,
      reason: x.reason.trim(),
      before: structuredClone(x.before),
      after: structuredClone(x.after),
    };
  });
  const r = value.reminders;
  if (
    !r ||
    typeof r.enabled !== 'boolean' ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(r.time) ||
    !int(r.minutesBefore, 0, 10080)
  )
    fail();
  out.reminders = {
    enabled: r.enabled,
    time: r.time,
    minutesBefore: r.minutesBefore,
  };
  return out;
}
