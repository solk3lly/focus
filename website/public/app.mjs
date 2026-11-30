import {clockText, duration, shiftMonth} from "./data.mjs";
import {emptyState, findSubject, studyDay, studyFor, studyTimestamp} from "./model.mjs";
import {activeElapsedMs, closeRest, elapsed, initialTimer, pause, presetDurations, presets, timerReading} from "./timer.mjs";
import {defaultPreferences, readLocal, saveLocal, settings} from "./preferences.mjs";
import {createAudio} from "./audio.mjs";
import {createUndertoneAudio} from "./undertone-audio.mjs";
import {buildFocusCapsule, capsuleSvg, detectIdleGap, oledDriftOffset, proportionalBreakMs} from "./insights.mjs";
import {
  attemptDetail, consentForm, customTimerForm, ddayForm, goalForm, helpMarkup, html,
  renderProgress, renderTimer, sessionDefaults, sessionForm, subjectForm, subjectManagementMarkup, taskForm, themeForm, timerControls, timerStatus,
} from "./views.mjs";
import {renderCalendar, renderSummary, sessionDetailMarkup} from "./planner-views.mjs";
import {
  arcForm, deskAudioMarkup, deskStudioMarkup, haloRatio, idleGapForm, recoveryBanner, renderArcsDialog,
  renderFocusCapsule, renderMasteryMapPanel, syllabusForm,
} from "./studio-views.mjs";

const content = document.querySelector("#content");
const dialog = document.querySelector("#detail");
const body = document.querySelector("#detail-body");
const deskDialog = document.querySelector("#desk-dialog");
const deskBody = document.querySelector("#desk-body");
const badge = document.querySelector("#data-source");
const ownerButton = document.querySelector('[data-action="owner"]');
const announcement = document.querySelector("#announcement");
const pauseUndertoneButton = document.querySelector('[data-action="undertone-pause"]');
const audio = createAudio();
const undertone = createUndertoneAudio({onChange: refreshUndertoneControls});

const preferenceKey = "ruang-fokus:appearance";
const legacyPreferenceKey = "ruang-utbk:appearance";
const pages = {timer: "Focus Timer", calendar: "Calendar", stats: "Stats", progress: "Progress"};
const hashAliases = {kalender: "calendar", ringkasan: "stats", progres: "progress", latihan: "progress"};
const today = studyDay();
const savedPreferences = {...settings(readLocal(preferenceKey, null, legacyPreferenceKey)), noise: "off"};
const HALO_CIRCUMFERENCE = 2 * Math.PI * 108;
let latestChange = Promise.resolve();
let renderedPage;

const state = {
  today,
  calendarDay: dateFromLocation() ?? today,
  calendarPickerOpen: false,
  period: "minggu",
  filter: "all",
  arcId: "all",
  masterySubjectId: null,
  capsuleScope: "week",
  subjectId: null,
  preferences: savedPreferences,
  themeDraft: null,
  snapshot: emptyState(),
  source: null,
  scope: null,
  token: "",
  timer: initialTimer(savedPreferences.customWork, savedPreferences.customRest),
  pending: [],
  pendingMessage: "",
  lastSavedStudyDay: null,
  idleGap: null,
  lastTickAt: null,
  lastDriftMinute: null,
  sparkChimedId: null,
  loading: false,
  loadError: "",
  revision: 0,
  syncing: false,
};

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? "")) return false;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}

function dateFromLocation() {
  const params = new URLSearchParams(location.search);
  const date = params.get("day") ?? params.get("hari");
  return validDate(date) ? date : null;
}

function page() {
  const hash = location.hash.slice(1);
  const resolved = hashAliases[hash] ?? hash;
  return Object.hasOwn(pages, resolved) ? resolved : "timer";
}

function applyTheme(preferences) {
  document.documentElement.dataset.theme = preferences.theme;
  document.documentElement.dataset.accent = preferences.accent;
}

const draftKey = () => `ruang-fokus:timer:${state.scope}`;
const legacyDraftKey = () => `ruang-utbk:timer:${state.scope}`;

function migrateTimer(raw) {
  const base = initialTimer(state.preferences.customWork, state.preferences.customRest);
  if (!raw || !Object.hasOwn(presets, raw.preset)) return base;
  const rest = raw.rest ?? (raw.restUntil ? {id: crypto.randomUUID(), started: Date.now(), until: raw.restUntil, kind: "rest"} : null);
  return {...base, ...raw, rest};
}

