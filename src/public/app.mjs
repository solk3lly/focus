import {installCustomization} from "./core/customization.mjs";
import {
  detectBrowserTimeZone, getActiveDayStartHour, getActiveTimeZone,
  setActiveDayStartHour, setActiveFormatLocale, setActiveTimeZone,
} from "../shared/data.mjs";
import {productLanguage} from "../shared/product-locale.mjs";
import {datesInPeriod, emptyState, findSubject, indexStudyData, studyDay} from "../shared/model.mjs";
import {presets, AFK_EXPIRE_MS, activeElapsedMs, initialTimer, timerReading} from "./core/timer.mjs";
import {arcDateSpan, detectIdleGap} from "./core/insights.mjs";
import {
  getEffectiveSettings, installAppearance, readPreferences, readTimerSubject, safeModeEnabled, saveTimerSubject, settings,
} from "./core/preferences.mjs";
import {DEFAULT_SHORTCUT_BINDINGS, installShortcuts} from "./core/shortcuts.mjs";
import {dispatchWebNotification, resolveNotificationBody} from "./core/notifications.mjs";
import {createTimerFavicon} from "./core/timer-favicon.mjs";
import {
  CHECKPOINT_MAX_MS, IDLE_HEARTBEAT_MS, STORAGE_DRAFT_WARNING, STORAGE_PREF_ERROR, claimCompletion,
  heartbeatTime, isBlockedSyncStatus, isOpenRunning, nextCheckpointDelayMs, readDraftRecord, reconcileRemoteTimer,
  removePendingEntry, serializeRemoteDraft, transitionCheckIdleGap, transitionEndRest,
  transitionFinishStudy, transitionResolveIdleGap, transitionSparkIgnition,
  transitionStartOrToggle, transitionStartSpark5, validateSessionNoteRequired, writeDraftRecord, writePreferencesChecked,
} from "./core/timer-session.mjs";
import {createDataClient} from "./core/data-client.mjs";
import {
  getClientState, patchClientState, flushClientState, clientStateDirty,
  studyRequest, onClientStateChange, createUserBackup,
} from "./core/client-state.mjs";
import {openRecovery} from "./core/recovery.mjs";
import {consumeFocusHandoff, consumeFocusHandoffAsync, loadOwnedOddTopics, readFocusSubjectMapping, rememberTopic} from "./core/odd-bridge.mjs";
import {
  PAGES, buildDeleteCommand, escapeAttr, formatTabTitle, resolveNavState, resolveRoute, validDate,
} from "./core/app-forms.mjs";
import {discardForm, html, renderProgress, renderAccountAuth, renderTimer, timerStatus} from "./views/views.mjs";
import {renderCalendar, renderSummary} from "./views/planner-views.mjs";
import {idleGapForm, recoveryBanner, renderMasteryMapPanel} from "./views/insights-views.mjs";
import {patchCalendarNowLine, patchRecoverySlot, updateClockElements} from "./views/dom-patch.mjs";
import {createAppHandlers} from "./views/app-handlers.mjs";
import {mountSettingsModal} from "./views/settings-modal.mjs";
import {installRadioGroup, setRadioSelection} from "./views/radio-group.mjs";
import {installTooltips} from "./views/tooltips.mjs";

export {PAGES, buildDeleteCommand, formatTabTitle, resolveRoute};

function browserStore(name) {
  return null;
}

function queryShellElements(doc) {
  const q = sel => doc.querySelector(sel);
  const shortcutsDialog = q("#shortcuts-dialog");
  return {
    content: q("#content"), dialog: q("#detail"), dialogTitle: q("#detail-title"), body: q("#detail-body"),
    settingsDialog: q("#settings-dialog"),
    shortcutsDialog, shortcutsTrigger: q('[data-action="shortcuts-open"]'),
    shortcutsCheckbox: shortcutsDialog?.querySelector("[data-shortcuts-enabled]") ?? null,
    shortcutsList: shortcutsDialog?.querySelector("[data-shortcut-list]") ?? null,
    tooltipEl: q("#control-tooltip"), badge: q("#data-source"), ownerButton: q('[data-action="owner"]'),
    announcement: q("#announcement"), noticeEl: q("#notice"), topbarSection: q("#topbar-section"),
    navEl: q(".navigation"),
    navLinks: [...(doc.querySelectorAll?.("[data-view]") ?? [])],
  };
}

const ACTIVE_TICK_MS = 250;
const IDLE_TICK_MS = 30000;
const AUTH_ALLOWED_ACTIONS = new Set([
  "auth-mode", "toggle-password", "theme", "appearance-mode", "accent-choice",
  "card-up", "card-down", "theme-reset", "close", "skip",
]);
const AUTH_SELF_RENDERING_FORMS = new Set([
  "account-signin", "account-signup",
]);
const AUTH_ALLOWED_FORMS = new Set([...AUTH_SELF_RENDERING_FORMS, "theme"]);

