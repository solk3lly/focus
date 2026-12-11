import {detectBrowserTimeZone, getActiveTimeZone, setActiveTimeZone} from "../shared/data.mjs";
import {emptyState, findSubject, indexStudyData, studyDay} from "../shared/model.mjs";
import {AFK_EXPIRE_MS, activeElapsedMs, initialTimer, timerReading} from "./core/timer.mjs";
import {detectIdleGap} from "./core/insights.mjs";
import {
  installAppearance, readPreferences, readTimerSubject, saveTimerSubject, settings,
} from "./core/preferences.mjs";
import {installShortcuts} from "./core/shortcuts.mjs";
import {createTimerFavicon} from "./core/timer-favicon.mjs";
import {
  CHECKPOINT_MAX_MS, IDLE_HEARTBEAT_MS, STORAGE_DRAFT_WARNING, STORAGE_PREF_ERROR, claimCompletion,
  isBlockedSyncStatus, isOpenRunning, nextCheckpointDelayMs, readDraftRecord, reconcileRemoteTimer,
  removePendingEntry, serializeRemoteDraft, transitionCheckIdleGap, transitionEndRest,
  transitionFinishStudy, transitionResolveIdleGap, transitionSparkIgnition,
  transitionStartOrToggle, transitionStartSpark5, writeDraftRecord, writePreferencesChecked,
} from "./core/timer-session.mjs";
import {parseAuthHash} from "./core/supabase-client.mjs";
import {createDataClient} from "./core/data-client.mjs";
import {
  PAGES, buildDeleteCommand, formatTabTitle, resolveRoute, validDate,
} from "./core/app-forms.mjs";
import {discardForm, html, renderProgress, renderSupabaseAuth, renderTimer, timerStatus} from "./views/views.mjs";
import {renderCalendar, renderSummary} from "./views/planner-views.mjs";
import {idleGapForm, recoveryBanner, renderMasteryMapPanel} from "./views/insights-views.mjs";
import {patchCalendarNowLine, patchRecoverySlot, updateClockElements} from "./views/dom-patch.mjs";
import {createAppHandlers} from "./views/app-handlers.mjs";
import {installRadioGroup, setRadioSelection} from "./views/radio-group.mjs";
import {installTooltips} from "./views/tooltips.mjs";

export {PAGES, buildDeleteCommand, formatTabTitle, resolveRoute};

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
  };
}

const ACTIVE_TICK_MS = 250;
const IDLE_TICK_MS = 30000;
const AUTH_ALLOWED_ACTIONS = new Set([
  "auth-mode", "toggle-password", "theme", "appearance-mode", "accent-choice",
  "card-up", "card-down", "theme-reset", "close", "skip",
]);
const AUTH_ALLOWED_FORMS = new Set([
  "supabase-signin", "supabase-signup", "supabase-forgot", "supabase-recovery", "theme",
]);

