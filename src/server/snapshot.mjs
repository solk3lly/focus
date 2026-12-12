import {isValidIsoDate, isValidTimeZone} from "../shared/data.mjs";
import {defaultSettings, emptyState, findSubject, subjectColors, subjectKey, subjectName} from "../shared/model.mjs";

export const subtests = {
  PU: "Penalaran Umum",
  PPU: "Pengetahuan dan Pemahaman Umum",
  PBM: "Pemahaman Bacaan dan Menulis",
  PK: "Pengetahuan Kuantitatif",
  LBI: "Literasi Bahasa Indonesia",
  LBE: "Literasi Bahasa Inggris",
  PM: "Penalaran Matematika",
};

const requiredArrays = ["subjects", "practice", "sessions", "studyDays", "practiceVolume"];
const optionalArrays = ["evidence", "breaks", "tasks", "ddays", "dayOffs", "syllabus", "seasons"];

function text(value) {
  if (typeof value !== "string" || !value.trim()) throw new Error("Text field cannot be empty.");
  return value.trim();
}

function count(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("Invalid numeric value.");
  return value;
}

const optionalCount = value => (value == null ? null : count(value));

function dateKey(value) {
  if (!isValidIsoDate(value)) throw new Error("Invalid calendar date.");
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
