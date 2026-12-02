import {InputError, text, checkedName} from "./validation.mjs";
import {createSubject, existingSubject} from "./mutations.mjs";

const countNames = ["correct", "wrong", "blank", "total", "completed"];
const metricNames = [...countNames, "score", "scoreMax"];
const attemptFields = ["date", "durationSeconds", "title"];
const resultFields = ["subject", ...countNames, "score"];
export const ALLOWED_SUPPLEMENTS = Object.freeze(["subject", "durationSeconds", "total", "completed", "correct", "wrong", "blank", "date", "title"]);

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
  const exceedsCompleted = metrics.completed !== null && (metrics.correct ?? 0) + (metrics.wrong ?? 0) > metrics.completed;
  const completedExceedsTotal = metrics.total !== null && metrics.completed !== null && metrics.completed > metrics.total;
  const completedMismatch = metrics.total !== null && metrics.completed !== null && metrics.blank !== null &&
    metrics.completed + metrics.blank !== metrics.total;
  if (exceeds || mismatch || exceedsCompleted || completedExceedsTotal || completedMismatch) throw new InputError("Answer counts do not match the total or completed counts.");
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
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new InputError("Invalid result details.");
  const item = {
    subject: checkedName(input.subject),
    ...observedMetrics(input),
    date: checkedDate(input.date),
    title: input.title ? text(input.title) : "Practice result",
    durationSeconds: checkedMetric(input.durationSeconds, "total"),
  };
  if (input.evidenceLabel != null) item.evidenceLabel = checkedName(input.evidenceLabel);
  if (input.supplements !== undefined) {
    if (!Array.isArray(input.supplements) || input.supplements.some(name => !ALLOWED_SUPPLEMENTS.includes(name)) ||
        new Set(input.supplements).size !== input.supplements.length) throw new InputError("Invalid supplements list.");
    item.supplements = [...input.supplements];
  }
  const provenance = checkedProvenance(input.provenance, item);
  if (Object.keys(provenance).length) item.provenance = provenance;
  const derivedFrom = checkedDerivations(input.derivedFrom, provenance);
  if (Object.keys(derivedFrom).length) item.derivedFrom = derivedFrom;
  if (input.durationApproximate !== undefined && typeof input.durationApproximate !== "boolean") {
    throw new InputError("Invalid approximate duration flag.");
  }
  if (input.durationApproximate === true) {
    if (item.durationSeconds === null || provenance.durationSeconds === "ocr" ||
        (!(item.supplements ?? []).includes("durationSeconds") && provenance.durationSeconds !== "user-reported")) {
      throw new InputError("An approximate duration requires a user-reported duration supplement.");
    }
    item.durationApproximate = true;
  }
  return item;
}

function checkedProvenance(raw, item) {
  if (raw == null) return {};
  if (typeof raw !== "object" || Array.isArray(raw)) throw new InputError("Invalid provenance.");
  const provenance = {};
  for (const [field, origin] of Object.entries(raw)) {
    const allowed = countNames.includes(field) ? ["ocr", "user-reported", "derived"] :
      field === "score" ? ["ocr"] : ["ocr", "user-reported"];
    if (![...attemptFields, ...resultFields].includes(field) || !allowed.includes(origin) || item[field] == null) {
      throw new InputError("Invalid provenance field or value.");
    }
    provenance[field] = origin;
  }
  return provenance;
}

function checkedDerivations(raw, provenance) {
  if (raw != null && (typeof raw !== "object" || Array.isArray(raw))) throw new InputError("Invalid derivation metadata.");
  const derivedFrom = {};
  for (const [field, inputs] of Object.entries(raw ?? {})) {
    if (!countNames.includes(field) || provenance[field] !== "derived" || !Array.isArray(inputs) || !inputs.length ||
        new Set(inputs).size !== inputs.length || inputs.some(name => !countNames.includes(name) || name === field || provenance[name] !== "ocr")) {
      throw new InputError("Invalid derivation inputs or provenance.");
    }
    derivedFrom[field] = [...inputs];
  }
  if (Object.entries(provenance).some(([field, origin]) => origin === "derived" && !Object.hasOwn(derivedFrom, field))) {
    throw new InputError("Derived provenance requires derivation inputs.");
  }
  return derivedFrom;
}

