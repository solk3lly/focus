import {findSubject} from "../shared/model.mjs";
import {InputError, text} from "./validation.mjs";
import {segmentsFrom} from "./sessions.mjs";

const MAX_BREAK_MS = 3 * 3600000;
const taskStates = ["todo", "half", "done"];

function validDate(value) {
  const ok = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
  const ms = ok ? Date.parse(value) : NaN;
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== value) {
    throw new InputError("Invalid date.");
  }
  return value;
}

function upsertById(rows, record) {
  const index = rows.findIndex(row => row.id === record.id);
  if (index >= 0) rows[index] = record;
  else rows.push(record);
}

function removeById(rows, id, notFound) {
  const index = rows.findIndex(row => row.id === id);
  if (index < 0) throw new InputError(notFound, 404);
  rows.splice(index, 1);
  return {status: "saved", id};
}

function inRangeInt(value, min, max) {
  return Number.isSafeInteger(value) && value >= min && value <= max;
}

function saveBreak(data, command, now) {
  const id = text(command.id);
  const kind = command.kind ?? "rest";
  if (!["rest", "manual"].includes(kind)) throw new InputError("Invalid break type.");
  const segments = segmentsFrom(command.segments, now, 1000, MAX_BREAK_MS);
  const record = {id, kind, segments};
  const current = data.breaks.find(row => row.id === id);
  if (current && JSON.stringify(current) === JSON.stringify(record)) return {status: "unchanged", id};
  if (current) throw new InputError("Break ID is already in use.", 409);
  data.breaks.push(record);
  return {status: "saved", id};
}

function saveTask(data, command) {
  const id = text(command.id);
  const title = text(command.title, 160);
  const date = validDate(command.date);
  const subjectId = command.subjectId ? text(command.subjectId) : null;
  if (subjectId && !findSubject(data, subjectId)) throw new InputError("Select an existing subject.");
  const status = command.status ?? "todo";
  if (!taskStates.includes(status)) throw new InputError("Invalid task status.");
  upsertById(data.tasks, {id, subjectId, title, date, status});
  return {status: "saved", id};
}

function toggleTask(data, command) {
  const task = data.tasks.find(row => row.id === text(command.id));
  if (!task) throw new InputError("Task not found.", 404);
  const next = command.status ?? taskStates[(taskStates.indexOf(task.status) + 1) % taskStates.length];
  if (!taskStates.includes(next)) throw new InputError("Invalid task status.");
  if (task.status === next) return {status: "unchanged", id: task.id};
  task.status = next;
  return {status: "saved", id: task.id};
}

function deleteTask(data, command) {
  return removeById(data.tasks, text(command.id), "Task not found.");
}

function saveDday(data, command) {
  const record = {id: text(command.id), title: text(command.title, 100), date: validDate(command.date)};
  upsertById(data.ddays, record);
  return {status: "saved", id: record.id};
}

function deleteDday(data, command) {
  return removeById(data.ddays, text(command.id), "D-Day target not found.");
}

function toggleDayOff(data, command) {
  const date = validDate(command.date);
  const index = data.dayOffs.indexOf(date);
  if (index >= 0) data.dayOffs.splice(index, 1);
  else {
    data.dayOffs.push(date);
    data.dayOffs.sort();
  }
  return {status: "saved", date, dayOff: index < 0};
}

function updateGoal(data, command) {
  const dailyGoalMinutes = Number(command.dailyGoalMinutes);
  const streakMinMinutes = Number(command.streakMinMinutes);
  if (!inRangeInt(dailyGoalMinutes, 15, 1440) || !inRangeInt(streakMinMinutes, 5, 720)) {
    throw new InputError("Daily goal must be 15 to 1440 minutes and streak minimum must be 5 to 720 minutes.");
  }
  data.settings = {dailyGoalMinutes, streakMinMinutes};
  return {status: "saved"};
}

export const plannerActions = {
  "break-save": saveBreak,
  "task-save": saveTask,
  "task-toggle": toggleTask,
  "task-delete": deleteTask,
  "dday-save": saveDday,
  "dday-delete": deleteDday,
  "dayoff-toggle": toggleDayOff,
  "goal-update": updateGoal,
};
