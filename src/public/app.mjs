import {emptyState, findSubject, studyDay} from "../shared/model.mjs";
import {activeElapsedMs, initialTimer, timerReading} from "./core/timer.mjs";
import {detectIdleGap} from "./core/insights.mjs";
import {installAppearance, readPreferences, readStudioPreferences, settings, studioSettings} from "./core/preferences.mjs";
import {completionEffect} from "./core/completion-effects.mjs";
import {createIntention, installIntention} from "./core/intention.mjs";
import {installShortcuts} from "./core/shortcuts.mjs";
import {createAudioController} from "./audio/controller.mjs";
import {
  IDLE_HEARTBEAT_MS, STORAGE_DRAFT_WARNING, STORAGE_PREF_ERROR, claimCompletion, isAudioActive,
  isBlockedSyncStatus, isOpenRunning, readDraftRecord, removePendingEntry, transitionCheckIdleGap,
  transitionEndRest, transitionFinishStudy, transitionResolveIdleGap, transitionSparkIgnition,
  transitionStartOrToggle, transitionStartSpark5, writeDraftRecord, writePreferencesChecked, writeStudioChecked,
} from "./core/timer-session.mjs";
import {
  HASH_ALIASES, NOISE_ORDER, PAGES, buildDeleteCommand, combinedAudioSources,
  formatTabTitle, nextVolumeFromDelta, resolveRoute, sourceForShortcut, validDate,
} from "./core/app-forms.mjs";
import {discardForm, html, renderProgress, renderTimer, timerStatus} from "./views/views.mjs";
import {renderCalendar, renderSummary} from "./views/planner-views.mjs";
import {idleGapForm, recoveryBanner, renderMasteryMapPanel, renderStudio} from "./views/studio-views.mjs";
import {
  patchHaloRing, patchRecoverySlot, patchStudioAudio, patchStudioMounted, patchTimerNoise,
  syncNowPlaying, syncStudioShellActivity, updateClockElements,
} from "./views/dom-patch.mjs";
import {createAppHandlers} from "./views/app-handlers.mjs";
import {installRadioGroup, setRadioSelection} from "./views/radio-group.mjs";
import {installTooltips} from "./views/tooltips.mjs";

export {
  HASH_ALIASES, NOISE_ORDER, PAGES, buildDeleteCommand, combinedAudioSources,
  formatTabTitle, nextVolumeFromDelta, resolveRoute, sourceForShortcut,
};

