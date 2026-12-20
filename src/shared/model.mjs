import {
  DEFAULT_TIMEZONE, STUDY_DAY_START_HOUR, getActiveDayStartHour, getActiveFormatLocale, cachedStudyDayStart, dateRange, daysInMonthOf,
  formatUtcDay, getActiveTimeZone, localDateTimeToUtc, shiftDay, shiftMonth, timeZoneOffsetMs,
} from "./data.mjs";

export const subjectColors = ["ungu", "biru", "hijau", "jingga", "merah", "teal", "kuning", "merah-muda"];
export const subjectColorLabels = {
  ungu: "Purple", biru: "Blue", hijau: "Green", jingga: "Orange",
  merah: "Red", teal: "Teal", kuning: "Yellow", "merah-muda": "Pink",
};
let cachedNumLoc = "";
let cachedNumFmt = null;
let cachedPctFmt = null;
function ensureNumberFormats() {
  const loc = getActiveFormatLocale();
  if (loc !== cachedNumLoc || !cachedNumFmt) {
    cachedNumLoc = loc;
    cachedNumFmt = new Intl.NumberFormat(loc);
    cachedPctFmt = new Intl.NumberFormat(loc, {style: "percent", maximumFractionDigits: 1});
  }
}
export const numberFormat = {
  format(value) { ensureNumberFormats(); return cachedNumFmt.format(value); },
  resolvedOptions() { ensureNumberFormats(); return cachedNumFmt.resolvedOptions(); },
};
export const percentFormat = {
  format(value) { ensureNumberFormats(); return cachedPctFmt.format(value); },
  resolvedOptions() { ensureNumberFormats(); return cachedPctFmt.resolvedOptions(); },
};

const DAY_MS = 86400000;
const STUDY_DAY_OFFSET_MS = STUDY_DAY_START_HOUR * 3600000;
const MASTERY_WEIGHTS = {untouched: 0, learning: 1 / 3, practiced: 2 / 3, mastered: 1};

export const defaultSettings = () => ({dailyGoalMinutes: 240, streakMinMinutes: 60, timeZone: DEFAULT_TIMEZONE});

export function emptyState() {
  return {
    version: 2, subjects: [], practice: [], sessions: [], studyDays: [], practiceVolume: [],
    evidence: [], breaks: [], tasks: [], ddays: [], dayOffs: [], syllabus: [], seasons: [],
    settings: defaultSettings(),
  };
}

export function subjectName(value) {
  if (typeof value !== "string") throw new Error("Enter a subject name.");
  const name = value.normalize("NFC").trim().replace(/\s+/gu, " ");
  const validLength = name.length > 0 && name.length <= 100;
  if (!validLength || /[\p{Cc}\p{Cf}]/u.test(name)) throw new Error("Invalid subject name.");
  return name;
}

export function subjectKey(value) {
  return subjectName(value).toLowerCase();
}

export const findSubject = (data, id, index = null) =>
  index?.subjectsById ? index.subjectsById.get(id) : data.subjects.find(subject => subject.id === id);

export const displaySubject = (data, id, fallback, index = null) =>
  findSubject(data, id, index)?.name ?? fallback ?? "No subject";

const WEEKDAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

export function goalForDay(settings = {}, prefs = {}, date = "") {
  const base = Number(settings?.dailyGoalMinutes) || 240;
  if (!date || !prefs?.dailyGoalsByWeekday || typeof prefs.dailyGoalsByWeekday !== "object") return base;
  const day = new Date(date + "T00:00:00Z").getUTCDay();
  const custom = Number(prefs.dailyGoalsByWeekday[WEEKDAY_KEYS[day]]);
  return Number.isFinite(custom) && custom >= 15 && custom <= 1440 ? custom : base;
}

export function studyDay(time = Date.now(), tz = getActiveTimeZone(), startHour = getActiveDayStartHour()) {
  const ms = time instanceof Date ? time.getTime() : Number(time);
  const offset = timeZoneOffsetMs(ms, tz);
  const localMs = ms + offset;
  const utcDay = Math.floor(localMs / DAY_MS);
  const msInDay = localMs - utcDay * DAY_MS;
  return formatUtcDay(msInDay < startHour * 3600000 ? utcDay - 1 : utcDay);
}

export const dayStart = (date, tz = getActiveTimeZone()) => cachedStudyDayStart(date, tz);

