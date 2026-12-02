import {normalizeSnapshot, shiftDay, subtests, todayKey} from "./data.mjs";

export const subjectColors = ["ungu", "biru", "hijau", "jingga", "merah", "teal", "kuning", "merah-muda"];
export const subjectColorLabels = {
  ungu: "Purple", biru: "Blue", hijau: "Green", jingga: "Orange",
  merah: "Red", teal: "Teal", kuning: "Yellow", "merah-muda": "Pink",
};

const hour = 3600000;
const dayLength = 24 * hour;
const requiredArrays = ["subjects", "practice", "sessions", "studyDays", "practiceVolume", "evidence"];
const optionalArrays = ["breaks", "tasks", "ddays", "dayOffs", "syllabus", "seasons"];

export const defaultSettings = () => ({dailyGoalMinutes: 240, streakMinMinutes: 60});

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
export const studyDay = (time = Date.now()) => todayKey(new Date(time - 5 * hour));
export const dayStart = date => Date.parse(`${date}T05:00:00+08:00`);

export function studyTimestamp(date, time) {
  const timestamp = Date.parse(`${date}T${time}:00+08:00`);
  return timestamp < dayStart(date) ? timestamp + dayLength : timestamp;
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
  const end = start + dayLength;
  return segments.reduce((sum, [a, b]) => sum + Math.max(0, Math.min(b, end) - Math.max(a, start)), 0) / 1000;
}

export function sessionOnDay(session, date) {
  if (session.kind === "legacy") return session.date === date ? session.durationSeconds : 0;
  return segmentsOnDay(session.segments, date);
}

export function breakFor(data, date) {
  return (data.breaks ?? []).reduce((sum, row) => sum + segmentsOnDay(row.segments, date), 0);
}

export function studyFor(data, date) {
  const legacy = data.studyDays.find(day => day.date === date);
  const totals = new Map();
  let durationSeconds = legacy?.durationSeconds ?? 0;
  for (const subject of legacy?.subjects ?? []) totals.set(subject.subjectId, subject.durationSeconds);

  const sessions = [];
  for (const session of data.sessions) {
    const seconds = sessionOnDay(session, date);
    if (!seconds) continue;
    sessions.push({...session, durationSeconds: seconds});
    if (legacy && session.kind === "legacy") continue;
    durationSeconds += seconds;
    totals.set(session.subjectId, (totals.get(session.subjectId) ?? 0) + seconds);
  }
  return {
    date, durationSeconds, breakSeconds: breakFor(data, date),
    dayOff: (data.dayOffs ?? []).includes(date), sessions, totals,
  };
}

export function heatmapLevel(seconds) {
  if (seconds <= 0) return 0;
  if (seconds < 14400) return 1;
  if (seconds < 25200) return 2;
  if (seconds < 36000) return 3;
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

export function streakCount(data, today) {
  const minSeconds = (data.settings?.streakMinMinutes ?? 60) * 60;
  const dayOffSet = new Set(data.dayOffs ?? []);
  let cursor = today;
  const todayStudy = studyFor(data, today).durationSeconds;
  if (todayStudy < minSeconds && !dayOffSet.has(today)) cursor = shiftDay(today, -1);
  let count = 0;
  for (let step = 0; step < 366; step++) {
    const seconds = studyFor(data, cursor).durationSeconds;
    if (seconds >= minSeconds) count++;
    else if (!dayOffSet.has(cursor)) break;
    cursor = shiftDay(cursor, -1);
  }
  return count;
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

export function datesInPeriod(date, period) {
  const first = period === "bulan" ? `${date.slice(0, 7)}-01` : shiftDay(date, period === "minggu" ? -6 : 0);
  const length = (dayStart(date) - dayStart(first)) / dayLength + 1;
  return Array.from({length}, (_, i) => shiftDay(first, i));
}

function legacyMinutes(startTime, durationSeconds) {
  if (!startTime) return null;
  const [h, m] = startTime.split(":").map(Number);
  const raw = ((h - 5 + 24) % 24) * 60 + m;
  return [raw, Math.min(1440, raw + Math.max(1, durationSeconds / 60))];
}

function segmentBlocks(session, origin, name, color) {
  const end = origin + dayLength;
  const out = [];
  for (const [a, b] of session.segments) {
    const startMs = Math.max(a, origin);
    const endMs = Math.min(b, end);
    if (endMs <= startMs) continue;
    out.push({
      id: session.id, subjectName: name, color,
      startMin: (startMs - origin) / 60000,
      endMin: (endMs - origin) / 60000,
      durationSeconds: (endMs - startMs) / 1000,
    });
  }
  return out;
}

export function timelineBlocks(data, day) {
  const origin = dayStart(day.date);
  const blocks = [];
  for (const session of day.sessions) {
    const color = findSubject(data, session.subjectId)?.color ?? "ungu";
    const name = displaySubject(data, session.subjectId, session.subjectName);
    if (session.segments?.length) {
      blocks.push(...segmentBlocks(session, origin, name, color));
      continue;
    }
    const pair = legacyMinutes(session.startTime, session.durationSeconds);
    if (pair) blocks.push({id: session.id, subjectName: name, color, startMin: pair[0], endMin: pair[1], durationSeconds: session.durationSeconds});
  }
  return blocks.sort((a, b) => a.startMin - b.startMin);
}

export function insightsFor(data, days) {
  const totalStudy = days.reduce((sum, day) => sum + day.durationSeconds, 0);
  const totalBreak = days.reduce((sum, day) => sum + day.breakSeconds, 0);
  const sessionIds = new Set(days.flatMap(day => day.sessions.map(session => session.id)));
  const activeDays = days.filter(day => day.durationSeconds > 0).length;
  const nonOffDays = days.filter(day => !day.dayOff).length;
  return {
    totalStudy,
    totalBreak,
    sessionCount: sessionIds.size,
    activeDays,
    dayOffCount: days.length - nonOffDays,
    avgAllDays: days.length ? Math.round(totalStudy / days.length) : 0,
    avgWithoutDayOff: nonOffDays ? Math.round(totalStudy / nonOffDays) : 0,
    avgSession: sessionIds.size ? Math.round(totalStudy / sessionIds.size) : 0,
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