function escapeAttr(value) {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") return CSS.escape(value);
  return String(value).replace(/["\\]/g, "\\$&");
}

function browserStore(name) {
  try { return globalThis[name] ?? null; } catch { return null; }
}

function queryShellElements(doc) {
  const q = sel => doc.querySelector(sel);
  const shortcutsDialog = q("#shortcuts-dialog");
  return {
    content: q("#content"), dialog: q("#detail"), dialogTitle: q("#detail-title"), body: q("#detail-body"),
    shortcutsDialog, shortcutsTrigger: q('[data-action="shortcuts-open"]'),
    shortcutsCheckbox: shortcutsDialog?.querySelector("[data-shortcuts-enabled]") ?? null,
    shortcutsList: shortcutsDialog?.querySelector("[data-shortcut-list]") ?? null,
    tooltipEl: q("#control-tooltip"), badge: q("#data-source"), ownerButton: q('[data-action="owner"]'),
    announcement: q("#announcement"), noticeEl: q("#notice"), topbarSection: q("#topbar-section"),
    nowPlaying: {el: q("[data-now-playing]"), labelEl: q("[data-now-playing-label]"), toggleEl: q("[data-now-playing-toggle]")},
  };
}

function createInitialState(savedPreferences, savedStudio, now, calendarDay) {
  return {
    now, today: studyDay(now), calendarDay, calendarPickerOpen: false,
    period: "minggu", filter: "all", arcId: "all", masterySubjectId: null, capsuleScope: "week", subjectId: null,
    preferences: savedPreferences, studio: savedStudio, audio: null, audioTouched: false, fullscreen: false,
    themeDraft: null, editingRoutineId: null, snapshot: emptyState(), source: null, scope: null, token: "",
    timer: initialTimer(savedPreferences.customWork, savedPreferences.customRest),
    pending: [], pendingErrors: {}, pendingMessage: "", storageWarning: "", lastSavedStudyDay: null,
    idleGap: null, lastTickAt: null, lastDriftMinute: null, sparkChimedId: null, completedClaims: [],
    loading: false, loadError: "", revision: 0, syncing: false,
  };
}

function renderLoadingPanel(current, loadError) {
  const errorPart = loadError
    ? `<p>${html(loadError)}</p><button class="button button-primary" type="button" data-action="refresh">Retry loading data</button>`
    : "";
  return `<div class="page-heading"><h1>${PAGES[current]}</h1></div><section class="panel load-panel">
    <h2>${loadError ? "Unable to load data" : "Loading study data"}</h2>${errorPart}</section>`;
}

export function createFocusApp(deps = {}) {
  const doc = deps.document ?? globalThis.document;
  const win = deps.window ?? globalThis;
  const loc = deps.location ?? win.location;
  const hist = deps.history ?? win.history;
  const fetchFn = deps.fetch ?? win.fetch?.bind(win);
  const storage = deps.storage === undefined ? browserStore("localStorage") : deps.storage;
  const sessionStore = deps.sessionStorage === undefined ? browserStore("sessionStorage") : deps.sessionStorage;
  const nowFn = deps.now ?? (() => Date.now());
  const randomId = deps.randomId ?? (() => crypto.randomUUID());
  const setIntervalFn = deps.setInterval ?? win.setInterval?.bind(win);
  const clearIntervalFn = deps.clearInterval ?? win.clearInterval?.bind(win);

  const ui = queryShellElements(doc);
  const savedPreferences = readPreferences({storage});
  const savedStudio = readStudioPreferences({storage});
  const completedEffects = new Set();

  let latestChange = Promise.resolve();
  let renderedPage = null;
  let mountedStudio = false;
  let intentionBinding = null;
  let tickHandle = null;
  let haloFrame = null;
  let persistedTickAt = null;
  let disposed = false;

  const stopHaloFrame = () => {
    if (haloFrame !== null) {
      win.cancelAnimationFrame?.(haloFrame);
      haloFrame = null;
    }
  };

  function syncHaloFrame() {
    const running = Boolean(state.timer.active?.started != null || state.timer.rest != null);
    const reduced = Boolean(win.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
    const shouldAnimate = !disposed && deps.autoTick !== false && typeof win.requestAnimationFrame === "function"
      && running && page() === "studio" && state.preferences.deskFace === "halo" && !reduced;
    if (!shouldAnimate) { stopHaloFrame(); return; }
    if (haloFrame !== null) return;
    const step = () => {
      haloFrame = null;
      if (disposed || page() !== "studio" || state.preferences.deskFace !== "halo") return;
      if (state.timer.active?.started == null && state.timer.rest == null) return;
      patchHaloRing(doc, ui.content, {snapshot: state.snapshot, state, now: nowFn()});
      haloFrame = win.requestAnimationFrame(step);
    };
    haloFrame = win.requestAnimationFrame(step);
  }

  const dateFromLocation = () => {
    const params = new URLSearchParams(loc?.search ?? "");
    const date = params.get("day") ?? params.get("hari");
    return validDate(date) ? date : null;
  };
  const initialNow = nowFn();
  const state = createInitialState(savedPreferences, savedStudio, initialNow, dateFromLocation() ?? studyDay(initialNow));

  const page = () => resolveRoute(loc?.hash ?? "");
  const notify = (message, visible = false) => {
    if (ui.announcement) ui.announcement.textContent = message;
    if (ui.noticeEl && visible) ui.noticeEl.textContent = message;
  };
  const clearNotice = () => { if (ui.noticeEl) ui.noticeEl.textContent = ""; };

  function savePref(patch, {throwOnFail = false} = {}) {
    const {ok, value} = writePreferencesChecked(patch, {current: state.preferences, storage});
    if (!ok) {
      if (throwOnFail) throw new Error(STORAGE_PREF_ERROR);
      notify(STORAGE_PREF_ERROR, true);
    }
    state.preferences = value;
    return ok;
  }

  function saveStudio(patch, {throwOnFail = false} = {}) {
    const {ok, value} = writeStudioChecked(patch, {current: state.studio, storage});
    if (!ok) {
      if (throwOnFail) throw new Error(STORAGE_PREF_ERROR);
      notify(STORAGE_PREF_ERROR, true);
    }
    state.studio = value;
    return ok;
  }

  function restoreDraft() {
    const record = readDraftRecord(state.scope, {storage, preferences: state.preferences, now: nowFn(), randomId});
    state.timer = record.timer;
    state.pending = record.pending;
    state.lastTickAt = record.lastTickAt;
    persistedTickAt = record.lastTickAt;
    state.idleGap = record.idleGap;
    state.sparkChimedId = record.sparkChimedId;
    state.completedClaims = record.completedClaims;
    for (const key of record.completedClaims) completedEffects.add(key);
  }

  function setDraft(timer, pending = state.pending, overrides = {}) {
    const nextTickAt = Object.hasOwn(overrides, "lastTickAt") ? overrides.lastTickAt : state.lastTickAt;
    const nextIdleGap = Object.hasOwn(overrides, "idleGap") ? overrides.idleGap : state.idleGap;
    const nextSparkId = Object.hasOwn(overrides, "sparkChimedId") ? overrides.sparkChimedId : state.sparkChimedId;
    const nextClaims = overrides.completedClaims ?? state.completedClaims;
    Object.assign(state, {timer, pending, lastTickAt: nextTickAt, idleGap: nextIdleGap, sparkChimedId: nextSparkId, completedClaims: nextClaims});
    const ok = writeDraftRecord(state.scope, {
      timer, pending, lastTickAt: nextTickAt, idleGap: nextIdleGap,
      sparkChimedId: nextSparkId, completedClaims: nextClaims,
    }, {storage, heartbeatOnly: Boolean(overrides.heartbeatOnly)});
    if (ok) { persistedTickAt = nextTickAt; state.storageWarning = ""; }
    else { state.storageWarning = STORAGE_DRAFT_WARNING; notify(STORAGE_DRAFT_WARNING, true); }
    return ok;
  }

  function flushOpenTick() {
    if (!state.scope || !isOpenRunning(state.timer) || state.idleGap) return;
    const now = nowFn();
    if (detectIdleGap(state.lastTickAt ?? state.timer.active.started, now)) return;
    setDraft(state.timer, state.pending, {lastTickAt: now});
  }

  function updateTabTitle(reading = timerReading(state.timer, nowFn())) {
    const subject = findSubject(state.snapshot, state.timer.active?.subjectId ?? state.subjectId);
    doc.title = formatTabTitle({view: page(), timer: state.timer, reading, subjectName: subject?.name ?? ""});
  }

  let handlers;
  let shortcuts = null;

  function bindRadioGroups(rootEl) {
    for (const group of rootEl?.querySelectorAll?.('[role="radiogroup"]') ?? []) {
      installRadioGroup(group, optionEl => {
        setRadioSelection(group, optionEl);
        const actionName = optionEl.dataset?.action;
        if (actionName && Object.hasOwn(handlers.radioActions, actionName)) handlers.radioActions[actionName](optionEl);
      });
    }
  }

  function replaceMarkup(container, markup) {
    const active = doc.activeElement;
    const keys = ["data-action", "data-control", "data-id", "data-day", "data-segment", "data-preset", "data-face", "data-source-id", "data-routine-id"];
    const target = container.contains?.(active) && keys.slice(0, 2).some(key => active.hasAttribute?.(key))
      ? keys.filter(key => active.hasAttribute?.(key)).map(key => `[${key}="${escapeAttr(active.getAttribute(key))}"]`).join("")
      : null;
    container.innerHTML = markup;
    bindRadioGroups(container);
    if (!target) return;
    const replacement = container.querySelector?.(target);
    if (replacement && !replacement.disabled && (replacement.getClientRects?.().length ?? 1) > 0) {
      replacement.focus?.({preventScroll: true});
    } else if (["timer-finish", "timer-discard", "spark-start", "end-rest"].includes(active?.dataset?.action)) {
      container.querySelector?.('[data-action="timer-toggle"]:not(:disabled)')?.focus?.({preventScroll: true});
    }
  }

  function bindIntention() {
    intentionBinding?.dispose();
    intentionBinding = null;
    if (page() !== "studio" || !ui.content?.querySelector) return;
    const bar = ui.content.querySelector("[data-intention-bar]");
    const input = ui.content.querySelector('[data-control="intention-input"]');
    const clear = ui.content.querySelector('[data-action="intention-clear"]');
    if (bar && input && clear) intentionBinding = installIntention({bar, input, clear, intention, announce: msg => notify(msg)});
  }

  function handleAudioChange(media) {
    if (disposed) return;
    state.audio = media;
    if (isAudioActive(media)) state.audioTouched = true;
    syncNowPlaying(ui.nowPlaying, {view: page(), media, audioTouched: state.audioTouched});
    syncStudioShellActivity(ui.content, {timer: state.timer, media});
    if (page() === "studio") {
      patchStudioAudio(ui.content?.querySelector?.("[data-studio-audio]"), media, state.studio, {bindRadioGroups});
      shortcuts?.refresh?.();
    } else if (page() === "timer") {
      patchTimerNoise(ui.content, media);
    }
  }

  const audioController = deps.audioController ?? createAudioController({onChange: handleAudioChange, storage, ...(deps.audioOptions ?? {})});
  state.audio = audioController.read();

  const intention = deps.intention ?? createIntention({localStorage: storage, sessionStorage: sessionStore, ...(deps.intentionOptions ?? {})});

  const appearance = deps.appearance ?? installAppearance({
    root: doc.documentElement, meta: doc.querySelector?.("[data-theme-color]"), storage,
    matchMedia: win.matchMedia?.bind(win),
    requestFrame: win.requestAnimationFrame?.bind(win),
    cancelFrame: win.cancelAnimationFrame?.bind(win),
    onChange: value => {
      state.preferences = settings({...state.preferences, appearance: value.appearance, accent: value.accent});
      audioController.refreshAppearance();
    },
  });

  function dispatchCompletion({kind, id, reason, deadlineMs = Infinity, now = nowFn(), skipClaim = false}) {
    if (!id) return null;
    if (!skipClaim) {
      const claim = claimCompletion({scope: state.scope, kind, id, storage, localClaims: completedEffects, currentClaims: state.completedClaims});
      if (!claim.claimed) return null;
      state.completedClaims = claim.nextClaims;
    }
    const lateByMs = reason === "deadline" && Number.isFinite(deadlineMs) ? Math.max(0, now - deadlineMs) : 0;
    const effect = completionEffect({kind, reason, endAction: state.studio.countdownEndAction, chime: state.studio.countdownChime, lateByMs});
    void audioController.complete(effect);
    return effect;
  }

  const selectSourceByShortcut = position => {
    const source = sourceForShortcut(audioController.read().categories, position);
    if (!source) return false;
    state.audioTouched = true;
    return audioController.selectSource(source);
  };

  const adjustAudioVolume = deltaPercent => audioController.setVolume(nextVolumeFromDelta(audioController.read().volume, deltaPercent));

  function toggleZen() {
    const wasInStage = Boolean(ui.content?.querySelector?.(".studio-stage")?.contains?.(doc.activeElement));
    const deckMode = state.studio.deckMode === "zen" ? "full" : "zen";
    saveStudio({deckMode});
    render();
    if (deckMode === "zen" && wasInStage) {
      (ui.content?.querySelector?.('[data-action="audio-toggle"]') ?? ui.content?.querySelector?.('[data-action="zen-toggle"]'))?.focus?.({preventScroll: true});
    }
  }

  shortcuts = deps.shortcuts ?? installShortcuts({
    document: doc, localStorage: storage, trigger: ui.shortcutsTrigger, dialog: ui.shortcutsDialog,
    checkbox: ui.shortcutsCheckbox, list: ui.shortcutsList, getView: page,
    getIntentionInput: () => ui.content?.querySelector?.('[data-control="intention-input"]') ?? null,
    onEnabledChange: enabled => { state.studio = studioSettings({...state.studio, shortcutsEnabled: enabled}); },
    actions: {
      toggleAudio: () => { state.audioTouched = true; return audioController.toggle(); },
      toggleMute: () => audioController.toggleMute(), adjustVolume: adjustAudioVolume,
      selectCategory: selectSourceByShortcut, toggleTimer: () => startOrToggleSubject(), toggleZen,
    },
  });
  state.studio = studioSettings({...state.studio, shortcutsEnabled: shortcuts.enabled()});

  const disposeTooltips = deps.installTooltips === false
    ? () => {}
    : installTooltips({tooltip: ui.tooltipEl, shortcutsEnabled: () => shortcuts.enabled()});

  const renderers = {
    timer: (data, current) => renderTimer(data, current, recoveryBanner(data, current, current.now)),
    studio: (data, current) => renderStudio(data, current, audioController.read(), intention.read()),
    calendar: renderCalendar, stats: renderSummary,
    progress: (data, current) => renderProgress(data, current, renderMasteryMapPanel(data, current)),
  };

  function render() {
    if (disposed) return;
    const current = page();
    state.now = nowFn();
    state.audio = audioController.read();
    if (ui.topbarSection) ui.topbarSection.textContent = PAGES[current];
    updateTabTitle();
    for (const link of doc.querySelectorAll?.("[data-view]") ?? []) {
      if (link.dataset.view === current) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    if (ui.ownerButton) ui.ownerButton.hidden = state.source !== "github";
    syncNowPlaying(ui.nowPlaying, {view: current, media: state.audio, audioTouched: state.audioTouched});
    if (!state.source) {
      renderedPage = current;
      mountedStudio = false;
      intentionBinding?.dispose();
      intentionBinding = null;
      ui.content.innerHTML = renderLoadingPanel(current, state.loadError);
      shortcuts?.refresh?.();
      return;
    }
    if (current === "studio" && mountedStudio && renderedPage === "studio" && ui.content?.querySelector?.(".studio-shell")) {
      patchStudioMounted(ui.content, state.snapshot, state, state.audio, intention.read(), {bindRadioGroups, bindIntention, replaceMarkup, now: state.now});
      shortcuts?.refresh?.();
      syncHaloFrame();
      return;
    }
    renderedPage = current;
    mountedStudio = current === "studio";
    replaceMarkup(ui.content, renderers[current](state.snapshot, state));
    bindIntention();
    shortcuts?.refresh?.();
    syncHaloFrame();
  }

  async function request(path, command) {
    const options = command ? {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(command)} : {};
    if (command && state.token) options.headers.Authorization = `Bearer ${state.token}`;
    const signal = typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(30000) : undefined;
    const response = await fetchFn(path, signal ? {...options, signal} : options);
    const result = await response.json();
    if (!response.ok) { const error = new Error(result.error ?? "Request failed."); error.status = response.status; throw error; }
    return result;
  }

  function showDialog(title, markup) {
    if (ui.dialogTitle) ui.dialogTitle.textContent = title;
    replaceMarkup(ui.body, markup);
    if (!ui.dialog.open) ui.dialog.showModal?.();
    else if (!ui.dialog.contains?.(doc.activeElement)) ui.dialog.querySelector?.('[data-action="close"]')?.focus?.();
  }

  function reopenIdleDialogIfPending() {
    if (state.idleGap && state.timer.active?.id === state.idleGap.timerId) showDialog("Idle gap detected", idleGapForm(state.idleGap));
  }

  function syncSelections() {
    const fallback = state.snapshot.subjects.find(row => !row.archived)?.id ?? null;
    const current = findSubject(state.snapshot, state.subjectId);
    if (!current || current.archived) state.subjectId = fallback;
    if (!findSubject(state.snapshot, state.masterySubjectId)) state.masterySubjectId = fallback;
    if (state.filter !== "all" && !state.snapshot.subjects.some(row => row.id === state.filter)) state.filter = "all";
    if (state.arcId !== "all" && !(state.snapshot.seasons ?? []).some(row => row.id === state.arcId)) state.arcId = "all";
  }

  function accept(payload) {
    if (state.scope !== payload.scope) {
      Object.assign(state, {scope: payload.scope, pendingErrors: {}, pendingMessage: "", lastSavedStudyDay: null});
      restoreDraft();
      reopenIdleDialogIfPending();
    }
    state.source = payload.source;
    state.snapshot = payload.snapshot;
    syncSelections();
    if (ui.badge) {
      ui.badge.textContent = payload.source === "github" ? "GitHub main" : "Local session";
      ui.badge.title = payload.source === "github" ? "Saved to the configured repository" : "Local history lasts until the server restarts";
      ui.badge.dataset.mode = payload.source;
    }
  }

  async function refresh() {
    if (state.loading) return;
    state.loading = true;
    const revision = state.revision;
    try {
      const data = await request("/api/progress");
      if (revision !== state.revision) return;
      state.loadError = "";
      clearNotice();
      accept(data);
      if (state.pending.length) void syncPending();
    } catch (error) {
      state.loadError = error.message;
      if (state.source) notify(error.message, true);
      else if (ui.badge) { ui.badge.textContent = "Source unavailable"; ui.badge.dataset.mode = "error"; }
    } finally {
      state.loading = false;
      render();
    }
  }

  function change(command) {
    const next = latestChange.then(async () => {
      const result = await request("/api/changes", command);
      state.revision += 1;
      accept(result);
      return result.result;
    });
    latestChange = next.catch(() => {});
    return next;
  }

  async function syncPending() {
    if (!state.pending.length || state.syncing) return;
    state.syncing = true;
    const blocked = new Set();
    let blockedMessage = "";
    try {
      while (state.pending.length) {
        const command = state.pending.find(row => !blocked.has(row.id));
        if (!command) break;
        try { await change(command); } catch (error) {
          if (!isBlockedSyncStatus(error.status)) throw error;
          blocked.add(command.id);
          state.pendingErrors[command.id] = {status: error.status, message: error.message, blocked: true};
          blockedMessage ||= error.message;
          continue;
        }
        delete state.pendingErrors[command.id];
        setDraft(state.timer, removePendingEntry(state.pending, command.id));
        if (command.action === "session-save") state.lastSavedStudyDay = studyDay(command.segments.at(-1)[1] - 1);
      }
      state.pendingMessage = state.pending.length ? `Waiting to sync. ${blockedMessage}` : "";
      notify(page() === "timer" || page() === "studio" ? "" : state.pendingMessage || "Session saved.");
    } catch (error) {
      state.pendingMessage = error.status === 401 ? "Waiting for owner access to sync." : `Waiting to sync. ${error.message}`;
      if (page() !== "timer" && page() !== "studio") notify(state.pendingMessage, true);
    } finally {
      state.syncing = false;
      render();
    }
  }

  const armChimeIfEnabled = () => { if (state.studio.countdownChime) void audioController.armChime(); };

  function startOrToggleSubject(targetSubjectId = state.subjectId) {
    const next = transitionStartOrToggle(state.timer, {subjectId: targetSubjectId, now: nowFn(), randomId});
    if (!next) return;
    if (next.startedNew) { state.subjectId = targetSubjectId; state.lastSavedStudyDay = null; }
    if (next.armed) armChimeIfEnabled();
    setDraft(next.timer, state.pending, {lastTickAt: next.lastTickAt, idleGap: next.idleGap, sparkChimedId: next.sparkChimedId ?? state.sparkChimedId});
    render();
  }

  function startSpark5() {
    const next = transitionStartSpark5(state.timer, {subjectId: state.subjectId, now: nowFn(), randomId});
    if (!next) return;
    state.lastSavedStudyDay = null;
    armChimeIfEnabled();
    setDraft(next.timer, state.pending, {lastTickAt: next.lastTickAt, idleGap: null, sparkChimedId: null});
    notify("Spark 5 started. Open focus begins after 5 minutes.");
    render();
  }

  function checkOpenEndedIdle(now) {
    const result = transitionCheckIdleGap(state.timer, {lastTickAt: state.lastTickAt, idleGap: state.idleGap, now});
    if (result.triggered) {
      setDraft(result.timer, state.pending, {lastTickAt: null, idleGap: result.idleGap});
      render();
      showDialog("Idle gap detected", idleGapForm(result.idleGap));
      return true;
    }
    if (result.pendingDialog) {
      if (!ui.dialog?.open) showDialog("Idle gap detected", idleGapForm(result.idleGap));
      return true;
    }
    state.lastTickAt = result.lastTickAt;
    if (result.lastTickAt !== null && (persistedTickAt === null || now - persistedTickAt >= IDLE_HEARTBEAT_MS)) {
      setDraft(state.timer, state.pending, {lastTickAt: now, heartbeatOnly: true});
    }
    return false;
  }

  function finishTimer(autoFinished = false) {
    if (!state.timer.active) return;
    const now = nowFn();
    if (!autoFinished && isOpenRunning(state.timer) && checkOpenEndedIdle(now)) return;
    const claim = claimCompletion({scope: state.scope, kind: "study", id: state.timer.active.id, storage, localClaims: completedEffects, currentClaims: state.completedClaims});
    if (!claim.claimed) { if (claim.stored) { restoreDraft(); render(); } return; }
    const result = transitionFinishStudy(state.timer, state.pending, {now, autoFinished});
    setDraft(result.timer, result.pending, {lastTickAt: null, idleGap: null, sparkChimedId: null, completedClaims: claim.nextClaims});
    dispatchCompletion({kind: "study", id: result.id, reason: autoFinished ? "deadline" : "manual", deadlineMs: result.expectedDeadline, now, skipClaim: true});
    if (!result.shouldSave) notify("Sessions under 1 second are not saved.");
    render();
    if (result.shouldSave) void syncPending();
  }

  function discardTimerDraft() {
    const id = state.timer.active?.id;
    setDraft({...state.timer, active: null}, state.pending, {lastTickAt: null, idleGap: null, sparkChimedId: null});
    dispatchCompletion({kind: "study", id, reason: "discard", now: nowFn()});
  }

  function discardTimer() {
    if (!state.timer.active) return;
    if (activeElapsedMs(state.timer.active, nowFn()) >= 60000) {
      showDialog("Discard active session?", discardForm(findSubject(state.snapshot, state.timer.active.subjectId)?.name ?? ""));
      return;
    }
    discardTimerDraft();
    notify("Session draft discarded.");
    render();
  }

  function startRest(manual = false, customMs = null) {
    if (state.timer.active || state.timer.rest) return;
    const timer = structuredClone(state.timer);
    const now = nowFn();
    const durationMs = customMs ?? (manual ? null : timer.nextRest);
    timer.rest = {id: randomId(), started: now, until: durationMs ? now + durationMs : null, kind: manual ? "manual" : "rest"};
    timer.nextRest = 0;
    timer.recoveryReason = "";
    armChimeIfEnabled();
    setDraft(timer, state.pending, {lastTickAt: null, idleGap: null});
    render();
  }

  function endRest(autoFinished = false) {
    const rest = state.timer.rest;
    if (!rest) return;
    const now = nowFn();
    const claim = claimCompletion({scope: state.scope, kind: "rest", id: rest.id, storage, localClaims: completedEffects, currentClaims: state.completedClaims});
    if (!claim.claimed) { if (claim.stored) { restoreDraft(); render(); } return; }
    const result = transitionEndRest(state.timer, state.pending, {now, autoFinished});
    setDraft(result.timer, result.pending, {lastTickAt: null, idleGap: null, completedClaims: claim.nextClaims});
    dispatchCompletion({kind: "rest", id: result.id, reason: autoFinished ? "deadline" : "manual", deadlineMs: result.expectedDeadline, now, skipClaim: true});
    render();
    if (result.command) void syncPending();
  }

  function resolveIdleGap(mode) {
    const result = transitionResolveIdleGap(state.timer, state.idleGap, mode);
    if (!result) { state.idleGap = null; ui.dialog.close?.(); return; }
    setDraft(result.timer, state.pending, {lastTickAt: null, idleGap: null, ...(result.discardedId ? {sparkChimedId: null} : {})});
    if (result.discardedId) dispatchCompletion({kind: "study", id: result.discardedId, reason: "discard", now: nowFn()});
    notify(result.message);
    ui.dialog.close?.();
    render();
  }

  function handleSparkIgnition(reading) {
    const next = transitionSparkIgnition(state.timer, reading, state.sparkChimedId);
    if (!next.ignited) return;
    setDraft(state.timer, state.pending, {sparkChimedId: next.sparkChimedId});
    if (state.studio.countdownChime) void audioController.complete({action: "none", seconds: null, chime: true});
    notify("Spark 5 finished. Open focus is running.");
    for (const el of doc.querySelectorAll?.("[data-timer-status]") ?? []) el.textContent = timerStatus(state.timer, reading);
  }

  function tick() {
    if (disposed) return;
    const now = nowFn();
    state.now = now;
    const day = studyDay(now);
    if (day !== state.today) {
      if (state.calendarDay === state.today) state.calendarDay = day;
      state.today = day;
      render();
    }
    if (checkOpenEndedIdle(now)) return;
    const reading = timerReading(state.timer, now);
    try {
      if (reading.done && state.timer.rest) endRest(true);
      else if (reading.done) finishTimer(true);
    } catch (error) { notify(`Could not save timer state. ${error.message}`, true); return; }
    if (reading.done) return;
    handleSparkIgnition(reading);
    updateClockElements(doc, ui.content, {snapshot: state.snapshot, state, reading, now, view: page()});
    if (page() === "timer") patchRecoverySlot(ui.content, state.snapshot, state, now);
    updateTabTitle(reading);
  }

  handlers = createAppHandlers({
    doc, win, loc, hist, ui, state, storage, randomId, page, render, refresh, request,
    change, syncPending, setDraft, savePref, saveStudio, notify, showDialog,
    audioController, appearance, toggleZen, startOrToggleSubject, startSpark5,
    finishTimer, discardTimer, discardTimerDraft, startRest, endRest, resolveIdleGap,
  });

  const onClick = async event => {
    const el = event.target?.closest?.("[data-action]");
    if (!el || el.disabled) return;
    if (el.dataset.action === "skip") event.preventDefault();
    try { if (Object.hasOwn(handlers.actions, el.dataset.action)) await handlers.actions[el.dataset.action](el); }
    catch (error) { notify(error.message, true); }
  };

  const onSubmit = async event => {
    const form = event.target;
    if (!form?.dataset?.form || !Object.hasOwn(handlers.formActions, form.dataset.form)) return;
    event.preventDefault();
    const submit = event.submitter;
    if (submit?.disabled) return;
    if (submit) submit.disabled = true;
    try {
      await handlers.formActions[form.dataset.form](form, Object.fromEntries(new FormData(form)));
      if (form.dataset.form === "routine") handlers.showRoutines(null);
      else ui.dialog.close?.();
      render();
    } catch (error) {
      const errEl = form.querySelector?.(".form-error");
      if (errEl) errEl.textContent = error.message;
    } finally { if (submit) submit.disabled = false; }
  };

  const onChange = event => { const c = event.target?.dataset?.control; if (c && Object.hasOwn(handlers.controlHandlers, c)) handlers.controlHandlers[c](event.target); };
  const onInput = event => {
    const c = event.target?.dataset?.control;
    if (c === "audio-volume" || c === "import-prompt") handlers.controlHandlers[c](event.target);
  };
  const onDoubleClick = event => { if (event.target?.closest?.(".fader-wrap, [data-volume-value]")) audioController.setVolume(0.75); };
  const onWheel = event => {
    if (!event.target?.closest?.(".volume-control")) return;
    event.preventDefault();
    adjustAudioVolume(event.deltaY < 0 ? (event.shiftKey ? 1 : 2) : -(event.shiftKey ? 1 : 2));
  };
  const onDialogClose = () => {
    state.editingRoutineId = null;
    if (!state.themeDraft) return;
    state.themeDraft = null;
    appearance.setAppearance(state.preferences.appearance);
    appearance.setAccent(state.preferences.accent);
    render();
  };
  const onFullscreenChange = () => { state.fullscreen = Boolean(doc.fullscreenElement); if (page() === "studio") render(); };
  const onVisibilityChange = () => { if (doc.visibilityState === "hidden") flushOpenTick(); };
  const renderLocation = () => {
    const nextPage = page();
    const changingPage = renderedPage !== nextPage;
    if (nextPage === "calendar") state.calendarDay = dateFromLocation() ?? state.today;
    if (changingPage) clearNotice();
    render();
    if (changingPage) win.scrollTo?.(0, 0);
  };
  const onStorage = event => {
    if (state.scope && event.key === `focus:timer:${state.scope}`) { restoreDraft(); reopenIdleDialogIfPending(); render(); }
  };

  const docEvents = [
    ["click", onClick], ["submit", onSubmit], ["change", onChange], ["input", onInput],
    ["dblclick", onDoubleClick], ["wheel", onWheel, {passive: false}],
    ["fullscreenchange", onFullscreenChange], ["visibilitychange", onVisibilityChange],
  ];
  const winEvents = [
    ["hashchange", renderLocation], ["popstate", renderLocation],
    ["online", syncPending], ["storage", onStorage], ["pagehide", flushOpenTick],
  ];
  for (const [type, fn, opts] of docEvents) doc.addEventListener?.(type, fn, opts);
  for (const [type, fn] of winEvents) win.addEventListener?.(type, fn);
  ui.dialog?.addEventListener?.("close", onDialogClose);

  if (deps.autoTick !== false && typeof setIntervalFn === "function") tickHandle = setIntervalFn(tick, 250);
  render();
  if (deps.autoLoad !== false) { void refresh(); void audioController.load(); }

  function dispose() {
    if (disposed) return;
    flushOpenTick();
    disposed = true;
    if (tickHandle !== null && typeof clearIntervalFn === "function") clearIntervalFn(tickHandle);
    stopHaloFrame();
    intentionBinding?.dispose(); shortcuts?.dispose?.(); disposeTooltips?.();
    appearance?.dispose?.(); audioController?.dispose?.();
    for (const [type, fn] of docEvents) doc.removeEventListener?.(type, fn);
    for (const [type, fn] of winEvents) win.removeEventListener?.(type, fn);
    ui.dialog?.removeEventListener?.("close", onDialogClose);
  }

  return {
    state, page, render, refresh, tick, syncPending, startOrToggleSubject, startSpark5,
    finishTimer, discardTimer, discardTimerDraft, startRest, endRest,
    applyRoutine: handlers.applyRoutine, saveRoutineForm: handlers.saveRoutineForm,
    adjustAudioVolume, selectSourceByShortcut, toggleZen, audioController, intention,
    appearance, shortcuts, actions: handlers.actions, formActions: handlers.formActions,
    controlHandlers: handlers.controlHandlers, dispose,
  };
}

if (typeof document !== "undefined" && document.querySelector?.("#content")) createFocusApp();
