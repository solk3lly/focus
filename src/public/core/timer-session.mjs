import {duration} from "../../shared/data.mjs";
import {
  AFK_EXPIRE_MS, MAX_BREAK_MS, MAX_STUDY_SESSION_MS, closeRest, deadline, elapsed, initialTimer,
  pause, presetDurations, presets,
} from "./timer.mjs";
import {detectIdleGap, proportionalBreakMs} from "./insights.mjs";
import {getClientState, patchClientState} from "./client-state.mjs";
import {readCanonical, writeCanonical} from "./storage.mjs";
import {readTimerDraft, savePreferences, saveTimerDraft, settings} from "./preferences.mjs";

export const IDLE_HEARTBEAT_MS = 5000;
export const CHECKPOINT_MIN_MS = 60 * 60000;
export const CHECKPOINT_MAX_MS = 65 * 60000;
export const BLOCKED_SYNC_STATUSES = Object.freeze([400, 404, 409, 422]);
export const STORAGE_DRAFT_WARNING = "Could not sync active session state. Keep this tab open and retry sync.";
export const STORAGE_PREF_ERROR = "Could not save preferences to the database. Check your connection and try again.";

const MAX_CLAIMS = 32;

export function nextCheckpointDelayMs(rng = Math.random) {
  const sample = Math.min(0.999999, Math.max(0, Number(rng()) || 0));
  return CHECKPOINT_MIN_MS + Math.floor(sample * (CHECKPOINT_MAX_MS - CHECKPOINT_MIN_MS));
}

export function trimSegmentsToCap(segments, maxMs = MAX_STUDY_SESSION_MS) {
  if (!Array.isArray(segments) || !segments.length) return {segments: [], capped: false};
  let remaining = Math.max(0, maxMs);
  const out = [];
  let capped = false;
  for (const [start, end] of segments) {
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    const span = end - start;
    if (remaining <= 0) {
      capped = true;
      break;
    }
    if (span <= remaining) {
      out.push([start, end]);
      remaining -= span;
    } else {
      out.push([start, start + remaining]);
      remaining = 0;
      capped = true;
      break;
    }
  }
  return {segments: out, capped};
}

export function isOpenRunning(timer) {
  const active = timer?.active;
  const openEnded = timer?.preset === "stopwatch" || timer?.preset === "spark5";
  return Boolean(active) && active.started != null && openEnded;
}

export function isBlockedSyncStatus(status) {
  return BLOCKED_SYNC_STATUSES.includes(status);
}

export function writePreferencesChecked(patch, {current, storage}) {
  const next = settings({...current, ...patch});
  const ok = savePreferences(patch, {storage});
  return {ok, value: next};
}

const isValidPreset = id => typeof id === "string" && (Object.hasOwn(presets, id) || (/^[a-zA-Z0-9_-]{1,100}$/.test(id) && !["__proto__", "constructor", "prototype"].includes(id)));