export function studyTimestamp(date, time, tz = getActiveTimeZone()) {
  const [h, m] = String(time).split(":").map(Number);
  const targetDate = h < getActiveDayStartHour() ? shiftDay(date, 1) : date;
  return localDateTimeToUtc(targetDate, h, m, tz);
}

function segmentsOnDayBounds(segments, start, end) {
  if (!Array.isArray(segments)) return 0;
  let totalMs = 0;
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const lo = seg[0] > start ? seg[0] : start;
    const hi = seg[1] < end ? seg[1] : end;
    if (hi > lo) totalMs += hi - lo;
  }
  return totalMs / 1000;
}

export function segmentsOnDay(segments, date) {
  if (!Array.isArray(segments)) return 0;
  return segmentsOnDayBounds(segments, dayStart(date), dayStart(shiftDay(date, 1)));
}

export function sessionOnDay(session, date) {
  if (session.kind === "legacy") return session.date === date ? session.durationSeconds : 0;
  return segmentsOnDay(session.segments, date);
}

export function breakFor(data, date, index = null) {
  const rows = index ? (index.breaksByDay.get(date) ?? []) : (data.breaks ?? []);
  if (!rows.length) return 0;
  const start = dayStart(date);
  const end = dayStart(shiftDay(date, 1));
  let total = 0;
  for (let i = 0; i < rows.length; i++) total += segmentsOnDayBounds(rows[i].segments, start, end);
  return total;
}

function addDaysForSegments(targetMap, row, segments, durationByDay = null) {
  if (!Array.isArray(segments) || !segments.length) return;
  let seen = null;
  let singleSeen = null;
  for (let i = 0; i < segments.length; i++) {
    const [a, b] = segments[i];
    if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) continue;
    const first = studyDay(a);
    const last = studyDay(b - 1);
    if (first === last) {
      if (durationByDay) durationByDay.set(first, (durationByDay.get(first) ?? 0) + (b - a) / 1000);
      if (singleSeen !== first && !(seen && seen.has(first))) {
        if (singleSeen === null) singleSeen = first;
        else {
          if (!seen) { seen = new Set([singleSeen]); }
          seen.add(first);
        }
        let bucket = targetMap.get(first);
        if (!bucket) { bucket = []; targetMap.set(first, bucket); }
        bucket.push(row);
      }
      continue;
    }
    let cursor = first;
    for (let guard = 0; guard < 366; guard++) {
      const next = shiftDay(cursor, 1);
      if (durationByDay) {
        const start = dayStart(cursor);
        const end = dayStart(next);
        const lo = a > start ? a : start;
        const hi = b < end ? b : end;
        if (hi > lo) durationByDay.set(cursor, (durationByDay.get(cursor) ?? 0) + (hi - lo) / 1000);
      }
      if (singleSeen !== cursor && !(seen && seen.has(cursor))) {
        if (singleSeen === null) singleSeen = cursor;
        else {
          if (!seen) { seen = new Set([singleSeen]); }
          seen.add(cursor);
        }
        let bucket = targetMap.get(cursor);
        if (!bucket) { bucket = []; targetMap.set(cursor, bucket); }
        bucket.push(row);
      }
      if (cursor >= last) break;
      cursor = next;
    }
  }
}

function computeLatestSession(sessions) {
  let latest = null;
  for (let i = 0; i < sessions.length; i++) {
    const session = sessions[i];
    const segs = session.segments;
    const end = segs?.length ? segs[segs.length - 1][1] : undefined;
    const timed = Number.isFinite(end);
    let order = timed ? end - 1 : NaN;
    if (!timed) {
      order = dayStart(session.date);
      if (session.startTime) {
        const secs = session.durationSeconds ?? 0;
        const estimatedEnd = studyTimestamp(session.date, session.startTime) + secs * 1000;
        if (Number.isFinite(estimatedEnd)) order = Math.min(estimatedEnd, order + DAY_MS - 1);
      }
    }
    if (Number.isFinite(order) && (!latest || order >= latest.order)) {
      latest = {session, timed, order};
    }
  }
  return latest;
}

