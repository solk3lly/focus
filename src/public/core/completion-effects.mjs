// Pure completion-to-audio policy. This module has no storage, timer, DOM, or
// audio dependencies. The application layer owns deduplication and dispatch.

const VALID_KINDS = new Set(["study", "rest"]);
const VALID_REASONS = new Set(["deadline", "manual", "discard"]);
const END_ACTION_SECONDS = new Map([
  ["fade", 2],
  ["sleep-fade", 45],
  ["keep-playing", null],
]);
const MAX_CHIME_LATE_MS = 60000;

function none() {
  return {action: "none", seconds: null, chime: false};
}

/**
 * Maps one completion to one audio effect.
 *
 * Study deadlines fade for 2 seconds on `fade`, 45 seconds on `sleep-fade`,
 * and keep playing on `keep-playing`. Rest deadlines never change playback.
 * Manual finish and confirmed discard pause study playback and never chime.
 * A chime plays only on a deadline, with explicit `chime: true`, within
 * 60000 ms of the deadline. Invalid input returns no effect.
 */
export function completionEffect({
  kind,
  reason,
  endAction = "fade",
  chime = false,
  lateByMs = 0,
} = {}) {
  if (!VALID_KINDS.has(kind) || !VALID_REASONS.has(reason)) return none();
  if (!END_ACTION_SECONDS.has(endAction)) return none();
  if (typeof lateByMs !== "number" || !Number.isFinite(lateByMs) || lateByMs < 0) return none();

  const chimeAllowed = reason === "deadline" && chime === true && lateByMs <= MAX_CHIME_LATE_MS;

  if (reason === "deadline") {
    if (kind === "rest") return {action: "none", seconds: null, chime: chimeAllowed};
    const seconds = END_ACTION_SECONDS.get(endAction);
    if (seconds === null) return {action: "none", seconds: null, chime: chimeAllowed};
    return {action: "fade", seconds, chime: chimeAllowed};
  }

  return {action: kind === "study" ? "pause" : "none", seconds: null, chime: false};
}
