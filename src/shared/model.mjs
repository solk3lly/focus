import {
  DEFAULT_TIMEZONE, STUDY_DAY_START_HOUR, dateRange, daysInMonthOf, getActiveTimeZone,
  isValidTimeZone, localDateTimeToUtc, localHourOf, normalizeSnapshot, shiftDay, shiftMonth,
  subtests, timeZoneOffsetMs, todayKey,
} from "./data.mjs";

export const subjectColors = ["ungu", "biru", "hijau", "jingga", "merah", "teal", "kuning", "merah-muda"];
export const subjectColorLabels = {
  ungu: "Purple", biru: "Blue", hijau: "Green", jingga: "Orange",
  merah: "Red", teal: "Teal", kuning: "Yellow", "merah-muda": "Pink",
};

const hour = 3600000;
const dayLength = 24 * hour;
const requiredArrays = ["subjects", "practice", "sessions", "studyDays", "practiceVolume", "evidence"];
const optionalArrays = ["breaks", "tasks", "ddays", "dayOffs", "syllabus", "seasons"];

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

export const findSubject = (data, id) => data.subjects.find(subject => subject.id === id);
export const displaySubject = (data, id, fallback) => findSubject(data, id)?.name ?? fallback ?? "No subject";
export function studyDay(time = Date.now(), tz = getActiveTimeZone()) {
  const ms = time instanceof Date ? time.getTime() : Number(time);
  const date = todayKey(ms, tz);
  const localHour = localHourOf(ms, timeZoneOffsetMs(ms, tz));
  return localHour < STUDY_DAY_START_HOUR ? shiftDay(date, -1) : date;
}
export const dayStart = (date, tz = getActiveTimeZone()) => localDateTimeToUtc(date, STUDY_DAY_START_HOUR, 0, tz);

export function studyTimestamp(date, time, tz = getActiveTimeZone()) {
  const [h, m] = String(time).split(":").map(Number);
  const targetDate = h < STUDY_DAY_START_HOUR ? shiftDay(date, 1) : date;
  return localDateTimeToUtc(targetDate, h, m, tz);
}

function legacySubject(data, value) {
  const name = subjectName(value);
  const id = `legacy:${subjectKey(name)}`;
  if (!findSubject(data, id)) {
    const color = subjectColors[data.subjects.length % subjectColors.length];
    data.subjects.push({id, name, color, archived: false});
  }
  return id;
}

function fromLegacy(input) {
  const legacy = normalizeSnapshot({...input, sessions: input.sessions ?? [], studyDays: input.studyDays ?? []});
  const data = emptyState();
  data.practice = legacy.practice.map(attempt => ({
    ...attempt,
    results: attempt.results.map(({subtest, ...result}) => ({
      ...result, subjectId: legacySubject(data, subtests[subtest]),
    })),
  }));
  data.sessions = legacy.sessions.map(({subject, ...session}) => ({
    ...session, subjectId: legacySubject(data, subject), kind: "legacy",
  }));
  data.studyDays = legacy.studyDays.map(day => ({
    ...day, subjects: day.subjects.map(({name, durationSeconds}) => ({subjectId: legacySubject(data, name), durationSeconds})),
  }));
  data.practiceVolume = legacy.practiceVolume;
  return data;
}

function validInt(value, min, max) {
  const num = Number(value);
  return Number.isSafeInteger(num) && num >= min && num <= max ? num : null;
}

function normalizedSettings(raw) {
  const base = defaultSettings();
  base.dailyGoalMinutes = validInt(raw?.dailyGoalMinutes, 15, 1440) ?? base.dailyGoalMinutes;
  base.streakMinMinutes = validInt(raw?.streakMinMinutes, 5, 720) ?? base.streakMinMinutes;
  if (isValidTimeZone(raw?.timeZone)) base.timeZone = raw.timeZone.trim();
  return base;
}

function readArray(input, key, required) {
  const value = input[key];
  if (value == null && !required) return [];
  if (!Array.isArray(value)) throw new Error(`Invalid ${key} list.`);
  return value;
}

export function fromSnapshot(input) {
  if (input?.version === 1) return fromLegacy(input);
  if (input?.version !== 2) throw new Error("Unsupported data version.");
  const data = emptyState();
  for (const key of requiredArrays) data[key] = readArray(input, key, true);
  for (const key of optionalArrays) data[key] = readArray(input, key, false);
  data.settings = normalizedSettings(input.settings);
  return data;
}

export function segmentsOnDay(segments, date) {
  if (!Array.isArray(segments)) return 0;
  const start = dayStart(date);
  const end = dayStart(shiftDay(date, 1));
  return segments.reduce((sum, [a, b]) => sum + Math.max(0, Math.min(b, end) - Math.max(a, start)), 0) / 1000;
}

export function sessionOnDay(session, date) {
  if (session.kind === "legacy") return session.date === date ? session.durationSeconds : 0;
  return segmentsOnDay(session.segments, date);
}