function sessionIndex(data) {
  const sessionsByDay = new Map();
  const legacyByDay = new Map();
  const durationByDay = new Map();
  const studyDates = new Set();
  for (const row of data.studyDays ?? []) {
    if (row?.date) {
      legacyByDay.set(row.date, row);
      if (row.durationSeconds > 0) {
        durationByDay.set(row.date, row.durationSeconds);
        studyDates.add(row.date);
      }
    }
  }
  const sessions = data.sessions ?? [];
  for (let i = 0; i < sessions.length; i++) {
    const session = sessions[i];
    if (session.kind === "legacy") {
      if (!session.date) continue;
      let bucket = sessionsByDay.get(session.date);
      if (!bucket) { bucket = []; sessionsByDay.set(session.date, bucket); }
      bucket.push(session);
      if (session.durationSeconds > 0) {
        studyDates.add(session.date);
        if (!legacyByDay.has(session.date)) {
          durationByDay.set(session.date, (durationByDay.get(session.date) ?? 0) + session.durationSeconds);
        }
      }
    } else {
      addDaysForSegments(sessionsByDay, session, session.segments, durationByDay);
    }
  }
  for (const date of sessionsByDay.keys()) studyDates.add(date);
  return {sessionsByDay, legacyByDay, durationByDay, latestSession: computeLatestSession(sessions),
    sortedStudyDates: [...studyDates].sort()};
}

function breakIndex(data) {
  const breaksByDay = new Map();
  for (const row of data.breaks ?? []) {
    addDaysForSegments(breaksByDay, row, row.segments);
  }
  return breaksByDay;
}

function taskIndex(data) {
  const tasksByDay = new Map();
  const taskDates = new Set();
  for (const task of data.tasks ?? []) {
    if (!task?.date) continue;
    taskDates.add(task.date);
    let bucket = tasksByDay.get(task.date);
    if (!bucket) { bucket = []; tasksByDay.set(task.date, bucket); }
    bucket.push(task);
  }
  return {tasksByDay, taskDates};
}

function masteryIndex(data) {
  const masteryRaw = new Map();
  for (const node of data.syllabus ?? []) {
    let entry = masteryRaw.get(node.subjectId);
    if (!entry) { entry = {total: 0, mastered: 0, weighted: 0}; masteryRaw.set(node.subjectId, entry); }
    entry.total += 1;
    if (node.stage === "mastered") entry.mastered += 1;
    entry.weighted += MASTERY_WEIGHTS[node.stage] ?? 0;
  }
  const masteryBySubject = new Map();
  for (const [subjectId, entry] of masteryRaw) {
    masteryBySubject.set(subjectId, {
      total: entry.total,
      mastered: entry.mastered,
      percent: Math.round((entry.weighted / entry.total) * 100),
    });
  }

  return masteryBySubject;
}

// Only pass a previous index for copy-on-write snapshots. Mutable stores rebuild from scratch.
export function indexStudyData(data, previous = null) {
  const zone = getActiveTimeZone();
  const dayStartHour = getActiveDayStartHour();
  const same = key => previous?.source && previous.source[key] === data[key];
  const reuseTime = previous?.source?.viewMeta === data.viewMeta && previous?.zone === zone && previous?.dayStartHour === dayStartHour && same("sessions") && same("studyDays");
  const meta = data.viewMeta;
  const time = reuseTime ? previous.time : sessionIndex(data);
  if (!reuseTime && meta?.durations) {
    for (const [day, seconds] of meta.durations) time.durationByDay.set(day, seconds);
    if (meta.view === "stats" || meta.view === "arcs") time.sortedStudyDates = [...time.durationByDay.keys()].sort();
  }
  const tasks = same("tasks") && previous.source.viewMeta === meta ? previous.tasks : taskIndex(data);
  if (meta?.taskDates) tasks.taskDates = new Set(meta.taskDates);
  const breaksByDay = previous?.zone === zone && previous?.dayStartHour === dayStartHour && same("breaks") ? previous.breaksByDay : breakIndex(data);
  const dayOffSet = same("dayOffs") ? previous.dayOffSet : new Set(data.dayOffs ?? []);
  const reuseDays = reuseTime && previous.breaksByDay === breaksByDay && previous.dayOffSet === dayOffSet;
  return {
    source: data, zone, dayStartHour, time, tasks, ...time, ...tasks, breaksByDay, dayOffSet,
    history: same("practice") ? previous.history : undefined,
    practiceDates: meta?.practiceDates ?? (same("practice") ? previous.practiceDates : undefined),
    studyPrefix: reuseTime ? previous.studyPrefix : undefined,
    masteryPanel: same("subjects") && same("syllabus") ? previous.masteryPanel : undefined,
    subjectsById: same("subjects") ? previous.subjectsById : new Map((data.subjects ?? []).map(row => [row.id, row])),
    masteryBySubject: meta?.mastery ? new Map(meta.mastery) : same("syllabus") ? previous.masteryBySubject : masteryIndex(data),
    stretchBaseByDay: reuseDays ? previous.stretchBaseByDay : new Map(),
    days: reuseDays ? previous.days : new Map(),
    streaks: reuseTime && same("dayOffs") ? previous.streaks : {},
  };
}

