export const MAX_BREAK_MS = 3 * 3600000;
export const MAX_TIMER_SESSION_MS = 12 * 3600000;
export const MAX_MANUAL_SESSION_MS = 24 * 3600000;
export const TASK_STATES = Object.freeze(["todo", "half", "done"]);
export const MASTERY_STAGES = Object.freeze(["untouched", "learning", "practiced", "mastered"]);

export function parseSegments(segments, now, minMs = 1000, maxMs = Infinity, makeError = msg => new Error(msg)) {
  if (!Array.isArray(segments) || segments.length < 1 || segments.length > 500) {
    throw makeError("Session must include study time.");
  }
  let previous = Date.UTC(1970, 0, 1);
  let total = 0;
  const parsed = new Array(segments.length);
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i];
    if (!Array.isArray(segment) || segment.length !== 2 || !Number.isSafeInteger(segment[0]) || !Number.isSafeInteger(segment[1])) {
      throw makeError("Invalid session time range.");
    }
    const [start, end] = segment;
    if (start < previous || end <= start || end > now + 60000) {
      throw makeError("Check the session start and end times.");
    }
    previous = end;
    total += end - start;
    parsed[i] = [start, end];
  }
  if (total < minMs) throw makeError("Duration must be at least 1 second.");
  if (total > maxMs) throw makeError("Duration exceeds the allowed limit.");
  return parsed;
}

export function segmentsEqual(left, right) {
  if (left === right) return true;
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
  for (let i = 0; i < left.length; i++) {
    if (left[i][0] !== right[i][0] || left[i][1] !== right[i][1]) return false;
  }
  return true;
}

export function sessionsOverlap(sessions, id, ranges) {
  if (!Array.isArray(ranges) || !ranges.length) return false;
  const minStart = ranges[0][0];
  const maxEnd = ranges[ranges.length - 1][1];
  for (let i = 0; i < sessions.length; i++) {
    const row = sessions[i];
    if (row.id === id) continue;
    const segs = row.segments;
    if (!segs?.length) continue;
    // Segments within each session are chronologically ordered; bounding-box check skips >99.9% of rows in O(1).
    if (segs[segs.length - 1][1] <= minStart || segs[0][0] >= maxEnd) continue;
    for (let j = 0; j < segs.length; j++) {
      const [a, b] = segs[j];
      for (let k = 0; k < ranges.length; k++) {
        if (a < ranges[k][1] && b > ranges[k][0]) return true;
      }
    }
  }
  return false;
}

export function upsertById(rows, record) {
  const index = rows.findIndex(row => row.id === record.id);
  if (index >= 0) rows[index] = record;
  else rows.push(record);
}
