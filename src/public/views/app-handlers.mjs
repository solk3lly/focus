import {shiftMonth} from "../../shared/data.mjs";
import {findSubject} from "../../shared/model.mjs";
import {buildFocusCapsule, capsuleSvg} from "../core/insights.mjs";
import {buildImportPrompt} from "../core/import-prompt.mjs";
import {defaultPreferences, settings} from "../core/preferences.mjs";
import {presets} from "../core/timer.mjs";
import {removePendingEntry, replacePendingSession} from "../core/timer-session.mjs";
import {
  buildDeleteCommand, buildOwnerCommand, buildPendingSessionPatch, buildSessionCommand,
  deleteRoutineRecord, parseCustomTimerFields, saveRoutineRecord,
} from "../core/app-forms.mjs";
import {
  attemptDetail, consentForm, customTimerForm, ddayForm, goalForm, helpMarkup,
  ownerForm, pendingSessionForm, sessionForm, subjectForm, subjectManagementMarkup,
  taskForm, themeForm,
} from "./views.mjs";
import {sessionDetailMarkup} from "./planner-views.mjs";
import {
  arcForm, renderArcsDialog, renderFocusCapsule, routinesDialogMarkup, syllabusForm,
} from "./studio-views.mjs";
import {patchTimerNoise} from "./dom-patch.mjs";