export function breakFor(data, date, index = null) {
  const rows = index ? (index.breaksByDay.get(date) ?? []) : (data.breaks ?? []);
  return rows.reduce((sum, row) => sum + segmentsOnDay(row.segments, date), 0);
}

function addDaysForSegments(targetMap, row, segments) {
  if (!Array.isArray(segments) || !segments.length) return;
  const seen = new Set();
  for (const [a, b] of segments) {
    if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) continue;
    const first = studyDay(a);
    const last = studyDay(b - 1);
    let cursor = first;
    for (let guard = 0; guard < 366; guard++) {
      if (!seen.has(cursor)) {
        seen.add(cursor);
        let bucket = targetMap.get(cursor);
        if (!bucket) { bucket = []; targetMap.set(cursor, bucket); }
        bucket.push(row);
      }
      if (cursor >= last) break;
      cursor = shiftDay(cursor, 1);
    }
  }
}

export function indexStudyData(data) {
  const sessionsByDay = new Map();
  const breaksByDay = new Map();
  const legacyByDay = new Map();
  const dayOffSet = new Set(data.dayOffs ?? []);
  const studyDates = new Set();

  for (const row of data.studyDays ?? []) {
    if (row?.date) {
      legacyByDay.set(row.date, row);
      if (row.durationSeconds > 0) studyDates.add(row.date);
    }
  }
  for (const session of data.sessions ?? []) {
    if (session.kind === "legacy") {
      if (!session.date) continue;
      let bucket = sessionsByDay.get(session.date);
      if (!bucket) { bucket = []; sessionsByDay.set(session.date, bucket); }
      bucket.push(session);
      if (session.durationSeconds > 0) studyDates.add(session.date);
    } else {
      addDaysForSegments(sessionsByDay, session, session.segments);
    }
  }
  for (const date of sessionsByDay.keys()) studyDates.add(date);
  for (const row of data.breaks ?? []) {
    addDaysForSegments(breaksByDay, row, row.segments);
  }
  return {
    sessionsByDay,
    breaksByDay,
    legacyByDay,
    dayOffSet,
    sortedStudyDates: [...studyDates].sort(),
  };
}