function restoreDraft() {
  const draft = readLocal(draftKey(), null, legacyDraftKey());
  state.timer = migrateTimer(draft?.timer);
  state.pending = Array.isArray(draft?.pending) ? draft.pending : [];
}

function setDraft(timer, pending = state.pending) {
  saveLocal(draftKey(), {timer, pending});
  state.timer = timer;
  state.pending = pending;
}

const renderers = {
  timer: (data, current) => renderTimer(data, current, recoveryBanner(data, current)),
  calendar: renderCalendar,
  stats: renderSummary,
  progress: (data, current) => renderProgress(data, current, renderMasteryMapPanel(data, current)),
};

function notify(message) {
  announcement.textContent = message;
}

function replaceMarkup(container, markup) {
  const active = document.activeElement;
  const keys = ["data-action", "data-control", "data-id", "data-day", "data-segment", "data-preset", "data-face"];
  const target = container.contains(active) && keys.slice(0, 2).some(key => active.hasAttribute(key))
    ? keys.filter(key => active.hasAttribute(key)).map(key => `[${key}="${CSS.escape(active.getAttribute(key))}"]`).join("")
    : null;
  container.innerHTML = markup;
  if (!target) return;
  const replacement = container.querySelector(target);
  if (replacement && !replacement.disabled && replacement.getClientRects().length) {
    replacement.focus({preventScroll: true});
  } else if (["timer-finish", "timer-discard", "spark-start", "end-rest"].includes(active.dataset.action)) {
    container.querySelector('[data-action="timer-toggle"]:not(:disabled)')?.focus({preventScroll: true});
  }
}

function refreshUndertoneControls() {
  const media = undertone.read();
  if (media.playback === "playing" && audio.current() !== "off") {
    audio.stopNoise();
    state.preferences = settings({...state.preferences, noise: "off"});
    const noise = content.querySelector('[data-control="noise"]');
    if (noise) noise.value = "off";
  }
  pauseUndertoneButton.hidden = !["playing", "loading"].includes(media.playback);
  const audioPanel = deskDialog.open && deskBody.querySelector("[data-desk-audio]");
  if (audioPanel) replaceMarkup(audioPanel, deskAudioMarkup(media));
}

function renderDesk() {
  const available = state.snapshot.subjects.some(row => !row.archived);
  const reading = timerReading(state.timer, Date.now());
  replaceMarkup(deskBody, deskStudioMarkup(state.snapshot, state, timerStatus(state.timer, reading), timerControls(state.timer, available), undertone.read()));
}

function render() {
  const current = page();
  renderedPage = current;
  document.title = `${pages[current]} | FocusRoom`;
  for (const link of document.querySelectorAll("[data-view]")) {
    if (link.dataset.view === current) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  ownerButton.hidden = state.source !== "github";
  if (state.source) {
    replaceMarkup(content, renderers[current](state.snapshot, state));
    if (deskDialog.open) renderDesk();
    return;
  }
  content.innerHTML = `<div class="page-heading"><h1>${pages[current]}</h1></div><section class="panel load-panel">
    <h2>${state.loadError ? "Unable to load data" : "Loading your study tracker"}</h2>
    ${state.loadError ? `<p>${html(state.loadError)}</p><button class="button button-primary" data-action="refresh">Try Again</button>` : ""}</section>`;
}

async function request(path, command) {
  const options = command ? {
    method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(command),
  } : {};
  if (command && state.token) options.headers.Authorization = `Bearer ${state.token}`;
  const response = await fetch(path, {...options, signal: AbortSignal.timeout(30000)});
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(result.error ?? "Request failed.");
    error.status = response.status;
    throw error;
  }
  return result;
}

function firstActiveId(subjects) {
  return subjects.find(row => !row.archived)?.id ?? null;
}

function validSelection(items, id) {
  return id === "all" || items.some(row => row.id === id);
}

function syncSelections() {
  const fallback = firstActiveId(state.snapshot.subjects);
  const current = findSubject(state.snapshot, state.subjectId);
  if (!current || current.archived) state.subjectId = fallback;
  if (!findSubject(state.snapshot, state.masterySubjectId)) state.masterySubjectId = fallback;
  if (!validSelection(state.snapshot.subjects, state.filter)) state.filter = "all";
  if (!validSelection(state.snapshot.seasons ?? [], state.arcId)) state.arcId = "all";
}

function accept(payload) {
  if (state.scope !== payload.scope) {
    state.scope = payload.scope;
    state.pendingMessage = "";
    state.lastSavedStudyDay = null;
    restoreDraft();
  }
  state.source = payload.source;
  state.snapshot = payload.snapshot;
  syncSelections();
  badge.textContent = payload.source === "github" ? "GitHub main" : "Local session";
  badge.title = payload.source === "github" ? "Saved to the configured repository" : "Local history lasts until the server restarts";
  badge.dataset.mode = payload.source;
}

