import {InputError, text, checkedName} from "./validation.mjs";
import {createSubject, existingSubject} from "./mutations.mjs";

const countNames = ["correct", "wrong", "blank", "total", "completed"];
const metricNames = [...countNames, "score", "scoreMax"];

function checkedDate(date) {
  if (date == null) return null;
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new InputError("Invalid result date.");
  const ms = Date.parse(date);
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== date) throw new InputError("Invalid result date.");
  return date;
}

function checkedMetric(value, name) {
  if (value == null) return null;
  const valid = countNames.includes(name) ? Number.isSafeInteger(value) : Number.isFinite(value);
  const inRange = value >= 0 && value <= 1000000;
  if (!valid || !inRange) throw new InputError("Invalid metric value.");
  return value;
}

function checkCounts(metrics) {
  const counts = [metrics.correct, metrics.wrong, metrics.blank];
  const sum = counts.reduce((total, count) => total + (count ?? 0), 0);
  const exceeds = metrics.total !== null && sum > metrics.total;
  const mismatch = metrics.total !== null && counts.every(count => count !== null) && sum !== metrics.total;
  if (exceeds || mismatch) throw new InputError("Answer counts do not match the total.");
}

function checkScore(metrics) {
  if (metrics.scoreMax === null) return;
  const withinScale = metrics.scoreMax > 0 && metrics.score <= metrics.scoreMax;
  if (metrics.score === null || !withinScale) throw new InputError("Score does not match its scale.");
}

function observedMetrics(input) {
  const metrics = Object.fromEntries(metricNames.map(name => [name, checkedMetric(input[name], name)]));
  if (metricNames.slice(0, -1).every(name => metrics[name] === null)) {
    throw new InputError("Evidence must include at least one measurable result.");
  }
  checkScore(metrics);
  checkCounts(metrics);
  return metrics;
}

export function evidenceItem(input) {
  if (!input || typeof input !== "object") throw new InputError("Invalid result details.");
  return {
    subject: checkedName(input.subject),
    ...observedMetrics(input),
    date: checkedDate(input.date),
    title: input.title ? text(input.title) : "Practice result",
    durationSeconds: checkedMetric(input.durationSeconds, "total"),
  };
}

function matchingResult(attempt, item, subjectId) {
  if (attempt.title !== item.title || attempt.date !== item.date) return false;
  return attempt.results.some(result => result.subjectId === subjectId &&
    metricNames.every(name => (result[name] ?? null) === item[name]));
}

export function applyEvidence(data, proof, items, batchId) {
  const previous = data.evidence.find(entry => entry.hash === proof.hash);
  if (previous) return {status: "duplicate", ids: previous.ids, createdSubjects: []};
  if (!items.length) throw new InputError("Evidence must include at least one practice result.");
  const next = structuredClone(data);
  const createdSubjects = [];
  const ids = items.map((input, index) => appendResult(next, evidenceItem(input), `${batchId}:${index}`, createdSubjects));
  next.evidence.push({...proof, ids});
  Object.assign(data, next);
  return {status: "saved", ids, createdSubjects};
}

function appendResult(data, item, id, createdSubjects) {
  const {subject, date, title, durationSeconds, ...metrics} = item;
  const match = existingSubject(data, subject);
  if (match?.archived) {
    throw new InputError(`Subject "${match.name}" is archived. Ask the owner to restore it on the website before importing.`, 409);
  }
  if (match && data.practice.some(attempt => matchingResult(attempt, item, match.id))) {
    throw new InputError("This result closely matches an earlier entry. Provide distinguishing evidence to confirm it is a separate attempt.", 409);
  }
  const record = match ?? createSubject(data, `${id}:subject`, subject);
  if (!match) createdSubjects.push({id: record.id, name: record.name});
  data.practice.push({
    id, date, title, source: "Evidence import", verification: "photo",
    durationSeconds, results: [{subjectId: record.id, ...metrics}],
  });
  return id;
}
