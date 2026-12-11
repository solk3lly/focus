import {findSubject} from "../shared/model.mjs";
import {InputError, text} from "./validation.mjs";

const MAX_TIMER_SESSION_MS = 12 * 3600000;
const MAX_MANUAL_SESSION_MS = 24 * 3600000;

function interval(segment, previous, now) {
  const pair = Array.isArray(segment) && segment.length === 2;
  if (!pair || !segment.every(Number.isSafeInteger)) {
    throw new InputError("Invalid session time range.");
  }
  const [start, end] = segment;
  const ordered = start >= previous && end > start;
  if (!ordered || end > now + 60000) throw new InputError("Check the session start and end times.");
  return [start, end];
}

function checkTotalDuration(parsed, minMs, maxMs) {
  const totalMs = parsed.reduce((sum, [start, end]) => sum + end - start, 0);
  if (totalMs < minMs) throw new InputError("Duration must be at least 1 second.");
  if (totalMs > maxMs) throw new InputError("Duration exceeds the allowed limit.");
}

export function segmentsFrom(segments, now, minMs = 1000, maxMs = Infinity) {
  const valid = Array.isArray(segments) && segments.length >= 1 && segments.length <= 500;
  if (!valid) throw new InputError("Session must include study time.");
  let previous = Date.UTC(1970, 0, 1);
  const parsed = segments.map(segment => {
    const result = interval(segment, previous, now);
    previous = result[1];
    return result;
  });
  checkTotalDuration(parsed, minMs, maxMs);
  return parsed;
}

const pairOverlaps = ([a, b], [start, end]) => a < end && b > start;
const listOverlaps = (left, right) => left.some(item => right.some(other => pairOverlaps(item, other)));
const rowOverlaps = (row, id, ranges) => row.id !== id && listOverlaps(row.segments ?? [], ranges);
const overlaps = (sessions, id, ranges) => sessions.some(row => rowOverlaps(row, id, ranges));

function requestedSession(data, command, now, id, current) {
  const subject = findSubject(data, command.subjectId);
  if (!subject) throw new InputError("Select an existing subject.");
  if (command.action === "session-edit" && command.preserveTime === true) {
    if (!current) throw new InputError("Session not found.", 404);
    const {subjectName: prevName, ...baseRow} = current;
    const session = subject.id === current.subjectId && prevName
      ? {...baseRow, subjectId: subject.id, subjectName: prevName}
      : {...baseRow, subjectId: subject.id};
    return {subject, session};
  }
  const kind = command.action === "session-edit" ? "manual" : command.kind;
  if (!["timer", "manual"].includes(kind)) throw new InputError("Invalid session type.");
  const maxMs = kind === "timer" ? MAX_TIMER_SESSION_MS : MAX_MANUAL_SESSION_MS;
  return {subject, session: {id, subjectId: subject.id, kind, segments: segmentsFrom(command.segments, now, 1000, maxMs)}};
}

function checkAvailability(subject, session, current) {
  if (!subject.archived) return;
  if (current?.subjectId !== subject.id && (current || session.kind !== "timer")) {
    throw new InputError("Select an active subject.");
  }
}

function checkExisting(current, edit) {
  if (edit && !current) throw new InputError("Session not found.", 404);
  if (current && !edit) throw new InputError("Session ID is already in use.", 409);
}

function upsertSession(sessions, current, session) {
  if (current) sessions[sessions.indexOf(current)] = session;
  else sessions.push(session);
}

const sameRecord = (left, right) => Boolean(left) && JSON.stringify(left) === JSON.stringify(right);

export function saveSession(data, command, now) {
  const id = text(command.id);
  const current = data.sessions.find(row => row.id === id);
  const {subject, session} = requestedSession(data, command, now, id, current);
  if (sameRecord(current, session)) return {status: "unchanged", id: session.id};
  checkExisting(current, command.action === "session-edit");
  checkAvailability(subject, session, current);
  if (overlaps(data.sessions, id, session.segments ?? [])) {
    throw new InputError("This session overlaps with an existing session.", 409);
  }
  upsertSession(data.sessions, current, session);
  return {status: "saved", id: session.id};
}

export function deleteSession(data, command) {
  const id = text(command.id);
  const index = data.sessions.findIndex(row => row.id === id);
  if (index < 0) throw new InputError("Session not found.", 404);
  data.sessions.splice(index, 1);
  return {status: "saved", id};
}
