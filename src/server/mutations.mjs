import {findSubject, subjectColors, subjectKey} from "../shared/model.mjs";
import {InputError, text, checkedName} from "./validation.mjs";
import {deleteSession, saveSession} from "./sessions.mjs";
import {plannerActions} from "./planner.mjs";
import {extensionActions} from "./catalog-extensions.mjs";
import {savePracticeResult} from "./practice-results.mjs";

export function existingSubject(data, name) {
  const key = subjectKey(name);
  return data.subjects.find(subject => subjectKey(subject.name) === key);
}

export function nextSubjectColor(data) {
  return subjectColors[data.subjects.length % subjectColors.length];
}

export function createSubject(data, id, name, color = nextSubjectColor(data)) {
  const subject = {id, name, color, archived: false};
  data.subjects.push(subject);
  return subject;
}

function colorValue(color) {
  if (!subjectColors.includes(color)) throw new InputError("Invalid color choice.");
  return color;
}

function addSubject(data, command) {
  const name = checkedName(command.name);
  const match = existingSubject(data, name);
  if (match?.archived) {
    throw new InputError("This subject is archived. Restore it from the Archived list instead.", 409);
  }
  if (match) return {status: "unchanged", id: match.id};
  if (findSubject(data, command.id)) throw new InputError("Subject ID is already in use.", 409);
  const color = command.color ? colorValue(command.color) : nextSubjectColor(data);
  const subject = createSubject(data, text(command.id), name, color);
  return {status: "saved", id: subject.id};
}

function updateSubject(data, subject, command) {
  const name = checkedName(command.name);
  const match = existingSubject(data, name);
  if (match && match.id !== subject.id) throw new InputError("A subject with this name already exists.", 409);
  const color = colorValue(command.color);
  if (subject.name === name && subject.color === color) return {status: "unchanged"};
  subject.name = name;
  subject.color = color;
  return {status: "saved"};
}

function moveSubject(data, subject, direction) {
  if (!["up", "down"].includes(direction)) throw new InputError("Invalid sort direction.");
  const active = data.subjects.filter(row => !row.archived && (row.pinned === true) === (subject.pinned === true));
  const other = active[active.indexOf(subject) + (direction === "up" ? -1 : 1)];
  if (!other || subject.archived) return {status: "unchanged"};
  const i = data.subjects.indexOf(subject);
  const j = data.subjects.indexOf(other);
  [data.subjects[i], data.subjects[j]] = [data.subjects[j], data.subjects[i]];
  return {status: "saved"};
}

function pinSubject(subject, pinned) {
  if (typeof pinned !== "boolean") throw new InputError("Choose a valid pin state.");
  if (subject.archived) throw new InputError("Select an active subject to pin.", 409);
  if ((subject.pinned === true) === pinned) return {status: "unchanged", id: subject.id};
  if (pinned) subject.pinned = true;
  else delete subject.pinned;
  return {status: "saved", id: subject.id};
}

function verifyConsent(subject, action, consent) {
  const matchesSubject = consent?.id === subject.id && consent?.name === subject.name;
  if (!matchesSubject || consent.action !== action) {
    throw new InputError("User confirmation is required. Please reopen the confirmation dialog.", 409);
  }
}

function changeVisibility(subject, action, consent) {
  verifyConsent(subject, action, consent);
  const archived = action === "subject-archive";
  if (subject.archived === archived) return {status: "unchanged"};
  subject.archived = archived;
  return {status: "saved"};
}

function tagName(rows, subject) {
  for (const row of rows) {
    if (row.subjectId === subject.id && !row.subjectName) row.subjectName = subject.name;
  }
}

function preserveSubjectName(data, subject) {
  tagName(data.sessions, subject);
  tagName(data.practice.flatMap(attempt => attempt.results), subject);
  tagName(data.tasks ?? [], subject);
  tagName(data.syllabus ?? [], subject);
}

function deleteSubject(data, subject, command, consent) {
  verifyConsent(subject, "subject-delete", consent);
  const typed = typeof command.confirmName === "string" ? checkedName(command.confirmName) : "";
  if (typed !== subject.name) {
    throw new InputError(`Type "${subject.name}" exactly to confirm permanent deletion.`, 409);
  }
  preserveSubjectName(data, subject);
  data.subjects = data.subjects.filter(row => row.id !== subject.id);
  return {status: "saved", id: subject.id};
}

const subjectActions = {
  "subject-update": (data, subject, cmd) => updateSubject(data, subject, cmd),
  "subject-move": (data, subject, cmd) => moveSubject(data, subject, cmd.direction),
  "subject-pin": (_, subject, cmd) => pinSubject(subject, cmd.pinned),
  "subject-archive": (_, subject, cmd, consent) => changeVisibility(subject, cmd.action, consent),
  "subject-restore": (_, subject, cmd, consent) => changeVisibility(subject, cmd.action, consent),
  "subject-delete": (data, subject, cmd, consent) => deleteSubject(data, subject, cmd, consent),
};

const directActions = {
  "practice-save": savePracticeResult,
  "subject-create": (data, command) => addSubject(data, command),
  "session-save": (data, command, now) => saveSession(data, command, now),
  "session-edit": (data, command, now) => saveSession(data, command, now),
  "session-delete": (data, command) => deleteSession(data, command),
  ...plannerActions,
  ...extensionActions,
};

export function applyOwner(data, command, consent, now = Date.now()) {
  const {action} = command;
  if (Object.hasOwn(directActions, action)) return directActions[action](data, command, now);
  if (!Object.hasOwn(subjectActions, action)) throw new InputError("Unknown action.");
  const subject = findSubject(data, command.id);
  if (!subject) throw new InputError("Subject not found.", 404);
  return subjectActions[action](data, subject, command, consent);
}