function ocrField(record, provenance, field) {
  if (provenance && provenance[field === "scoreMax" ? "score" : field] !== "ocr") return null;
  if (field === "title" && record.title === "Practice result") return null;
  if (field === "durationSeconds" && record.durationApproximate) return null;
  const value = record[field] ?? null;
  return field === "title" && value !== null ? value.normalize("NFC").toLowerCase() : value;
}

function commonDifference(left, leftProvenance, right, rightProvenance, fields) {
  return fields.some(field => {
    const a = ocrField(left, leftProvenance, field);
    const b = ocrField(right, rightProvenance, field);
    return a !== null && b !== null && a !== b;
  });
}

function matchingResult(attempt, item, subjectId) {
  return attempt.results.some(result => {
    if (result.subjectId !== subjectId) return false;
    // Preserve the original comparison when both records predate field provenance.
    if (!attempt.provenance && !result.provenance && !item.provenance) {
      return attempt.title === item.title && attempt.date === item.date &&
        !(attempt.durationSeconds != null && item.durationSeconds !== null && attempt.durationSeconds !== item.durationSeconds) &&
        metricNames.every(name => (result[name] ?? null) === item[name]);
    }
    return !commonDifference(attempt, attempt.provenance, item, item.provenance, attemptFields) &&
      !commonDifference(result, result.provenance, item, item.provenance, metricNames);
  });
}

export function applyEvidence(data, proof, items, batchId) {
  const previous = data.evidence.find(entry => entry.hash === proof.hash);
  if (previous) return {status: "duplicate", ids: previous.ids, createdSubjects: []};
  if (!items.length) throw new InputError("Evidence must include at least one practice result.");
  const next = structuredClone(data);
  const createdSubjects = [];
  const supplementedFields = [];
  const ids = items.map((input, index) => {
    const item = evidenceItem(input);
    const id = appendResult(next, item, `${batchId}:${index}`, createdSubjects);
    const fields = Object.fromEntries(Object.entries(item.provenance ?? {}).filter(([, origin]) => origin !== "ocr"));
    if (Object.keys(fields).length) supplementedFields.push({id, fields});
    return id;
  });
  next.evidence.push({...proof, ids});
  Object.assign(data, next);
  return {status: "saved", ids, createdSubjects, ...(supplementedFields.length ? {supplementedFields} : {})};
}

function appendResult(data, item, id, createdSubjects) {
  const {subject, date, title, durationSeconds, evidenceLabel, durationApproximate, derivedFrom, provenance} = item;
  const match = existingSubject(data, subject);
  if (match?.archived) {
    throw new InputError(`Subject "${match.name}" is archived. Ask the owner to restore it on the website before importing.`, 409);
  }
  if (match && data.practice.some(attempt => matchingResult(attempt, item, match.id))) {
    throw new InputError("This result closely matches an earlier entry. Provide distinguishing evidence to confirm it is a separate attempt.", 409);
  }
  const record = match ?? createSubject(data, `${id}:subject`, subject);
  if (!match) createdSubjects.push({id: record.id, name: record.name});
  const attemptProvenance = Object.fromEntries(attemptFields.filter(field => provenance?.[field]).map(field => [field, provenance[field]]));
  const resultProvenance = Object.fromEntries(resultFields.filter(field => provenance?.[field]).map(field => [field, provenance[field]]));
  const result = {subjectId: record.id, ...Object.fromEntries(metricNames.map(name => [name, item[name]]))};
  if (evidenceLabel) result.evidenceLabel = evidenceLabel;
  if (Object.keys(resultProvenance).length) result.provenance = resultProvenance;
  if (derivedFrom) result.derivedFrom = derivedFrom;
  data.practice.push({
    id, date, title, source: "Evidence import", verification: "photo",
    durationSeconds, ...(durationApproximate ? {durationApproximate: true} : {}),
    ...(Object.keys(attemptProvenance).length ? {provenance: attemptProvenance} : {}), results: [result],
  });
  return id;
}
