import {subjectName} from "./model.mjs";

const counts = {correct: "Correct", wrong: "Incorrect", blank: "Unanswered", total: "Total", completed: "Completed"};
export const practiceMetricNames = [...Object.keys(counts), "score", "scoreMax"];
const fields = new Set(["action", "id", "subjectId", "newSubjectName", "title", "date", "durationSeconds", ...practiceMetricNames]);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function metric(value, label, integer = true) {
  if (value == null) return null;
  const valid = integer ? Number.isSafeInteger(value) : Number.isFinite(value);
  if (!valid || value < 0 || value > 1000000) throw new Error(`Enter a valid ${label.toLowerCase()} value.`);
  return value;
}

export function validatePracticeResult(command) {
  if (Object.keys(command).some(key => !fields.has(key))) throw new Error("Unexpected result field.");
  if (typeof command.id !== "string" || !uuid.test(command.id)) throw new Error("Invalid result ID.");
  const hasSubject = command.subjectId != null;
  if (hasSubject === (command.newSubjectName != null)) throw new Error("Select a subject or enter a new subject name.");
  let subject;
  if (hasSubject) {
    if (typeof command.subjectId !== "string" || !command.subjectId.trim() || command.subjectId.length > 120) {
      throw new Error("Select a valid subject.");
    }
    subject = {subjectId: command.subjectId};
  } else {
    subject = {newSubjectName: subjectName(command.newSubjectName)};
  }
  const title = typeof command.title === "string" ? command.title.trim() : "";
  if (!title || title.length > 120 || title.includes("\0")) throw new Error("Enter a title of up to 120 characters.");
  const {date} = command;
  if (typeof date !== "string" || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(date) ||
      date.startsWith("0000-") || !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date) throw new Error("Enter a valid result date.");
  const metrics = Object.fromEntries(Object.entries(counts).map(([key, label]) => [key, metric(command[key], label)]));
  const {correct, wrong, blank, total, completed} = metrics;
  const score = metric(command.score, "Score", false);
  const scoreMax = metric(command.scoreMax, "Score scale", false);
  if (scoreMax !== null && (scoreMax === 0 || score === null || score > scoreMax)) {
    throw new Error("Score must be within its scale.");
  }
  if (Object.values(metrics).every(value => value === null) && score === null) {
    throw new Error("Enter at least one result metric.");
  }
  const answered = (correct ?? 0) + (wrong ?? 0);
  const counted = answered + (blank ?? 0);
  if (total !== null && (counted > total || ([correct, wrong, blank].every(value => value !== null) && counted !== total))) {
    throw new Error("Answer counts must match the total.");
  }
  if (completed !== null && (answered > completed ||
      (total !== null && (completed > total || (blank !== null && completed + blank !== total))))) {
    throw new Error("Completed count does not match the answer counts or total.");
  }
  const durationSeconds = metric(command.durationSeconds, "Duration");
  if (durationSeconds !== null && (durationSeconds === 0 || durationSeconds % 60 !== 0)) {
    throw new Error("Enter the duration in whole minutes.");
  }
  return {action: "practice-save", id: command.id.toLowerCase(), ...subject, title, date,
    ...metrics, score, scoreMax, durationSeconds};
}
