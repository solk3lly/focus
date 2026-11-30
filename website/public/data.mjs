export const subtests = {
  PU: "Penalaran Umum",
  PPU: "Pengetahuan dan Pemahaman Umum",
  PBM: "Pemahaman Bacaan dan Menulis",
  PK: "Pengetahuan Kuantitatif",
  LBI: "Literasi Bahasa Indonesia",
  LBE: "Literasi Bahasa Inggris",
  PM: "Penalaran Matematika",
};

export const timeZone = "Asia/Singapore";

const localDate = new Intl.DateTimeFormat("en-CA", {
  timeZone, year: "numeric", month: "2-digit", day: "2-digit",
});

export function todayKey(now = new Date()) {
  const parts = Object.fromEntries(localDate.formatToParts(now).map(({type, value}) => [type, value]));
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
