import {duration} from "../../shared/data.mjs";
import {
  MAX_BREAK_MS, closeRest, deadline, elapsed, initialTimer, pause, presetDurations, presets,
} from "./timer.mjs";
import {detectIdleGap, proportionalBreakMs} from "./insights.mjs";
import {
  readTimerDraft, savePreferences, saveStudioPreferences, saveTimerDraft, settings, studioSettings,
} from "./preferences.mjs";

export const IDLE_HEARTBEAT_MS = 5000;
export const BLOCKED_SYNC_STATUSES = Object.freeze([400, 404, 409, 422]);
export const STORAGE_DRAFT_WARNING = "Could not save session locally because browser storage is unavailable. Keep this tab open and retry sync.";
export const STORAGE_PREF_ERROR = "Could not save to browser storage. Check storage availability and try again.";

const MAX_CLAIMS = 32;

export function isOpenRunning(timer) {
  const active = timer?.active;
  const openEnded = timer?.preset === "stopwatch" || timer?.preset === "spark5";
  return Boolean(active) && active.started != null && openEnded;
}

export function isAudioActive(media) {
  return Boolean(media && ["playing", "loading", "fading"].includes(media.playback));
}

export function timerNoiseSelection(media) {
  return isAudioActive(media) && media?.source?.kind === "noise" ? media.source.noise : "off";
}

export function isBlockedSyncStatus(status) {
  return BLOCKED_SYNC_STATUSES.includes(status);
}

export function writePreferencesChecked(patch, {current, storage}) {
  const next = settings({...current, ...patch});
  const ok = savePreferences(patch, {storage});
  return {ok, value: next};
}

export function writeStudioChecked(patch, {current, storage}) {
  const next = studioSettings({...current, ...patch});
  const ok = saveStudioPreferences(patch, {storage});
  return {ok, value: next};
}

export function migrateTimer(raw, {preferences, now, randomId}) {
  const base = initialTimer(preferences.customWork, preferences.customRest);
  if (!raw || !Object.hasOwn(presets, raw.preset)) return base;
  const rest = raw.rest ?? (raw.restUntil ? {id: randomId(), started: now, until: raw.restUntil, kind: "rest"} : null);
  return {...base, ...raw, rest};
}

function normalizeIdleGap(raw, activeId) {
  if (!raw || typeof raw !== "object" || !activeId) return null;
  if (raw.timerId !== activeId) return null;
  if (!Number.isFinite(raw.lastTickAt) || !Number.isFinite(raw.now) || !Number.isFinite(raw.gapMs) || raw.gapMs <= 0) {
    return null;
  }
  return {timerId: activeId, lastTickAt: raw.lastTickAt, now: raw.now, gapMs: raw.gapMs};
}

function normalizeClaims(raw) {
  if (!Array.isArray(raw)) return [];
  const unique = [];
  for (const item of raw) {
    if (typeof item === "string" && item && !unique.includes(item)) unique.push(item);
  }
  return unique.slice(-MAX_CLAIMS);
}

export function appendClaim(claims, key) {
  if (!key) return normalizeClaims(claims);
  const base = normalizeClaims(claims).filter(item => item !== key);
  base.push(key);
  return base.slice(-MAX_CLAIMS);
}

export function readDraftRecord(scope, {storage, preferences, now, randomId}) {
  const draft = readTimerDraft(scope, {storage, fallback: null});
  const timer = migrateTimer(draft?.timer, {preferences, now, randomId});
  const pending = Array.isArray(draft?.pending) ? draft.pending : [];
  const activeId = timer.active?.id ?? null;
  const idleGap = normalizeIdleGap(draft?.idleGap, activeId);
  const lastTickAt = isOpenRunning(timer)
    ? (Number.isFinite(draft?.lastTickAt) ? draft.lastTickAt : timer.active.started)
    : null;
  const sparkChimedId = typeof draft?.sparkChimedId === "string" && draft.sparkChimedId === activeId
    ? draft.sparkChimedId
    : null;
  const completedClaims = normalizeClaims(draft?.completedClaims);
  return {timer, pending, lastTickAt, idleGap, sparkChimedId, completedClaims};
}

export function writeDraftRecord(scope, record, {storage, heartbeatOnly = false}) {
  if (!scope) return true;
  const existing = readTimerDraft(scope, {storage, fallback: null}) ?? {};
  if (heartbeatOnly && existing.idleGap && existing.idleGap.timerId === record.timer?.active?.id) {
    return true;
  }
  const payload = {
    ...existing,
    timer: record.timer,
    pending: record.pending,
    lastTickAt: record.lastTickAt ?? null,
    idleGap: record.idleGap ?? null,
    sparkChimedId: record.sparkChimedId ?? null,
    completedClaims: normalizeClaims(record.completedClaims),
  };
  return saveTimerDraft(scope, payload, {storage});
}

export function claimCompletion({scope, kind, id, storage, localClaims, currentClaims = []}) {
  if (!id) return {claimed: false, stored: null, nextClaims: normalizeClaims(currentClaims)};
  const key = `${kind}:${id}`;
  if (localClaims.has(key)) {
    return {claimed: false, stored: null, nextClaims: normalizeClaims(currentClaims)};
  }
  const stored = scope ? readTimerDraft(scope, {storage, fallback: null}) : null;
  if (stored) {
    const storedClaims = normalizeClaims(stored.completedClaims);
    const alreadyInPending = Array.isArray(stored.pending) && stored.pending.some(item => item?.id === id);
    const activeClearedElsewhere = kind === "study" && stored.timer?.active?.id !== id && alreadyInPending;
    const restClearedElsewhere = kind === "rest" && stored.timer?.rest?.id !== id && alreadyInPending;
    if (storedClaims.includes(key) || activeClearedElsewhere || restClearedElsewhere) {
      localClaims.add(key);
      return {claimed: false, stored, nextClaims: storedClaims};
    }
    localClaims.add(key);
    return {claimed: true, stored, nextClaims: appendClaim(storedClaims, key)};
  }
  localClaims.add(key);
  return {claimed: true, stored: null, nextClaims: appendClaim(currentClaims, key)};
}