export function studyFor(data, date, index = null) {
  const legacy = index ? index.legacyByDay.get(date) : data.studyDays.find(day => day.date === date);
  const totals = new Map();
  let durationSeconds = legacy?.durationSeconds ?? 0;
  for (const subject of legacy?.subjects ?? []) totals.set(subject.subjectId, subject.durationSeconds);

  const candidateSessions = index ? (index.sessionsByDay.get(date) ?? []) : data.sessions;
  const candidateBreaks = index ? (index.breaksByDay.get(date) ?? []) : (data.breaks ?? []);
  const needBounds = candidateBreaks.length > 0 || candidateSessions.some(s => s.kind !== "legacy");
  const start = needBounds ? dayStart(date) : 0;
  const end = needBounds ? dayStart(shiftDay(date, 1)) : 0;

  const sessions = [];
  for (let i = 0; i < candidateSessions.length; i++) {
    const session = candidateSessions[i];
    const seconds = session.kind === "legacy"
      ? (session.date === date ? session.durationSeconds : 0)
      : segmentsOnDayBounds(session.segments, start, end);
    if (!seconds) continue;
    sessions.push({...session, durationSeconds: seconds});
    if (legacy && session.kind === "legacy") continue;
    durationSeconds += seconds;
    totals.set(session.subjectId, (totals.get(session.subjectId) ?? 0) + seconds);
  }

  const breaks = [];
  let breakSeconds = 0;
  for (let i = 0; i < candidateBreaks.length; i++) {
    const row = candidateBreaks[i];
    const seconds = segmentsOnDayBounds(row.segments, start, end);
    if (!seconds) continue;
    breakSeconds += seconds;
    breaks.push({...row, durationSeconds: seconds});
  }

  return {
    date, durationSeconds, breakSeconds, breaks,
    dayOff: index ? index.dayOffSet.has(date) : (data.dayOffs ?? []).includes(date),
    sessions, totals,
  };
}

export function heatmapThresholds(dailyGoalMinutes = 240) {
  const goal = Math.max(15, Number(dailyGoalMinutes) || 240) * 60;
  return {t1: Math.round(goal * 0.5), t2: goal, t3: Math.round(goal * 1.5)};
}

export function heatmapLevel(seconds, dailyGoalMinutes = 240, thresholds = null) {
  if (seconds <= 0) return 0;
  const {t1, t2, t3} = thresholds ?? heatmapThresholds(dailyGoalMinutes);
  if (seconds < t1) return 1;
  if (seconds < t2) return 2;
  if (seconds < t3) return 3;
  return 4;
}

export function dayDiff(targetDate, fromDate) {
  const ty = Number(targetDate.slice(0, 4));
  const tm = Number(targetDate.slice(5, 7));
  const td = Number(targetDate.slice(8, 10));
  const fy = Number(fromDate.slice(0, 4));
  const fm = Number(fromDate.slice(5, 7));
  const fd = Number(fromDate.slice(8, 10));
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / DAY_MS);
}

export function formatDday(targetDate, fromDate) {
  const diff = dayDiff(targetDate, fromDate);
  if (diff > 0) return `D - ${diff}`;
  if (diff === 0) return "D-Day";
  return `D + ${Math.abs(diff)}`;
}

export function primaryDday(ddays, today) {
  if (!ddays?.length) return null;
  const annotated = ddays.map(item => ({...item, diff: dayDiff(item.date, today)}));
  const upcoming = annotated.filter(item => item.diff >= 0).sort((a, b) => a.diff - b.diff);
  if (upcoming.length) return upcoming[0];
  return annotated.sort((a, b) => b.diff - a.diff)[0];
}

