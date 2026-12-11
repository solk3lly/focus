export const subtests = {
  PU: "Penalaran Umum",
  PPU: "Pengetahuan dan Pemahaman Umum",
  PBM: "Pemahaman Bacaan dan Menulis",
  PK: "Pengetahuan Kuantitatif",
  LBI: "Literasi Bahasa Indonesia",
  LBE: "Literasi Bahasa Inggris",
  PM: "Penalaran Matematika",
};

export const DEFAULT_TIMEZONE = "Asia/Singapore";
export const timeZone = DEFAULT_TIMEZONE;
export const TIMEZONE_LABEL = "UTC+8";
export const TIMEZONE_OFFSET_MINUTES = 8 * 60;
export const TIMEZONE_OFFSET_MS = TIMEZONE_OFFSET_MINUTES * 60000;
export const STUDY_DAY_START_HOUR = 5;
export const STUDY_DAY_OFFSET_MS = STUDY_DAY_START_HOUR * 3600000;

export const COMMON_TIMEZONES = Object.freeze([
  ["Asia/Jakarta", "WIB · Jakarta (UTC+7)"],
  ["Asia/Makassar", "WITA · Makassar (UTC+8)"],
  ["Asia/Singapore", "Singapore / Kuala Lumpur (UTC+8)"],
  ["Asia/Jayapura", "WIT · Jayapura (UTC+9)"],
  ["Asia/Bangkok", "Bangkok (UTC+7)"],
  ["Asia/Manila", "Manila (UTC+8)"],
  ["Asia/Tokyo", "Tokyo (UTC+9)"],
  ["Asia/Seoul", "Seoul (UTC+9)"],
  ["Asia/Kolkata", "India (UTC+5:30)"],
  ["Asia/Dubai", "Dubai (UTC+4)"],
  ["UTC", "UTC (UTC+0)"],
  ["Europe/London", "London (Europe/London)"],
  ["Europe/Berlin", "Berlin / Paris (CET)"],
  ["America/New_York", "New York (Eastern)"],
  ["America/Chicago", "Chicago (Central)"],
  ["America/Denver", "Denver (Mountain)"],
  ["America/Los_Angeles", "Los Angeles (Pacific)"],
  ["America/Sao_Paulo", "Sao Paulo (BRT)"],
  ["Australia/Sydney", "Sydney (Australia/Sydney)"],
  ["Pacific/Auckland", "Auckland (Pacific/Auckland)"],
]);

const FIXED_OFFSETS_MS = new Map([
  ["UTC", 0],
  ["Etc/UTC", 0],
  ["Asia/Jakarta", 7 * 3600000],
  ["Asia/Bangkok", 7 * 3600000],
  ["Asia/Singapore", 8 * 3600000],
  ["Asia/Makassar", 8 * 3600000],
  ["Asia/Kuala_Lumpur", 8 * 3600000],
  ["Asia/Manila", 8 * 3600000],
  ["Asia/Jayapura", 9 * 3600000],
  ["Asia/Tokyo", 9 * 3600000],
  ["Asia/Seoul", 9 * 3600000],
  ["Asia/Kolkata", 5.5 * 3600000],
  ["Asia/Dubai", 4 * 3600000],
]);
const MODERN_EPOCH_MS = Date.UTC(1990, 0, 1);

let activeTimeZone = DEFAULT_TIMEZONE;
const dateFormatters = new Map();
const partsFormatters = new Map();
const tzValidity = new Map();

export function isValidTimeZone(tz) {
  if (typeof tz !== "string") return false;
  const trimmed = tz.trim();
  if (!trimmed || trimmed.length > 64) return false;
  if (tzValidity.has(trimmed)) return tzValidity.get(trimmed);
  let valid = false;
  try {
    new Intl.DateTimeFormat("en-US", {timeZone: trimmed});
    valid = true;
  } catch {
    valid = false;
  }
  tzValidity.set(trimmed, valid);
  return valid;
}

export function getActiveTimeZone() {
  return activeTimeZone;
}

export function setActiveTimeZone(tz) {
  if (isValidTimeZone(tz)) activeTimeZone = tz.trim();
  else activeTimeZone = DEFAULT_TIMEZONE;
  return activeTimeZone;
}

export function detectBrowserTimeZone() {
  try {
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return isValidTimeZone(detected) ? detected : DEFAULT_TIMEZONE;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

function resolveZone(tz) {
  if (tz && isValidTimeZone(tz)) return tz.trim();
  return activeTimeZone;
}

function getDateFormatter(tz) {
  let fmt = dateFormatters.get(tz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
    });
    dateFormatters.set(tz, fmt);
  }
  return fmt;
}

function getPartsFormatter(tz) {
  let fmt = partsFormatters.get(tz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
      hourCycle: "h23",
    });
    partsFormatters.set(tz, fmt);
  }
  return fmt;
}