function createInitialState(savedPreferences, now, calendarDay) {
  return {
    now, today: studyDay(now), calendarDay, calendarPickerOpen: false,
    period: "minggu", statsOffset: 0, filter: "all", arcId: "all",
    masterySubjectId: null, masteryFilter: "all", collapsedChapters: new Set(),
    capsuleScope: "week", subjectId: null,
    preferences: savedPreferences, themeDraft: null, snapshot: emptyState(), source: null, scope: null, token: "",
    authRequired: false, authMode: "signin", authEmail: "", authError: "", authNotice: "", userEmail: "",
    timer: initialTimer(savedPreferences.customWork, savedPreferences.customRest),
    pending: [], pendingErrors: {}, pendingMessage: "", storageWarning: "", lastSavedStudyDay: null,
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
  const storage = deps.storage === undefined ? browserStore("localStorage") : deps.storage;
  const nowFn = deps.now ?? (() => Date.now());
  const rng = deps.rng ?? Math.random;
  const randomId = deps.randomId ?? (() => crypto.randomUUID());
  const setIntervalFn = deps.setInterval ?? win.setInterval?.bind(win);
  const clearIntervalFn = deps.clearInterval ?? win.clearInterval?.bind(win);
  const setTimeoutFn = deps.setTimeout ?? win.setTimeout?.bind(win);
  const clearTimeoutFn = deps.clearTimeout ?? win.clearTimeout?.bind(win);
  const allowAutoDetectTz = deps.detectTimeZone ?? (deps.window === undefined);

  const ui = queryShellElements(doc);
  const savedPreferences = readPreferences({storage});
  const completedClaimsLocal = new Set();

  let latestChange = Promise.resolve();
  let activeRefresh = null;
  let renderedPage = null;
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

  const dateFromLocation = () => {
    const params = new URLSearchParams(loc?.search ?? "");
    const date = params.get("day");
    return validDate(date) ? date : null;
  };
  const initialNow = nowFn();
  const state = createInitialState(savedPreferences, initialNow, dateFromLocation() ?? studyDay(initialNow));
  const dataClient = createDataClient({
    supabaseConfig: deps.supabaseConfig ?? win?.FOCUS_SUPABASE ?? null,
    fetch: fetchFn,
    storage,
    now: nowFn,
    randomId,
    getToken: () => state.token,
  });

  function stripAuthHashFromUrl() {
    try {
      const cleanUrl = new URL(loc.href);
      cleanUrl.hash = "timer";
      hist?.replaceState?.(hist.state, "", cleanUrl);
    } catch { /* ignore mock location without full URL */ }
  }

  function consumeAuthHash(hash) {
    if (dataClient.mode !== "supabase") return null;
    const parsed = parseAuthHash(hash);
    if (!parsed) return null;
    stripAuthHashFromUrl();
    if (parsed.kind === "recovery") {
      dataClient.beginRecovery?.(parsed);
      state.authRequired = true;
      state.authMode = "recovery";
      state.authNotice = "Choose a new password for your account.";
      state.authError = "";
      return parsed;
    }
    if (parsed.kind === "signup") {
      state.authRequired = true;
      state.authMode = "signin";
      state.authNotice = "Email confirmed. Sign in to open your workspace.";
      state.authError = "";
      return parsed;
    }
    state.authRequired = true;
    state.authMode = "signin";
    state.authError = parsed.error || "Authentication link is invalid or expired.";
    state.authNotice = "";
    return parsed;
  }

  const initialAuthHash = consumeAuthHash(loc?.hash ?? "");

  function getSnapshotIndex() {
    const tz = getActiveTimeZone();
    if (indexedRef !== state.snapshot || indexedTz !== tz) {
      indexedRef = state.snapshot;
      indexedTz = tz;
      indexedCache = indexStudyData(state.snapshot);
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

  function syncCheckpointSchedule(now = nowFn()) {
    if (dataClient.mode !== "supabase" || !isWorkspaceReady() || state.timer.active?.started == null || state.idleGap) {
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
      return lastOk;
    });
    activePushPromise = next.catch(() => false);
    return next;
  }

  function pushActiveTimer({keepalive = false, updatedAt = state.draftUpdatedAt || nowFn()} = {}) {
    if (disposed || dataClient.mode !== "supabase" || !isWorkspaceReady()) return Promise.resolve(false);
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
      timer, pending, lastTickAt: nextTickAt, idleGap: nextIdleGap,
      sparkIgnitedId: nextSparkId, completedClaims: nextClaims, draftUpdatedAt: nextUpdatedAt,
    }, {storage, heartbeatOnly: Boolean(overrides.heartbeatOnly)});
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
    if (pushRemote && dataClient.mode === "supabase" && isWorkspaceReady() && (state.timer.active || state.timer.rest || activeTimerDirty)) {
      void pushActiveTimer({keepalive, updatedAt: state.draftUpdatedAt || now});
    }
  }

  function shouldWarnOnClose() {
    return Boolean(
      state.storageWarning
      || state.pending.length > 0
      || (state.preferences?.warnOnClose && (state.timer.active || state.timer.rest)),
    );
  }

  function updateTabTitle(reading = timerReading(state.timer, nowFn())) {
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

  function replaceMarkup(container, markup) {
    const active = doc.activeElement;
    const keys = ["data-action", "data-control", "data-id", "data-day", "data-segment", "data-preset"];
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

  const timerFavicon = deps.timerFavicon ?? createTimerFavicon({
    root: doc.documentElement,
    icon: doc.querySelector?.('link[rel="icon"]'),
    getStyle: win.getComputedStyle?.bind(win),
  });

  const appearance = deps.appearance ?? installAppearance({
    root: doc.documentElement, meta: doc.querySelector?.("[data-theme-color]"), storage,
    matchMedia: win.matchMedia?.bind(win),
    requestFrame: win.requestAnimationFrame?.bind(win),
    cancelFrame: win.cancelAnimationFrame?.bind(win),
    onChange: (value, meta) => {
      if (!meta?.preview) {
        state.preferences = settings({...state.preferences, appearance: value.appearance, accent: value.accent});
      }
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
    document: doc, localStorage: storage, trigger: ui.shortcutsTrigger, dialog: ui.shortcutsDialog,
    checkbox: ui.shortcutsCheckbox, list: ui.shortcutsList,
    canOpenDialog: () => isWorkspaceReady(),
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
    timer: (data, current) => renderTimer(data, current, recoveryBanner(data, current, current.now, getSnapshotIndex())),
    calendar: renderCalendar,
    stats: renderSummary,
    progress: (data, current) => renderProgress(data, current, renderMasteryMapPanel(data, current)),
  };

  function render() {
    if (disposed) return;
    const current = page();
    const samePage = renderedPage === current;
    const savedScrollY = samePage && typeof win?.scrollY === "number" ? win.scrollY : null;
    state.now = nowFn();
    timerFavicon.setTimerRunning?.(Boolean(state.timer.rest || state.timer.active?.started != null));
    if (ui.topbarSection) ui.topbarSection.textContent = PAGES[current];
    updateTabTitle();
    for (const link of doc.querySelectorAll?.("[data-view]") ?? []) {
      if (link.dataset.view === current) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    if (ui.ownerButton) {
      if (state.source === "supabase") {
        ui.ownerButton.hidden = false;
        ui.ownerButton.textContent = "Sign out";
        if (ui.ownerButton.dataset) ui.ownerButton.dataset.action = "supabase-signout";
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
      replaceMarkup(ui.content, renderSupabaseAuth({
        mode: state.authMode, email: state.authEmail, error: state.authError, notice: state.authNotice,
      }));
      shortcuts?.refresh?.();
      return;
    }
    if (!state.source) {
      renderedPage = current;
      ui.content.innerHTML = renderLoadingPanel(current, state.loadError);
      shortcuts?.refresh?.();
      return;
    }
    renderedPage = current;
    replaceMarkup(ui.content, renderers[current](state.snapshot, state));
    if (savedScrollY !== null && typeof win?.scrollTo === "function" && win.scrollY !== savedScrollY) {
      win.scrollTo(0, savedScrollY);
    }
    shortcuts?.refresh?.();
  }

  async function request(path, command) {
    if (dataClient.request) return dataClient.request(path, command);
    throw new Error("HTTP endpoint is unavailable in direct Supabase mode.");
  }

  function revertThemePreview() {
    if (!state.themeDraft) return false;
    state.themeDraft = null;
    if (appearance.clearPreview) appearance.clearPreview();
    else {
      appearance.setAppearance(state.preferences.appearance);
      appearance.setAccent(state.preferences.accent);
    }
    return true;
  }

  function showDialog(title, markup) {
    if (state.themeDraft && !String(markup ?? "").includes('data-form="theme"')) {
      revertThemePreview();
    }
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
    const snapshotTz = payload.snapshot?.settings?.timeZone;
    const targetTz = payload.hasUserSettings === false && allowAutoDetectTz
      ? (deps.browserTimeZone ?? detectBrowserTimeZone())
      : snapshotTz;
    applyTimeZone(targetTz);
    if (payload.hasUserSettings === false && allowAutoDetectTz && payload.snapshot?.settings) {
      payload.snapshot.settings.timeZone = getActiveTimeZone();
    }
    const scopeChanged = state.scope !== payload.scope;
    if (scopeChanged) {
      Object.assign(state, {scope: payload.scope, pendingErrors: {}, pendingMessage: "", lastSavedStudyDay: null});
      state.subjectId = readTimerSubject(state.scope, {storage});
      restoreDraft();
    }
    state.source = payload.source;
    state.snapshot = payload.snapshot;
    state.userEmail = payload.userEmail ?? dataClient.getUserEmail?.() ?? state.userEmail;
    state.authRequired = false;
    state.authError = "";
    state.authNotice = "";
    let adoptedFreshRemote = false;
    if (payload.source === "supabase" && Object.hasOwn(payload, "remoteDraft")) {
      const rec = reconcileRemoteTimer({
        localTimer: state.timer,
        localLastTickAt: state.lastTickAt,
        localIdleGap: state.idleGap,
        localSparkIgnitedId: state.sparkIgnitedId,
        localUpdatedAt: state.draftUpdatedAt,
        remoteDraft: payload.remoteDraft,
        savedSessionIds: new Set((payload.snapshot.sessions ?? []).map(s => s.id)),
        savedBreakIds: new Set((payload.snapshot.breaks ?? []).map(b => b.id)),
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
    if (scopeChanged || (payload.source === "supabase" && Object.hasOwn(payload, "remoteDraft"))) {
      const now = nowFn();
      if (adoptedFreshRemote && !state.idleGap && isOpenRunning(state.timer)) {
        const remoteCheckpoint = Number.isFinite(state.lastTickAt) ? state.lastTickAt : state.timer.active.started;
        const remoteGap = now - remoteCheckpoint;
        if (remoteGap >= AFK_EXPIRE_MS) {
          const expiredTimer = structuredClone(state.timer);
          expiredTimer.active = null;
          setDraft(expiredTimer, state.pending, {lastTickAt: null, idleGap: null, sparkIgnitedId: null, syncRemote: true});
          notify("Previous open session expired after 24 hours of inactivity and was discarded.", true);
        } else if (remoteGap >= CHECKPOINT_MAX_MS) {
          const loadIdle = transitionCheckIdleGap(state.timer, {lastTickAt: remoteCheckpoint, idleGap: null, now});
          if (loadIdle.triggered) {
            setDraft(loadIdle.timer, state.pending, {lastTickAt: null, idleGap: loadIdle.idleGap, syncRemote: true});
            reopenIdleDialogIfPending();
          }
        } else {
          setDraft(state.timer, state.pending, {lastTickAt: now, heartbeatOnly: true});
        }
      } else {
        const loadIdle = transitionCheckIdleGap(state.timer, {lastTickAt: state.lastTickAt, idleGap: state.idleGap, now});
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
    syncCheckpointSchedule();
    if (ui.badge) {
      const emailSuffix = state.userEmail ? ` as ${state.userEmail}` : "";
      const badgeMap = {
        supabase: ["Supabase", `Synced with Supabase${emailSuffix}`],
        github: ["GitHub main", "Saved to the configured repository"],
      };
      const [label, title] = badgeMap[payload.source] ?? ["Local data", "Study data from the local server"];
      ui.badge.textContent = label;
      ui.badge.title = title;
      ui.badge.dataset.mode = payload.source;
    }
  }

  async function refresh() {
    if (state.authRequired && state.authMode === "recovery") return;
    if (activeRefresh) return activeRefresh;
    state.loading = true;
    const revision = state.revision;
    activeRefresh = (async () => {
      try {
        if (dataClient.mode === "supabase" && !(await dataClient.hasSession())) {
          state.authRequired = true;
          state.source = null;
          state.loadError = "";
          return;
        }
        const data = await dataClient.loadProgress();
        if (revision !== state.revision) return;
        state.loadError = "";
        clearNotice();
        accept(data);
        if (state.pending.length) void syncPending();
      } catch (error) {
        if (dataClient.mode === "supabase" && error.status === 401) {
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
        render();
      }
    })();
    return activeRefresh;
  }

  function setAuthMode(mode) {
    if (!["signin", "signup", "forgot", "recovery"].includes(mode)) return;
    if (state.authMode === "recovery" && mode !== "recovery") dataClient.clearRecovery?.();
    state.authMode = mode;
    state.authError = "";
    state.authNotice = "";
    render();
  }

  async function signIn(email, password) {
    if (dataClient.mode !== "supabase") return;
    await dataClient.signIn(email, password);
    if (activeRefresh) await activeRefresh;
    state.authRequired = false;
    state.authMode = "signin";
    state.authError = "";
    state.authNotice = "";
    await refresh();
  }

  async function signUp(email, password) {
    if (dataClient.mode !== "supabase") return;
    const res = await dataClient.signUp(email, password);
    if (!res.needsEmailConfirmation && res.session) {
      if (activeRefresh) await activeRefresh;
      state.authRequired = false;
      state.authMode = "signin";
      state.authError = "";
      state.authNotice = "";
      await refresh();
      return res;
    }
    state.authRequired = true;
    state.authMode = "signin";
    state.authEmail = res.email;
    state.authError = "";
    state.authNotice = `Account created for ${res.email}. Check your inbox to confirm your email, then sign in.`;
    render();
    return res;
  }

  async function requestPasswordReset(email) {
    if (dataClient.mode !== "supabase") return;
    const redirectTo = loc?.origin && loc.origin !== "null" ? `${loc.origin}${loc.pathname || "/"}` : "";
    const res = await dataClient.requestPasswordReset(email, redirectTo);
    state.authRequired = true;
    state.authMode = "signin";
    state.authEmail = res.email;
    state.authError = "";
    state.authNotice = `If an account exists for ${res.email}, a password reset link has been sent.`;
    render();
    return res;
  }

  async function updatePassword(newPassword) {
    if (dataClient.mode !== "supabase") return;
    const res = await dataClient.updatePassword(newPassword);
    state.authRequired = true;
    state.authMode = "signin";
    state.authEmail = res.email || state.authEmail;
    state.authError = "";
    state.authNotice = "Password updated. Sign in with your new password.";
    render();
    return res;
  }

  async function signOut() {
    if (dataClient.mode !== "supabase") return;
    state.revision += 1;
    latestPushSeq += 1;
    pendingPush = null;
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
      today, calendarDay: today,
      loadError: "", storageWarning: "", subjectId: null, masterySubjectId: null,
      masteryFilter: "all", collapsedChapters: new Set(), filter: "all", arcId: "all", statsOffset: 0,
      timer: initialTimer(state.preferences.customWork, state.preferences.customRest),
      idleGap: null, lastTickAt: null, sparkIgnitedId: null, completedClaims: [], draftUpdatedAt: 0,
      pending: [], pendingErrors: {}, pendingMessage: "", lastSavedStudyDay: null,
    });
    syncTickSchedule();
    render();
  }

  function change(command) {
    const next = latestChange.then(async () => {
      const result = await dataClient.applyCommand(command, state.snapshot);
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
      notify(page() === "timer" ? "" : state.pendingMessage || "Session saved.");
    } catch (error) {
      const authHint = dataClient.mode === "supabase" ? "Sign in to Supabase to sync." : "Waiting for owner access to sync.";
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
    state.subjectId = id;
    if (state.scope && !saveTimerSubject(state.scope, id, {storage})) notify(STORAGE_PREF_ERROR, true);
  }

  function startOrToggleSubject(targetSubjectId = state.subjectId) {
    if (!isWorkspaceReady()) return;
    const next = transitionStartOrToggle(state.timer, {subjectId: targetSubjectId, now: nowFn(), randomId});
    if (!next) return;
    if (next.startedNew) {
      selectTimerSubject(targetSubjectId);
      state.lastSavedStudyDay = null;
    }
    setDraft(next.timer, state.pending, {
      lastTickAt: next.lastTickAt, idleGap: next.idleGap,
      sparkIgnitedId: next.sparkIgnitedId ?? state.sparkIgnitedId, syncRemote: true,
    });
    render();
  }

  function startSpark5() {
    if (!isWorkspaceReady()) return;
    const next = transitionStartSpark5(state.timer, {subjectId: state.subjectId, now: nowFn(), randomId});
    if (!next) return;
    selectTimerSubject(state.subjectId);
    state.lastSavedStudyDay = null;
    setDraft(next.timer, state.pending, {lastTickAt: next.lastTickAt, idleGap: null, sparkIgnitedId: null, syncRemote: true});
    notify("Spark started. Flow begins after 5 minutes.");
    render();
  }

  function checkOpenEndedIdle(now) {
    const result = transitionCheckIdleGap(state.timer, {lastTickAt: state.lastTickAt, idleGap: state.idleGap, now});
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
    if (!autoFinished && (isOpenRunning(state.timer) || state.idleGap) && checkOpenEndedIdle(now)) return;
    const claim = claimCompletion({scope: state.scope, kind: "study", id: state.timer.active.id, storage, localClaims: completedClaimsLocal, currentClaims: state.completedClaims});
    if (!claim.claimed) { if (claim.stored) { restoreDraft(); render(); } return; }
    const result = transitionFinishStudy(state.timer, state.pending, {now, autoFinished});
    setDraft(result.timer, result.pending, {
      lastTickAt: null, idleGap: null, sparkIgnitedId: null, completedClaims: claim.nextClaims, syncRemote: true,
    });
    if (!result.shouldSave) notify("Sessions under 1 second are not saved.");
    else if (result.capped) notify("Session saved at the 12-hour single-session limit.", true);
    render();
    if (result.shouldSave) void syncPending();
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
    const result = transitionEndRest(state.timer, state.pending, {now, autoFinished});
    setDraft(result.timer, result.pending, {lastTickAt: null, idleGap: null, completedClaims: claim.nextClaims, syncRemote: true});
    render();
    if (result.command) void syncPending();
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
    if (page() === "calendar") patchCalendarNowLine(ui.content, state.today, now);
    const active = Boolean(state.timer.active || state.timer.rest);
    if (!active) {
      if (page() === "timer") patchRecoverySlot(ui.content, state.snapshot, state, now, getSnapshotIndex());
      updateTabTitle();
      return;
    }
    if (checkOpenEndedIdle(now)) return;
    const reading = timerReading(state.timer, now);
    try {
      if (reading.done && state.timer.rest) endRest(true);
      else if (reading.done) finishTimer(true);
    } catch (error) { notify(`Could not save timer state. ${error.message}`, true); return; }
    if (reading.done) return;
    handleSparkIgnition(reading);
    if (dataClient.mode === "supabase" && isWorkspaceReady() && state.timer.active?.started != null && !state.idleGap) {
      if (nextCheckpointAt === null) nextCheckpointAt = now + nextCheckpointDelayMs(rng);
      else if (now >= nextCheckpointAt) {
        setDraft(state.timer, state.pending, {lastTickAt: now, heartbeatOnly: true});
        void pushActiveTimer({updatedAt: state.draftUpdatedAt || now});
        nextCheckpointAt = now + nextCheckpointDelayMs(rng);
      }
    }
    updateClockElements(doc, ui.content, {reading, active: true});
    if (page() === "timer") patchRecoverySlot(ui.content, state.snapshot, state, now, getSnapshotIndex());
    updateTabTitle(reading);
  }

  handlers = createAppHandlers({
    doc, win, loc, hist, ui, state, randomId, page, render, refresh, request,
    issueConfirmation: (action, id) => dataClient.issueConfirmation(action, id, state.snapshot),
    verifyOwner: () => dataClient.verifyOwner?.(),
    signIn, signUp, requestPasswordReset, updatePassword, setAuthMode, signOut,
    change, syncPending, setDraft, savePref, notify, showDialog, revertThemePreview,
    appearance, selectTimerSubject, startOrToggleSubject, startSpark5,
    finishTimer, discardTimer, discardTimerDraft, startRest, endRest, resolveIdleGap,
  });

  const onClick = async event => {
    const el = event.target?.closest?.("[data-action]");
    if (!el || el.disabled) return;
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
      render();
    } catch (error) {
      const errEl = form.querySelector?.(".form-error");
      if (errEl) errEl.textContent = error.message;
    } finally { if (submit) submit.disabled = false; }
  };

  const onChange = event => { const c = event.target?.dataset?.control; if (c && Object.hasOwn(handlers.controlHandlers, c)) handlers.controlHandlers[c](event.target); };
  const onDialogClose = () => {
    if (!revertThemePreview()) return;
    render();
  };
  const onVisibilityChange = () => {
    if (doc.visibilityState === "hidden") {
      lastHiddenAt = nowFn();
      flushOpenTick({keepalive: false, pushRemote: true});
    } else if (doc.visibilityState === "visible") {
      const awayMs = lastHiddenAt !== null ? nowFn() - lastHiddenAt : 0;
      lastHiddenAt = null;
      tick();
      if (dataClient.mode === "supabase" && isWorkspaceReady()) {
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
    if (!activeTimerDirty || dataClient.mode !== "supabase" || !isWorkspaceReady()) return;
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
    if (consumeAuthHash(loc?.hash ?? "")) {
      render();
      return;
    }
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
  if (deps.autoLoad !== false && !initialAuthHash) void refresh();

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
    disposeTooltips?.();
    appearance?.dispose?.();
    timerFavicon?.dispose?.();
    for (const [type, fn] of docEvents) doc.removeEventListener?.(type, fn);
    for (const [type, fn] of winEvents) win.removeEventListener?.(type, fn);
    ui.dialog?.removeEventListener?.("close", onDialogClose);
  }

  return {
    state, page, render, refresh, tick, syncPending, startOrToggleSubject, startSpark5,
    finishTimer, discardTimer, discardTimerDraft, startRest, endRest,
    signIn, signUp, requestPasswordReset, updatePassword, setAuthMode, signOut,
    shouldWarnOnClose, pushActiveTimer,
    timerFavicon, appearance, shortcuts, actions: handlers.actions,
    formActions: handlers.formActions, controlHandlers: handlers.controlHandlers, dispose,
  };
}

if (typeof document !== "undefined" && document.querySelector?.("#content")) createFocusApp();
