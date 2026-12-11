import {findSubject} from "../shared/model.mjs";
import {InputError, text} from "./validation.mjs";

export const masteryStages = ["untouched", "learning", "practiced", "mastered"];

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

function isTopChapter(parent, subjectId) {
  return Boolean(parent) && parent.subjectId === subjectId && parent.parentId === null;
}

function checkedParent(rows, parentId, subjectId, selfId) {
  if (!parentId) return null;
  const parent = rows.find(row => row.id === parentId);
  if (!isTopChapter(parent, subjectId) || parent.id === selfId) {
    throw new InputError("Select a valid top-level chapter in the same subject.");
  }
  return parent.id;
}

function checkedStage(value) {
  const stage = value ?? "untouched";
  if (!masteryStages.includes(stage)) throw new InputError("Invalid mastery stage.");
  return stage;
}

function nextStage(current) {
  return masteryStages[(masteryStages.indexOf(current) + 1) % masteryStages.length];
}

function deactivateArcs(seasons) {
  for (const arc of seasons) arc.active = false;
}

function saveSyllabusNode(data, command) {
  const id = text(command.id);
  const subjectId = text(command.subjectId);
  if (!findSubject(data, subjectId)) throw new InputError("Select an existing subject.");
  const title = text(command.title, 140);
  const stage = checkedStage(command.stage);
  const rawParent = command.parentId ? text(command.parentId) : null;
  const existing = data.syllabus.find(row => row.id === id);
  const hasChildren = data.syllabus.some(row => row.parentId === id);
  if (rawParent && hasChildren) {
    throw new InputError("Move or remove subtopics before nesting this chapter under another chapter.");
  }
  if (existing && existing.subjectId !== subjectId && hasChildren) {
    throw new InputError("Move or remove subtopics before moving this chapter to another subject.");
  }
  const parentId = checkedParent(data.syllabus, rawParent, subjectId, id);
  upsertById(data.syllabus, {id, subjectId, parentId, title, stage});
  return {status: "saved", id};
}

function cycleSyllabusNode(data, command) {
  const node = data.syllabus.find(row => row.id === text(command.id));
  if (!node) throw new InputError("Syllabus item not found.", 404);
  const next = checkedStage(command.stage ?? nextStage(node.stage));
  if (node.stage === next) return {status: "unchanged", id: node.id};
  node.stage = next;
  return {status: "saved", id: node.id, stage: next};
}

function deleteSyllabusNode(data, command) {
  const id = text(command.id);
  if (!data.syllabus.some(row => row.id === id)) throw new InputError("Syllabus item not found.", 404);
  const toRemove = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const row of data.syllabus) {
      if (row.parentId && toRemove.has(row.parentId) && !toRemove.has(row.id)) {
        toRemove.add(row.id);
        grew = true;
      }
    }
  }
  data.syllabus = data.syllabus.filter(row => !toRemove.has(row.id));
  return {status: "saved", id};
}

function saveSeason(data, command) {
  const id = text(command.id);
  const name = text(command.name, 80);
  const startDate = validDate(command.startDate);
  const endDate = command.endDate ? validDate(command.endDate) : null;
  if (endDate && endDate < startDate) throw new InputError("End date cannot be earlier than start date.");
  const active = Boolean(command.active);
  if (active) deactivateArcs(data.seasons);
  upsertById(data.seasons, {id, name, startDate, endDate, active});
  data.seasons.sort((a, b) => b.startDate.localeCompare(a.startDate));
  return {status: "saved", id};
}

function deleteSeason(data, command) {
  const id = text(command.id);
  const index = data.seasons.findIndex(row => row.id === id);
  if (index < 0) throw new InputError("Focus arc not found.", 404);
  data.seasons.splice(index, 1);
  return {status: "saved", id};
}

export const extensionActions = {
  "syllabus-save": saveSyllabusNode,
  "syllabus-cycle": cycleSyllabusNode,
  "syllabus-delete": deleteSyllabusNode,
  "season-save": saveSeason,
  "season-delete": deleteSeason,
};