export function timeZoneOffsetMs(timestamp = Date.now(), tz = activeTimeZone) {
  const safeTz = resolveZone(tz);
  const ms = Number.isFinite(timestamp) ? timestamp : Date.now();
  if (ms >= MODERN_EPOCH_MS && FIXED_OFFSETS_MS.has(safeTz)) {
    return FIXED_OFFSETS_MS.get(safeTz);
  }
  const parts = {};
  for (const {type, value} of getPartsFormatter(safeTz).formatToParts(new Date(ms))) {
    if (type !== "literal") parts[type] = Number(value);
  }
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour % 24, parts.minute, parts.second);
  const baseSec = Math.floor(ms / 1000) * 1000;
  return Math.round((asUtc - baseSec) / 60000) * 60000;
}

export function localDateTimeToUtc(date, hour, minute = 0, tz = activeTimeZone) {
  const safeTz = resolveZone(tz);
  const hh = String(hour).padStart(2, "0");
  const mm = String(minute).padStart(2, "0");
  const guess = Date.parse(`${date}T${hh}:${mm}:00Z`);
  if (!Number.isFinite(guess)) return NaN;
  const offset1 = timeZoneOffsetMs(guess, safeTz);
  let candidate = guess - offset1;
  const offset2 = timeZoneOffsetMs(candidate, safeTz);
  if (offset2 !== offset1) candidate = guess - offset2;
  // Map nonexistent Spring Forward gap times consistently forward into the post-transition hour
  const checkOffset = timeZoneOffsetMs(candidate, safeTz);
  const checkClock = new Date(candidate + checkOffset).toISOString().slice(11, 16);
  if (checkClock !== `${hh}:${mm}`) {
    const afterOffset = timeZoneOffsetMs(candidate + 3600000, safeTz);
    if (afterOffset > checkOffset) {
      candidate = guess - checkOffset;
    }
  }
  return candidate;
}

export function formatTimeWithSecondsOffset(timestamp, offsetMs = null) {
  const offset = offsetMs == null ? timeZoneOffsetMs(timestamp) : offsetMs;
  return new Date(timestamp + offset).toISOString().slice(11, 19);
}

export function timeZoneLabel(tz = activeTimeZone, at = Date.now()) {
  const offsetMin = Math.round(timeZoneOffsetMs(at, tz) / 60000);
  if (offsetMin === 0) return "UTC";
  const sign = offsetMin > 0 ? "+" : "-";
  const abs = Math.abs(offsetMin);
  const hours = Math.floor(abs / 60);
  const mins = abs % 60;
  return mins ? `UTC${sign}${hours}:${String(mins).padStart(2, "0")}` : `UTC${sign}${hours}`;
}

export function formatTimeOffset(timestamp, offsetMs = null) {
  const offset = offsetMs == null ? timeZoneOffsetMs(timestamp) : offsetMs;
  return new Date(timestamp + offset).toISOString().slice(11, 16);
}

export function localHourOf(timestamp, offsetMs = null) {
  const offset = offsetMs == null ? timeZoneOffsetMs(timestamp) : offsetMs;
  return new Date(timestamp + offset).getUTCHours();
}

export function studyDayClockOffset(minutes, startOffsetMs = STUDY_DAY_OFFSET_MS) {
  return new Date(Math.round(minutes * 60000) + startOffsetMs).toISOString().slice(11, 19);
}