export function streakCount(data, today, index = null, options = null) {
  if (!options && data.viewMeta?.day === today && Number.isInteger(data.viewMeta.streak)) return data.viewMeta.streak;
  const idx = index ?? indexStudyData(data);
  const minSeconds = (data.settings?.streakMinMinutes ?? 60) * 60;
  const durations = idx.durationByDay;
  const restDays = Array.isArray(options?.restDays) ? new Set(options.restDays) : null;
  const freezeDates = options?.freezeDates instanceof Set ? options.freezeDates : null;
  const isExempt = day => idx.dayOffSet.has(day)
    || Boolean(freezeDates?.has(day))
    || Boolean(restDays?.has(new Date(day + "T00:00:00Z").getUTCDay()));
  if (!options && idx.streaks?.today === today && idx.streaks.min === minSeconds) return idx.streaks.count;
  let cursor = today;
  const todayStudy = durations ? (durations.get(today) ?? 0) : studyFor(data, today, idx).durationSeconds;
  if (todayStudy < minSeconds && !isExempt(today)) cursor = shiftDay(today, -1);
  let count = 0;
  while (true) {
    const seconds = durations ? (durations.get(cursor) ?? 0) : studyFor(data, cursor, idx).durationSeconds;
    if (seconds >= minSeconds) count++;
    else if (!isExempt(cursor)) break;
    cursor = shiftDay(cursor, -1);
  }
  if (!options && idx.streaks) Object.assign(idx.streaks, {today, min: minSeconds, count});
  return count;
}

export function bestStreakCount(data, index = null, options = null) {
  const idx = index ?? indexStudyData(data);
  const minSeconds = (data.settings?.streakMinMinutes ?? 60) * 60;
  const durations = idx.durationByDay;
  const restDays = Array.isArray(options?.restDays) && options.restDays.length ? new Set(options.restDays) : null;
  const isExempt = day => idx.dayOffSet.has(day)
    || Boolean(restDays?.has(new Date(day + "T00:00:00Z").getUTCDay()));
  if (!restDays && idx.streaks?.bestMin === minSeconds) return idx.streaks.best;
  let best = 0;
  let run = 0;
  let previous = null;
  for (const date of idx.sortedStudyDates) {
    const seconds = durations ? (durations.get(date) ?? 0) : studyFor(data, date, idx).durationSeconds;
    if (seconds < minSeconds) {
      if (!isExempt(date)) { run = 0; previous = null; }
      continue;
    }
    if (previous) {
      const gap = dayDiff(date, previous) - 1;
      if (gap > 0) {
        let bridged = restDays ? gap <= 366 : gap <= idx.dayOffSet.size;
        for (let step = 1; bridged && step <= gap; step++) {
          if (!isExempt(shiftDay(previous, step))) bridged = false;
        }
        if (!bridged) run = 0;
      }
    }
    run += 1;
    if (run > best) best = run;
    previous = date;
  }
  if (!restDays && idx.streaks) Object.assign(idx.streaks, {bestMin: minSeconds, best});
  return best;
}

function collectFallbacks(days) {
  const fallbacks = new Map();
  for (const day of days) {
    for (const session of day.sessions) {
      if (session.subjectName && !fallbacks.has(session.subjectId)) fallbacks.set(session.subjectId, session.subjectName);
    }
  }
  return fallbacks;
}

export function durationsBySubject(data, days, index = null) {
  const totals = new Map();
  let total = 0;
  const stats = data.viewMeta?.view === "stats" ? data.viewMeta : null;
  for (const day of days) {
    total += day.durationSeconds;
    for (const [id, seconds] of day.totals) totals.set(id, (totals.get(id) ?? 0) + seconds);
  }
  const fallbacks = collectFallbacks(days);
  for (const [id, seconds, name] of stats?.totals ?? []) {
    totals.set(id, seconds);
    if (name) fallbacks.set(id, name);
  }
  const byId = index?.subjectsById ?? new Map((data.subjects ?? []).map(s => [s.id, s]));
  const rows = [];
  let slice = 0;
  for (const [id, seconds] of totals) {
    const subject = byId.get(id);
    rows.push([subject?.name ?? fallbacks.get(id) ?? "No subject", seconds, subject?.color]);
    slice += seconds;
  }
  if (total > slice) rows.push(["Uncategorized", total - slice]);
  return rows.sort((a, b) => b[1] - a[1]);
}

export function datesInPeriod(date, period, offset = 0) {
  const step = Math.min(0, Math.trunc(Number(offset) || 0));
  if (period === "hari") return [shiftDay(date, step)];
  if (period === "bulan") {
    if (step < 0) {
      const first = shiftMonth(date, step);
      return dateRange(first, daysInMonthOf(first));
    }
    const first = `${date.slice(0, 7)}-01`;
    const length = dayDiff(date, first) + 1;
    return dateRange(first, length);
  }
  return dateRange(shiftDay(date, step * 7 - 6), 7);
}