async function refresh() {
  if (state.loading) return;
  state.loading = true;
  const revision = state.revision;
  try {
    const data = await request("/api/progress");
    if (revision !== state.revision) return;
    accept(data);
    if (state.pending.length) void syncPending();
  } catch (error) {
    state.loadError = error.message;
    if (state.source) notify(error.message);
    else {
      badge.textContent = "Source unavailable";
      badge.dataset.mode = "error";
    }
  } finally {
    state.loading = false;
    render();
  }
}

function change(command) {
  const next = latestChange.then(async () => {
    const result = await request("/api/changes", command);
    state.revision++;
    accept(result);
    return result.result;
  });
  latestChange = next.catch(() => {});
  return next;
}

function showDialog(title, markup) {
  document.querySelector("#detail-title").textContent = title;
  replaceMarkup(body, markup);
  if (!dialog.open) dialog.showModal();
  else if (!dialog.contains(document.activeElement)) dialog.querySelector('[data-action="close"]').focus();
}

function showOwner() {
  showDialog("Owner Access", `<form data-form="owner" class="editor-form">
    <label>Owner token<input type="password" name="token" autocomplete="off" required></label>
    <p class="form-error" role="alert"></p><button class="button button-primary" type="submit">Unlock Access</button></form>`);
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
      try {
        await change(command);
      } catch (error) {
        if (![400, 404, 409, 422].includes(error.status)) throw error;
        blocked.add(command.id);
        blockedMessage ||= error.message;
        continue;
      }
      setDraft(state.timer, state.pending.filter(row => row.id !== command.id));
      if (command.action === "session-save") state.lastSavedStudyDay = studyDay(command.segments.at(-1)[1] - 1);
    }
    state.pendingMessage = state.pending.length ? `Waiting to sync. ${blockedMessage}` : "";
    notify(page() === "timer" || deskDialog.open ? "" : state.pendingMessage || "Timer record saved.");
  } catch (error) {
    state.pendingMessage = error.status === 401
      ? "Waiting for owner access to sync."
      : `Waiting to sync. ${error.message}`;
    if (page() !== "timer" && !deskDialog.open) notify(state.pendingMessage);
  } finally {
    state.syncing = false;
    render();
  }
}

function startOrToggleSubject(targetSubjectId = state.subjectId) {
  if (state.timer.rest) return;
  const timer = structuredClone(state.timer);
  const now = Date.now();
  if (!timer.active) {
    if (!targetSubjectId) return;
    state.subjectId = targetSubjectId;
    state.lastSavedStudyDay = null;
    timer.active = {id: crypto.randomUUID(), subjectId: targetSubjectId, started: now, segments: []};
    timer.nextRest = 0;
    timer.recoveryReason = "";
    state.lastTickAt = now;
  } else if (timer.active.started === null) {
    timer.active.started = Math.max(now, timer.active.segments.at(-1)?.[1] ?? now);
    state.lastTickAt = now;
  } else {
    pause(timer, now);
    state.lastTickAt = null;
  }
  setDraft(timer);
  render();
}

function startSpark5() {
  const busy = Boolean(state.timer.active || state.timer.rest);
  if (busy || !state.subjectId) return;
  state.lastSavedStudyDay = null;
  const now = Date.now();
  const timer = {
    ...structuredClone(state.timer),
    preset: "spark5",
    nextRest: 0,
    recoveryReason: "",
    active: {id: crypto.randomUUID(), subjectId: state.subjectId, started: now, segments: []},
  };
  state.lastTickAt = now;
  setDraft(timer);
  notify("Spark 5 started. Open focus follows after 5 minutes.");
  render();
}

function nextRecovery(timer, totalMs) {
  const fixedRest = presetDurations(timer).rest;
  if (fixedRest > 0) return {nextRest: fixedRest, recoveryReason: ""};
  const autoMs = proportionalBreakMs(totalMs);
  if (!autoMs) return {nextRest: 0, recoveryReason: ""};
  const mins = Math.round(autoMs / 60000);
  return {nextRest: autoMs, recoveryReason: `${mins}m recovery break suggested after ${duration(Math.round(totalMs / 1000))} of focus.`};
}