function createInitialState(savedPreferences, effectiveSettings, now, calendarDay) {
  return {
    now, today: studyDay(now), calendarDay, calendarPickerOpen: false,
    period: ["hari", "minggu", "bulan"].includes(effectiveSettings.defaultStatsPeriod) ? effectiveSettings.defaultStatsPeriod : "minggu",
    statsOffset: 0, filter: "all", arcId: "all",
    masterySubjectId: null, masteryFilter: "all", collapsedChapters: new Set(),
    capsuleScope: "week", subjectId: null,
    preferences: savedPreferences, settings: effectiveSettings, timerStyle: effectiveSettings.timerStyle ?? "digits",
    themeDraft: null, snapshot: emptyState(), source: null, scope: null, token: "",
    authRequired: false, authMode: "signin", authEmail: "", authError: "", authNotice: "", userEmail: "",
    focusHandoff: null, focusSubjectConfirmed: false,
    locale: "en",
    timer: initialTimer(savedPreferences.customWork, savedPreferences.customRest),
    pending: [], pendingErrors: {}, pendingMessage: "", storageWarning: "", lastSavedStudyDay: null, lastSavedTopicId: null,
    idleGap: null, lastTickAt: null, sparkIgnitedId: null, completedClaims: [], draftUpdatedAt: 0,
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
  const storage = deps.storage ?? null;
  const nowFn = deps.now ?? (() => Date.now());
  const rng = deps.rng ?? Math.random;
  const randomId = deps.randomId ?? (() => crypto.randomUUID());
  const setIntervalFn = deps.setInterval ?? win.setInterval?.bind(win);
  const clearIntervalFn = deps.clearInterval ?? win.clearInterval?.bind(win);
  const setTimeoutFn = deps.setTimeout ?? win.setTimeout?.bind(win);
  const clearTimeoutFn = deps.clearTimeout ?? win.clearTimeout?.bind(win);
  const allowAutoDetectTz = deps.detectTimeZone ?? (deps.window === undefined);
  const browserZone = allowAutoDetectTz ? (deps.browserTimeZone ?? detectBrowserTimeZone()) : null;

  const ui = queryShellElements(doc);
  const savedPreferences = readPreferences({storage});
  const initialEffective = getEffectiveSettings().values;
  const completedClaimsLocal = new Set();

  let latestChange = Promise.resolve();
  let activeRefresh = null;
  let loadedKey = null;
  let failedKey = null;
  let pendingFocus = null;

  let renderedPage = null;
  let lastTimelineDay = null;
  let tickHandle = null;
  let tickIntervalMs = null;
  let persistedTickAt = null;
  let indexedRef = null;
  let indexedTz = getActiveTimeZone();
  let indexedCache = null;
  let activeTimerDirty = false;
  let latestPushSeq = 0;
  let activePushPromise = Promise.resolve();
  let pendingPush = null;
  let nextCheckpointAt = null;
  let lastHiddenAt = null;
  let onlineRetryTimer = null;
  let disposed = false;
  const viewDom = {clockEls: [], orbitEls: [], recoverySlot: null, nowLine: null};
  let lastTickSecond = null;
  let lastTickProgress = null;
  let lastNowBucket = null;
  let overtimeNotifiedId = null;
  let lastProductTracked = false;

  const dateFromLocation = () => {
    const params = new URLSearchParams(loc?.search ?? "");
    const date = params.get("day");
    return validDate(date) ? date : null;
  };
  const initialNow = nowFn();
  const state = createInitialState(savedPreferences, initialEffective, initialNow, dateFromLocation() ?? studyDay(initialNow));
  const effectiveNow = () => getEffectiveSettings({userSettings: state.snapshot?.settings}).values;
  const isKnownPreset = id => typeof id === "string" && (Object.hasOwn(presets, id) || (effectiveNow().timerPresets ?? []).some(p => p?.id === id));
  const syncEffective = () => {
    const eff = effectiveNow();
    state.settings = eff;
    state.timerStyle = eff.timerStyle ?? "digits";
    const resolvedFmtLocale = eff.formatLocale && eff.formatLocale !== "follow" ? eff.formatLocale : eff.locale;
    setActiveFormatLocale(resolvedFmtLocale);
    return eff;
  };
  state.locale = productLanguage({storage, browserLanguage: win?.navigator?.language});
  state.focusHandoff = storage
    ? consumeFocusHandoff({search: loc?.search ?? "", storage, now: nowFn})
    : null;
  let pendingServerHandoff = !storage && new URLSearchParams(loc?.search ?? "").has("focusHandoff")
    ? consumeFocusHandoffAsync({search: loc?.search ?? "", fetch: fetchFn}).catch(() => null)
    : null;
  const dataClient = (deps.createClient ?? createDataClient)({
    fetch: fetchFn,
    storage,
    now: nowFn,
    randomId,
    getToken: () => state.token,
  });

  function requestedView() {
    const view = page();
    const day = view === "calendar" ? state.calendarDay : state.today;
    const zone = browserZone ?? getActiveTimeZone();
    if (view === "progress") {
      return {view, day, zone, page:state.historyPage ?? 0, month:state.historyMonth ?? "",
        anchor:state.historyAnchor ?? null, filter:state.filter, arcId:state.arcId};
    }
    if (view === "stats") {
      const arc = state.snapshot.seasons.find(row => row.id === state.arcId);
      const span = arc && arcDateSpan(arc,state.today);
      const dates = span ? null : datesInPeriod(day,state.period,state.statsOffset);
      return {view, day, zone, start:span?.start ?? dates[0], end:span?.end ?? dates.at(-1)};
    }
    if (view==="timer") {
      const now=new Date(nowFn());
      return {view,day,zone,today:new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10)};
    }
    if (view === "calendar") {
      return {view, day, zone, weekStart: effectiveNow().weekStart ?? 1};
    }
    return {view, day, zone};
  }

  function getSnapshotIndex() {
    const tz = getActiveTimeZone();
    if (indexedRef !== state.snapshot || indexedTz !== tz) {
      indexedRef = state.snapshot;
      indexedTz = tz;
      indexedCache = indexStudyData(state.snapshot, indexedCache);
    }
    return indexedCache;
  }

  function applyTimeZone(nextTz) {
    if (!nextTz) return;
    const prevTz = getActiveTimeZone();
    const resolved = setActiveTimeZone(nextTz);
    if (resolved !== prevTz) {
      indexedRef = null;
      indexedCache = null;
      indexedTz = resolved;
      const prevToday = state.today;
      const nextToday = studyDay(nowFn());
      if (state.calendarDay === prevToday) state.calendarDay = nextToday;
      state.today = nextToday;
    }
  }

  function applyDayStartHour(nextHour) {
    if (nextHour === undefined || nextHour === null) return;
    const prevHour = getActiveDayStartHour();
    const resolved = setActiveDayStartHour(nextHour);
    if (resolved !== prevHour) {
      indexedRef = null;
      indexedCache = null;
      const prevToday = state.today;
      const nextToday = studyDay(nowFn());
      if (state.calendarDay === prevToday) state.calendarDay = nextToday;
      state.today = nextToday;
    }
  }

  function syncCheckpointSchedule(now = nowFn()) {
    if (dataClient.mode !== "postgres" || !isWorkspaceReady() || state.timer.active?.started == null || state.idleGap) {
      nextCheckpointAt = null;
      return;
    }
    if (nextCheckpointAt === null) {
      nextCheckpointAt = now + nextCheckpointDelayMs(rng);
    }
  }

  function drainPendingPush() {
    const next = activePushPromise.then(async () => {
      let lastOk = true;
      while (pendingPush && !disposed && isWorkspaceReady()) {
        const item = pendingPush;
        pendingPush = null;
        try {
          const ok = await dataClient.syncActiveTimer(item.draft, {keepalive: false});
          lastOk = ok !== false;
          if (lastOk && item.seq === latestPushSeq) activeTimerDirty = false;
        } catch {
          lastOk = false;
          activeTimerDirty = true;
        }
      }
      if (!disposed && Boolean(state.draftFailed) !== !lastOk) {
        state.draftFailed = !lastOk;
        render();
      }
      return lastOk;
    });
    activePushPromise = next.catch(() => false);
    return next;
  }

  function pushActiveTimer({keepalive = false, updatedAt = state.draftUpdatedAt || nowFn()} = {}) {
    if (disposed || dataClient.mode !== "postgres" || !isWorkspaceReady()) return Promise.resolve(false);
    // A completion is retired by the same database transaction as the interval.
    // Never send an empty draft ahead of that acknowledgement, including on pagehide.
    if (state.pending.length && !state.timer.active && !state.timer.rest) return Promise.resolve(false);
    const seq = ++latestPushSeq;
    const draft = serializeRemoteDraft({
      timer: state.timer,
      lastTickAt: state.lastTickAt,
      idleGap: state.idleGap,
      sparkIgnitedId: state.sparkIgnitedId,
      updatedAt,
    });
    activeTimerDirty = true;
    if (keepalive) {
      pendingPush = null;
      return Promise.resolve(dataClient.syncActiveTimer(draft, {keepalive: true})).then(ok => {
        if (ok !== false && seq === latestPushSeq) activeTimerDirty = false;
        return ok !== false;
      }).catch(() => {
        activeTimerDirty = true;
        return false;
      });
    }
    pendingPush = {seq, draft};
    return drainPendingPush();
  }

  function syncTickSchedule() {
    if (disposed || deps.autoTick === false || typeof setIntervalFn !== "function") return;
    const running = Boolean(state.timer.rest || state.timer.active?.started != null);
    const desired = running ? ACTIVE_TICK_MS : IDLE_TICK_MS;
    if (tickHandle !== null && tickIntervalMs === desired) return;
    if (tickHandle !== null && typeof clearIntervalFn === "function") clearIntervalFn(tickHandle);
    tickIntervalMs = desired;
    tickHandle = setIntervalFn(tick, desired);
  }

  const page = () => {
    const eff = effectiveNow();
    return resolveRoute(loc?.hash ?? "", eff.defaultFocusView, eff.hiddenNavTabs, eff.navOrder);
  };
  let linkedSession = win.focusDesktop && page() === "calendar"
    ? new URLSearchParams(loc?.search ?? "").get("linkedSession") : null;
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

  function restoreDraft() {
    const record = readDraftRecord(state.scope, {storage, preferences: state.preferences, now: nowFn(), randomId});
    state.timer = record.timer;
    state.pending = record.pending;
    state.lastTickAt = record.lastTickAt;
    persistedTickAt = record.lastTickAt;
    state.idleGap = record.idleGap;
    state.sparkIgnitedId = record.sparkIgnitedId;
    state.completedClaims = record.completedClaims;
    state.draftUpdatedAt = record.draftUpdatedAt;
    for (const key of record.completedClaims) completedClaimsLocal.add(key);
    syncTickSchedule();
    syncCheckpointSchedule();
  }

  function setDraft(timer, pending = state.pending, overrides = {}) {
    const removed = state.pending.filter(item=>!pending.some(row=>row.id===item.id)).map(item=>item.id);
    const nextTickAt = Object.hasOwn(overrides, "lastTickAt") ? overrides.lastTickAt : state.lastTickAt;
    const nextIdleGap = Object.hasOwn(overrides, "idleGap") ? overrides.idleGap : state.idleGap;
    const nextSparkId = Object.hasOwn(overrides, "sparkIgnitedId") ? overrides.sparkIgnitedId : state.sparkIgnitedId;
    const nextClaims = overrides.completedClaims ?? state.completedClaims;
    const nextUpdatedAt = Object.hasOwn(overrides, "draftUpdatedAt")
      ? overrides.draftUpdatedAt
      : (overrides.syncRemote ? Math.max(nowFn(), (state.draftUpdatedAt || 0) + 1) : state.draftUpdatedAt);
    if (timer.preset !== state.timer.preset) savePref({timerPreset: timer.preset});
    Object.assign(state, {
      timer, pending, lastTickAt: nextTickAt, idleGap: nextIdleGap,
      sparkIgnitedId: nextSparkId, completedClaims: nextClaims, draftUpdatedAt: nextUpdatedAt,
    });
    syncTickSchedule();
    syncCheckpointSchedule();
    const ok = writeDraftRecord(state.scope, {
      timer, pending, removed, lastTickAt: nextTickAt, idleGap: nextIdleGap,
      sparkIgnitedId: nextSparkId, completedClaims: nextClaims, draftUpdatedAt: nextUpdatedAt,
    }, {storage, heartbeatOnly: Boolean(overrides.heartbeatOnly && !state.storageWarning)});
    if (ok) { persistedTickAt = nextTickAt; state.storageWarning = ""; }
    else { state.storageWarning = STORAGE_DRAFT_WARNING; notify(STORAGE_DRAFT_WARNING, true); }
    if (overrides.syncRemote) void pushActiveTimer({updatedAt: nextUpdatedAt});
    return ok;
  }

  function flushOpenTick({keepalive = false, pushRemote = keepalive} = {}) {
    const now = nowFn();
    if (state.scope && isOpenRunning(state.timer) && !state.idleGap) {
      if (!detectIdleGap(state.lastTickAt ?? state.timer.active.started, now)) {
        setDraft(state.timer, state.pending, {lastTickAt: now, heartbeatOnly: true});
      }
    }
    if (pushRemote && dataClient.mode === "postgres" && isWorkspaceReady() && (state.timer.active || state.timer.rest || activeTimerDirty)) {
      void pushActiveTimer({keepalive, updatedAt: state.draftUpdatedAt || now});
    }
  }

  function shouldWarnOnClose() {
    return Boolean(
      state.storageWarning || state.draftFailed || (!storage && (activeTimerDirty || clientStateDirty()))
      || state.pending.length > 0
      || (state.preferences?.warnOnClose && (state.timer.active || state.timer.rest)),
    );
  }

  function updateTabTitle(reading = timerReading(state.timer, nowFn(), effectiveNow())) {
    const subject = findSubject(state.snapshot, state.timer.active?.subjectId ?? state.subjectId);
    const nextTitle = formatTabTitle({view: page(), timer: state.timer, reading, subjectName: subject?.name ?? ""});
    if (doc.title !== nextTitle) doc.title = nextTitle;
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

  function refreshViewDom() {
    const seenClocks = new Set();
    const clocks = [];
    const seenOrbits = new Set();
    const orbits = [];
    for (const root of [doc, ui.content]) {
      for (const el of root?.querySelectorAll?.("[data-timer-clock]") ?? []) {
        if (!seenClocks.has(el)) { seenClocks.add(el); clocks.push(el); }
      }
      for (const el of root?.querySelectorAll?.("[data-timer-orbit]") ?? []) {
        if (!seenOrbits.has(el)) { seenOrbits.add(el); orbits.push(el); }
      }
    }
    viewDom.clockEls = clocks;
    viewDom.orbitEls = orbits;
    viewDom.recoverySlot = ui.content?.querySelector?.("[data-recovery-slot]") ?? null;
    viewDom.nowLine = ui.content?.querySelector?.(".calendar-now-line") ?? null;
    lastTickSecond = null;
    lastTickProgress = null;
    lastNowBucket = null;
  }

  function replaceMarkup(container, markup) {
    const active = doc.activeElement;
    const keys = ["data-action", "data-control", "data-id", "data-day", "data-segment", "data-preset"];
    const target = container.contains?.(active) && keys.slice(0, 2).some(key => active.hasAttribute?.(key))
      ? keys.filter(key => active.hasAttribute?.(key)).map(key => `[${key}="${escapeAttr(active.getAttribute(key))}"]`).join("")
      : null;
    container.innerHTML = markup;
    if (String(markup).includes('role="radiogroup"')) bindRadioGroups(container);
    if (container === ui.content) refreshViewDom();
    if (!target) return;
    const replacement = container.querySelector?.(target);
    if (replacement && !replacement.disabled && (replacement.getClientRects?.().length ?? 1) > 0) {
      replacement.focus?.({preventScroll: true});
    } else if (["timer-finish", "timer-discard", "spark-start", "end-rest"].includes(active?.dataset?.action)) {
      container.querySelector?.('[data-action="timer-toggle"]:not(:disabled)')?.focus?.({preventScroll: true});
    }
  }

  const timerFavicon = deps.timerFavicon ?? createTimerFavicon({
    root: doc.documentElement,
    icon: doc.querySelector?.('link[rel="icon"]'),
    getStyle: win.getComputedStyle?.bind(win),
    mode: initialEffective.faviconMode ?? "bar",
  });

  let latestColorWarning = "";
  let settingsModal = null;
  const customization=installCustomization({root:doc.documentElement,onWarning:message=>{
    latestColorWarning = message;
    settingsModal?.setColorWarning?.(message);
    const warning=ui.body?.querySelector?.("[data-color-warning]");
    if(warning) warning.textContent=message;
  }});
  const appearance = deps.appearance ?? installAppearance({
    root: doc.documentElement, meta: doc.querySelector?.("[data-theme-color]"), storage,
    matchMedia: win.matchMedia?.bind(win),
    requestFrame: win.requestAnimationFrame?.bind(win),
    cancelFrame: win.cancelAnimationFrame?.bind(win),
    onChange: (value, meta) => {
      if (!meta?.preview) {
        state.preferences = settings({...state.preferences, appearance: value.appearance, accent: value.accent});
      }
      customization.refresh();
      timerFavicon.refreshAppearance?.();
    },
  });

  function isWorkspaceReady() {
    return Boolean(state.source) && !state.authRequired;
  }

  function navigateView(view) {
    if (!isWorkspaceReady() || !Object.hasOwn(PAGES, view)) return;
    if (loc) loc.hash = view;
    renderLocation();
  }

  shortcuts = deps.shortcuts ?? installShortcuts({
    document: doc, storage, trigger: ui.shortcutsTrigger, dialog: ui.shortcutsDialog,
    checkbox: ui.shortcutsCheckbox, list: ui.shortcutsList,
    canOpenDialog: () => isWorkspaceReady(),
    getCustomBindings: () => effectiveNow().shortcutBindings,
    isSafeMode: safeModeEnabled,
    actions: {
      toggleTimer: () => { if (isWorkspaceReady()) startOrToggleSubject(); },
      toggleBreak: () => {
        if (!isWorkspaceReady()) return;
        if (state.timer.rest) endRest(false);
        else if (!state.timer.active) startRest(!state.timer.nextRest);
      },
      viewTimer: () => navigateView("timer"),
      viewCalendar: () => navigateView("calendar"),
      viewStats: () => navigateView("stats"),
      viewProgress: () => navigateView("progress"),
    },
  });

  const disposeTooltips = deps.installTooltips === false
    ? () => {}
    : installTooltips({tooltip: ui.tooltipEl, shortcutsEnabled: () => shortcuts.enabled()});

  const renderers = {
    timer: (data, current, index) => renderTimer(data, current, recoveryBanner(data, current, current.now, index), index),
    calendar: (data, current, index) => renderCalendar(data, current, index),
    stats: (data, current, index) => renderSummary(data, current, index),
    progress: (data, current, index) => renderProgress(data, current, renderMasteryMapPanel(data, current, index), index),
  };

  function syncShortcutBadges(eff) {
    const custom = eff?.shortcutBindings ?? {};
    const keyFor = action => (custom[action] ?? DEFAULT_SHORTCUT_BINDINGS[action] ?? "").toUpperCase();
    const viewActionMap = {timer: "viewTimer", calendar: "viewCalendar", stats: "viewStats", progress: "viewProgress"};
    for (const link of ui.navLinks) {
      const action = viewActionMap[link.dataset?.view];
      if (!action) continue;
      const key = keyFor(action);
      if (link.dataset) link.dataset.shortcutKey = key;
      link.setAttribute?.("aria-keyshortcuts", key.toLowerCase());
      const kbd = link.querySelector?.("kbd");
      if (kbd) kbd.textContent = key;
    }
    if (ui.shortcutsTrigger) {
      const dialogKey = keyFor("toggleDialog");
      if (ui.shortcutsTrigger.dataset) ui.shortcutsTrigger.dataset.shortcutKey = dialogKey;
      ui.shortcutsTrigger.setAttribute?.("aria-keyshortcuts", dialogKey.toLowerCase());
    }
    const rows = ui.shortcutsList?.querySelectorAll?.(".shortcut-row:not([data-always-available])") ?? [];
    const order = ["toggleTimer", "toggleBreak", "viewTimer", "viewCalendar", "viewStats", "viewProgress", "toggleDialog"];
    rows.forEach((row, idx) => {
      const action = order[idx];
      const kbd = row.querySelector?.("kbd");
      if (action && kbd) kbd.textContent = keyFor(action);
    });
  }

  function render() {
    if (disposed) return;
    if (isWorkspaceReady()) win.focusDesktop?.syncTimer(state.timer, state.idleGap);
    if (!lastProductTracked && !storage && isWorkspaceReady() && globalThis.focusSession) {
      lastProductTracked = true;
      if (getClientState().study_options?.lastProduct !== "focus") {
        void patchClientState({study_options: {lastProduct: "focus"}});
      }
    }
    const current = page();
    if (current !== "timer" && doc.body?.dataset?.timerView) void timerView("normal");
    const samePage = renderedPage === current;
    const savedScrollY = samePage && typeof win?.scrollY === "number" ? win.scrollY : null;
    const savedContentScroll = samePage && typeof ui.content?.scrollTop === "number" ? ui.content.scrollTop : null;
    const prevSchedule = samePage && current === "calendar" && lastTimelineDay === state.calendarDay
      ? ui.content?.querySelector?.(".calendar-schedule") : null;
    const savedTimelineScroll = prevSchedule && typeof prevSchedule.scrollTop === "number" ? prevSchedule.scrollTop : null;
    state.now = nowFn();
    const eff = syncEffective();
    timerFavicon.setMode?.(eff.faviconMode ?? "bar");
    timerFavicon.setTimerRunning?.(Boolean(state.timer.rest || state.timer.active?.started != null));
    if (ui.topbarSection) ui.topbarSection.textContent = PAGES[current];
    updateTabTitle();
    const navState = resolveNavState(eff.navOrder, eff.hiddenNavTabs);
    const hiddenTabs = new Set(navState.hidden);
    if (ui.navEl && typeof ui.navEl.appendChild === "function") {
      const linkByView = new Map(ui.navLinks.map(l => [l.dataset?.view, l]));
      const ordered = navState.order.map(v => linkByView.get(v)).filter(Boolean);
      const currentDomOrder = [...(ui.navEl.children ?? [])];
      const needsReorder = ordered.length === currentDomOrder.length && ordered.some((el, i) => currentDomOrder[i] !== el);
      if (needsReorder) {
        for (const el of ordered) ui.navEl.appendChild(el);
      }
    }
    for (const link of ui.navLinks) {
      link.hidden = hiddenTabs.has(link.dataset.view);
      if (link.dataset.view === current) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    syncShortcutBadges(eff);
    if (ui.ownerButton) {
      if (state.source === "postgres") {
        ui.ownerButton.hidden = false;
        ui.ownerButton.textContent = "Sign out";
        if (ui.ownerButton.dataset) ui.ownerButton.dataset.action = "account-signout";
      } else if (state.source === "github") {
        ui.ownerButton.hidden = false;
        ui.ownerButton.textContent = "Owner access";
        if (ui.ownerButton.dataset) ui.ownerButton.dataset.action = "owner";
      } else {
        ui.ownerButton.hidden = true;
      }
    }
    if (doc.documentElement?.dataset) doc.documentElement.dataset.authScreen = state.authRequired ? "true" : "false";
    if (state.authRequired) {
      renderedPage = current;
      if (ui.badge) { ui.badge.textContent = "Sign in required"; ui.badge.dataset.mode = "auth"; }
      replaceMarkup(ui.content, renderAccountAuth({
        mode: state.authMode, email: state.authEmail, error: state.authError, notice: state.authNotice,
      }));
      shortcuts?.refresh?.();
      return;
    }
    const key = loadedKey === null ? null : JSON.stringify(requestedView());
    const needsView = state.source && loadedKey !== key;
    if (!state.source || needsView) {
      if (needsView && !state.loading && failedKey !== key) {
        const el = doc.activeElement;
        if (ui.content.contains?.(el)) pendingFocus = el?.dataset?.control || el?.dataset?.action;
        void refresh();
      }
      renderedPage = current;
      ui.content.innerHTML = renderLoadingPanel(current, state.loadError);
      refreshViewDom();
      shortcuts?.refresh?.();
      return;
    }
    renderedPage = current;
    replaceMarkup(ui.content, renderers[current](state.snapshot, state, getSnapshotIndex()));
    if (pendingFocus) {
      const name = escapeAttr(pendingFocus);
      pendingFocus = null;
      ui.content.querySelector?.(`[data-control="${name}"],[data-action="${name}"]:not(:disabled)`)?.focus?.({preventScroll:true});
    }
    if (savedScrollY !== null && typeof win?.scrollTo === "function" && win.scrollY !== savedScrollY) {
      win.scrollTo(0, savedScrollY);
    }
    if (savedContentScroll !== null && typeof ui.content?.scrollTop === "number" && ui.content.scrollTop !== savedContentScroll) {
      ui.content.scrollTop = savedContentScroll;
    }
    if (current === "calendar") {
      const schedule = ui.content?.querySelector?.(".calendar-schedule");
      if (schedule && !schedule.classList?.contains?.("is-empty")) {
        if (savedTimelineScroll !== null) {
          schedule.scrollTop = savedTimelineScroll;
        } else if (lastTimelineDay !== state.calendarDay && typeof schedule.getBoundingClientRect === "function") {
          const dayStartHour = getActiveDayStartHour();
          const calStartHour = Number.isInteger(eff.calendarStartHour) ? eff.calendarStartHour : dayStartHour;
          if (calStartHour !== dayStartHour && schedule.scrollHeight > 0) {
            const offsetMinutes = ((calStartHour - dayStartHour + 24) % 24) * 60;
            schedule.scrollTop = Math.round((offsetMinutes / 1440) * schedule.scrollHeight);
          } else {
            const anchor = schedule.querySelector?.(".calendar-event") ?? schedule.querySelector?.(".calendar-now-line");
            if (anchor && typeof anchor.getBoundingClientRect === "function") {
              // Start with a complete time label above the first event.
              const limit = anchor.getBoundingClientRect().top - 28;
              const ticks = Array.from(schedule.querySelectorAll(".calendar-axis-tick"));
              const tick = ticks.findLast(el => el.getBoundingClientRect().top <= limit);
              const top = (tick ? tick.getBoundingClientRect().top - 2 : limit)
                - schedule.getBoundingClientRect().top + schedule.scrollTop;
              if (Number.isFinite(top) && top > 0) schedule.scrollTop = top;
            }
          }
        }
      }
      lastTimelineDay = state.calendarDay;
      if (linkedSession && !ui.dialog?.open && !state.idleGap) {
        const id = linkedSession;
        linkedSession = null;
        handlers.actions["session-detail"]({dataset: {id}});
      }
    } else {
      lastTimelineDay = null;
    }
    shortcuts?.refresh?.();
  }

  async function request(path, command) {
    if (dataClient.request) return dataClient.request(path, command);
    throw new Error("HTTP endpoint is unavailable in account mode.");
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

  function savedIds(known, rows, local, remote) {
    if (known) return new Set(known);
    const ids = new Set();
    for (const timer of [local,remote]) {
      if (timer?.id && rows?.some(row => row.id === timer.id)) ids.add(timer.id);
    }
    return ids;
  }

  function accept(payload) {
    const snapshotTz = payload.snapshot?.settings?.timeZone;
    const targetTz = payload.hasUserSettings === false && allowAutoDetectTz
      ? browserZone
      : snapshotTz;
    applyTimeZone(targetTz);
    if (payload.snapshot?.settings?.dayStartHour !== undefined) {
      applyDayStartHour(payload.snapshot.settings.dayStartHour);
    }
    syncEffective();
    if (payload.hasUserSettings === false && allowAutoDetectTz && payload.snapshot?.settings) {
      payload.snapshot.settings.timeZone = getActiveTimeZone();
    }
    const scopeChanged = state.scope !== payload.scope;
    if (scopeChanged) {
      Object.assign(state, {scope: payload.scope, pendingErrors: {}, pendingMessage: "", lastSession:null, intention:"", lastSavedStudyDay: null, lastSavedTopicId: null});
      state.subjectId = readTimerSubject(state.scope, {storage});
      restoreDraft();
    }
    state.source = payload.source;
    state.snapshot = payload.snapshot;
    if (state.focusHandoff && !state.focusHandoff.verified) {
      void verifyFocusHandoff(payload.snapshot);
    } else if (!state.focusHandoff && pendingServerHandoff) {
      const incoming = pendingServerHandoff;
      pendingServerHandoff = null;
      if (loc?.href && hist?.replaceState) {
        const clean = new URL(loc.href);
        clean.searchParams.delete("focusHandoff");
        hist.replaceState(hist.state,"",clean.href);
      }
      void incoming.then(handoff => {
        if (state.focusHandoff || disposed || state.scope!==payload.scope || state.authRequired) return;
        if (!handoff) { notify("This study link expired or could not be opened. Reopen the topic in Odd Subject.", true); return; }
        state.focusHandoff = handoff;
        void verifyFocusHandoff(state.snapshot);
      });
    }
    state.userEmail = payload.userEmail ?? dataClient.getUserEmail?.() ?? state.userEmail;
    state.authRequired = false;
    state.authError = "";
    state.authNotice = "";
    let adoptedFreshRemote = false;
    if (payload.source === "postgres" && Object.hasOwn(payload, "remoteDraft")) {
      const rec = reconcileRemoteTimer({
        localTimer: state.timer,
        localLastTickAt: state.lastTickAt,
        localIdleGap: state.idleGap,
        localSparkIgnitedId: state.sparkIgnitedId,
        localUpdatedAt: state.draftUpdatedAt,
        remoteDraft: payload.remoteDraft,
        savedSessionIds: savedIds(payload.savedSessionIds, payload.snapshot.sessions, state.timer.active, payload.remoteDraft?.timer?.active),
        savedBreakIds: savedIds(payload.savedBreakIds, payload.snapshot.breaks, state.timer.rest, payload.remoteDraft?.timer?.rest),
        completedClaims: state.completedClaims,
        preferences: state.preferences,
        now: nowFn(),
        randomId,
      });
      if (rec.adopted) {
        adoptedFreshRemote = !rec.cleared;
        setDraft(rec.timer, state.pending, {
          lastTickAt: rec.lastTickAt,
          idleGap: rec.idleGap,
          sparkIgnitedId: rec.sparkIgnitedId,
          draftUpdatedAt: rec.draftUpdatedAt,
        });
      } else if (rec.shouldPushLocal) {
        if (rec.draftUpdatedAt !== state.draftUpdatedAt) {
          setDraft(rec.timer, state.pending, {
            lastTickAt: rec.lastTickAt,
            idleGap: rec.idleGap,
            sparkIgnitedId: rec.sparkIgnitedId,
            draftUpdatedAt: rec.draftUpdatedAt,
          });
        }
        void pushActiveTimer({updatedAt: rec.draftUpdatedAt || state.draftUpdatedAt || nowFn()});
      }
    }
    if (scopeChanged || (payload.source === "postgres" && Object.hasOwn(payload, "remoteDraft"))) {
      const now = nowFn();
      if (adoptedFreshRemote && !state.idleGap && isOpenRunning(state.timer)) {
        const remoteCheckpoint = Number.isFinite(state.lastTickAt) ? state.lastTickAt : state.timer.active.started;
        const remoteGap = now - remoteCheckpoint;
        if (storage && remoteGap >= AFK_EXPIRE_MS) {
          const expiredTimer = structuredClone(state.timer);
          expiredTimer.active = null;
          setDraft(expiredTimer, state.pending, {lastTickAt: null, idleGap: null, sparkIgnitedId: null, syncRemote: true});
          notify("Previous open session expired after 24 hours of inactivity and was discarded.", true);
        } else if (remoteGap >= CHECKPOINT_MAX_MS) {
          const loadIdle = transitionCheckIdleGap(state.timer, {preserveDraft:!storage, lastTickAt: remoteCheckpoint, idleGap: null, now});
          if (loadIdle.triggered) {
            setDraft(loadIdle.timer, state.pending, {lastTickAt: null, idleGap: loadIdle.idleGap, syncRemote: true});
            reopenIdleDialogIfPending();
          }
        } else {
          setDraft(state.timer, state.pending, {lastTickAt: now, heartbeatOnly: true});
        }
      } else {
        const loadIdle = transitionCheckIdleGap(state.timer, {preserveDraft:!storage, lastTickAt: state.lastTickAt, idleGap: state.idleGap, now});
        if (loadIdle.expired) {
          setDraft(loadIdle.timer, state.pending, {lastTickAt: null, idleGap: null, sparkIgnitedId: null, syncRemote: true});
          notify("Previous open session expired after 24 hours of inactivity and was discarded.", true);
        } else if (loadIdle.triggered) {
          setDraft(loadIdle.timer, state.pending, {lastTickAt: null, idleGap: loadIdle.idleGap, syncRemote: true});
          reopenIdleDialogIfPending();
        } else {
          reopenIdleDialogIfPending();
        }
      }
    }
    syncSelections();
    if (scopeChanged && !state.timer.active && !state.timer.rest) {
      const config=getClientState().study_options["preset:"+state.subjectId];
      if (isKnownPreset(config?.preset)) Object.assign(state.timer, timerSettings(config));
    }
    syncCheckpointSchedule();
    if (ui.badge) {
      const emailSuffix = state.userEmail ? ` as ${state.userEmail}` : "";
      const badgeMap = {
        postgres: ["PostgreSQL", `Synced with PostgreSQL${emailSuffix}`],
        github: ["GitHub main", "Saved to the configured repository"],
      };
      const [label, title] = badgeMap[payload.source] ?? ["Local data", "Study data from the local server"];
      ui.badge.textContent = label;
      ui.badge.title = title;
      ui.badge.dataset.mode = payload.source;
    }
  }

  async function verifyFocusHandoff(snapshot = state.snapshot) {
    const handoff = state.focusHandoff;
    if (!handoff) return false;
    try {
      const authSession = storage ? JSON.parse(storage.getItem?.("focus:session") ?? "null") : null;
      const ownerId = globalThis.focusSession?.user?.id ?? authSession?.user?.id ?? null;
      if (!ownerId) throw new Error("Sign in before opening this Odd Subject topic.");
      const topics = await loadOwnedOddTopics({
        storage, fetch: fetchFn, ownerId,
      });
      if (state.focusHandoff !== handoff || state.authRequired || state.source === null) return false;
      const topic = topics.find(row => row.id === handoff.topicId);
      if (!topic) throw new Error("This Odd Subject topic is no longer available in your library.");
      handoff.verified = true;
      handoff.topicTitle = topic.title;
      handoff.subjectTitle = topic.subjectTitle;
      const remembered = readFocusSubjectMapping(ownerId, topic.id, storage);
      const target = remembered && findSubject(snapshot, remembered);
      if (target && !target.archived && !state.timer.active) {
        state.subjectId = target.id;
        state.focusSubjectConfirmed = true;
      } else {
        state.focusSubjectConfirmed = false;
        const key = topic.subjectTitle.trim().toLowerCase();
        const matches = snapshot.subjects.filter(s => !s.archived && s.name.trim().toLowerCase() === key);
        if (!state.timer.active && matches.length === 1) state.subjectId = matches[0].id;
      }
      render();
      return true;
    } catch (error) {
      if (state.focusHandoff !== handoff) return false;
      state.focusHandoff = null;
      state.focusSubjectConfirmed = false;
      notify(error.message, true);
      render();
      return false;
    }
  }

  async function refresh() {
    if (activeRefresh) return activeRefresh;
    state.loading = true;
    const revision = state.revision;
    const view = requestedView();
    const key = JSON.stringify(view);
    let redirected = false;
    activeRefresh = (async () => {
      try {
        if (dataClient.mode === "postgres" && !(await dataClient.hasSession())) {
          state.authRequired = true;
          state.source = null;
          state.loadError = "";
          return;
        }
        const data = await dataClient.loadProgress(view, state.snapshot);
        if (disposed || revision !== state.revision) return;
        if (key !== JSON.stringify(requestedView())) { redirected = true; return; }
        loadedKey = data.snapshot.viewMeta ? key : null;
        failedKey = null;
        state.loadError = "";
        clearNotice();
        accept(data);
        if (state.pending.length) void syncPending();
      } catch (error) {
        if (disposed || revision !== state.revision) return;
        if (key !== JSON.stringify(requestedView())) { redirected = true; return; }
        failedKey = key;
        if (dataClient.mode === "postgres" && error.status === 401) {
          state.authRequired = true;
          state.source = null;
          state.authError = "";
          return;
        }
        state.loadError = error.message;
        if (state.source) notify(error.message, true);
        else if (ui.badge) { ui.badge.textContent = "Source unavailable"; ui.badge.dataset.mode = "error"; }
      } finally {
        state.loading = false;
        activeRefresh = null;
        if (redirected && !disposed && !state.authRequired && loadedKey !== JSON.stringify(requestedView())) void refresh();
        render();
      }
    })();
    return activeRefresh;
  }

  // Keep dialog-specific data separate from the current page and timer reconciliation.
  async function dialogHistory(view) {
    if (!state.snapshot.viewMeta) return {data:state.snapshot, index:getSnapshotIndex()};
    const revision = state.revision;
    const key = JSON.stringify(requestedView());
    const base = state.snapshot;
    const {snapshot,scope} = await dataClient.loadProgress({...requestedView(), view, arcId:state.arcId});
    if (disposed || state.snapshot !== base || revision !== state.revision || key !== JSON.stringify(requestedView()) || scope !== state.scope) {
      throw new Error("Workspace changed. Reopen the dialog.");
    }
    return {data:snapshot,index:indexStudyData(snapshot)};
  }

  function setAuthMode(mode) {
    if (!["signin", "signup"].includes(mode)) return;
    state.authMode = mode;
    state.authError = "";
    state.authNotice = "";
    render();
  }

  async function signIn(email, password) {
    if (dataClient.mode !== "postgres") return;
    await dataClient.signIn(email, password);
    if (activeRefresh) await activeRefresh;
    state.authRequired = false;
    state.authMode = "signin";
    state.authError = "";
    state.authNotice = "";
    await refresh();
  }

  async function signUp(email, password) {
    if (dataClient.mode !== "postgres") return;
    const res = await dataClient.signUp(email, password);
    if (activeRefresh) await activeRefresh;
    state.authRequired = false;
    state.authMode = "signin";
    state.authError = "";
    state.authNotice = "";
    await refresh();
    return res;
  }

  async function signOut() {
    if (dataClient.mode !== "postgres") return;
    if (!storage && (!await prepareQuit() || !await flushClientState())) throw Error("Retry pending saves before signing out.");
    state.revision += 1;
    latestPushSeq += 1;
    pendingPush = null;
    loadedKey = failedKey = pendingFocus = null;
    flushOpenTick({keepalive: false, pushRemote: false});
    if (ui.dialog?.open) ui.dialog.close?.();
    await dataClient.signOut();
    indexedRef = null;
    indexedCache = null;
    persistedTickAt = null;
    activeTimerDirty = false;
    nextCheckpointAt = null;
    completedClaimsLocal.clear();
    const today = studyDay(nowFn());
    Object.assign(state, {
      source: null, scope: null, snapshot: emptyState(), authRequired: true, authMode: "signin",
      authEmail: "", authError: "", authNotice: "", userEmail: "",
      today, calendarDay: today, historyPage: 0, historyMonth: "", historyAnchor: null,
      loadError: "", storageWarning: "", subjectId: null, masterySubjectId: null,
      masteryFilter: "all", collapsedChapters: new Set(), filter: "all", arcId: "all", statsOffset: 0,
      timer: initialTimer(state.preferences.customWork, state.preferences.customRest),
      idleGap: null, lastTickAt: null, sparkIgnitedId: null, completedClaims: [], draftUpdatedAt: 0,
      pending: [], pendingErrors: {}, pendingMessage: "", lastSession:null, intention:"", lastSavedStudyDay: null, lastSavedTopicId: null,
    });
    syncTickSchedule();
    render();
  }

  function change(command) {
    const scope = state.scope;
    const next = latestChange.then(async () => {
      if (scope !== state.scope || state.authRequired) throw new Error("Account changed.");
      const view = requestedView();
      const base = state.snapshot;
      const result = await dataClient.applyCommand(command, base, view);
      if (disposed || scope !== state.scope || state.authRequired || result.scope !== scope) throw new Error("Account changed.");
      if (dataClient.mode === "postgres" && state.snapshot !== base && (base.viewMeta || state.snapshot.viewMeta)) {
        // A concurrent navigation or refresh installed another view while this save was in flight.
        // Acknowledge the write, keep the visible view, then revalidate it against the new revision.
        state.revision++;
        loadedKey = "";
        failedKey = null;
        return result.result;
      }
      if (dataClient.mode === "http") {
        loadedKey = result.snapshot.viewMeta ? JSON.stringify(view) : null;
      } else if (result.snapshot.viewMeta && /^(session-|break-|syllabus-|goal-|task-(save|delete|reschedule)|practice-|season-)/.test(command.action)) {
        // Preserve the write acknowledgement even if refreshing derived rows later fails.
        loadedKey = "";
        failedKey = null;
      }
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
        if (!state.pending.length && !state.timer.active && !state.timer.rest) {
          // Older servers without workspace RPCs need an explicit post-commit clear.
          if (dataClient.mode === "postgres" && !state.snapshot.viewMeta) await pushActiveTimer();
          else { activeTimerDirty = false; state.draftFailed = false; }
          if (!storage) void flushClientState();
        }
        if (command.action === "session-save") {
          state.lastSavedStudyDay = studyDay(command.segments.at(-1)[1] - 1);
          state.lastSavedTopicId = command.topicId ?? null;
          state.lastSession = command;
          if (getClientState().study_options.autoBreak && !state.pending.length && state.timer.nextRest &&
              nowFn()-command.segments.at(-1)[1] < 60000) startRest(false);
          if (command.topicId) rememberTopic(command.topicId, storage);
        }
      }
      state.pendingMessage = state.pending.length ? `Waiting to sync. ${blockedMessage}` : "";
      notify(page() === "timer" ? "" : state.pendingMessage || "Session saved.");
    } catch (error) {
      const authHint = dataClient.mode === "postgres" ? "Sign in to sync." : "Waiting for owner access to sync.";
      state.pendingMessage = error.status === 401 ? authHint : `Waiting to sync. ${error.message}`;
      if (page() !== "timer") notify(state.pendingMessage, true);
    } finally {
      state.syncing = false;
      render();
    }
  }

  function selectTimerSubject(id) {
    const subject = findSubject(state.snapshot, id);
    if (!subject || subject.archived) return;
    if (!state.timer.active && !state.timer.rest && id !== state.subjectId) {
      const config = getClientState().study_options["preset:"+id];
      if (isKnownPreset(config?.preset)) Object.assign(state.timer, timerSettings(config));
    }
    state.subjectId = id;
    if (state.scope && !saveTimerSubject(state.scope, id, {storage})) notify(STORAGE_PREF_ERROR, true);
  }

  function timerSettings(config) {
    return {preset:config.preset,customWork:Number(config.customWork)||45,customRest:Number(config.customRest ?? 10)};
  }

  function startOrToggleSubject(targetSubjectId = state.subjectId, context = {}) {
    if (!state.timer.active && !context.fromAutoStart && state.pending.length && !storage) {
      return notify("Sync the previous session before starting another.", true);
    }
    if (!isWorkspaceReady()) return;
    if (state.focusHandoff && !state.timer.active && (!state.focusHandoff.verified || !state.focusSubjectConfirmed || targetSubjectId !== state.subjectId)) {
      notify(state.locale === "id"
        ? "Pilih subjek Focus dan konfirmasikan pemetaan topik sebelum memulai." 
        : "Choose a Focus subject and confirm the topic mapping before starting.", true);
      return;
    }
    if (!state.timer.active && !state.timer.rest) {
      const subject = findSubject(state.snapshot,targetSubjectId);
      if (!subject || subject.archived) return notify("Choose an active subject first.",true);
      selectTimerSubject(targetSubjectId);
      if (isKnownPreset(context.preset)) Object.assign(state.timer, timerSettings(context));
    }
    const eff = syncEffective();
    const next = transitionStartOrToggle(state.timer, {
      subjectId: targetSubjectId, now: nowFn(), randomId,
      strictMode: eff.strictMode, maxPauses: eff.maxPauses,
      overtimeMode: eff.overtimeMode, timerDirection: eff.timerDirection,
      sparkWarmupMinutes: eff.sparkWarmupMinutes, timerPresets: eff.timerPresets,
      longBreakEnabled: eff.longBreakEnabled, longBreakEvery: eff.longBreakEvery, longBreakMinutes: eff.longBreakMinutes,
    });
    if (!next) return;
    if (next.startedNew) {
      if (context.taskId) next.timer.active.taskId = context.taskId;
      if (context.topicId) next.timer.active.topicId = context.topicId;
      if (context.intention || state.intention) next.timer.active.intention = context.intention || state.intention;
      state.intention = "";
      if (state.focusHandoff) {
        next.timer.active.topicId = state.focusHandoff.topicId;
        state.focusHandoff = null;
        state.focusSubjectConfirmed = false;
      }
      state.lastSavedStudyDay = null;
      state.lastSavedTopicId = null;
    }
    setDraft(next.timer, state.pending, {
      lastTickAt: next.lastTickAt, idleGap: next.idleGap,
      sparkIgnitedId: next.sparkIgnitedId ?? state.sparkIgnitedId, syncRemote: true,
    });
    render();
  }

  function startSpark5() {
    if (state.pending.length && !storage) return notify("Sync the previous session first.",true);
    if (!isWorkspaceReady()) return;
    if (state.focusHandoff && (!state.focusHandoff.verified || !state.focusSubjectConfirmed)) {
      notify(state.locale === "id" ? "Konfirmasikan subjek terlebih dahulu." : "Confirm the subject first.", true);
      return;
    }
    const next = transitionStartSpark5(state.timer, {subjectId: state.subjectId, now: nowFn(), randomId});
    if (!next) return;
    selectTimerSubject(state.subjectId);
    if (state.intention) next.timer.active.intention = state.intention;
    state.intention = "";
    if (state.focusHandoff) {
      next.timer.active.topicId = state.focusHandoff.topicId;
      state.focusHandoff = null;
      state.focusSubjectConfirmed = false;
    }
    state.lastSavedStudyDay = null;
    state.lastSavedTopicId = null;
    setDraft(next.timer, state.pending, {lastTickAt: next.lastTickAt, idleGap: null, sparkIgnitedId: null, syncRemote: true});
    notify("Spark started. Flow begins after 5 minutes.");
    render();
  }

  function checkOpenEndedIdle(now) {
    const result = transitionCheckIdleGap(state.timer, {preserveDraft:!storage, lastTickAt: state.lastTickAt, idleGap: state.idleGap, now});
    if (result.expired) {
      setDraft(result.timer, state.pending, {lastTickAt: null, idleGap: null, sparkIgnitedId: null, syncRemote: true});
      if (ui.dialog?.open) ui.dialog.close?.();
      notify("Previous open session expired after 24 hours of inactivity and was discarded.", true);
      render();
      return true;
    }
    if (result.triggered) {
      setDraft(result.timer, state.pending, {lastTickAt: null, idleGap: result.idleGap, syncRemote: true});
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
    const eff = syncEffective();
    if (!autoFinished && (isOpenRunning(state.timer) || state.idleGap) && checkOpenEndedIdle(now)) return;
    if (!autoFinished) {
      const noteCheck = validateSessionNoteRequired(eff.sessionNoteMode, state.timer.active.note ?? "");
      if (!noteCheck.ok) { notify(noteCheck.reason, true); return; }
    }
    const claim = claimCompletion({scope: state.scope, kind: "study", id: state.timer.active.id, storage, localClaims: completedClaimsLocal, currentClaims: state.completedClaims});
    if (!claim.claimed) { if (claim.stored) { restoreDraft(); render(); } return; }
    const result = transitionFinishStudy(state.timer, state.pending, {
      now, autoFinished,
      minSessionSeconds: eff.minSessionSeconds,
      overtimeMode: eff.overtimeMode, timerDirection: eff.timerDirection,
      sparkWarmupMinutes: eff.sparkWarmupMinutes, timerPresets: eff.timerPresets,
      longBreakEnabled: eff.longBreakEnabled, longBreakEvery: eff.longBreakEvery, longBreakMinutes: eff.longBreakMinutes,
    });
    if (result.shouldSave) win.focusDesktop?.syncTimer(result.timer, null, state.timer.active.id);
    if (autoFinished && result.shouldSave) {
      dispatchWebNotification({kind: "study", settings: eff, timeZone: getActiveTimeZone(), now});
    }
    overtimeNotifiedId = null;
    setDraft(result.timer, result.pending, {
      lastTickAt: null, idleGap: null, sparkIgnitedId: null, completedClaims: claim.nextClaims, syncRemote: true,
    });
    if (!result.shouldSave) notify(result.discardedShort ? `Sessions under ${eff.minSessionSeconds} seconds are not saved.` : "Sessions under 1 second are not saved.");
    else if (result.capped) notify("Session saved at the 12-hour single-session limit.", true);
    if (result.shouldSave) void syncPending();
    render();
  }

  function discardTimerDraft() {
    setDraft({...state.timer, active: null}, state.pending, {lastTickAt: null, idleGap: null, sparkIgnitedId: null, syncRemote: true});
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
    if (state.pending.length && !storage) return notify("Sync the previous session first.",true);
    if (!isWorkspaceReady() || state.timer.active || state.timer.rest) return;
    const timer = structuredClone(state.timer);
    const now = nowFn();
    const durationMs = customMs ?? (manual ? null : timer.nextRest);
    timer.rest = {id: randomId(), started: now, until: durationMs ? now + durationMs : null, kind: manual ? "manual" : "rest"};
    timer.nextRest = 0;
    timer.recoveryReason = "";
    setDraft(timer, state.pending, {lastTickAt: null, idleGap: null, syncRemote: true});
    render();
  }

  function endRest(autoFinished = false) {
    const rest = state.timer.rest;
    if (!rest) return;
    const now = nowFn();
    const claim = claimCompletion({scope: state.scope, kind: "rest", id: rest.id, storage, localClaims: completedClaimsLocal, currentClaims: state.completedClaims});
    if (!claim.claimed) { if (claim.stored) { restoreDraft(); render(); } return; }
    const eff = syncEffective();
    const result = transitionEndRest(state.timer, state.pending, {now, autoFinished, autoStartNextFocus: eff.autoStartNextFocus});
    if (autoFinished) {
      win.focusDesktop?.syncTimer(result.timer, null, rest.id, "break");
      dispatchWebNotification({kind: "break", settings: eff, timeZone: getActiveTimeZone(), now});
    }
    setDraft(result.timer, result.pending, {lastTickAt: null, idleGap: null, completedClaims: claim.nextClaims, syncRemote: true});
    if (result.command) void syncPending();
    if (autoFinished && result.shouldAutoStartFocus && state.subjectId) {
      startOrToggleSubject(state.subjectId, {fromAutoStart: true});
      return;
    }
    render();
  }

  function resolveIdleGap(mode) {
    const result = transitionResolveIdleGap(state.timer, state.idleGap, mode);
    if (!result) { state.idleGap = null; ui.dialog.close?.(); return; }
    setDraft(result.timer, state.pending, {
      lastTickAt: null, idleGap: null, ...(result.discardedId ? {sparkIgnitedId: null} : {}), syncRemote: true,
    });
    notify(result.message);
    ui.dialog.close?.();
    render();
  }

  function handleSparkIgnition(reading) {
    const next = transitionSparkIgnition(state.timer, reading, state.sparkIgnitedId);
    if (!next.ignited) return;
    setDraft(state.timer, state.pending, {sparkIgnitedId: next.sparkIgnitedId});
    notify("Spark finished. Flow is running.");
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
    const hidden = doc.visibilityState === "hidden";
    const currentPage = page();
    if (!hidden && currentPage === "calendar") {
      const bucket = Math.floor(now / 15000);
      if (bucket !== lastNowBucket) {
        lastNowBucket = bucket;
        patchCalendarNowLine(ui.content, state.today, now, viewDom.nowLine ?? undefined);
      }
    }
    const active = Boolean(state.timer.active || state.timer.rest);
    if (!active) {
      if (!hidden && currentPage === "timer") {
        patchRecoverySlot(ui.content, state.snapshot, state, now, getSnapshotIndex(), viewDom.recoverySlot ?? undefined);
      }
      updateTabTitle();
      return;
    }
    if (checkOpenEndedIdle(now)) return;
    const eff = syncEffective();
    const reading = timerReading(state.timer, now, eff);
    try {
      if (reading.done && state.timer.rest) endRest(true);
      else if (reading.done) finishTimer(true);
    } catch (error) { notify(`Could not save timer state. ${error.message}`, true); return; }
    if (reading.done) return;
    if (reading.overtime && eff.overtimeMode === "notify" && state.timer.active?.id && overtimeNotifiedId !== state.timer.active.id) {
      overtimeNotifiedId = state.timer.active.id;
      const msg = resolveNotificationBody("overtime", eff);
      notify(msg, true);
      dispatchWebNotification({kind: "overtime", body: msg, settings: eff, timeZone: getActiveTimeZone(), now});
      for (const el of doc.querySelectorAll?.("[data-timer-status]") ?? []) el.textContent = timerStatus(state.timer, reading, eff);
    }
    handleSparkIgnition(reading);
    if (dataClient.mode === "postgres" && isWorkspaceReady() && state.timer.active?.started != null && !state.idleGap) {
      if (nextCheckpointAt === null) nextCheckpointAt = now + nextCheckpointDelayMs(rng);
      else if (now >= nextCheckpointAt) {
        setDraft(state.timer, state.pending, {lastTickAt: now, heartbeatOnly: true});
        void pushActiveTimer({updatedAt: state.draftUpdatedAt || now});
        nextCheckpointAt = now + nextCheckpointDelayMs(rng);
      }
    }
    const secondChanged = reading.seconds !== lastTickSecond;
    const progressChanged = reading.progress !== lastTickProgress;
    if (!hidden && (secondChanged || progressChanged)) {
      updateClockElements(doc, ui.content, {
        reading,
        active: true,
        clockEls: viewDom.clockEls.length ? viewDom.clockEls : null,
        orbitEls: viewDom.orbitEls.length ? viewDom.orbitEls : null,
      });
      lastTickSecond = reading.seconds;
      lastTickProgress = reading.progress;
    }
    if (!hidden && secondChanged && currentPage === "timer") {
      patchRecoverySlot(ui.content, state.snapshot, state, now, getSnapshotIndex(), viewDom.recoverySlot ?? undefined);
    }
    if (secondChanged) {
      updateTabTitle(reading);
      if (hidden) lastTickSecond = reading.seconds;
    }
  }

  function renderMastery() {
    const slot = ui.content.querySelector?.("[data-mastery-slot]");
    if (!slot || page() !== "progress") return render();
    replaceMarkup(slot, renderMasteryMapPanel(state.snapshot, state, getSnapshotIndex()));
  }

  settingsModal = ui.settingsDialog
    ? mountSettingsModal({
      dialog: ui.settingsDialog,
      getClient: () => getClientState(),
      getUserSettings: () => state.snapshot?.settings ?? {},
      getColorWarning: () => latestColorWarning,
      getContext: () => ({
        subjects: (state.snapshot?.subjects ?? []).filter(s => !s.archived),
        userEmail: state.userEmail,
        canSignOut: state.source === "postgres",
      }),
      saveUserSettings: values => change({
        action: "goal-update",
        dailyGoalMinutes: values.dailyGoalMinutes,
        streakMinMinutes: values.streakMinMinutes,
        timeZone: values.timeZone,
        dayStartHour: values.dayStartHour,
      }),
      isDesktop: () => Boolean(win?.focusDesktop),
      onPreview: values => {
        appearance.preview?.({appearance: values.appearance, accent: values.accent});
        customization.preview(values);
        timerFavicon.setMode?.(values.faviconMode ?? "bar");
      },
      onRevert: () => {
        customization.clearPreview();
        appearance.clearPreview?.();
        timerFavicon.setMode?.(effectiveNow().faviconMode ?? "bar");
      },
      onSaved: values => {
        customization.clearPreview();
        appearance.commit?.({appearance: values.appearance, accent: values.accent});
        state.preferences = readPreferences({storage});
        if (values.locale && doc.documentElement) {
          doc.documentElement.lang = values.locale;
          state.locale = values.locale.toLowerCase().startsWith("id") ? "id" : "en";
        }
        applyTimeZone(values.timeZone);
        applyDayStartHour(values.dayStartHour);
        shortcuts?.setEnabled?.(values.shortcutsEnabled, {persist: false});
        if (!state.timer.active && !state.timer.rest) {
          const nextTimer = {
            ...state.timer,
            preset: values.timerPreset,
            customWork: values.customWork,
            customRest: values.customRest,
          };
          setDraft(nextTimer, state.pending);
        }
        syncEffective();
        if (isWorkspaceReady()) win.focusDesktop?.syncTimer(state.timer, state.idleGap);
        render();
      },
      onCreateBackup: async () => {
        const result = await createUserBackup("full", "Focus manual backup");
        notify(`Database backup saved (${String(result.checksum ?? "").slice(0, 10)}).`, true);
      },
      onRestoreBackup: () => openRecovery(() => state.pending.length || state.timer.active || state.timer.rest || state.syncing),
      onSignOut: async () => { await signOut?.(); },
      onNotify: msg => notify(msg, true),
    })
    : null;

  handlers = createAppHandlers({
    renderMastery, dialogHistory,
    doc, win, loc, hist, ui, state, randomId, page, render, refresh, request, storage, getSnapshotIndex,
    issueConfirmation: (action, id) => dataClient.issueConfirmation(action, id, state.snapshot),
    verifyOwner: () => dataClient.verifyOwner?.(),
    signIn, signUp, setAuthMode, signOut,
    change, syncPending, setDraft, savePref, notify, showDialog,
    openSettings: section => settingsModal?.open({section, userSettings: state.snapshot?.settings ?? {}}),
    appearance, shortcuts, selectTimerSubject, startOrToggleSubject, startSpark5,
    finishTimer, discardTimer, discardTimerDraft, startRest, endRest, resolveIdleGap,
  });

  async function timerView(mode) {
    if (win.focusDesktop) await win.focusDesktop.view(mode);
    else if (mode==="fullscreen") await doc.documentElement.requestFullscreen?.();
    else if (doc.fullscreenElement) await doc.exitFullscreen();
    if (mode==="normal") delete doc.body.dataset.timerView;
    else doc.body.dataset.timerView = mode;
  }
  const setupForm = content => `<form class="editor-form" data-form="session-setup">${content}
    <p class="form-error" role="alert"></p><button class="button button-primary">Save</button></form>`;
  function startLinked(subjectId,context) {
    if (state.timer.active || state.timer.rest || state.focusHandoff) throw Error("Finish the current timer or topic first.");
    startOrToggleSubject(subjectId || state.subjectId,context);
  }
  Object.assign(handlers.actions,{
    "timer-view": el=>timerView(el.dataset.mode),
    "retry-timer": ()=>pushActiveTimer(),
    "plan-subject": el=>handlers.actions["task-create"]({dataset:{day:state.today,subjectId:el.dataset.id}}),
    "task-play": el=>{
      const task = state.snapshot.tasks.find(r=>r.id===el.dataset.id);
      if (task) startLinked(task.subjectId,{taskId:task.id,topicId:task.topicId,intention:task.title});
    },
    "repeat-session": el=>{
      const row = state.snapshot.sessions.find(r=>r.id===el.dataset.id);
      if (row) startLinked(row.subjectId,{...row.context,topicId:row.topicId});
    },
    "session-setup": ()=>{
      const options = getClientState().study_options;
      showDialog("Session setup",setupForm(`<label>Intention for this session<input name="intention" maxlength="160" value="${html(state.intention)}"></label>
        <label class="switch"><input class="switch__input" type="checkbox" name="remember" ${options["preset:"+state.subjectId] ? "checked":""}><span class="switch__track" aria-hidden="true"></span><span>Use this timer mode and durations for ${html(findSubject(state.snapshot,state.subjectId)?.name)}</span></label>
        <label class="switch"><input class="switch__input" type="checkbox" name="autoBreak" ${options.autoBreak ? "checked":""}><span class="switch__track" aria-hidden="true"></span><span>Start the suggested break after saving</span></label>`));
    },
    reflect:()=>showDialog("Session reflection",`<form class="editor-form" data-form="reflect" data-id="${html(state.lastSession.id)}">
      <label>Difficulty<select name="difficulty"><option>Easy</option><option selected>Moderate</option><option>Hard</option></select></label>
      <label>Understanding<select name="understanding"><option>Needs review</option><option>Getting there</option><option>Confident</option></select></label>
      <label>Next step<input name="next" maxlength="160"></label><p class="form-error" role="alert"></p>
      <button class="button button-primary">Save reflection</button></form>`),
  });
  handlers.formActions["session-setup"] = async (_,fields)=>{
    const patch = {autoBreak:!!fields.autoBreak,["preset:"+state.subjectId]:fields.remember ? timerSettings(state.timer) : null};
    if (!await patchClientState({study_options:patch},{immediate:true})) throw Error("Could not save preferences. Retry.");
    state.intention = fields.intention.trim();
  };
  handlers.formActions.reflect = async (form,fields)=>{
    await studyRequest("save_reflection",{p_id:form.dataset.id,p_reflection:fields});
    await refresh();
  };

  const onClick = async event => {
    const el = event.target?.closest?.("[data-action]");
    if (!el || el.disabled) return;
    if (el.dataset.action === "dismiss-notice") return clearNotice();
    if (state.authRequired && !AUTH_ALLOWED_ACTIONS.has(el.dataset.action)) return;
    if (el.dataset.action === "skip") event.preventDefault();
    try { if (Object.hasOwn(handlers.actions, el.dataset.action)) await handlers.actions[el.dataset.action](el); }
    catch (error) { notify(error.message, true); }
  };

  const onSubmit = async event => {
    const form = event.target;
    if (!form?.dataset?.form || !Object.hasOwn(handlers.formActions, form.dataset.form)) return;
    if (state.authRequired && !AUTH_ALLOWED_FORMS.has(form.dataset.form)) return;
    event.preventDefault();
    const submit = event.submitter;
    if (submit?.disabled) return;
    if (submit) submit.disabled = true;
    try {
      await handlers.formActions[form.dataset.form](form, Object.fromEntries(new FormData(form)));
      if (ui.dialog?.open) ui.dialog.close?.();
      if (!AUTH_SELF_RENDERING_FORMS.has(form.dataset.form)) render();
    } catch (error) {
      const errEl = form.querySelector?.(".form-error");
      if (errEl) errEl.textContent = error.message;
    } finally { if (submit) submit.disabled = false; }
  };

  const exitTimerView = event=>{
    if (!doc.body?.dataset?.timerView) return;
    if (event.key==="Escape" || (event.type==="fullscreenchange" && !doc.fullscreenElement)) void timerView("normal");
  };
  const onChange = event => { const c = event.target?.dataset?.control; if (c && Object.hasOwn(handlers.controlHandlers, c)) handlers.controlHandlers[c](event.target); };
  const onDialogClose = () => {
    handlers.releaseDialog();
  };
  const onVisibilityChange = () => {
    if (doc.visibilityState === "hidden") {
      lastHiddenAt = nowFn();
      flushOpenTick({keepalive: false, pushRemote: true});
    } else if (doc.visibilityState === "visible") {
      const awayMs = lastHiddenAt !== null ? nowFn() - lastHiddenAt : 0;
      lastHiddenAt = null;
      lastTickSecond = null;
      lastTickProgress = null;
      lastNowBucket = null;
      tick();
      if (dataClient.mode === "postgres" && isWorkspaceReady()) {
        if (awayMs >= 60000) void refresh();
        else if (activeTimerDirty) void pushActiveTimer({updatedAt: state.draftUpdatedAt || nowFn()});
      }
    }
  };
  const onPageHide = () => flushOpenTick({keepalive: true, pushRemote: true});
  const onBeforeUnload = event => {
    if (!shouldWarnOnClose()) return;
    event.preventDefault();
    event.returnValue = "";
  };
  const onOnline = () => {
    void syncPending();
    if (!activeTimerDirty || dataClient.mode !== "postgres" || !isWorkspaceReady()) return;
    const delay = deps.retryJitter === false ? 0 : 500 + Math.floor(rng() * 3000);
    if (onlineRetryTimer !== null && typeof clearTimeoutFn === "function") clearTimeoutFn(onlineRetryTimer);
    if (delay === 0 || typeof setTimeoutFn !== "function") {
      void pushActiveTimer({updatedAt: state.draftUpdatedAt || nowFn()});
    } else {
      onlineRetryTimer = setTimeoutFn(() => {
        onlineRetryTimer = null;
        if (!disposed && activeTimerDirty) void pushActiveTimer({updatedAt: state.draftUpdatedAt || nowFn()});
      }, delay);
    }
  };
  const renderLocation = () => {
    const nextPage = page();
    const changingPage = renderedPage !== nextPage;
    if (nextPage === "calendar") state.calendarDay = dateFromLocation() ?? state.today;
    if (changingPage) clearNotice();
    render();
    if (changingPage) {
      if (ui.content && typeof ui.content.scrollTop === "number") ui.content.scrollTop = 0;
      win.scrollTo?.(0, 0);
    }
  };
  const onStorage = event => {
    if (state.scope && event.key === `focus:heartbeat:${state.scope}`) {
      state.lastTickAt = heartbeatTime(state.scope, state, storage, nowFn());
      return;
    }
    if (state.scope && event.key === `focus:timer:${state.scope}`) { restoreDraft(); reopenIdleDialogIfPending(); render(); }
  };

  const disposeStateSync = !storage
    ? onClientStateChange((next, source) => {
      if (source !== "broadcast" && source !== "remote") return;
      if (state.scope && !state.timer.active && !state.timer.rest && !state.pending.length && next.timer_pending.length &&
          next.timer_pending.some(item=>!state.completedClaims.includes((item.action==="break-save"?"rest:":"study:")+item.id))) {
        state.pending=structuredClone(next.timer_pending);
        render();
      }
      customization.refresh();
      const synced = readPreferences({storage: null});
      const displayChanged = synced.paceEcho !== state.preferences.paceEcho
        || synced.customWork !== state.preferences.customWork
        || synced.customRest !== state.preferences.customRest
        || synced.order.join(",") !== state.preferences.order.join(",");
      if (synced.appearance !== state.preferences.appearance || synced.accent !== state.preferences.accent) {
        appearance.commit?.({appearance: synced.appearance, accent: synced.accent});
      }
      state.preferences = synced;
      if (next.locale && doc.documentElement) {
        doc.documentElement.lang = next.locale;
        state.locale = next.locale.toLowerCase().startsWith("id") ? "id" : "en";
        for (const node of doc.querySelectorAll?.("focus-desktop-settings") ?? []) {
          node.refreshLocale?.();
        }
      }
      if (displayChanged) render();
      if (next.last_subject_id && !state.timer.active && next.last_subject_id !== state.subjectId) {
        state.subjectId = next.last_subject_id;
      }
      syncEffective();
      settingsModal?.refreshExternal(state.snapshot?.settings ?? {});
    })
    : () => {};

  const docEvents = [["keydown", exitTimerView], ["fullscreenchange", exitTimerView],
    ["input", event => { if (event.target?.dataset?.control === "session-note") onChange(event); }],
    ["click", onClick], ["submit", onSubmit], ["change", onChange],
    ["visibilitychange", onVisibilityChange],
  ];
  const winEvents = [
    ["hashchange", renderLocation], ["popstate", renderLocation],
    ["online", onOnline], ["storage", onStorage], ["pagehide", onPageHide],
    ["beforeunload", onBeforeUnload],
  ];
  for (const [type, fn] of docEvents) doc.addEventListener?.(type, fn);
  for (const [type, fn] of winEvents) win.addEventListener?.(type, fn);
  ui.dialog?.addEventListener?.("close", onDialogClose);

  syncTickSchedule();
  render();
  if (deps.autoLoad !== false) void refresh();

  async function prepareQuit() {
    await latestChange;
    if (state.pending.length) await syncPending();
    if (activeTimerDirty || state.timer.active || state.timer.rest) await pushActiveTimer();
    return !state.pending.length && !state.syncing && !activeTimerDirty && !state.storageWarning;
  }

  function dispose() {
    if (disposed) return;
    flushOpenTick({keepalive: false});
    disposed = true;
    if (tickHandle !== null && typeof clearIntervalFn === "function") clearIntervalFn(tickHandle);
    tickHandle = null;
    tickIntervalMs = null;
    if (onlineRetryTimer !== null && typeof clearTimeoutFn === "function") clearTimeoutFn(onlineRetryTimer);
    onlineRetryTimer = null;
    shortcuts?.dispose?.();
    settingsModal?.dispose?.();
    disposeTooltips?.();
    customization.dispose();
    appearance?.dispose?.();
    disposeStateSync();
    timerFavicon?.dispose?.();
    for (const [type, fn] of docEvents) doc.removeEventListener?.(type, fn);
    for (const [type, fn] of winEvents) win.removeEventListener?.(type, fn);
    ui.dialog?.removeEventListener?.("close", onDialogClose);
  }

  return {
    state, page, render, refresh, tick, syncPending, startOrToggleSubject, startSpark5,
    finishTimer, discardTimer, discardTimerDraft, startRest, endRest,
    signIn, signUp, setAuthMode, signOut,
    shouldWarnOnClose, pushActiveTimer,
    prepareQuit,
    restartBlock() {
      if (state.timer.active || state.timer.rest) return "timer";
      if (shouldWarnOnClose() || state.syncing || activeTimerDirty) return "saving";
      return null;
    },
    timerFavicon, appearance, shortcuts, actions: handlers.actions,
    formActions: handlers.formActions, controlHandlers: handlers.controlHandlers, dispose,
  };
}

if (typeof document !== "undefined" && document.querySelector?.("#content")) {
  if (!globalThis.focusSession) {
    location.replace("/auth?next=" + encodeURIComponent(location.pathname + location.search + location.hash));
  } else {
    const app = createFocusApp();
    if (globalThis.focusDesktop) {
      globalThis.focusDesktop.app = app;
      globalThis.focusDesktop.tick = app.tick;
      globalThis.focusDesktop.restartBlock = app.restartBlock;
      globalThis.focusDesktop.toggle = () => {
        if (!document.querySelector("dialog[open]")) app.startOrToggleSubject();
      };
    }
  }
}