export function nextRecovery(timer, totalMs) {
  const fixedRest = presetDurations(timer).rest;
  if (fixedRest > 0) return {nextRest: fixedRest, recoveryReason: ""};
  const autoMs = proportionalBreakMs(totalMs);
  if (!autoMs) return {nextRest: 0, recoveryReason: ""};
  const mins = Math.round(autoMs / 60000);
  return {
    nextRest: autoMs,
    recoveryReason: `${mins} min recovery break suggested after ${duration(Math.round(totalMs / 1000))} of focus.`,
  };
}

export function transitionStartOrToggle(currentTimer, {subjectId, now, randomId}) {
  if (currentTimer.rest) return null;
  const timer = structuredClone(currentTimer);
  if (!timer.active) {
    if (!subjectId) return null;
    timer.active = {id: randomId(), subjectId, started: now, segments: []};
    timer.nextRest = 0;
    timer.recoveryReason = "";
    return {timer, lastTickAt: now, idleGap: null, sparkChimedId: null, armed: true, startedNew: true};
  }
  if (timer.active.started === null) {
    timer.active.started = Math.max(now, timer.active.segments.at(-1)?.[1] ?? now);
    return {timer, lastTickAt: now, idleGap: null, armed: true, startedNew: false};
  }
  pause(timer, now);
  return {timer, lastTickAt: null, idleGap: null, armed: false, startedNew: false};
}

export function transitionStartSpark5(currentTimer, {subjectId, now, randomId}) {
  if (currentTimer.active || currentTimer.rest || !subjectId) return null;
  const timer = {
    ...structuredClone(currentTimer),
    preset: "spark5",
    nextRest: 0,
    recoveryReason: "",
    active: {id: randomId(), subjectId, started: now, segments: []},
  };
  return {timer, lastTickAt: now, idleGap: null, sparkChimedId: null, armed: true};
}

export function transitionCheckIdleGap(currentTimer, {lastTickAt, idleGap, now}) {
  if (idleGap && idleGap.timerId === currentTimer.active?.id) {
    return {triggered: false, pendingDialog: true, timer: currentTimer, lastTickAt: null, idleGap};
  }
  if (!isOpenRunning(currentTimer)) {
    return {triggered: false, pendingDialog: false, timer: currentTimer, lastTickAt: null, idleGap: null};
  }
  const checkpoint = Number.isFinite(lastTickAt) ? lastTickAt : currentTimer.active.started;
  const gap = detectIdleGap(checkpoint, now);
  if (!gap) {
    return {triggered: false, pendingDialog: false, timer: currentTimer, lastTickAt: now, idleGap: null};
  }
  const timer = structuredClone(currentTimer);
  pause(timer, gap.lastTickAt);
  const record = {timerId: timer.active.id, ...gap};
  return {triggered: true, pendingDialog: true, timer, lastTickAt: null, idleGap: record};
}

export function transitionResolveIdleGap(currentTimer, idleGap, mode) {
  if (!idleGap || !currentTimer.active) return null;
  const timer = structuredClone(currentTimer);
  const activeId = timer.active.id;
  if (mode === "discard") {
    timer.active = null;
    return {timer, discardedId: activeId, message: "Focus session discarded."};
  }
  if (mode === "keep") {
    timer.active.segments.push([idleGap.lastTickAt, idleGap.now]);
    return {timer, discardedId: null, message: "Full elapsed time kept. Resume when ready."};
  }
  return {timer, discardedId: null, message: "Session trimmed to before the idle gap."};
}

export function transitionFinishStudy(currentTimer, pending, {now, autoFinished}) {
  if (!currentTimer.active) return null;
  const expectedDeadline = autoFinished ? deadline(currentTimer) : Infinity;
  const timer = structuredClone(currentTimer);
  pause(timer, now);
  const {id, subjectId, segments} = timer.active;
  const totalMs = elapsed(timer.active);
  Object.assign(timer, nextRecovery(timer, totalMs), {active: null});
  const shouldSave = totalMs >= 1000 && segments.length > 0;
  const command = shouldSave ? {action: "session-save", id, subjectId, segments, kind: "timer"} : null;
  const nextPending = command ? [...pending, command] : pending;
  return {timer, pending: nextPending, command, shouldSave, id, expectedDeadline};
}

export function transitionEndRest(currentTimer, pending, {now, autoFinished}) {
  const rest = currentTimer.rest;
  if (!rest) return null;
  const expectedDeadline = rest.until ?? rest.started + MAX_BREAK_MS;
  const timer = structuredClone(currentTimer);
  const record = closeRest(timer, now);
  const command = record ? {action: "break-save", ...record} : null;
  const nextPending = command ? [...pending, command] : pending;
  return {timer, pending: nextPending, command, id: rest.id, expectedDeadline, autoFinished};
}

export function transitionSparkIgnition(timer, reading, sparkChimedId) {
  const id = timer.active?.id;
  if (reading.sparkPhase !== "ignited" || !id || sparkChimedId === id) {
    return {ignited: false, sparkChimedId};
  }
  return {ignited: true, sparkChimedId: id};
}

export function replacePendingSession(pending, id, {subjectId, segments}) {
  return pending.map(row => (row.id === id ? {...row, subjectId, segments} : row));
}

export function removePendingEntry(pending, id) {
  return pending.filter(row => row.id !== id);
}