function finishTimer(autoFinished = false) {
  if (!state.timer.active) return;
  const timer = structuredClone(state.timer);
  pause(timer, Date.now());
  const {id, subjectId, segments} = timer.active;
  const totalMs = elapsed(timer.active);
  Object.assign(timer, nextRecovery(timer, totalMs), {active: null});
  state.lastTickAt = null;
  const shouldSave = totalMs >= 1000 && segments.length > 0;
  const command = {action: "session-save", id, subjectId, segments, kind: "timer"};
  setDraft(timer, shouldSave ? [...state.pending, command] : state.pending);
  undertone.pause();
  if (!shouldSave) notify("Sessions under 1 second are not saved.");
  if (autoFinished) audio.chime();
  render();
  if (shouldSave) void syncPending();
}

function discardTimer() {
  if (!state.timer.active) return;
  const currentMs = activeElapsedMs(state.timer.active, Date.now());
  if (currentMs >= 60000) {
    showDialog("Discard active session?", `<form data-form="discard" class="editor-form">
      <p>Your active focus session (${clockText(Math.floor(currentMs / 1000))}) will be discarded without saving.</p>
      <p class="form-error" role="alert"></p>
      <div class="calendar-controls">
        <button type="button" class="button button-light" data-action="close" autofocus>Keep Studying</button>
        <button type="submit" class="button button-danger">Discard Session</button>
      </div></form>`);
    return;
  }
  discardTimerDraft();
  notify("Session draft discarded.");
  render();
}

function discardTimerDraft() {
  state.lastTickAt = null;
  setDraft({...state.timer, active: null});
  undertone.pause();
}

function startRest(manual = false, customMs = null) {
  if (state.timer.active || state.timer.rest) return;
  const timer = structuredClone(state.timer);
  const now = Date.now();
  const durationMs = customMs ?? (manual ? null : timer.nextRest);
  timer.rest = {id: crypto.randomUUID(), started: now, until: durationMs ? now + durationMs : null, kind: manual ? "manual" : "rest"};
  timer.nextRest = 0;
  timer.recoveryReason = "";
  setDraft(timer);
  render();
}

function endRest(autoFinished = false) {
  if (!state.timer.rest) return;
  const timer = structuredClone(state.timer);
  const record = closeRest(timer, Date.now());
  const nextPending = record ? [...state.pending, {action: "break-save", ...record}] : state.pending;
  setDraft(timer, nextPending);
  if (autoFinished) audio.chime();
  render();
  if (record) void syncPending();
}

function resolveIdleGap(mode) {
  const gap = state.idleGap;
  state.idleGap = null;
  if (!gap || !state.timer.active) return dialog.close();
  const timer = structuredClone(state.timer);
  if (mode === "discard") {
    timer.active = null;
    undertone.pause();
    notify("Focus session discarded.");
  } else if (mode === "keep") {
    timer.active.segments.push([gap.lastTickAt, gap.now]);
    notify("Full elapsed time kept. Resume when ready.");
  } else {
    notify("Session trimmed to before the idle gap.");
  }
  setDraft(timer);
  dialog.close();
  render();
}

function isOpenRunning() {
  const active = state.timer.active;
  const openEnded = state.timer.preset === "stopwatch" || state.timer.preset === "spark5";
  return Boolean(active) && active.started != null && openEnded;
}

function checkOpenEndedIdle(now) {
  if (!isOpenRunning()) return false;
  const gap = detectIdleGap(state.lastTickAt, now);
  state.lastTickAt = now;
  if (!gap) return false;
  const timer = structuredClone(state.timer);
  pause(timer, gap.lastTickAt);
  setDraft(timer);
  state.lastTickAt = null;
  state.idleGap = gap;
  render();
  showDialog("Recovery Pulse: Idle Gap Detected", idleGapForm(gap));
  return true;
}

function advanceStudyDay(now) {
  const day = studyDay(now);
  if (day === state.today) return;
  if (state.calendarDay === state.today) state.calendarDay = day;
  state.today = day;
  render();
}

function setAllText(selector, value) {
  for (const el of document.querySelectorAll(selector)) el.textContent = value;
}

function updateHaloRing(now) {
  const ring = deskBody.querySelector("[data-halo-ring]");
  if (!ring) return;
  const goalSec = (state.snapshot.settings?.dailyGoalMinutes ?? 240) * 60;
  const todaySec = studyFor(state.snapshot, state.today).durationSeconds;
  const ratio = haloRatio(state.timer, todaySec, goalSec, now);
  ring.setAttribute("stroke-dashoffset", (HALO_CIRCUMFERENCE * (1 - ratio)).toFixed(2));
}

