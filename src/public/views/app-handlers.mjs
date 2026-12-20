import {dateLabel, shiftDay, shiftMonth} from "../../shared/data.mjs";
import {findSubject} from "../../shared/model.mjs";
import {historySlice} from "./views.mjs";
import {arcDateSpan, buildFocusCapsule, capsuleSvg, dateInSpan} from "../core/insights.mjs";
import {presets} from "../core/timer.mjs";
import {removePendingEntry, replacePendingSession} from "../core/timer-session.mjs";
import {
  buildDeleteCommand, buildOwnerCommand, buildPendingSessionPatch, buildPracticeResultCommand, buildSessionCommand,
  escapeAttr, parseCustomTimerFields,
} from "../core/app-forms.mjs";
import {
  attemptDetail, consentForm, customTimerForm, ddayForm, goalForm,
  ownerForm, pendingSessionForm, practiceResultForm, sessionForm, subjectForm, subjectManagementMarkup,
  taskForm,
} from "./views.mjs";
import {sessionDetailMarkup} from "./planner-views.mjs";
import {arcForm, renderArcsDialog, renderFocusCapsule, syllabusForm} from "./insights-views.mjs";
import {openRecovery} from "../core/recovery.mjs";
import {flushClientState, createUserBackup} from "../core/client-state.mjs";
import {loadOwnedOddTopics, saveFocusSubjectMapping} from "../core/odd-bridge.mjs";