function escapeAttr(value) {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") return CSS.escape(value);
  return String(value).replace(/["\\]/g, "\\$&");
}

function resolveRoutineCategory(routine, audio, audioController, state, notices) {
  if (routine.categoryId === null) return;
  if (audio.categories.some(item => item.id === routine.categoryId)) {
    state.audioTouched = true;
    audioController.selectSource({kind: "catalog", categoryId: routine.categoryId});
    return;
  }
  notices.push("Saved audio category is unavailable in the current catalog.");
}

function applyRoutineTimerMode(routine, ctx, notices) {
  const {state, setDraft, savePref} = ctx;
  const draftActive = Boolean(state.timer.active || state.timer.rest);
  if (draftActive) {
    notices.push("Active timer draft preserved. Finish or discard the current session to change timer mode.");
    return true;
  }
  if (routine.clockMode === "stopwatch") {
    setDraft({...state.timer, preset: "stopwatch", nextRest: 0, recoveryReason: ""});
    return false;
  }
  const customWork = Math.max(1, Math.min(240, routine.durationMinutes));
  savePref({customWork});
  setDraft({...state.timer, preset: "custom", customWork, nextRest: 0, recoveryReason: ""});
  return false;
}

export function createAppHandlers(ctx) {
  const {
    doc, win, loc, hist, ui, state, storage, randomId, page, render, refresh, request,
    change, syncPending, setDraft, savePref, saveStudio, notify, showDialog,
    audioController, appearance, toggleZen, startOrToggleSubject, startSpark5,
    finishTimer, discardTimer, discardTimerDraft, startRest, endRest, resolveIdleGap,
  } = ctx;

  function calendar(date, {keepPicker = false} = {}) {
    const onCalendar = page() === "calendar";
    const pickerWasOpen = state.calendarPickerOpen;
    state.calendarDay = date;
    if (!keepPicker) state.calendarPickerOpen = false;
    const url = new URL(loc.href);
    url.searchParams.delete("hari");
    url.searchParams.set("day", date);
    url.hash = "calendar";
    (onCalendar ? hist?.replaceState : hist?.pushState)?.call(hist, hist.state, "", url);
    render();
    if (!onCalendar) { ui.content.focus?.({preventScroll: true}); win.scrollTo?.(0, 0); return; }
    if (keepPicker) return;
    const toggle = ui.content.querySelector?.('[data-action="calendar-picker"]');
    if (pickerWasOpen && (toggle?.getClientRects?.().length ?? 0) > 0) toggle.focus?.();
    else ui.content.querySelector?.(`[data-action="calendar-day"][data-day="${escapeAttr(date)}"]`)?.focus?.({preventScroll: true});
  }

  async function showConsent(action, id) {
    const {token, name} = await request("/api/confirmation", {action, id});
    const titles = {"subject-archive": "Archive subject", "subject-restore": "Restore subject", "subject-delete": "Delete subject permanently"};
    showDialog(titles[action], consentForm(action, id, name, token));
    ui.body.querySelector?.('[data-action="close"]')?.focus?.();
  }

  function showRoutines(editingId = null) {
    state.editingRoutineId = editingId;
    const audio = audioController.read();
    const editing = editingId ? state.studio.routines.find(item => item.id === editingId) ?? null : null;
    const defaults = {
      categoryId: audio.source?.kind === "catalog" ? audio.source.categoryId : "",
      clockMode: state.timer.preset === "stopwatch" ? "stopwatch" : "countdown",
      durationMinutes: state.timer.preset === "focus25" ? 25 : state.timer.preset === "focus50" ? 50 : state.preferences.customWork,
      volume: Math.round(Math.max(0, Math.min(1, audio.volume)) * 100),
      endAction: state.studio.countdownEndAction, autoStart: false,
    };
    showDialog("Saved routines", routinesDialogMarkup(state.studio.routines, audio.categories, editing, defaults));
  }

  function applyRoutine(routineId) {
    const routine = state.studio.routines.find(item => item.id === routineId);
    if (!routine) return;
    if (routine.requiresEdit) {
      notify("Routine duration exceeds 240 minutes. Save an updated duration to apply it.", true);
      showRoutines(routine.id);
      return;
    }
    const notices = [];
    resolveRoutineCategory(routine, audioController.read(), audioController, state, notices);
    audioController.setVolume(routine.volume / 100);
    saveStudio({countdownEndAction: routine.endAction});
    const draftActive = applyRoutineTimerMode(routine, ctx, notices);
    if (routine.autoStart) {
      state.audioTouched = true;
      if (audioController.read().source) void audioController.play();
      if (!draftActive && state.subjectId) startOrToggleSubject(state.subjectId);
      else if (!draftActive) notices.push("Add a subject to start the timer with this routine.");
    }
    notify(notices.length ? notices.join(" ") : `Applied routine ${routine.name}.`, notices.length > 0);
    render();
  }

  function saveRoutineForm(form, fields) {
    state.studio = saveRoutineRecord(fields, {id: form.dataset.id || randomId(), studio: state.studio, storage});
    state.editingRoutineId = null;
  }

  function deleteRoutine(routineId) {
    const result = deleteRoutineRecord(routineId, {studio: state.studio, storage});
    if (!result.ok) { notify(result.error, true); return; }
    state.studio = result.studio;
    showRoutines(state.editingRoutineId === routineId ? null : state.editingRoutineId);
    render();
  }

  async function runOwnerMutation(command, closeAfter = false) {
    await change(command);
    if (closeAfter && ui.dialog.open) ui.dialog.close?.();
    render();
  }

  function downloadCapsule() {
    const arc = (state.snapshot.seasons ?? []).find(row => row.id === state.arcId) ?? null;
    const svg = capsuleSvg(buildFocusCapsule(state.snapshot, state.today, state.capsuleScope, arc));
    const url = URL.createObjectURL(new Blob([svg], {type: "image/svg+xml;charset=utf-8"}));
    const link = doc.createElement("a");
    link.href = url;
    link.download = `focus-capsule-${state.today}.svg`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function moveCard(id, direction) {
    if (!state.themeDraft) return;
    const order = state.themeDraft.order;
    const index = order.indexOf(id);
    const other = index + direction;
    if (index < 0 || other < 0 || other >= order.length) return;
    [order[index], order[other]] = [order[other], order[index]];
    showDialog("Appearance and metrics", themeForm(state.themeDraft));
    render();
  }

  const radioActions = {
    "studio-face": el => { savePref({deskFace: el.dataset.face}); render(); },
    "audio-source": el => {
      state.audioTouched = true;
      const source = el.dataset.sourceKind === "catalog"
        ? {kind: "catalog", categoryId: el.dataset.sourceId}
        : {kind: "noise", noise: el.dataset.sourceId};
      audioController.selectSource(source);
    },
    "appearance-mode": el => {
      if (!state.themeDraft) return;
      state.themeDraft = settings({...state.themeDraft, appearance: el.dataset.appearance});
      const input = ui.body.querySelector?.('input[name="appearance"]');
      if (input) input.value = el.dataset.appearance;
      appearance.setAppearance(el.dataset.appearance);
    },
    "accent-choice": el => {
      if (!state.themeDraft) return;
      state.themeDraft = settings({...state.themeDraft, accent: el.dataset.accent});
      const input = ui.body.querySelector?.('input[name="accent"]');
      if (input) input.value = el.dataset.accent;
      appearance.setAccent(el.dataset.accent);
    },
  };

  let importPromptRevision = 0;

  function syncImportPrompt() {
    const builder = ui.body?.querySelector?.("[data-prompt-builder]");
    if (!builder) return;
    importPromptRevision++;
    const mode = builder.querySelector?.('[name="subjectMode"]')?.value ?? "auto";
    const activeSubjects = (state.snapshot?.subjects ?? []).filter(subject => subject && !subject.archived);
    const customWrap = builder.querySelector?.("[data-custom-subject-wrap]");
    if (customWrap) customWrap.hidden = mode !== "custom";
    const activeWrap = builder.querySelector?.("[data-active-subjects-wrap]");
    if (activeWrap) activeWrap.hidden = mode !== "auto" || activeSubjects.length === 0;
    const preview = builder.querySelector?.("[data-import-prompt]");
    if (preview) {
      preview.value = buildImportPrompt({
        subjects: activeSubjects,
        subjectMode: mode,
        customSubject: builder.querySelector?.('[name="customSubject"]')?.value ?? "",
        includeActiveSubjects: Boolean(builder.querySelector?.('[name="includeActiveSubjects"]')?.checked ?? true),
        screenshotLabel: builder.querySelector?.('[name="screenshotLabel"]')?.value ?? "",
        sourceActivity: builder.querySelector?.('[name="sourceActivity"]')?.value ?? "",
        resultDate: builder.querySelector?.('[name="resultDate"]')?.value ?? "",
        notes: builder.querySelector?.('[name="notes"]')?.value ?? "",
      });
    }
    const status = builder.querySelector?.("[data-copy-status]");
    if (status) status.textContent = "";
  }

  async function copyImportPrompt() {
    const builder = ui.body?.querySelector?.("[data-prompt-builder]");
    const preview = builder?.querySelector?.("[data-import-prompt]");
    const status = builder?.querySelector?.("[data-copy-status]");
    if (!preview) return;
    const revision = ++importPromptRevision;
    const text = preview.value ?? preview.textContent ?? "";
    const isCurrent = () => revision === importPromptRevision && ui.dialog?.open
      && ui.body?.querySelector?.("[data-prompt-builder]") === builder
      && builder.querySelector?.("[data-import-prompt]") === preview
      && builder.querySelector?.("[data-copy-status]") === status
      && (preview.value ?? preview.textContent ?? "") === text;
    if (status) status.textContent = "";
    const writeText = win?.navigator?.clipboard?.writeText;
    if (typeof writeText === "function") {
      try {
        await writeText.call(win.navigator.clipboard, text);
        if (!isCurrent()) return;
        if (status) status.textContent = "Copied prompt";
        return;
      } catch {
        // Fall through to manual copy selection fallback.
      }
    }
    if (!isCurrent()) return;
    preview.focus?.();
    preview.select?.();
    if (status) status.textContent = "Clipboard unavailable. Press Ctrl+C or Cmd+C to copy the selected prompt.";
  }

  const timerAndAudioActions = {
    skip: () => ui.content.focus?.(),
    about: () => showDialog("Import guide", helpMarkup(state.snapshot)),
    "import-copy": copyImportPrompt,
    owner: () => showDialog("Owner access", ownerForm(Boolean(state.token))),
    close: el => el?.closest?.("dialog")?.close?.() ?? ui.dialog.close?.(),
    refresh, "sync-pending": syncPending,
    "pending-edit": el => {
      const cmd = state.pending.find(row => row.id === el.dataset.id && row.action === "session-save");
      if (cmd) showDialog("Edit pending session", pendingSessionForm(state.snapshot, cmd, state.today));
    },
    "pending-discard": el => {
      delete state.pendingErrors[el.dataset.id];
      const nextPending = removePendingEntry(state.pending, el.dataset.id);
      if (!nextPending.length) state.pendingMessage = "";
      setDraft(state.timer, nextPending);
      if (ui.dialog?.open) ui.dialog.close?.();
      notify("Pending record discarded.");
      render();
    },
    "timer-toggle": () => startOrToggleSubject(), "spark-start": startSpark5,
    "timer-finish": () => finishTimer(false), "timer-discard": discardTimer,
    "start-rest": () => startRest(false), "manual-rest": () => startRest(true),
    "pulse-rest": el => startRest(false, Number(el.dataset.minutes) * 60000), "end-rest": () => endRest(false),
    "idle-trim": () => resolveIdleGap("trim"), "idle-keep": () => resolveIdleGap("keep"), "idle-discard": () => resolveIdleGap("discard"),
    "subject-play": el => startOrToggleSubject(el.dataset.id), "zen-toggle": toggleZen,
    "fullscreen-toggle": async () => {
      const shell = ui.content?.querySelector?.(".studio-shell");
      if (!shell) return;
      if (doc.fullscreenElement) await doc.exitFullscreen?.();
      else await shell.requestFullscreen?.();
    },
    "audio-toggle": () => { state.audioTouched = true; return audioController.toggle(); },
    "audio-mute": () => audioController.toggleMute(),
    "routine-apply": el => applyRoutine(el.dataset.routineId), "routines-manage": () => showRoutines(null),
    "routine-edit": el => showRoutines(el.dataset.routineId), "routine-delete": el => deleteRoutine(el.dataset.routineId),
    "routine-cancel": () => showRoutines(null),
    "custom-timer": () => showDialog("Custom timer durations", customTimerForm(state.preferences)),
    "timer-preset": el => {
      if (!Object.hasOwn(presets, el.dataset.preset) || state.timer.active || state.timer.rest) return;
      setDraft({...state.timer, preset: el.dataset.preset, nextRest: 0, recoveryReason: ""});
      render();
      ui.content.querySelector?.(`[data-preset="${escapeAttr(el.dataset.preset)}"]`)?.focus?.();
    },
  };

  const catalogAndPlannerActions = {
    "subject-create": () => showDialog("Add subject", subjectForm()),
    "subject-manage": el => { const s = findSubject(state.snapshot, el.dataset.id); if (s) showDialog(s.name, subjectManagementMarkup(state.snapshot, state, s)); },
    "subject-edit": el => showDialog("Edit subject", subjectForm(findSubject(state.snapshot, el.dataset.id))),
    "subject-up": async el => { await runOwnerMutation({action: "subject-move", id: el.dataset.id, direction: "up"}); catalogAndPlannerActions["subject-manage"](el); },
    "subject-down": async el => { await runOwnerMutation({action: "subject-move", id: el.dataset.id, direction: "down"}); catalogAndPlannerActions["subject-manage"](el); },
    "subject-archive": el => showConsent("subject-archive", el.dataset.id),
    "subject-restore": el => showConsent("subject-restore", el.dataset.id),
    "subject-delete": el => showConsent("subject-delete", el.dataset.id),
    "mastery-open": el => { state.masterySubjectId = el.dataset.id; if (ui.dialog.open) ui.dialog.close?.(); loc.hash = "progress"; render(); },
    "syllabus-create": el => showDialog(el.dataset.parentId ? "Add subtopic" : "Add chapter", syllabusForm(state.snapshot, el.dataset.subjectId, null, el.dataset.parentId || null)),
    "syllabus-edit": el => { const n = (state.snapshot.syllabus ?? []).find(r => r.id === el.dataset.id); if (n) showDialog("Edit syllabus item", syllabusForm(state.snapshot, n.subjectId, n)); },
    "syllabus-cycle": el => runOwnerMutation({action: "syllabus-cycle", id: el.dataset.id}),
    "syllabus-delete": el => runOwnerMutation({action: "syllabus-delete", id: el.dataset.id}),
    "arcs-manage": () => showDialog("Focus arcs", renderArcsDialog(state.snapshot, state)),
    "arc-create": () => showDialog("New Focus arc", arcForm(null, state.today)),
    "arc-edit": el => { const a = (state.snapshot.seasons ?? []).find(r => r.id === el.dataset.id); if (a) showDialog("Edit Focus arc", arcForm(a, state.today)); },
    "arc-delete": async el => { await change({action: "season-delete", id: el.dataset.id}); showDialog("Focus arcs", renderArcsDialog(state.snapshot, state)); render(); },
    "pace-echo-toggle": () => { savePref({paceEcho: !state.preferences.paceEcho}); render(); },
    "capsule-open": () => showDialog("Focus capsule", renderFocusCapsule(state.snapshot, state)),
    "capsule-scope": el => { state.capsuleScope = el.dataset.scope; showDialog("Focus capsule", renderFocusCapsule(state.snapshot, state)); },
    "capsule-download": downloadCapsule,
    "calendar-day": el => calendar(el.dataset.day),
    "calendar-picker": () => { state.calendarPickerOpen = !state.calendarPickerOpen; render(); },
    "previous-month": () => calendar(shiftMonth(state.calendarDay, -1), {keepPicker: true}),
    "next-month": () => calendar(shiftMonth(state.calendarDay, 1), {keepPicker: true}),
    "this-week": () => calendar(state.today),
    "dayoff-toggle": el => runOwnerMutation({action: "dayoff-toggle", date: el.dataset.day}),
    "session-create": () => showDialog("Add study session", sessionForm(state.snapshot, state.subjectId, state.calendarDay, null)),
    "session-detail": el => { const m = sessionDetailMarkup(state.snapshot, state.calendarDay, el.dataset.id); if (m) showDialog("Session details", m); },
    "session-edit": el => { const s = state.snapshot.sessions.find(r => r.id === el.dataset.id); showDialog(s ? "Edit session" : "Add study session", sessionForm(state.snapshot, state.subjectId, state.calendarDay, s)); },
    "session-delete": el => runOwnerMutation({action: "session-delete", id: el.dataset.id}, true),
    "task-create": () => showDialog("Add study task", taskForm(state.snapshot, state.subjectId, state.calendarDay, null)),
    "task-edit": el => { const t = (state.snapshot.tasks ?? []).find(r => r.id === el.dataset.id); showDialog(t ? "Edit task" : "Add study task", taskForm(state.snapshot, state.subjectId, state.calendarDay, t)); },
    "task-toggle": el => runOwnerMutation({action: "task-toggle", id: el.dataset.id}),
    "task-delete": el => runOwnerMutation({action: "task-delete", id: el.dataset.id}),
    "dday-create": el => { const d = (state.snapshot.ddays ?? []).find(r => r.id === el.dataset.id); showDialog(d ? "Edit D-Day target" : "Add D-Day target", ddayForm(d, state.today)); },
    "dday-delete": el => runOwnerMutation({action: "dday-delete", id: el.dataset.id}, true),
    "goal-edit": () => showDialog("Daily goal and streak", goalForm(state.snapshot.settings)),
    attempt: el => { const r = state.snapshot.practice.find(i => i.id === el.dataset.id); if (r) showDialog(r.title, attemptDetail(state.snapshot, r)); },
    theme: () => { state.themeDraft = structuredClone(state.preferences); showDialog("Appearance and metrics", themeForm(state.themeDraft)); },
    "card-up": el => moveCard(el.dataset.id, -1), "card-down": el => moveCard(el.dataset.id, 1),
    "theme-reset": () => {
      state.themeDraft = defaultPreferences();
      appearance.setAppearance(state.themeDraft.appearance);
      appearance.setAccent(state.themeDraft.accent);
      showDialog("Appearance and metrics", themeForm(state.themeDraft));
      render();
    },
  };

  const actions = {...timerAndAudioActions, ...catalogAndPlannerActions};

  const formActions = {
    subject: (form, fields) => change(buildOwnerCommand("subject", form, fields, randomId)),
    session: (form, fields) => change(buildSessionCommand(form, fields, {snapshot: state.snapshot, calendarDay: state.calendarDay, randomId})),
    "pending-session": (form, fields) => {
      const patch = buildPendingSessionPatch(fields);
      delete state.pendingErrors[form.dataset.id];
      setDraft(state.timer, replacePendingSession(state.pending, form.dataset.id, patch));
      void syncPending();
    },
    consent: (form, fields) => change(buildDeleteCommand(form, fields)),
    routine: saveRoutineForm,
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
    },
    theme: () => {
      if (!state.themeDraft) return;
      const draft = state.themeDraft;
      savePref(draft, {throwOnFail: true});
      state.themeDraft = null;
      appearance.setAppearance(state.preferences.appearance);
      appearance.setAccent(state.preferences.accent);
    },
    owner: async (_, fields) => {
      const previous = state.token;
      state.token = String(fields.token ?? "").trim();
      try { await request("/api/owner", {}); } catch (error) { state.token = previous; throw error; }
      if (state.pending.length) void syncPending();
    },
  };

  const controlHandlers = {
    subject: el => { state.subjectId = el.value; render(); },
    "mastery-subject": el => { state.masterySubjectId = el.value; render(); },
    arc: el => { state.arcId = el.value; render(); },
    noise: el => {
      const value = el.value;
      savePref({noise: value});
      if (value === "off") {
        if (audioController.read().source?.kind === "noise") audioController.pause({immediate: true});
        patchTimerNoise(ui.content, audioController.read());
        return;
      }
      state.audioTouched = true;
      audioController.selectSource({kind: "noise", noise: value});
      void audioController.play();
      patchTimerNoise(ui.content, audioController.read());
    },
    "audio-volume": el => {
      const pct = Math.max(0, Math.min(100, Math.round(Number(el.value))));
      el.style?.setProperty?.("--volume-pct", `${pct}%`);
      el.setAttribute?.("aria-valuetext", `${pct} percent`);
      const valueEl = ui.content?.querySelector?.("[data-volume-value]");
      if (valueEl) valueEl.textContent = `${pct}%`;
      audioController.setVolume(pct / 100);
    },
    "end-action": el => { saveStudio({countdownEndAction: el.value}); },
    "countdown-chime": el => { saveStudio({countdownChime: Boolean(el.checked)}); if (el.checked) void audioController.armChime(); },
    "quiet-active": el => {
      const quietActive = Boolean(el.checked);
      saveStudio({quietActive});
      const shell = ui.content?.querySelector?.(".studio-shell");
      if (shell) shell.dataset.quietActive = quietActive ? "true" : "false";
    },
    "intention-enabled": el => { saveStudio({intentionEnabled: Boolean(el.checked)}); render(); },
    period: el => { state.period = el.value; render(); ui.content.querySelector?.('[data-control="period"]')?.focus?.(); },
    filter: el => { state.filter = el.value; render(); ui.content.querySelector?.('[data-control="filter"]')?.focus?.(); },
    "import-prompt": () => syncImportPrompt(),
  };

  return {radioActions, actions, formActions, controlHandlers, showRoutines, applyRoutine, saveRoutineForm};
}