function updateOledDrift(now) {
  const oledOpen = deskDialog.open && state.preferences.deskFace === "oled";
  const minute = Math.floor(now / 60000);
  if (!oledOpen || minute === state.lastDriftMinute) return;
  state.lastDriftMinute = minute;
  const drift = oledDriftOffset(minute);
  const wrap = deskBody.querySelector(".desk-digits-wrap");
  if (!wrap) return;
  wrap.style.setProperty("--drift-x", `${drift.x}px`);
  wrap.style.setProperty("--drift-y", `${drift.y}px`);
}

function updateLiveClocks(reading, now) {
  const formatted = clockText(reading.seconds);
  const [hh, mm, ss] = formatted.split(":");
  setAllText("[data-timer-clock]", formatted);
  setAllText("[data-clock-h]", hh);
  setAllText("[data-clock-m]", mm);
  setAllText("[data-clock-s]", ss);
  updateHaloRing(now);
  updateOledDrift(now);
}

function handleSparkIgnition(reading) {
  const id = state.timer.active?.id;
  const newlyIgnited = reading.sparkPhase === "ignited" && Boolean(id);
  if (!newlyIgnited || state.sparkChimedId === id) return;
  state.sparkChimedId = id;
  audio.chime();
  notify("Spark 5 finished. Open focus is running.");
  const statusEl = content.querySelector("[data-timer-status]");
  if (statusEl) statusEl.textContent = timerStatus(state.timer, reading);
  renderDesk();
}

function tick() {
  const now = Date.now();
  advanceStudyDay(now);
  if (checkOpenEndedIdle(now)) return;
  const reading = timerReading(state.timer, now);
  try {
    if (reading.done && state.timer.rest) endRest(true);
    else if (reading.done) finishTimer(true);
  } catch (error) {
    notify(`Could not save timer state. ${error.message}`);
    return;
  }
  if (reading.done) return;
  handleSparkIgnition(reading);
  updateLiveClocks(reading, now);
}

function calendar(date, {keepPicker = false} = {}) {
  const onCalendar = page() === "calendar";
  const pickerWasOpen = state.calendarPickerOpen;
  state.calendarDay = date;
  if (!keepPicker) state.calendarPickerOpen = false;
  if (deskDialog.open) deskDialog.close();
  const url = new URL(location.href);
  url.searchParams.delete("hari");
  url.searchParams.set("day", date);
  url.hash = "calendar";
  if (onCalendar) history.replaceState(history.state, "", url);
  else history.pushState(history.state, "", url);
  render();
  if (!onCalendar) {
    content.focus({preventScroll: true});
    window.scrollTo(0, 0);
    return;
  }
  if (keepPicker) return;
  const toggle = content.querySelector('[data-action="calendar-picker"]');
  if (pickerWasOpen && toggle?.getClientRects().length) toggle.focus();
  else content.querySelector(`[data-action="calendar-day"][data-day="${CSS.escape(date)}"]`)?.focus({preventScroll: true});
}

async function showConsent(action, id) {
  const {token, name} = await request("/api/confirmation", {action, id});
  const titles = {
    "subject-archive": "Archive Subject",
    "subject-restore": "Restore Subject",
    "subject-delete": "Permanently Delete Subject",
  };
  showDialog(titles[action], consentForm(action, id, name, token));
  body.querySelector('[data-action="close"]')?.focus();
}

function openTheme() {
  state.themeDraft = structuredClone(state.preferences);
  showDialog("Customize Appearance", themeForm(state.themeDraft));
}

function moveCard(id, direction) {
  const order = state.themeDraft.order;
  const index = order.indexOf(id);
  const other = index + direction;
  const inRange = other >= 0 && other < order.length;
  if (index < 0 || !inRange) return;
  [order[index], order[other]] = [order[other], order[index]];
  showDialog("Customize Appearance", themeForm(state.themeDraft));
  render();
}

function showSession(id) {
  const session = state.snapshot.sessions.find(row => row.id === id);
  showDialog(session ? "Edit Session" : "Add Manual Session", sessionForm(state.snapshot, state.subjectId, state.calendarDay, session));
}

function showTask(id) {
  const task = (state.snapshot.tasks ?? []).find(row => row.id === id);
  showDialog(task ? "Edit Task" : "Add Study Task", taskForm(state.snapshot, state.subjectId, state.calendarDay, task));
}

function showDday(id) {
  const dday = (state.snapshot.ddays ?? []).find(row => row.id === id);
  showDialog(dday ? "Edit D-Day Target" : "Add D-Day Target", ddayForm(dday, state.today));
}

