export const SPARK_WARMUP_MS = 5 * 60000;
export const MAX_BREAK_MS = 3 * 3600000;
export const MAX_STUDY_SESSION_MS = 12 * 3600000;
export const AFK_EXPIRE_MS = 24 * 3600000;

export const presets = {
  stopwatch: {work: null, rest: 0, rollover: false},
  spark5: {work: SPARK_WARMUP_MS, rest: 0, rollover: true},
  focus25: {work: 25 * 60000, rest: 5 * 60000, rollover: false},
  focus50: {work: 50 * 60000, rest: 10 * 60000, rollover: false},
  custom: {work: 45 * 60000, rest: 10 * 60000, rollover: false},
};

export function initialTimer(customWork = 45, customRest = 10) {
  return {
    preset: "stopwatch",
    customWork,
    customRest,
    active: null,
    rest: null,
    nextRest: 0,
    recoveryReason: "",
  };
}

export function presetDurations(timer) {
  if (timer.preset === "custom") {
    const work = Math.max(1, Math.min(240, Number(timer.customWork) || 45)) * 60000;
    const restValue = Number(timer.customRest);
    const rest = Math.max(0, Math.min(180, Number.isFinite(restValue) && timer.customRest != null && timer.customRest !== "" ? restValue : 10)) * 60000;
    return {work, rest, rollover: false};
  }
  return Object.hasOwn(presets, timer.preset) ? presets[timer.preset] : presets.stopwatch;
}

export function elapsed(active) {
  return active.segments.reduce((sum, [start, end]) => sum + end - start, 0);
}

export function activeElapsedMs(active, now) {
  if (!active) return 0;
  return elapsed(active) + (active.started != null ? Math.max(0, now - active.started) : 0);
}

export function deadline(timer) {
  const {work, rollover} = presetDurations(timer);
  if (work === null || rollover) return Infinity;
  return timer.active.started + Math.max(0, work - elapsed(timer.active));
}

export function pause(timer, now) {
  const active = timer.active;
  if (active?.started == null) return;
  const end = Math.min(now, deadline(timer));
  if (end > active.started) active.segments.push([active.started, end]);
  active.started = null;
}

export function closeRest(timer, now) {
  const rest = timer.rest;
  timer.rest = null;
  if (!rest) return null;
  const cap = rest.until ?? (rest.started + MAX_BREAK_MS);
  const end = Math.min(now, cap);
  if (end - rest.started < 1000) return null;
  return {id: rest.id, kind: rest.kind, segments: [[rest.started, end]]};
}

function restReading(rest, now) {
  if (rest.until != null) {
    const total = Math.max(1, rest.until - rest.started);
    const progress = Math.min(1, Math.max(0, (now - rest.started) / total));
    return {seconds: Math.max(0, Math.ceil((rest.until - now) / 1000)), done: now >= rest.until, mode: "rest", sparkPhase: null, progress};
  }
  const ms = Math.max(0, now - rest.started);
  return {seconds: Math.floor(Math.min(ms, MAX_BREAK_MS) / 1000), done: ms >= MAX_BREAK_MS, mode: "rest", sparkPhase: null, progress: null};
}

function sparkReading(active, ms) {
  if (!active || ms < SPARK_WARMUP_MS) {
    const remaining = Math.max(0, Math.ceil((SPARK_WARMUP_MS - ms) / 1000));
    const progress = active ? Math.min(1, Math.max(0, ms / SPARK_WARMUP_MS)) : 0;
    return {seconds: remaining, done: false, mode: "study", sparkPhase: active ? "warmup" : "ready", progress};
  }
  return {
    seconds: Math.floor(Math.min(ms, MAX_STUDY_SESSION_MS) / 1000),
    done: ms >= MAX_STUDY_SESSION_MS,
    mode: "study",
    sparkPhase: "ignited",
    progress: null,
  };
}

export function timerReading(timer, now) {
  if (timer.rest) return restReading(timer.rest, now);
  const {work, rollover} = presetDurations(timer);
  const ms = activeElapsedMs(timer.active, now);
  if (rollover) return sparkReading(timer.active, ms);
  const seconds = work === null
    ? Math.floor(Math.min(ms, MAX_STUDY_SESSION_MS) / 1000)
    : Math.max(0, Math.ceil((work - ms) / 1000));
  const progress = work !== null && work > 0 ? Math.min(1, Math.max(0, ms / work)) : null;
  const done = Boolean(timer.active) && (work !== null ? ms >= work : ms >= MAX_STUDY_SESSION_MS);
  return {seconds, done, mode: "study", sparkPhase: null, progress};
}