function segmentBlocks(session, origin, end, name, color) {
  const dayMinutes = Math.max(60, (end - origin) / 60000);
  const out = [];
  for (const [a, b] of session.segments) {
    const startMs = Math.max(a, origin);
    const endMs = Math.min(b, end);
    if (endMs <= startMs) continue;
    out.push({
      id: session.id, subjectName: name, color,
      startMs,
      endMs,
      dayMinutes,
      startMin: Math.min(dayMinutes, (startMs - origin) / 60000),
      endMin: Math.min(dayMinutes, (endMs - origin) / 60000),
      durationSeconds: (endMs - startMs) / 1000,
    });
  }
  return out;
}

export function timelineBlocks(data, day, index = null) {
  const origin = dayStart(day.date);
  const end = dayStart(shiftDay(day.date, 1));
  const byId = index?.subjectsById ?? new Map((data.subjects ?? []).map(s => [s.id, s]));
  const blocks = [];
  for (const session of day.sessions) {
    const subject = byId.get(session.subjectId);
    const color = subject?.color ?? "ungu";
    const name = subject?.name ?? session.subjectName ?? "No subject";
    if (session.segments?.length) {
      blocks.push(...segmentBlocks(session, origin, end, name, color));
      continue;
    }
    if (!session.startTime) continue;
    const startMs = studyTimestamp(day.date, session.startTime);
    if (!Number.isFinite(startMs) || startMs < origin || startMs >= end) continue;
    const dayMinutes = (end - origin) / 60000;
    const startMin = (startMs - origin) / 60000;
    blocks.push({
      id: session.id, subjectName: name, color, startMs, dayMinutes, startMin,
      endMin: Math.min(dayMinutes, startMin + session.durationSeconds / 60),
      durationSeconds: session.durationSeconds,
    });
  }
  return blocks.sort((a, b) => a.startMin - b.startMin);
}

export function insightsFor(data, days) {
  let totalStudy = 0;
  let totalBreak = 0;
  let activeDays = 0;
  let nonOffCount = 0;
  let studyOnNonOffDays = 0;
  let sessionSeconds = 0;
  const sessionIds = new Set();
  for (const day of days) {
    totalStudy += day.durationSeconds;
    totalBreak += day.breakSeconds;
    if (day.durationSeconds > 0) activeDays += 1;
    if (!day.dayOff) {
      nonOffCount += 1;
      studyOnNonOffDays += day.durationSeconds;
    }
    for (const session of day.sessions) {
      sessionIds.add(session.id);
      sessionSeconds += session.durationSeconds;
    }
  }
  return {
    totalStudy,
    totalBreak,
    sessionCount: sessionIds.size,
    activeDays,
    dayOffCount: days.length - nonOffCount,
    avgAllDays: days.length ? Math.round(totalStudy / days.length) : 0,
    avgWithoutDayOff: nonOffCount ? Math.round(studyOnNonOffDays / nonOffCount) : 0,
    avgSession: sessionIds.size ? Math.round(sessionSeconds / sessionIds.size) : 0,
    breakShare: totalStudy + totalBreak > 0 ? totalBreak / (totalStudy + totalBreak) : null,
  };
}

function summarizeSingle(row) {
  if (!row) return "None";
  if (row.score != null) {
    return row.scoreMax != null
      ? `${numberFormat.format(row.score)} / ${numberFormat.format(row.scoreMax)}`
      : `Score ${numberFormat.format(row.score)}`;
  }
  if (row.completed != null) {
    return row.total != null
      ? `${numberFormat.format(row.completed)} / ${numberFormat.format(row.total)} completed`
      : `${numberFormat.format(row.completed)} completed`;
  }
  for (const [key, label] of [["correct", "correct"], ["wrong", "incorrect"], ["blank", "unanswered"], ["total", "total"]]) {
    if (row[key] != null) return `${numberFormat.format(row[key])} ${label}`;
  }
  return "None";
}

export function formatResultSummary(results) {
  let correct = 0;
  let total = 0;
  let hasScored = false;
  for (let i = 0; i < results.length; i++) {
    const row = results[i];
    if (row.correct != null && row.total > 0) {
      hasScored = true;
      correct += row.correct;
      total += row.total;
    }
  }
  if (hasScored) {
    return `${percentFormat.format(correct / total)} correct, ${numberFormat.format(correct)} of ${numberFormat.format(total)}`;
  }
  return summarizeSingle(results[0]);
}