function downloadCapsule() {
  const arc = (state.snapshot.seasons ?? []).find(row => row.id === state.arcId) ?? null;
  const svg = capsuleSvg(buildFocusCapsule(state.snapshot, state.today, state.capsuleScope, arc));
  const blob = new Blob([svg], {type: "image/svg+xml;charset=utf-8"});
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `focusroom-capsule-${state.today}.svg`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function runOwnerMutation(command, closeAfter = false) {
  await change(command);
  if (closeAfter && dialog.open) dialog.close();
  render();
}

function showSubjectManagement(id) {
  const subject = findSubject(state.snapshot, id);
  if (subject) showDialog(subject.name, subjectManagementMarkup(state.snapshot, state, subject));
}

async function moveSubject(id, direction) {
  await runOwnerMutation({action: "subject-move", id, direction});
  showSubjectManagement(id);
}

const actions = {
  skip: () => content.focus(),
  about: () => showDialog("UTBK Import Guide", helpMarkup()),
  owner: showOwner,
  close: () => dialog.close(),
  refresh,
  "sync-pending": syncPending,
  "timer-toggle": () => startOrToggleSubject(),
  "spark-start": startSpark5,
  "timer-finish": () => finishTimer(false),
  "timer-discard": discardTimer,
  "start-rest": () => startRest(false),
  "manual-rest": () => startRest(true),
  "pulse-rest": button => startRest(false, Number(button.dataset.minutes) * 60000),
  "end-rest": () => endRest(false),
  "idle-trim": () => resolveIdleGap("trim"),
  "idle-keep": () => resolveIdleGap("keep"),
  "idle-discard": () => resolveIdleGap("discard"),
  "subject-play": button => startOrToggleSubject(button.dataset.id),
  "desk-open": () => {
    if (deskDialog.open) return;
    renderDesk();
    deskDialog.showModal();
    void undertone.load();
  },
  "desk-close": () => { if (deskDialog.open) deskDialog.close(); },
  "undertone-toggle": () => undertone.toggle(),
  "undertone-pause": button => {
    undertone.pause();
    if (button === document.activeElement) content.focus({preventScroll: true});
  },
  "desk-face": button => {
    state.preferences = settings({...state.preferences, deskFace: button.dataset.face});
    saveLocal(preferenceKey, state.preferences);
    renderDesk();
  },
  "custom-timer": () => showDialog("Custom Pomodoro Durations", customTimerForm(state.preferences)),
  "timer-preset": button => {
    const running = state.timer.active || state.timer.rest;
    if (!Object.hasOwn(presets, button.dataset.preset) || running) return;
    setDraft({...state.timer, preset: button.dataset.preset, nextRest: 0, recoveryReason: ""});
    render();
    content.querySelector(`[data-preset="${button.dataset.preset}"]`)?.focus();
  },
  "subject-create": () => showDialog("Add Subject", subjectForm()),
  "subject-manage": button => showSubjectManagement(button.dataset.id),
  "subject-edit": button => showDialog("Edit Subject", subjectForm(findSubject(state.snapshot, button.dataset.id))),
  "subject-up": button => moveSubject(button.dataset.id, "up"),
  "subject-down": button => moveSubject(button.dataset.id, "down"),
  "subject-archive": button => showConsent("subject-archive", button.dataset.id),
  "subject-restore": button => showConsent("subject-restore", button.dataset.id),
  "subject-delete": button => showConsent("subject-delete", button.dataset.id),
  "mastery-open": button => {
    state.masterySubjectId = button.dataset.id;
    if (dialog.open) dialog.close();
    location.hash = "progress";
    render();
  },
  "syllabus-create": button => showDialog(
    button.dataset.parentId ? "Add Subtopic" : "Add Chapter",
    syllabusForm(state.snapshot, button.dataset.subjectId, null, button.dataset.parentId || null),
  ),
  "syllabus-edit": button => {
    const node = (state.snapshot.syllabus ?? []).find(row => row.id === button.dataset.id);
    if (node) showDialog("Edit Syllabus Item", syllabusForm(state.snapshot, node.subjectId, node));
  },
  "syllabus-cycle": button => runOwnerMutation({action: "syllabus-cycle", id: button.dataset.id}),
  "syllabus-delete": button => runOwnerMutation({action: "syllabus-delete", id: button.dataset.id}),
  "arcs-manage": () => showDialog("Focus Arcs", renderArcsDialog(state.snapshot, state)),
  "arc-create": () => showDialog("New Focus Arc", arcForm(null, state.today)),
  "arc-edit": button => {
    const arc = (state.snapshot.seasons ?? []).find(row => row.id === button.dataset.id);
    if (arc) showDialog("Edit Focus Arc", arcForm(arc, state.today));
  },
  "arc-delete": async button => {
    await change({action: "season-delete", id: button.dataset.id});
    showDialog("Focus Arcs", renderArcsDialog(state.snapshot, state));
    render();
  },
  "pace-echo-toggle": () => {
    state.preferences = settings({...state.preferences, paceEcho: !state.preferences.paceEcho});
    saveLocal(preferenceKey, state.preferences);
    render();
  },
  "capsule-open": () => showDialog("Focus Capsule", renderFocusCapsule(state.snapshot, state)),
  "capsule-scope": button => {
    state.capsuleScope = button.dataset.scope;
    showDialog("Focus Capsule", renderFocusCapsule(state.snapshot, state));
  },
  "capsule-download": downloadCapsule,
  "calendar-day": button => calendar(button.dataset.day),
  "calendar-picker": () => {
    state.calendarPickerOpen = !state.calendarPickerOpen;
    render();
  },
  "previous-month": () => calendar(shiftMonth(state.calendarDay, -1), {keepPicker: true}),
  "next-month": () => calendar(shiftMonth(state.calendarDay, 1), {keepPicker: true}),
  "this-week": () => calendar(state.today),
  "dayoff-toggle": button => runOwnerMutation({action: "dayoff-toggle", date: button.dataset.day}),
  "session-create": () => showSession(),
  "session-detail": button => {
    const markup = sessionDetailMarkup(state.snapshot, state.calendarDay, button.dataset.id);
    if (markup) showDialog("Study Session", markup);
  },
  "session-edit": button => showSession(button.dataset.id),
  "session-delete": button => runOwnerMutation({action: "session-delete", id: button.dataset.id}, true),
  "task-create": () => showTask(),
  "task-edit": button => showTask(button.dataset.id),
  "task-toggle": button => runOwnerMutation({action: "task-toggle", id: button.dataset.id}),
  "task-delete": button => runOwnerMutation({action: "task-delete", id: button.dataset.id}),
  "dday-create": button => showDday(button.dataset.id),
  "dday-delete": button => runOwnerMutation({action: "dday-delete", id: button.dataset.id}, true),
  "goal-edit": () => showDialog("Daily Goal & Streak", goalForm(state.snapshot.settings)),
  attempt: button => {
    const row = state.snapshot.practice.find(item => item.id === button.dataset.id);
    if (row) showDialog(row.title, attemptDetail(state.snapshot, row));
  },
  theme: openTheme,
  "card-up": button => moveCard(button.dataset.id, -1),
  "card-down": button => moveCard(button.dataset.id, 1),
  "theme-reset": () => {
    state.themeDraft = defaultPreferences();
    applyTheme(state.themeDraft);
    showDialog("Customize Appearance", themeForm(state.themeDraft));
    render();
  },
};

function saveSubject(form, fields) {
  const id = form.dataset.id;
  return change({action: id ? "subject-update" : "subject-create", id: id || crypto.randomUUID(), name: fields.name, color: fields.color});
}

function saveSessionForm(form, fields) {
  const id = form.dataset.id;
  const minutes = Number(fields.minutes);
  const session = state.snapshot.sessions.find(row => row.id === id);
  if (session) {
    const original = sessionDefaults(session, state.calendarDay);
    if (fields.date === original.localDate && fields.startTime === original.startTime && minutes === Number(original.minutes)) {
      return change({action: "session-edit", id, subjectId: fields.subjectId, preserveTime: true});
    }
  }
  if (!fields.startTime) throw new Error("Enter a start time to change the recorded time.");
  const at = studyTimestamp(fields.date, fields.startTime);
  const end = at + Math.round(minutes * 60000);
  return change({
    action: id ? "session-edit" : "session-save",
    id: id || crypto.randomUUID(),
    subjectId: fields.subjectId,
    kind: "manual",
    segments: [[at, end]],
  });
}

function saveConsent(form, fields) {
  const command = {action: form.dataset.actionName, id: form.dataset.id, consent: fields.consent};
  if (command.action === "subject-delete") command.confirmName = fields.confirmName;
  return change(command);
}

const formActions = {
  subject: saveSubject,
  session: saveSessionForm,
  consent: saveConsent,
  discard: () => {
    discardTimerDraft();
    notify("Focus session discarded.");
  },
  task: (form, fields) => change({
    action: "task-save", id: form.dataset.id || crypto.randomUUID(),
    title: fields.title, subjectId: fields.subjectId || null, date: fields.date, status: fields.status,
  }),
  syllabus: (form, fields) => change({
    action: "syllabus-save", id: form.dataset.id || crypto.randomUUID(),
    subjectId: form.dataset.subjectId, parentId: fields.parentId || null,
    title: fields.title, stage: fields.stage,
  }),
  arc: (form, fields) => change({
    action: "season-save", id: form.dataset.id || crypto.randomUUID(),
    name: fields.name, startDate: fields.startDate, endDate: fields.endDate || null, active: fields.active === "on",
  }),
  dday: (form, fields) => change({
    action: "dday-save", id: form.dataset.id || crypto.randomUUID(), title: fields.title, date: fields.date,
  }),
  goal: (_, fields) => change({
    action: "goal-update", dailyGoalMinutes: Number(fields.dailyGoalMinutes), streakMinMinutes: Number(fields.streakMinMinutes),
  }),
  "custom-timer": (_, fields) => {
    state.preferences = settings({...state.preferences, customWork: Number(fields.customWork), customRest: Number(fields.customRest)});
    saveLocal(preferenceKey, state.preferences);
    setDraft({...state.timer, preset: "custom", customWork: state.preferences.customWork, customRest: state.preferences.customRest});
  },
  theme: () => {
    saveLocal(preferenceKey, state.themeDraft);
    state.preferences = state.themeDraft;
  },
  owner: async (_, fields) => {
    const previous = state.token;
    state.token = fields.token.trim();
    try {
      await request("/api/owner", {});
    } catch (error) {
      state.token = previous;
      throw error;
    }
    if (state.pending.length) void syncPending();
  },
};

document.addEventListener("click", async event => {
  const button = event.target.closest("[data-action]");
  if (!button || button.disabled) return;
  if (button.dataset.action === "skip") event.preventDefault();
  try {
    if (Object.hasOwn(actions, button.dataset.action)) await actions[button.dataset.action](button);
  } catch (error) {
    notify(error.message);
  }
});

document.addEventListener("submit", async event => {
  const form = event.target;
  if (!Object.hasOwn(formActions, form.dataset.form)) return;
  event.preventDefault();
  const submit = event.submitter;
  if (submit?.disabled) return;
  if (submit) submit.disabled = true;
  const fields = Object.fromEntries(new FormData(form));
  try {
    await formActions[form.dataset.form](form, fields);
    dialog.close();
    render();
  } catch (error) {
    form.querySelector(".form-error").textContent = error.message;
  } finally {
    if (submit) submit.disabled = false;
  }
});

const controlHandlers = {
  subject: value => { state.subjectId = value; render(); },
  "mastery-subject": value => { state.masterySubjectId = value; render(); },
  arc: value => { state.arcId = value; render(); },
  noise: value => {
    if (value !== "off") undertone.pause();
    state.preferences = settings({...state.preferences, noise: value});
    saveLocal(preferenceKey, state.preferences);
    audio.setNoise(state.preferences.noise);
  },
  "undertone-category": value => undertone.select(value),
  "undertone-volume": value => undertone.setVolume(Number(value) / 100),
  period: value => { state.period = value; render(); content.querySelector('[data-control="period"]')?.focus(); },
  filter: value => { state.filter = value; render(); content.querySelector('[data-control="filter"]')?.focus(); },
};

document.addEventListener("change", event => {
  const input = event.target;
  const control = input.dataset.control;
  if (Object.hasOwn(controlHandlers, control)) controlHandlers[control](input.value);
  if (input.form?.dataset.form === "theme") {
    state.themeDraft = settings({...state.themeDraft, [input.name]: input.value});
    applyTheme(state.themeDraft);
  }
});

dialog.addEventListener("close", () => {
  if (state.themeDraft) {
    state.themeDraft = null;
    applyTheme(state.preferences);
    render();
  }
});

deskDialog.addEventListener("close", () => {
  if (page() === "timer") content.querySelector('[data-action="desk-open"]')?.focus({preventScroll: true});
});
function renderLocation() {
  const nextPage = page();
  const changingPage = renderedPage !== nextPage;
  if (nextPage === "calendar") state.calendarDay = dateFromLocation() ?? state.today;
  render();
  if (changingPage) window.scrollTo(0, 0);
}

window.addEventListener("hashchange", renderLocation);
window.addEventListener("popstate", renderLocation);
window.addEventListener("online", syncPending);
window.addEventListener("storage", event => {
  if (state.scope && event.key === draftKey()) {
    restoreDraft();
    render();
  }
});
setInterval(tick, 250);

applyTheme(state.preferences);
render();
void refresh();