export function daysInMonthOf(date) {
  const [year, month] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function todayKey(now = new Date(), tz = activeTimeZone) {
  const safeTz = resolveZone(tz);
  const ms = now instanceof Date ? now.getTime() : Number(now);
  if (ms >= MODERN_EPOCH_MS && FIXED_OFFSETS_MS.has(safeTz)) {
    return new Date(ms + FIXED_OFFSETS_MS.get(safeTz)).toISOString().slice(0, 10);
  }
  const parts = Object.fromEntries(getDateFormatter(safeTz).formatToParts(new Date(ms)).map(({type, value}) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function shiftDay(date, step) {
  const point = new Date(`${date}T00:00:00Z`);
  point.setUTCDate(point.getUTCDate() + step);
  return point.toISOString().slice(0, 10);
}

export function dateLabel(date, fields = {month: "short", day: "numeric"}) {
  return date ? new Intl.DateTimeFormat("en-US", {...fields, timeZone: "UTC"})
    .format(new Date(`${date}T00:00:00Z`)) : "Unknown date";
}

export function dateRange(first, length) {
  return Array.from({length}, (_, index) => shiftDay(first, index));
}

export function weekOf(date) {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return dateRange(shiftDay(date, -((day + 6) % 7)), 7);
}

export function monthGrid(date) {
  const first = `${date.slice(0, 7)}-01`;
  const [year, month] = first.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const lead = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  const totalCells = Math.ceil((lead + daysInMonth) / 7) * 7;
  const gridStart = shiftDay(first, -lead);
  return dateRange(gridStart, totalCells).map(day => ({day, inMonth: day.slice(0, 7) === first.slice(0, 7)}));
}

export function shiftMonth(date, delta) {
  const [year, month] = date.split("-").map(Number);
  const moved = new Date(Date.UTC(year, month - 1 + delta, 1));
  return moved.toISOString().slice(0, 10);
}

export function duration(seconds) {
  if (seconds == null) return "—";
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours) return minutes ? `${hours}h ${minutes}m` : `${hours}h`;
  return minutes ? `${minutes}m` : `${Math.floor(seconds)}s`;
}

export function clockText(seconds) {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(part => String(part).padStart(2, "0")).join(":");
}

function text(value) {
  if (typeof value !== "string" || !value.trim()) throw new Error("Text field cannot be empty.");
  return value.trim();
}

function count(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("Invalid numeric value.");
  return value;
}

const optionalCount = value => value == null ? null : count(value);

function dateKey(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error("Invalid date format.");
  }
  if (shiftDay(value, 0) !== value) throw new Error("Invalid calendar date.");
  return value;
}

function startTime(value) {
  if (value == null) return null;
  if (typeof value !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    throw new Error("Invalid start time.");
  }
  return value;
}

function unique(items, key) {
  if (new Set(items.map(item => item[key])).size !== items.length) {
    throw new Error("Duplicate record IDs found.");
  }
  return items;
}

function resultFrom(result) {
  const {subtest} = result;
  if (!Object.hasOwn(subtests, subtest)) throw new Error("Unknown subtest code.");
  const correct = optionalCount(result.correct);
  const wrong = optionalCount(result.wrong);
  const blank = optionalCount(result.blank);
  const counts = [correct, wrong, blank];
  const sum = counts.reduce((total, part) => total + (part ?? 0), 0);
  const complete = counts.every(part => part !== null);
  const total = optionalCount(result.total) ?? (complete ? sum : null);
  const exceedsTotal = total !== null && sum > total;
  const mismatchedTotal = complete && sum !== total;
  if (exceedsTotal || mismatchedTotal) {
    throw new Error("Answer counts do not match the total.");
  }
  return {subtest, correct, wrong, blank, total};
}

function practiceFrom(attempt) {
  if (!["photo", "source"].includes(attempt.verification)) {
    throw new Error("Invalid verification status.");
  }
  if (!attempt.results?.length) throw new Error("Attempt must include at least one result.");
  return {
    id: text(attempt.id), date: attempt.date == null ? null : dateKey(attempt.date),
    title: text(attempt.title), source: text(attempt.source), verification: attempt.verification,
    durationSeconds: optionalCount(attempt.durationSeconds),
    results: unique(attempt.results.map(resultFrom), "subtest"),
  };
}

function sessionFrom(session) {
  return {
    id: text(session.id), date: dateKey(session.date), subject: text(session.subject),
    durationSeconds: count(session.durationSeconds), startTime: startTime(session.startTime),
  };
}

function dayFrom(day) {
  const durationSeconds = count(day.durationSeconds);
  const subjects = (day.subjects ?? []).map(subject => ({
    name: text(subject.name), durationSeconds: count(subject.durationSeconds),
  }));
  if (subjects.reduce((sum, subject) => sum + subject.durationSeconds, 0) > durationSeconds) {
    throw new Error("Subject durations exceed the daily total.");
  }
  return {date: dateKey(day.date), durationSeconds, subjects};
}

function volumeFrom(report) {
  const startDate = report.startDate == null ? null : dateKey(report.startDate);
  const endDate = report.endDate == null ? null : dateKey(report.endDate);
  const hasDateRange = startDate !== null && endDate !== null;
  if (hasDateRange && startDate > endDate) throw new Error("Summary date range is reversed.");
  const categories = report.categories.map(category => ({
    name: text(category.name), count: count(category.count),
  }));
  if (!categories.length) throw new Error("Summary must include at least one category.");
  return {id: text(report.id), source: text(report.source), startDate, endDate, categories: unique(categories, "name")};
}

export function normalizeSnapshot(input) {
  if (input?.version !== 1) throw new Error("Unsupported snapshot version.");
  return {
    version: 1,
    practice: unique(input.practice.map(practiceFrom), "id"),
    sessions: unique(input.sessions.map(sessionFrom), "id"),
    studyDays: unique(input.studyDays.map(dayFrom), "date"),
    practiceVolume: unique((input.practiceVolume ?? []).map(volumeFrom), "id"),
  };
}

export function practiceAccuracy(results) {
  const scored = results.filter(result => result.correct !== null && result.total > 0);
  const denominator = scored.reduce((total, result) => total + result.total, 0);
  const correct = scored.reduce((total, result) => total + result.correct, 0);
  return denominator ? correct / denominator : null;
}