export function migrateTimer(raw, {preferences, now, randomId}) {
  const base = initialTimer(preferences.customWork, preferences.customRest);
  if (isValidPreset(preferences.timerPreset)) base.preset = preferences.timerPreset;
  if (!raw || !isValidPreset(raw.preset)) return base;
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

export function heartbeatTime(scope, record, storage, now) {
  if (!scope || record.idleGap || !isOpenRunning(record.timer)) return record.lastTickAt;
  const pulse = readCanonical({storage, key:`focus:heartbeat:${scope}`});
  if (pulse?.id !== record.timer.active.id || pulse.started !== record.timer.active.started
      || pulse.updatedAt !== record.draftUpdatedAt || !Number.isFinite(pulse.lastTickAt)
      || pulse.lastTickAt > now || pulse.lastTickAt <= (record.lastTickAt ?? 0)) return record.lastTickAt;
  return pulse.lastTickAt;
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
  const sparkIgnitedId = typeof draft?.sparkIgnitedId === "string" && draft.sparkIgnitedId === activeId
    ? draft.sparkIgnitedId
    : null;
  const completedClaims = normalizeClaims(storage ? draft?.completedClaims : (draft?.completedClaims ?? getClientState().timer_claims));
  const draftUpdatedAt = Number.isFinite(draft?.updatedAt) ? draft.updatedAt : 0;
  const pendingResolved = storage ? pending : (pending.length ? pending : (Array.isArray(getClientState().timer_pending) ? getClientState().timer_pending : []));
  const record = {timer, pending: pendingResolved, lastTickAt, idleGap, sparkIgnitedId, completedClaims, draftUpdatedAt};
  record.lastTickAt = heartbeatTime(scope, record, storage, now);
  return record;
}

export function writeDraftRecord(scope, record, {storage, heartbeatOnly = false}) {
  if (!scope) return true;
  if (!storage) {
    const claims = normalizeClaims(record.completedClaims);
    const saved = getClientState();
    if (!heartbeatOnly && (JSON.stringify(saved.timer_claims) !== JSON.stringify(claims) ||
      JSON.stringify(saved.timer_pending) !== JSON.stringify(record.pending))) {
      void patchClientState({timer_claims: claims, timer_pending: record.pending, timer_removed:record.removed || []}, {immediate:true});
    }
    return saveTimerDraft(scope, {
      timer: record.timer,
      pending: record.pending,
      lastTickAt: record.lastTickAt ?? null,
      idleGap: record.idleGap ?? null,
      sparkIgnitedId: record.sparkIgnitedId ?? null,
      completedClaims: claims,
      updatedAt: Number.isFinite(record.draftUpdatedAt) ? record.draftUpdatedAt : 0,
    }, {storage: null});
  }
  if (heartbeatOnly && !record.idleGap && isOpenRunning(record.timer)) {
    const {id,started} = record.timer.active;
    return writeCanonical({storage, key:`focus:heartbeat:${scope}`,
      value:{id, started, updatedAt:record.draftUpdatedAt ?? 0, lastTickAt:record.lastTickAt}});
  }
  const existing = readTimerDraft(scope, {storage, fallback: null}) ?? {};
  if (heartbeatOnly && existing.idleGap && existing.idleGap.timerId === record.timer?.active?.id) {
    return true;
  }
  const existingUpdatedAt = Number.isFinite(existing.updatedAt) ? existing.updatedAt : 0;
  const updatedAt = heartbeatOnly
    ? existingUpdatedAt
    : (Number.isFinite(record.draftUpdatedAt) ? record.draftUpdatedAt : existingUpdatedAt);
  const payload = {
    ...existing,
    timer: record.timer,
    pending: record.pending,
    lastTickAt: record.lastTickAt ?? null,
    idleGap: record.idleGap ?? null,
    sparkIgnitedId: record.sparkIgnitedId ?? null,
    completedClaims: normalizeClaims(record.completedClaims),
    updatedAt,
  };
  return saveTimerDraft(scope, payload, {storage});
}

export function serializeRemoteDraft({timer, lastTickAt = null, idleGap = null, sparkIgnitedId = null, updatedAt = Date.now()}) {
  const hasLive = Boolean(timer?.active || timer?.rest);
  return {
    version: 1,
    updatedAt: Number.isFinite(updatedAt) ? updatedAt : Date.now(),
    lastTickAt: hasLive && isOpenRunning(timer) ? (Number.isFinite(lastTickAt) ? lastTickAt : timer.active.started) : null,
    timer: hasLive ? structuredClone(timer) : null,
    idleGap: hasLive && idleGap?.timerId === timer?.active?.id ? structuredClone(idleGap) : null,
    sparkIgnitedId: hasLive && sparkIgnitedId === timer?.active?.id ? sparkIgnitedId : null,
  };
}

export function reconcileRemoteTimer({
  localTimer,
  localLastTickAt = null,
  localIdleGap = null,
  localSparkIgnitedId = null,
  localUpdatedAt = 0,
  remoteDraft = null,
  savedSessionIds = new Set(),
  savedBreakIds = new Set(),
  completedClaims = [],
  preferences,
  now,
  randomId,
}) {
  const claims = new Set(normalizeClaims(completedClaims));
  const cleanedLocal = structuredClone(localTimer);
  let cleanedTick = localLastTickAt;
  let cleanedGap = localIdleGap;
  let cleanedSpark = localSparkIgnitedId;
  let localCleared = false;

  if (cleanedLocal.active && (savedSessionIds.has(cleanedLocal.active.id) || claims.has(`study:${cleanedLocal.active.id}`))) {
    cleanedLocal.active = null;
    cleanedTick = null;
    cleanedGap = null;
    cleanedSpark = null;
    localCleared = true;
  }
  if (cleanedLocal.rest && (savedBreakIds.has(cleanedLocal.rest.id) || claims.has(`rest:${cleanedLocal.rest.id}`))) {
    cleanedLocal.rest = null;
    localCleared = true;
  }

  if (!remoteDraft || typeof remoteDraft !== "object" || !Number.isFinite(remoteDraft.updatedAt)) {
    return {
      adopted: localCleared,
      cleared: localCleared,
      shouldPushLocal: Boolean(cleanedLocal.active || cleanedLocal.rest),
      timer: cleanedLocal,
      lastTickAt: cleanedTick,
      idleGap: cleanedGap,
      sparkIgnitedId: cleanedSpark,
      draftUpdatedAt: localUpdatedAt,
    };
  }

  const rawRemoteHadActive = Boolean(remoteDraft.timer?.active);
  const rawRemoteHadRest = Boolean(remoteDraft.timer?.rest);
  const remoteExplicitTombstone = !rawRemoteHadActive && !rawRemoteHadRest;
  const remoteTimerRaw = remoteDraft.timer && typeof remoteDraft.timer === "object"
    ? structuredClone(remoteDraft.timer)
    : null;
  let remoteStripped = false;
  if (remoteTimerRaw?.active && (savedSessionIds.has(remoteTimerRaw.active.id) || claims.has(`study:${remoteTimerRaw.active.id}`))) {
    remoteTimerRaw.active = null;
    remoteStripped = true;
  }
  if (remoteTimerRaw?.rest && (savedBreakIds.has(remoteTimerRaw.rest.id) || claims.has(`rest:${remoteTimerRaw.rest.id}`))) {
    remoteTimerRaw.rest = null;
    remoteStripped = true;
  }
  const remoteHasLive = Boolean(remoteTimerRaw?.active || remoteTimerRaw?.rest);

  if (remoteDraft.updatedAt > localUpdatedAt) {
    if (remoteHasLive) {
      const migrated = migrateTimer(remoteTimerRaw, {preferences, now, randomId});
      const activeId = migrated.active?.id ?? null;
      const nextIdleGap = normalizeIdleGap(remoteDraft.idleGap, activeId);
      const nextLastTick = isOpenRunning(migrated)
        ? (Number.isFinite(remoteDraft.lastTickAt) ? remoteDraft.lastTickAt : migrated.active.started)
        : null;
      const nextSpark = typeof remoteDraft.sparkIgnitedId === "string" && remoteDraft.sparkIgnitedId === activeId
        ? remoteDraft.sparkIgnitedId
        : null;
      return {
        adopted: true,
        cleared: false,
        shouldPushLocal: false,
        timer: migrated,
        lastTickAt: nextLastTick,
        idleGap: nextIdleGap,
        sparkIgnitedId: nextSpark,
        draftUpdatedAt: remoteDraft.updatedAt,
      };
    }
    if (remoteExplicitTombstone) {
      const hadLive = Boolean(cleanedLocal.active || cleanedLocal.rest);
      cleanedLocal.active = null;
      cleanedLocal.rest = null;
      return {
        adopted: hadLive || localCleared,
        cleared: hadLive || localCleared,
        shouldPushLocal: false,
        timer: cleanedLocal,
        lastTickAt: null,
        idleGap: null,
        sparkIgnitedId: null,
        draftUpdatedAt: remoteDraft.updatedAt,
      };
    }
    // Stale remote timer whose ID is already finished/saved must NEVER wipe a different newer local timer.
    return {
      adopted: localCleared,
      cleared: localCleared,
      shouldPushLocal: true,
      timer: cleanedLocal,
      lastTickAt: cleanedTick,
      idleGap: cleanedGap,
      sparkIgnitedId: cleanedSpark,
      draftUpdatedAt: Math.max(localUpdatedAt, remoteDraft.updatedAt + 1),
    };
  }

  const localHasLive = Boolean(cleanedLocal.active || cleanedLocal.rest);
  const rawDiffers = localHasLive !== (rawRemoteHadActive || rawRemoteHadRest)
    || remoteStripped
    || JSON.stringify(cleanedLocal.active ?? null) !== JSON.stringify(remoteDraft.timer?.active ?? null)
    || JSON.stringify(cleanedLocal.rest ?? null) !== JSON.stringify(remoteDraft.timer?.rest ?? null)
    || JSON.stringify(cleanedGap ?? null) !== JSON.stringify(remoteDraft.idleGap ?? null);
  const shouldPushLocal = (localUpdatedAt > remoteDraft.updatedAt && rawDiffers) || (remoteStripped && rawDiffers);
  return {
    adopted: localCleared,
    cleared: localCleared,
    shouldPushLocal,
    timer: cleanedLocal,
    lastTickAt: cleanedTick,
    idleGap: cleanedGap,
    sparkIgnitedId: cleanedSpark,
    draftUpdatedAt: shouldPushLocal ? Math.max(localUpdatedAt, remoteDraft.updatedAt + 1) : localUpdatedAt,
  };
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

export function validateSessionNoteRequired(mode = "optional", text = "") {
  if (mode !== "required") return {ok: true};
  return typeof text === "string" && text.trim().length > 0
    ? {ok: true}
    : {ok: false, reason: "Add a short session note before finishing."};
}

export function nextRecovery(timer, totalMs, options = {}) {
  const every = Math.max(2, Math.min(12, Number(options.longBreakEvery) || 4));
  const longMs = Math.max(5, Math.min(60, Number(options.longBreakMinutes) || 20)) * 60000;
  const priorCycles = Number.isInteger(timer.cycleCount) && timer.cycleCount >= 0 ? timer.cycleCount : 0;
  const completedCycles = totalMs >= 60000 ? priorCycles + 1 : priorCycles;
  if (options.longBreakEnabled && totalMs >= 60000 && completedCycles >= every) {
    return {
      nextRest: longMs,
      nextCycleCount: 0,
      recoveryReason: `${Math.round(longMs / 60000)} min long break after ${every} focus cycles.`,
    };
  }
  const fixedRest = presetDurations(timer, options).rest;
  if (fixedRest > 0) return {nextRest: fixedRest, nextCycleCount: completedCycles, recoveryReason: ""};
  const autoMs = proportionalBreakMs(totalMs);
  if (!autoMs) return {nextRest: 0, nextCycleCount: completedCycles, recoveryReason: ""};
  const mins = Math.round(autoMs / 60000);
  return {
    nextRest: autoMs,
    nextCycleCount: completedCycles,
    recoveryReason: `${mins} min recovery break suggested after ${duration(Math.round(totalMs / 1000))} of focus.`,
  };
}

export function transitionStartOrToggle(currentTimer, {subjectId, now, randomId, strictMode = "off", maxPauses = 2, ...timerOptions}) {
  if (currentTimer.rest) return null;
  const timer = structuredClone(currentTimer);
  if (!timer.active) {
    if (!subjectId) return null;
    timer.active = {id: randomId(), subjectId, started: now, segments: []};
    timer.nextRest = 0;
    timer.recoveryReason = "";
    return {timer, lastTickAt: now, idleGap: null, sparkIgnitedId: null, startedNew: true};
  }
  if (timer.active.started === null) {
    if (elapsed(timer.active) >= MAX_STUDY_SESSION_MS) return null;
    timer.active.started = Math.max(now, timer.active.segments.at(-1)?.[1] ?? now);
    return {timer, lastTickAt: timer.active.started, idleGap: null, startedNew: false};
  }
  const usedPauses = timer.active.interruptions || 0;
  if (strictMode === "locked") {
    throw new Error("Strict mode is active: pausing is disabled. You can still finish and save.");
  }
  if (strictMode === "limited" && usedPauses >= Math.max(0, Math.min(10, Number(maxPauses) || 0))) {
    throw new Error("Strict mode pause limit reached. Finish and save when ready.");
  }
  pause(timer, now, timerOptions);
  timer.active.interruptions = usedPauses + 1;
  return {timer, lastTickAt: null, idleGap: null, startedNew: false};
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
  return {timer, lastTickAt: now, idleGap: null, sparkIgnitedId: null};
}

export function transitionCheckIdleGap(currentTimer, {lastTickAt, idleGap, now, preserveDraft=false}) {
  if (idleGap && idleGap.timerId === currentTimer.active?.id) {
    if (!preserveDraft && now - idleGap.lastTickAt >= AFK_EXPIRE_MS) {
      const timer = structuredClone(currentTimer);
      const expiredId = timer.active.id;
      timer.active = null;
      return {triggered: false, expired: true, pendingDialog: false, timer, lastTickAt: null, idleGap: null, expiredId};
    }
    return {triggered: false, expired: false, pendingDialog: true, timer: currentTimer, lastTickAt: null, idleGap};
  }
  if (!isOpenRunning(currentTimer)) {
    return {triggered: false, expired: false, pendingDialog: false, timer: currentTimer, lastTickAt: null, idleGap: null};
  }
  const checkpoint = Number.isFinite(lastTickAt) ? lastTickAt : currentTimer.active.started;
  const gap = detectIdleGap(checkpoint, now);
  if (!gap) {
    return {triggered: false, expired: false, pendingDialog: false, timer: currentTimer, lastTickAt: now, idleGap: null};
  }
  if (!preserveDraft && gap.gapMs >= AFK_EXPIRE_MS) {
    const timer = structuredClone(currentTimer);
    const expiredId = timer.active.id;
    timer.active = null;
    return {triggered: false, expired: true, pendingDialog: false, timer, lastTickAt: null, idleGap: null, expiredId};
  }
  const timer = structuredClone(currentTimer);
  pause(timer, gap.lastTickAt);
  const record = {timerId: timer.active.id, ...gap};
  return {triggered: true, expired: false, pendingDialog: true, timer, lastTickAt: null, idleGap: record};
}

export function transitionResolveIdleGap(currentTimer, idleGap, mode) {
  if (!idleGap || !currentTimer.active) return null;
  const timer = structuredClone(currentTimer);
  const activeId = timer.active.id;
  if (mode === "discard") {
    timer.active = null;
    return {timer, discardedId: activeId, capped: false, message: "Focus session discarded."};
  }
  if (mode === "keep") {
    const prevEnd = timer.active.segments.at(-1)?.[1] ?? idleGap.lastTickAt;
    const segStart = Math.max(idleGap.lastTickAt, prevEnd);
    if (idleGap.now > segStart) {
      timer.active.segments.push([segStart, idleGap.now]);
    }
    const {segments, capped} = trimSegmentsToCap(timer.active.segments, MAX_STUDY_SESSION_MS);
    timer.active.segments = segments;
    return {
      timer,
      discardedId: null,
      capped,
      message: capped
        ? "Elapsed time reached the 12-hour single-session limit. Finish the session to save it."
        : "Full elapsed time kept. Resume when ready.",
    };
  }
  return {timer, discardedId: null, capped: false, message: "Session trimmed to before the idle gap."};
}

export function transitionFinishStudy(currentTimer, pending, {now, autoFinished, minSessionSeconds = 1, ...timerOptions}) {
  if (!currentTimer.active) return null;
  const expectedDeadline = autoFinished ? deadline(currentTimer, timerOptions) : Infinity;
  const timer = structuredClone(currentTimer);
  pause(timer, now, timerOptions);
  const {id, subjectId, topicId, taskId, intention, interruptions, note} = timer.active;
  const preTrimMs = elapsed(timer.active);
  const {segments, capped: trimmed} = trimSegmentsToCap(timer.active.segments, MAX_STUDY_SESSION_MS);
  const isOpenPreset = timer.preset === "stopwatch" || timer.preset === "spark5";
  const capped = trimmed || (Boolean(autoFinished) && isOpenPreset && preTrimMs >= MAX_STUDY_SESSION_MS);
  timer.active.segments = segments;
  const totalMs = elapsed(timer.active);
  const recovery = nextRecovery(timer, totalMs, timerOptions);
  Object.assign(timer, {nextRest: recovery.nextRest, recoveryReason: recovery.recoveryReason, cycleCount: recovery.nextCycleCount}, {active: null});
  const minMs = Math.max(1, Math.min(1800, Number(minSessionSeconds) || 1)) * 1000;
  const shouldSave = totalMs >= minMs && segments.length > 0;
  const discardedShort = !shouldSave && totalMs >= 1000 && totalMs < minMs;
  const command = shouldSave ? {action: "session-save", id, subjectId, ...(topicId ? {topicId} : {}),
    ...(taskId ? {taskId} : {}), ...(intention ? {intention} : {}), ...(note ? {note} : {}),
    ...(interruptions ? {interruptions} : {}),
    preset:timer.preset, customWork:timer.customWork, customRest:timer.customRest,
    segments, kind: "timer"} : null;
  const nextPending = command ? [...pending, command] : pending;
  return {timer, pending: nextPending, command, shouldSave, discardedShort, capped, id, expectedDeadline};
}

export function transitionEndRest(currentTimer, pending, {now, autoFinished, autoStartNextFocus = false}) {
  const rest = currentTimer.rest;
  if (!rest) return null;
  const expectedDeadline = rest.until ?? rest.started + MAX_BREAK_MS;
  const timer = structuredClone(currentTimer);
  const record = closeRest(timer, now);
  const command = record ? {action: "break-save", ...record} : null;
  const nextPending = command ? [...pending, command] : pending;
  return {timer, pending: nextPending, command, id: rest.id, expectedDeadline, autoFinished, shouldAutoStartFocus: Boolean(autoStartNextFocus)};
}

export function transitionSparkIgnition(timer, reading, sparkIgnitedId) {
  const id = timer.active?.id;
  if (reading.sparkPhase !== "ignited" || !id || sparkIgnitedId === id) {
    return {ignited: false, sparkIgnitedId};
  }
  return {ignited: true, sparkIgnitedId: id};
}

export function replacePendingSession(pending, id, {subjectId, segments}) {
  return pending.map(row => (row.id === id ? {...row, subjectId, segments} : row));
}

export function removePendingEntry(pending, id) {
  return pending.filter(row => row.id !== id);
}