export function studyFor(data, date, index = null) {
  const legacy = index ? index.legacyByDay.get(date) : data.studyDays.find(day => day.date === date);
  const totals = new Map();
  let durationSeconds = legacy?.durationSeconds ?? 0;
  for (const subject of legacy?.subjects ?? []) totals.set(subject.subjectId, subject.durationSeconds);

  const sessions = [];
  const candidateSessions = index ? (index.sessionsByDay.get(date) ?? []) : data.sessions;
  for (const session of candidateSessions) {
    const seconds = sessionOnDay(session, date);
    if (!seconds) continue;
    sessions.push({...session, durationSeconds: seconds});
    if (legacy && session.kind === "legacy") continue;
    durationSeconds += seconds;
    totals.set(session.subjectId, (totals.get(session.subjectId) ?? 0) + seconds);
  }

  const candidateBreaks = index ? (index.breaksByDay.get(date) ?? []) : (data.breaks ?? []);
  const breaks = [];
  let breakSeconds = 0;
  for (const row of candidateBreaks) {
    const seconds = segmentsOnDay(row.segments, date);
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

export function heatmapLevel(seconds, dailyGoalMinutes = 240) {
  if (seconds <= 0) return 0;
  const {t1, t2, t3} = heatmapThresholds(dailyGoalMinutes);
  if (seconds < t1) return 1;
  if (seconds < t2) return 2;
  if (seconds < t3) return 3;
  return 4;
}

export function dayDiff(targetDate, fromDate) {
  const target = Date.parse(`${targetDate}T00:00:00Z`);
  const base = Date.parse(`${fromDate}T00:00:00Z`);
  return Math.round((target - base) / dayLength);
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

export function streakCount(data, today, index = null) {
  const idx = index ?? indexStudyData(data);
  const minSeconds = (data.settings?.streakMinMinutes ?? 60) * 60;
  let cursor = today;
  const todayStudy = studyFor(data, today, idx).durationSeconds;
  if (todayStudy < minSeconds && !idx.dayOffSet.has(today)) cursor = shiftDay(today, -1);
  let count = 0;
  for (let step = 0; step < 366; step++) {
    const seconds = studyFor(data, cursor, idx).durationSeconds;
    if (seconds >= minSeconds) count++;
    else if (!idx.dayOffSet.has(cursor)) break;
    cursor = shiftDay(cursor, -1);
  }
  return count;
}

export function bestStreakCount(data, index = null) {
  const idx = index ?? indexStudyData(data);
  const minSeconds = (data.settings?.streakMinMinutes ?? 60) * 60;
  let best = 0;
  let run = 0;
  let previous = null;
  for (const date of idx.sortedStudyDates) {
    const seconds = studyFor(data, date, idx).durationSeconds;
    if (seconds < minSeconds) {
      if (!idx.dayOffSet.has(date)) { run = 0; previous = null; }
      continue;
    }
    if (previous) {
      const gap = dayDiff(date, previous) - 1;
      if (gap > 0) {
        let bridged = gap <= idx.dayOffSet.size;
        for (let step = 1; bridged && step <= gap; step++) {
          if (!idx.dayOffSet.has(shiftDay(previous, step))) bridged = false;
        }
        if (!bridged) run = 0;
      }
    }
    run += 1;
    if (run > best) best = run;
    previous = date;
  }
  return best;
}

function collectFallbacks(days) {
  const fallbacks = new Map();
  for (const session of days.flatMap(day => day.sessions)) {
    if (session.subjectName && !fallbacks.has(session.subjectId)) fallbacks.set(session.subjectId, session.subjectName);
  }
  return fallbacks;
}

export function durationsBySubject(data, days) {
  const totals = new Map();
  for (const day of days) {
    for (const [id, seconds] of day.totals) totals.set(id, (totals.get(id) ?? 0) + seconds);
  }
  const fallbacks = collectFallbacks(days);
  const rows = [...totals].map(([id, seconds]) => [
    displaySubject(data, id, fallbacks.get(id)), seconds, findSubject(data, id)?.color,
  ]);
  const slice = rows.reduce((sum, [, seconds]) => sum + seconds, 0);
  const total = days.reduce((sum, day) => sum + day.durationSeconds, 0);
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

function legacyMinutes(date, startTime, durationSeconds, origin, dayMinutes) {
  if (!startTime) return null;
  const startMs = studyTimestamp(date, startTime);
  if (!Number.isFinite(startMs)) return null;
  const raw = Math.max(0, Math.min(dayMinutes, (startMs - origin) / 60000));
  return [raw, Math.min(dayMinutes, raw + Math.max(1, durationSeconds / 60))];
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

export function timelineBlocks(data, day) {
  const origin = dayStart(day.date);
  const end = dayStart(shiftDay(day.date, 1));
  const dayMinutes = Math.max(60, (end - origin) / 60000);
  const blocks = [];
  for (const session of day.sessions) {
    const color = findSubject(data, session.subjectId)?.color ?? "ungu";
    const name = displaySubject(data, session.subjectId, session.subjectName);
    if (session.segments?.length) {
      blocks.push(...segmentBlocks(session, origin, end, name, color));
      continue;
    }
    const pair = legacyMinutes(day.date, session.startTime, session.durationSeconds, origin, dayMinutes);
    if (pair) blocks.push({id: session.id, subjectName: name, color, startMin: pair[0], endMin: pair[1], durationSeconds: session.durationSeconds});
  }
  return blocks.sort((a, b) => a.startMin - b.startMin);
}

export function insightsFor(data, days) {
  const totalStudy = days.reduce((sum, day) => sum + day.durationSeconds, 0);
  const totalBreak = days.reduce((sum, day) => sum + day.breakSeconds, 0);
  const sessions = days.flatMap(day => day.sessions);
  const sessionIds = new Set(sessions.map(session => session.id));
  const sessionSeconds = sessions.reduce((sum, session) => sum + session.durationSeconds, 0);
  const activeDays = days.filter(day => day.durationSeconds > 0).length;
  const nonOffDays = days.filter(day => !day.dayOff);
  const studyOnNonOffDays = nonOffDays.reduce((sum, day) => sum + day.durationSeconds, 0);
  return {
    totalStudy,
    totalBreak,
    sessionCount: sessionIds.size,
    activeDays,
    dayOffCount: days.length - nonOffDays.length,
    avgAllDays: days.length ? Math.round(totalStudy / days.length) : 0,
    avgWithoutDayOff: nonOffDays.length ? Math.round(studyOnNonOffDays / nonOffDays.length) : 0,
    avgSession: sessionIds.size ? Math.round(sessionSeconds / sessionIds.size) : 0,
    breakShare: totalStudy + totalBreak > 0 ? totalBreak / (totalStudy + totalBreak) : null,
  };
}

function summarizeSingle(row, num) {
  if (!row) return "None";
  if (row.score != null) return row.scoreMax != null ? `${num.format(row.score)} / ${num.format(row.scoreMax)}` : `Score ${num.format(row.score)}`;
  if (row.completed != null) return row.total != null ? `${num.format(row.completed)} / ${num.format(row.total)} completed` : `${num.format(row.completed)} completed`;
  for (const [key, label] of [["correct", "correct"], ["wrong", "incorrect"], ["blank", "unanswered"], ["total", "total"]]) {
    if (row[key] != null) return `${num.format(row[key])} ${label}`;
  }
  return "None";
}

export function formatResultSummary(results) {
  const num = new Intl.NumberFormat("en-US");
  const pct = new Intl.NumberFormat("en-US", {style: "percent", maximumFractionDigits: 1});
  const scored = results.filter(row => row.correct != null && row.total > 0);
  if (scored.length) {
    const correct = scored.reduce((sum, row) => sum + row.correct, 0);
    const total = scored.reduce((sum, row) => sum + row.total, 0);
    return `${pct.format(correct / total)} correct, ${num.format(correct)} of ${num.format(total)}`;
  }
  return summarizeSingle(results[0], num);
}