export function createAppHandlers(ctx) {
  const {
    doc, win, loc, hist, ui, state, randomId, page, render, refresh, request, storage, getSnapshotIndex = () => null,
    issueConfirmation, verifyOwner, signIn, signUp, setAuthMode, signOut,
    change, syncPending, setDraft, savePref, notify, showDialog, openSettings,
    selectTimerSubject, startOrToggleSubject, startSpark5,
    finishTimer, discardTimer, discardTimerDraft, startRest, endRest, resolveIdleGap,
  } = ctx;

  const renderMastery = ctx.renderMastery ?? render;
  const currentArcLabel = () => {
    const raw = state.settings?.arcLabel;
    return typeof raw === "string" && raw.trim() ? raw.trim() : "Focus arc";
  };

  function historyPage(delta = 0) {
    const pageNum = delta ? historySlice(state.snapshot, state, getSnapshotIndex()).page + delta : 0;
    state.historyPage = Math.max(0, pageNum);
    state.historyAnchor = null;
    render();
  }

  function calendar(date, {keepPicker = false, section} = {}) {
    const onCalendar = page() === "calendar";
    const pickerWasOpen = state.calendarPickerOpen;
    state.calendarDay = date;
    if (!keepPicker) state.calendarPickerOpen = false;
    const url = new URL(loc.href);
    url.searchParams.set("day", date);
    url.hash = "calendar";
    (onCalendar ? hist?.replaceState : hist?.pushState)?.call(hist, hist.state, "", url);
    render();
    if (section === "plan") {
      const heading = ui.content.querySelector?.("#calendar-plan-heading");
      if (heading) {
        heading.focus({preventScroll: true});
        heading.scrollIntoView({block: "center"});
        return;
      }
    }
    if (!onCalendar) {
      ui.content.focus?.({preventScroll: true});
      if (ui.content && typeof ui.content.scrollTop === "number") ui.content.scrollTop = 0;
      win.scrollTo?.(0, 0);
      return;
    }
    if (keepPicker) return;
    const toggle = ui.content.querySelector?.('[data-action="calendar-picker"]');
    if (pickerWasOpen && (toggle?.getClientRects?.().length ?? 0) > 0) toggle.focus?.();
    else ui.content.querySelector?.(`[data-action="calendar-day"][data-day="${escapeAttr(date)}"]`)?.focus?.({preventScroll: true});
  }

  async function showConsent(action, id) {
    const {token, name} = issueConfirmation
      ? await issueConfirmation(action, id)
      : await request("/api/confirmation", {action, id});
    const titles = {"subject-archive": "Archive subject", "subject-restore": "Restore subject", "subject-delete": "Delete subject permanently"};
    showDialog(titles[action], consentForm(action, id, name, token));
    ui.body.querySelector?.('[data-action="close"]')?.focus?.();
  }

  async function runOwnerMutation(command, closeAfter = false) {
    await change(command);
    if (closeAfter && ui.dialog.open) ui.dialog.close?.();
    render();
  }

  let openCapsule;
  const currentHistory = () => ({data: state.snapshot, index: getSnapshotIndex()});
  const details = view => ctx.dialogHistory ? ctx.dialogHistory(view) : currentHistory();

  async function showArcs() {
    const {data, index} = await details("arcs");
    showDialog(`${currentArcLabel()}s`, renderArcsDialog(data, state, index));
  }

  function displayCapsule() {
    const {data, index} = openCapsule ?? currentHistory();
    showDialog("Focus capsule", renderFocusCapsule(data, state, index));
  }

  function downloadCapsule() {
    const {data, index} = openCapsule ?? currentHistory();
    const arc = (data.seasons ?? []).find(row => row.id === state.arcId) ?? null;
    const accent = state.preferences?.accent ?? "spruce";
    const svg = capsuleSvg(buildFocusCapsule(data, state.today, state.capsuleScope, arc, index, state.settings), accent);
    const url = URL.createObjectURL(new Blob([svg], {type: "image/svg+xml;charset=utf-8"}));
    const link = doc.createElement("a");
    link.href = url;
    link.download = `focus-capsule-${state.today}.svg`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const radioActions = {};

  const timerActions = {
    skip: () => ui.content.focus?.(),
    "practice-add": () => showDialog("Add result", practiceResultForm(state.snapshot, {
      id: randomId(), date: state.today, subjectId: page() === "progress" ? state.filter : null,
    })),
    owner: () => showDialog("Owner access", ownerForm(Boolean(state.token))),
    "account-signout": async () => { await signOut?.(); },
    "auth-mode": el => setAuthMode?.(el.dataset.mode),
    "toggle-password": el => {
      const wrap = el.closest?.(".password-field");
      const input = wrap?.querySelector?.("input");
      if (!input) return;
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      el.setAttribute("aria-pressed", show ? "true" : "false");
      el.setAttribute("aria-label", show ? "Hide password" : "Show password");
      const use = el.querySelector?.("use");
      use?.setAttribute?.("href", `/icons.svg#${show ? "eye-off" : "eye"}`);
    },
    close: el => {
      const dialog = el?.closest?.("dialog") ?? ui.dialog;
      dialog?.close?.();
    },
    refresh, "sync-pending": syncPending,
    "pending-edit": el => {
      const cmd = state.pending.find(row => row.id === el.dataset.id && row.action === "session-save");
      if (cmd) showDialog("Edit pending session", pendingSessionForm(state.snapshot, cmd, state.today));
    },
    "pending-discard": el => {
      if (win.confirm && !win.confirm("Discard this unsaved record permanently?")) return;
      delete state.pendingErrors[el.dataset.id];
      const nextPending = removePendingEntry(state.pending, el.dataset.id);
      if (!nextPending.length) state.pendingMessage = "";
      setDraft(state.timer, nextPending, {syncRemote: !nextPending.length});
      if (ui.dialog?.open) ui.dialog.close?.();
      notify("Pending record discarded.");
      render();
    },
    "timer-toggle": () => startOrToggleSubject(), "spark-start": startSpark5,
    "focus-topic-confirm": async () => {
      const selected = findSubject(state.snapshot, state.subjectId);
      if (!selected || selected.archived || state.timer.active) return;
      const session = storage ? (() => { try { return JSON.parse(storage.getItem?.("focus:session") ?? "null"); } catch { return null; } })() : null;
      const ownerId = globalThis.focusSession?.user?.id ?? session?.user?.id ?? null;
      if (!ownerId || !await saveFocusSubjectMapping(ownerId, state.focusHandoff?.topicId, selected.id, storage)) {
        throw new Error(state.locale === "id" ? "Pemetaan subjek tidak dapat disimpan." : "Could not save this subject mapping.");
      }
      state.focusSubjectConfirmed = true;
      notify(state.locale === "id"
        ? `Siap belajar · ${selected.name}`
        : `Ready to study · ${selected.name}`);
      render();
    },
    "focus-topic-cancel": () => {
      state.focusHandoff = null;
      state.focusSubjectConfirmed = false;
      render();
    },
    "timer-finish": () => finishTimer(false), "timer-discard": discardTimer,
    "start-rest": () => startRest(false), "manual-rest": () => startRest(true),
    "pulse-rest": el => startRest(false, Number(el.dataset.minutes) * 60000), "end-rest": () => endRest(false),
    "idle-trim": () => resolveIdleGap("trim"), "idle-keep": () => resolveIdleGap("keep"), "idle-discard": () => resolveIdleGap("discard"),
    "subject-play": el => startOrToggleSubject(el.dataset.id),
    "custom-timer": () => showDialog("Custom timer durations", customTimerForm(state.preferences)),
    "timer-preset": el => {
      const presetId = el.dataset.preset;
      const isBuiltIn = Object.hasOwn(presets, presetId);
      const isCustom = Array.isArray(state.settings?.timerPresets) && state.settings.timerPresets.some(p => p?.id === presetId);
      if ((!isBuiltIn && !isCustom) || state.timer.active || state.timer.rest) return;
      setDraft({...state.timer, preset: presetId, nextRest: 0, recoveryReason: ""});
      render();
      ui.content.querySelector?.(".mode-picker summary")?.focus?.();
    },
  };

  async function editTask(el, task) {
    const topics = globalThis.focusSession ? await loadOwnedOddTopics({storage, fetch: win?.fetch?.bind(win)}).catch(() => []) : [];
    const defaultEstimate = state.settings?.defaultTaskEstimateMinutes ?? null;
    showDialog(task ? "Edit task" : "Add study task", taskForm(state.snapshot, el?.dataset?.subjectId || state.subjectId, el?.dataset?.day || state.calendarDay, task, topics, defaultEstimate));
  }

  const catalogAndPlannerActions = {
    "restore-backup": () => openRecovery(() => state.pending.length || state.timer.active || state.timer.rest || state.syncing),
    "subject-create": () => showDialog("Add subject", subjectForm()),
    "subject-manage": el => { const s = findSubject(state.snapshot, el.dataset.id); if (s) showDialog(s.name, subjectManagementMarkup(state.snapshot, state, s)); },
    "subject-pin": async el => {
      const pinned = el.getAttribute("aria-pressed") !== "true";
      await runOwnerMutation({action: "subject-pin", id: el.dataset.id, pinned});
      notify(pinned ? "Subject pinned." : "Subject unpinned.");
    },
    "subject-edit": el => showDialog("Edit subject", subjectForm(findSubject(state.snapshot, el.dataset.id))),
    "subject-up": async el => { await runOwnerMutation({action: "subject-move", id: el.dataset.id, direction: "up"}); catalogAndPlannerActions["subject-manage"](el); },
    "subject-down": async el => { await runOwnerMutation({action: "subject-move", id: el.dataset.id, direction: "down"}); catalogAndPlannerActions["subject-manage"](el); },
    "subject-archive": el => showConsent("subject-archive", el.dataset.id),
    "subject-restore": el => showConsent("subject-restore", el.dataset.id),
    "subject-delete": el => showConsent("subject-delete", el.dataset.id),
    "mastery-open": el => { state.masterySubjectId = el.dataset.id; if (ui.dialog.open) ui.dialog.close?.(); loc.hash = "progress"; render(); },
    "syllabus-create": el => showDialog(el.dataset.parentId ? "Add subtopic" : "Add chapter", syllabusForm(state.snapshot, el.dataset.subjectId, null, el.dataset.parentId || null)),
    "syllabus-edit": async el => {
      const n = (state.snapshot.syllabus ?? []).find(r => r.id === el.dataset.id);
      if (!n) return;
      const session = storage ? (() => { try { return JSON.parse(storage.getItem?.("focus:session") ?? "null"); } catch { return null; } })() : null;
      const ownerId = globalThis.focusSession?.user?.id ?? session?.user?.id ?? null;
      const oddTopics = await loadOwnedOddTopics({storage, ownerId, fetch: win?.fetch?.bind(win)});
      showDialog(state.locale === "id" ? "Edit item silabus" : "Edit syllabus item", syllabusForm(state.snapshot, n.subjectId, n, null, state.locale, oddTopics));
    },
    "syllabus-cycle": el => runOwnerMutation({action: "syllabus-cycle", id: el.dataset.id}),
    "syllabus-delete": el => runOwnerMutation({action: "syllabus-delete", id: el.dataset.id}),
    "chapter-toggle": el => {
      if (!(state.collapsedChapters instanceof Set)) state.collapsedChapters = new Set();
      const id = el.dataset.id;
      if (state.collapsedChapters.has(id)) state.collapsedChapters.delete(id);
      else state.collapsedChapters.add(id);
      renderMastery();
    },
    "history-older": () => historyPage(1),
    "history-newer": () => historyPage(-1),
    "history-clear": () => { state.historyMonth = ""; historyPage(); },
    "arcs-manage": showArcs,
    "arc-create": () => showDialog(`New ${currentArcLabel()}`, arcForm(null, state.today, currentArcLabel())),
    "arc-edit": el => { const a = (state.snapshot.seasons ?? []).find(r => r.id === el.dataset.id); if (a) showDialog(`Edit ${currentArcLabel()}`, arcForm(a, state.today, currentArcLabel())); },
    "arc-delete": async el => { await change({action: "season-delete", id: el.dataset.id}); render(); await showArcs(); },
    "pace-echo-toggle": () => { savePref({paceEcho: !state.preferences.paceEcho}); render(); },
    "stats-prev": () => { state.statsOffset = (state.statsOffset ?? 0) - 1; render(); },
    "stats-next": () => { state.statsOffset = Math.min(0, (state.statsOffset ?? 0) + 1); render(); },
    "capsule-open": async () => { openCapsule = await details("capsule"); displayCapsule(); },
    "capsule-scope": el => { state.capsuleScope = el.dataset.scope; displayCapsule(); },
    "capsule-download": downloadCapsule,
    "calendar-view": el => {
      state.calendarView = el.dataset.calendarView === "week" ? "week" : "day";
      render();
    },
    "calendar-day": el => {
      if (state.calendarView === "week" && el.closest?.(".week-calendar")) {
        state.calendarView = "day";
      }
      calendar(el.dataset.day, {section: el.dataset.calendarSection});
    },
    "previous-day": () => calendar(shiftDay(state.calendarDay ?? state.today, -1)),
    "next-day": () => calendar(shiftDay(state.calendarDay ?? state.today, 1)),
    "calendar-picker": () => { state.calendarPickerOpen = !state.calendarPickerOpen; render(); },
    "previous-month": () => calendar(shiftMonth(state.calendarDay, -1), {keepPicker: true}),
    "next-month": () => calendar(shiftMonth(state.calendarDay, 1), {keepPicker: true}),
    "this-week": () => calendar(state.today),
    "dayoff-toggle": el => runOwnerMutation({action: "dayoff-toggle", date: el.dataset.day}),
    "break-delete": el => runOwnerMutation({action: "break-delete", id: el.dataset.id}),
    "session-create": () => showDialog("Add study session", sessionForm(state.snapshot, state.subjectId, state.calendarDay, null)),
    "session-detail": el => { const m = sessionDetailMarkup(state.snapshot, state.calendarDay, el.dataset.id, getSnapshotIndex(), state.settings); if (m) showDialog("Session details", m); },
    "session-edit": el => { const s = state.snapshot.sessions.find(r => r.id === el.dataset.id); showDialog(s ? "Edit session" : "Add study session", sessionForm(state.snapshot, state.subjectId, state.calendarDay, s)); },
    "session-delete": el => runOwnerMutation({action: "session-delete", id: el.dataset.id}, true),
    "task-create": el => editTask(el, null),
    "task-edit": el => editTask(el, state.snapshot.tasks.find(r => r.id === el.dataset.id)),
    "task-reschedule": async el => {
      if (el.hasAttribute("aria-disabled")) return;
      const {id, day: fromDate} = el.dataset;
      if (fromDate !== state.today) {
        notify("Move to tomorrow is available for tasks on the current study day.", true);
        return;
      }
      const date = shiftDay(state.today, 1);
      el.setAttribute("aria-disabled", "true");
      try {
        await change({action: "task-reschedule", id, fromDate, date});
        const hadFocus = doc.activeElement === el;
        render();
        if (hadFocus) ui.content.querySelector?.('.tasks-panel [data-action="task-create"]')?.focus?.({preventScroll: true});
        notify(`Task moved to tomorrow (${dateLabel(date)}).`, true);
      } catch (error) {
        if (error.status === 404 || error.status === 409) await refresh();
        throw error;
      } finally {
        el.removeAttribute("aria-disabled");
      }
    },
    "task-toggle": el => runOwnerMutation({action: "task-toggle", id: el.dataset.id, ...(el.dataset.status && {status: el.dataset.status})}),
    "task-delete": el => runOwnerMutation({action: "task-delete", id: el.dataset.id}),
    "dday-create": el => { const d = (state.snapshot.ddays ?? []).find(r => r.id === el.dataset.id); showDialog(d ? "Edit D-Day target" : "Add D-Day target", ddayForm(d, state.today)); },
    "dday-delete": el => runOwnerMutation({action: "dday-delete", id: el.dataset.id}, true),
    "goal-edit": () => showDialog("Daily goal and streak", goalForm(state.snapshot.settings)),
    attempt: el => { const r = state.snapshot.practice.find(i => i.id === el.dataset.id); if (r) showDialog(r.title, attemptDetail(state.snapshot, r)); },
    "backup-db": async () => {
      try {
        const result = await createUserBackup("full", "Focus manual backup");
        notify(`Database backup saved (${String(result.checksum ?? "").slice(0, 10)}).`, true);
      } catch (err) {
        notify(err?.message || "Could not create database backup.", true);
      }
    },
    "shortcuts-open": () => {
      if (ui.dialog?.open) ui.dialog.close?.();
      if (ui.shortcutsDialog && !ui.shortcutsDialog.open) ui.shortcutsDialog.showModal?.();
    },
    "theme": el => {
      if (ui.dialog?.open) ui.dialog.close?.();
      openSettings?.(el?.dataset?.section || null);
    },
  };

  const actions = {...timerActions, ...catalogAndPlannerActions};

  const formActions = {
    "practice-save": async (form, fields) => {
      const {subjectId, id} = await change(buildPracticeResultCommand(form, fields));
      state.historyAnchor = id;
      state.historyPage = 0;
      state.historyMonth = "";
      if (state.filter !== "all" && state.filter !== subjectId) state.filter = "all";
      const arc = (state.snapshot.seasons ?? []).find(row => row.id === state.arcId);
      if (arc && !dateInSpan(arcDateSpan(arc, state.today), fields.date)) state.arcId = "all";
      if (page() !== "progress") {
        const url = new URL(loc.href);
        url.hash = "progress";
        hist?.pushState?.(hist.state, "", url);
      }
      notify("Result saved.");
    },
    subject: (form, fields) => change(buildOwnerCommand("subject", form, fields, randomId)),
    session: (form, fields) => change(buildSessionCommand(form, fields, {snapshot: state.snapshot, calendarDay: state.calendarDay, randomId})),
    "pending-session": (form, fields) => {
      const command = state.pending.find(row => row.id === form.dataset.id && row.action === "session-save");
      if (!command) throw new Error("This session is no longer pending.");
      if (state.syncing) throw new Error("Wait for the current sync to finish before editing.");
      const patch = buildPendingSessionPatch(fields, command);
      setDraft(state.timer, replacePendingSession(state.pending, command.id, patch));
      delete state.pendingErrors[command.id];
      void syncPending();
    },
    consent: (form, fields) => change(buildDeleteCommand(form, fields)),
    discard: () => { discardTimerDraft(); notify("Focus session discarded."); },
    task: (form, fields) => change(buildOwnerCommand("task", form, fields, randomId)),
    syllabus: (form, fields) => change(buildOwnerCommand("syllabus", form, fields, randomId)),
    arc: (form, fields) => change(buildOwnerCommand("arc", form, fields, randomId)),
    dday: (form, fields) => change(buildOwnerCommand("dday", form, fields, randomId)),
    goal: (form, fields) => change(buildOwnerCommand("goal", form, fields, randomId)),
    "custom-timer": (_, fields) => {
      const {customWork, customRest} = parseCustomTimerFields(fields);
      savePref({customWork, customRest}, {throwOnFail: true});
      if (!state.timer.active && !state.timer.rest) setDraft({...state.timer, preset: "custom", customWork, customRest});
      if (!storage) return flushClientState().then(ok => { if (!ok) throw Error("Changes unsaved. Retry before closing."); });
    },
    owner: async (_, fields) => {
      const previous = state.token;
      state.token = String(fields.token ?? "").trim();
      try {
        if (verifyOwner) await verifyOwner();
        else await request("/api/owner", {});
      } catch (error) { state.token = previous; throw error; }
      if (state.pending.length) void syncPending();
    },
    "account-signin": async (_, fields) => {
      await signIn?.(fields.email, fields.password);
    },
    "account-signup": async (_, fields) => {
      if (fields.password !== fields.confirmPassword) throw new Error("Passwords do not match.");
      await signUp?.(fields.email, fields.password);
    },
  };

  const controlHandlers = {
    "session-note": el => {
      if (!state.timer.active) return;
      const nextTimer = structuredClone(state.timer);
      nextTimer.active.note = String(el.value ?? "").slice(0, 240);
      setDraft(nextTimer, state.pending, {syncRemote: true});
    },
    subject: el => {
      if (state.timer.rest) return;
      const chosen = findSubject(state.snapshot, el.value);
      if (!chosen || chosen.archived) return;
      if (state.focusHandoff) state.focusSubjectConfirmed = false;
      if (state.timer.active) {
        const nextTimer = structuredClone(state.timer);
        nextTimer.active.subjectId = chosen.id;
        selectTimerSubject(chosen.id);
        setDraft(nextTimer, state.pending, {syncRemote: true});
        render();
        return;
      }
      selectTimerSubject(chosen.id);
      render();
    },
    "mastery-subject": el => { state.masterySubjectId = el.value; renderMastery(); },
    "mastery-filter": el => { state.masteryFilter = el.value; renderMastery(); },
    arc: el => { state.arcId = el.value; state.statsOffset = 0; historyPage(); },
    period: el => { state.period = el.value; state.statsOffset = 0; render(); ui.content.querySelector?.('[data-control="period"]')?.focus?.(); },
    "history-month": el => { state.historyMonth = /^\d{4}-(0[1-9]|1[012])$/.test(el.value) ? el.value : ""; historyPage(); },
    filter: el => { state.filter = el.value; historyPage(); ui.content.querySelector?.('[data-control="filter"]')?.focus?.(); },
    "practice-subject": el => {
      const label = el.form.querySelector("[data-new-subject]");
      const input = el.form.querySelector('[name="newSubjectName"]');
      const adding = el.value === "new";
      label.hidden = !adding;
      input.disabled = !adding;
      input.required = adding;
      if (adding) input.focus();
    },
  };

  return {radioActions, actions, formActions, controlHandlers, releaseDialog() { openCapsule = null; }};
}
