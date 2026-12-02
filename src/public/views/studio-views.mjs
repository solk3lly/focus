import {clockText, dateLabel, duration} from "../../shared/data.mjs";
import {findSubject, studyFor} from "../../shared/model.mjs";
import {deskFaceNames, noiseNames} from "../core/preferences.mjs";
import {MAX_BREAK_MS, activeElapsedMs, presetDurations, timerReading} from "../core/timer.mjs";
import {
  arcSummaries, buildFocusCapsule, masteryLabels, oledDriftOffset,
  recoveryPulse, subjectMastery, syllabusTree,
} from "../core/insights.mjs";
import {
  button, checked, empty, html, icon, number, option, percent, plural,
  sessionFeedback, subjectDot, subjectOptions, timerControls, timerStatus,
} from "./views.mjs";

const HALO_RADIUS = 108;
const HALO_CENTER = 120;
const HALO_CIRCUMFERENCE = 2 * Math.PI * HALO_RADIUS;
const HALO_TICKS_MARKUP = Array.from({length: 60}, (_, idx) => {
  const angle = (idx / 60) * 2 * Math.PI;
  const major = idx % 5 === 0;
  const inner = major ? 91 : 95;
  const outer = 100;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const x1 = (HALO_CENTER + inner * cos).toFixed(2);
  const y1 = (HALO_CENTER + inner * sin).toFixed(2);
  const x2 = (HALO_CENTER + outer * cos).toFixed(2);
  const y2 = (HALO_CENTER + outer * sin).toFixed(2);
  return `<line class="halo-tick${major ? " is-major" : ""}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
}).join("");
const stageIcons = {untouched: "circle", learning: "circle-dashed", practiced: "list", mastered: "check"};
const endActionLabels = {fade: "Fade out", "sleep-fade": "Sleep fade 45s", "keep-playing": "Keep playing"};
const noiseOrder = ["brown", "pink", "white"];

function replaceDashes(value) {
  return String(value ?? "").replace(/\s*[–—]\s*/g, " to ");
}

export function haloHeadCoords(ratio) {
  const clamped = Math.min(1, Math.max(0, Number.isFinite(ratio) ? ratio : 0));
  const angle = clamped * 2 * Math.PI;
  return {
    cx: (HALO_CENTER + HALO_RADIUS * Math.cos(angle)).toFixed(2),
    cy: (HALO_CENTER + HALO_RADIUS * Math.sin(angle)).toFixed(2),
    visible: clamped > 0 && clamped < 1,
  };
}

export function haloRatio(timer, todaySeconds, goalSeconds, now) {
  if (timer.rest) {
    if (timer.rest.until != null) {
      const total = Math.max(1000, timer.rest.until - timer.rest.started);
      return Math.min(1, Math.max(0, (now - timer.rest.started) / total));
    }
    return Math.min(1, Math.max(0, (now - timer.rest.started) / MAX_BREAK_MS));
  }
  const {work, rollover} = presetDurations(timer);
  const ms = activeElapsedMs(timer.active, now);
  if (work && (!rollover || ms < work)) return Math.min(1, Math.max(0, ms / work));
  return Math.min(1, Math.max(0, (todaySeconds + ms / 1000) / Math.max(60, goalSeconds)));
}

function flipUnitMarkup(unitKey, value, label) {
  return `<div class="flip-unit" data-flip-unit="${unitKey}" data-flip-value="${value}" data-flip-phase="idle">
    <div class="flip-card" aria-hidden="true">
      <div class="flip-half flip-top"><b data-flip-next-top>${value}</b></div>
      <div class="flip-half flip-bottom"><b data-flip-prev-bottom>${value}</b></div>
      <div class="flip-flap flip-flap-top"><b data-flip-flap-top>${value}</b></div>
      <div class="flip-flap flip-flap-bottom"><b data-flip-flap-bottom>${value}</b></div>
      <i class="flip-seam"></i>
    </div>
    <strong class="sr-only" data-clock-${unitKey}>${value}</strong>
    <span class="flip-label">${label}</span>
  </div>`;
}

export function clockFaceMarkup(face, reading, ratio, drift) {
  const formatted = clockText(reading.seconds);
  if (face === "flip") {
    const [hh, mm, ss] = formatted.split(":");
    return `<div class="flip-clock" aria-live="off">
      ${flipUnitMarkup("h", hh, "Hours")}
      <span class="flip-sep" aria-hidden="true">:</span>
      ${flipUnitMarkup("m", mm, "Minutes")}
      <span class="flip-sep" aria-hidden="true">:</span>
      ${flipUnitMarkup("s", ss, "Seconds")}
    </div>`;
  }
  if (face === "halo") {
    const clamped = Math.min(1, Math.max(0, Number.isFinite(ratio) ? ratio : 0));
    const offset = HALO_CIRCUMFERENCE * (1 - clamped);
    const head = haloHeadCoords(clamped);
    return `<div class="halo-clock">
      <svg class="halo-svg" viewBox="0 0 240 240" aria-hidden="true">
        <g class="halo-ticks">${HALO_TICKS_MARKUP}</g>
        <circle class="halo-track" cx="120" cy="120" r="108"/>
        <circle class="halo-progress" data-halo-ring data-empty="${clamped <= 0 ? "true" : "false"}" data-halo-ratio="${clamped.toFixed(6)}" cx="120" cy="120" r="108"
          stroke-dasharray="${HALO_CIRCUMFERENCE.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}"/>
        <circle class="halo-head" data-halo-head data-visible="${head.visible ? "true" : "false"}" cx="${head.cx}" cy="${head.cy}" r="5"/>
      </svg>
      <strong class="studio-clock halo-digits" data-timer-clock>${formatted}</strong>
    </div>`;
  }
  const driftStyle = face === "oled" ? ` style="--drift-x:${drift.x}px;--drift-y:${drift.y}px"` : "";
  return `<div class="desk-digits-wrap" data-oled-wrap${driftStyle}><strong class="studio-clock" data-timer-clock>${formatted}</strong></div>`;
}

export function buildAudioSources(audio) {
  const catalog = (audio?.categories ?? []).map(item => ({kind: "catalog", id: item.id, label: item.label}));
  const noises = noiseOrder.map(id => ({kind: "noise", id, label: noiseNames[id]}));
  return [...catalog, ...noises];
}

export function sourceSignature(audio) {
  const cats = (audio?.categories ?? []).map(item => `${item.id}:${item.label}`).join(",");
  return `${cats}|${noiseOrder.join(",")}`;
}

export function activeAudioSource(audio) {
  if (audio?.source?.kind === "catalog" && audio.source.categoryId) return {kind: "catalog", id: audio.source.categoryId};
  if (audio?.source?.kind === "noise" && audio.source.noise) return {kind: "noise", id: audio.source.noise};
  if (audio?.categoryId) return {kind: "catalog", id: audio.categoryId};
  return null;
}

export function volumePercentFrom(audio) {
  const raw = audio?.volumePercent != null
    ? Number(audio.volumePercent)
    : Math.round(Math.max(0, Math.min(1, Number(audio?.volume ?? 0.75))) * 100);
  return Number.isFinite(raw) ? Math.max(0, Math.min(100, Math.round(raw))) : 75;
}

export function audioNoteText(audio) {
  const unavailable = audio?.catalogStatus === "unavailable" || audio?.status === "unavailable";
  if (audio?.error) return audio.error;
  if (audio?.notice) return audio.notice;
  return unavailable ? "Catalog audio is unavailable. Built-in brown, pink, and white noise remain ready." : "";
}

export function sourcePillsMarkup(audio) {
  const sources = buildAudioSources(audio);
  const current = activeAudioSource(audio);
  const selectedIndex = sources.findIndex(item => current && item.kind === current.kind && item.id === current.id);
  return sources.map((item, index) => {
    const isSelected = index === selectedIndex;
    const focusable = isSelected || (selectedIndex === -1 && index === 0);
    const keyAttr = index < 5 ? ` data-shortcut-key="${index + 1}" aria-keyshortcuts="${index + 1}" data-tooltip="Select ${html(item.label)}"` : "";
    return button(
      html(item.label),
      "audio-source",
      `role="radio" data-source-kind="${item.kind}" data-source-id="${html(item.id)}" aria-checked="${checked(isSelected)}" tabindex="${focusable ? "0" : "-1"}"${keyAttr}`,
      "desk-face-pill source-pill",
    );
  }).join("");
}

function audioTransportMarkup(audio) {
  const playing = audio?.playback === "playing" || audio?.playback === "fading";
  const loading = audio?.playback === "loading";
  const transportLabel = playing ? "Pause audio" : loading ? "Cancel loading" : "Play audio";
  const transportTooltip = playing ? "Pause audio" : "Play audio";
  const volumePct = volumePercentFrom(audio);
  const muted = Boolean(audio?.muted || volumePct === 0);
  const muteLabel = muted ? "Unmute audio" : "Mute audio";
  return `<div class="audio-transport">
    ${button(
      `${icon(playing || loading ? "pause" : "play")} <span data-audio-toggle-label>${transportLabel}</span>`,
      "audio-toggle",
      `data-tooltip="${transportTooltip}" data-shortcut-key="P" aria-keyshortcuts="p"`,
      "button button-stage-primary",
    )}
    <div class="volume-control">
      ${button(
        icon(muted ? "volume-x" : "volume-2"),
        "audio-mute",
        `aria-label="${muteLabel}" aria-pressed="${checked(muted)}" data-tooltip="${muteLabel}" data-shortcut-key="M" aria-keyshortcuts="m"`,
        "icon-button button-on-dark",
      )}
      <div class="fader-wrap">
        <label class="sr-only" for="studio-volume">Audio volume</label>
        <input id="studio-volume" class="volume-slider" type="range" min="0" max="100" step="1" value="${volumePct}" style="--volume-pct:${volumePct}%" data-control="audio-volume" aria-label="Audio volume" aria-valuetext="${volumePct} percent">
        <div class="fader-ticks" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span></div>
      </div>
      <span class="volume-value" data-volume-value>${volumePct}%</span>
    </div>
  </div>`;
}

function endActionRowMarkup(studioPrefs) {
  const endAction = studioPrefs?.countdownEndAction ?? "fade";
  const chimeEnabled = Boolean(studioPrefs?.countdownChime);
  return `<div class="end-action-row studio-end-action studio-secondary">
    <label><span>When countdown ends</span>
      <select data-control="end-action" aria-label="When countdown ends">
        ${Object.entries(endActionLabels).map(([id, label]) => option(id, label, endAction)).join("")}
      </select>
    </label>
    <label class="switch">
      <input class="switch__input" type="checkbox" data-control="countdown-chime"${chimeEnabled ? " checked" : ""}>
      <span class="switch__track" aria-hidden="true"></span>
      <span>Play completion chime</span>
    </label>
  </div>`;
}

export function studioAudioMarkup(audio = null, studioPrefs = {}) {
  const noteText = audioNoteText(audio);
  return `<div class="source-pills" role="radiogroup" aria-label="Audio source">${sourcePillsMarkup(audio)}</div>
    ${audioTransportMarkup(audio)}
    ${endActionRowMarkup(studioPrefs)}
    <p class="studio-note" role="alert"${noteText ? "" : " hidden"}>${html(noteText)}</p>`;
}

export function routineStripMarkup(routines = []) {
  const chips = routines.slice(0, 3).map(routine => {
    const warn = routine.requiresEdit ? `<span class="routine-warning">Edit duration</span>` : "";
    const titleAttr = routine.requiresEdit ? ' title="Duration exceeds 240 minutes. Edit this routine before applying."' : "";
    return button(
      `${icon("bookmark")}<span>${html(routine.name)}</span>${warn}`,
      "routine-apply",
      `data-routine-id="${html(routine.id)}"${titleAttr}`,
      "desk-face-pill routine-chip",
    );
  }).join("");
  return `<div class="routine-strip studio-secondary" aria-label="Saved routines">
    ${chips}
    ${button(`${icon("sliders")} Manage routines`, "routines-manage", 'aria-haspopup="dialog"', "desk-face-pill")}
  </div>`;
}

export function studioMetaMarkup(data, currentSubjectId, locked, available) {
  const subject = findSubject(data, currentSubjectId);
  const control = !locked && available
    ? `<label><span class="sr-only">Subject</span><select class="studio-subject-select" data-control="subject" aria-label="Subject">${subjectOptions(data, currentSubjectId)}</select></label>`
    : `<strong>${html(subject?.name ?? "No subject selected")}</strong>`;
  return `<span>Studio</span>${control}`;
}

export function intentionBarMarkup(intentionEnabled, intention) {
  if (!intentionEnabled) return "";
  const text = intention?.text ?? "";
  const placeholder = intention?.prompt ?? intention?.placeholder ?? "Write one goal for this study block";
  return `<div class="intention-bar" data-intention-bar>
    ${icon("note")}
    <label class="sr-only" for="studio-intention">Session intention</label>
    <input id="studio-intention" type="text" maxlength="120" data-control="intention-input" value="${html(text)}" placeholder="${html(placeholder)}" autocomplete="off" data-tooltip="Focus session intention" data-shortcut-key="I" aria-keyshortcuts="i">
    ${button(icon("x"), "intention-clear", `aria-label="Clear session intention"${text ? "" : " hidden"}`, "icon-button button-ghost-dark")}
  </div>`;
}

function studioHeaderMarkup({data, currentSubjectId, locked, available, face, isZen, isFullscreen, quietActive, intentionEnabled}) {
  const faceButtons = Object.entries(deskFaceNames).map(([id, label]) => button(
    label,
    "studio-face",
    `role="radio" data-face="${id}" aria-checked="${checked(id === face)}" tabindex="${id === face ? "0" : "-1"}"`,
    "desk-face-pill",
  )).join("");
  return `<div class="studio-header">
    <div class="studio-meta" data-studio-meta>${studioMetaMarkup(data, currentSubjectId, locked, available)}</div>
    <div class="desk-face-bar" role="radiogroup" aria-label="Studio clock face">${faceButtons}</div>
    <div class="studio-toggles">
      ${button(
        `${icon("headphones")} <span data-zen-label>${isZen ? "Full studio" : "Audio only"}</span>`,
        "zen-toggle",
        `aria-pressed="${checked(isZen)}" data-tooltip="Toggle audio-only Zen mode" data-shortcut-key="Z" aria-keyshortcuts="z"`,
        "desk-face-pill",
      )}
      ${button(
        `${icon(isFullscreen ? "minimize" : "maximize")} <span data-fullscreen-label>${isFullscreen ? "Exit fullscreen" : "Fullscreen"}</span>`,
        "fullscreen-toggle",
        `aria-pressed="${checked(isFullscreen)}"`,
        "desk-face-pill",
      )}
      <label class="switch">
        <input class="switch__input" type="checkbox" data-control="quiet-active"${quietActive ? " checked" : ""}>
        <span class="switch__track" aria-hidden="true"></span>
        <span>Dim controls</span>
      </label>
      <label class="switch">
        <input class="switch__input" type="checkbox" data-control="intention-enabled"${intentionEnabled ? " checked" : ""}>
        <span class="switch__track" aria-hidden="true"></span>
        <span>Session intention</span>
      </label>
    </div>
  </div>`;
}

export function renderStudio(data, state, audio = null, intention = null) {
  const {timer} = state;
  const studio = state.studio ?? {};
  const now = state.now ?? Date.now();
  const face = state.preferences?.deskFace ?? "minimal";
  const isZen = studio.deckMode === "zen";
  const quietActive = Boolean(studio.quietActive);
  const intentionEnabled = Boolean(studio.intentionEnabled);
  const isFullscreen = Boolean(state.fullscreen);
  const reading = timerReading(timer, now);
  const available = data.subjects.some(subject => !subject.archived);
  const locked = Boolean(timer.active || timer.rest);
  const currentSubjectId = timer.active?.subjectId ?? state.subjectId;
  const todayData = studyFor(data, state.today);
  const goalSec = (data.settings?.dailyGoalMinutes ?? 240) * 60;
  const ratio = haloRatio(timer, todayData.durationSeconds, goalSec, now);
  const drift = oledDriftOffset(Math.floor(now / 60000));
  const faceState = timer.rest ? "break" : timer.active ? (timer.active.started === null ? "paused" : "running") : "idle";
  const isActive = Boolean(
    timer.active?.started != null || timer.rest || ["playing", "loading", "fading"].includes(audio?.playback),
  );
  const oledBadge = face === "oled" ? `<span class="oled-badge">OLED pixel drift is active</span>` : "";
  return `<div class="studio-page">
    <section class="studio-shell" data-desk-face="${face}" data-zen="${checked(isZen)}" data-quiet-active="${checked(quietActive)}" data-active="${checked(isActive)}" data-timer-state="${faceState}" aria-label="Studio workspace">
      ${studioHeaderMarkup({data, currentSubjectId, locked, available, face, isZen, isFullscreen, quietActive, intentionEnabled})}
      <div class="studio-stage">
        <div class="studio-clock-slot" data-studio-clock-slot data-face="${face}">${clockFaceMarkup(face, reading, ratio, drift)}</div>
        <span class="studio-status" data-timer-status>${timerStatus(timer, reading)}</span>
        <div data-oled-badge-slot>${oledBadge}</div>
        <div data-intention-slot data-enabled="${checked(intentionEnabled)}">${intentionBarMarkup(intentionEnabled, intention)}</div>
        <div class="timer-actions" data-timer-actions-slot>${timerControls(timer, available)}</div>
      </div>
      <div class="studio-deck">
        <div data-routine-strip-slot>${routineStripMarkup(studio.routines ?? [])}</div>
        <div data-studio-audio data-source-signature="${html(sourceSignature(audio))}">${studioAudioMarkup(audio, studio)}</div>
      </div>
    </section>
    <div data-session-feedback-slot>${sessionFeedback(state)}</div>
  </div>`;
}

export function routineForm(routine = null, categories = [], defaults = {}) {
  const selectedCategory = routine ? (routine.categoryId ?? "") : (defaults.categoryId ?? "");
  const clockMode = routine?.clockMode ?? defaults.clockMode ?? "countdown";
  const rawMinutes = routine?.durationMinutes ?? defaults.durationMinutes ?? 25;
  const numericMinutes = Number(rawMinutes);
  const clampedMinutes = Number.isFinite(numericMinutes) ? Math.max(1, Math.min(240, Math.round(numericMinutes))) : 25;
  const volume = routine?.volume ?? defaults.volume ?? 75;
  const endAction = routine?.endAction ?? defaults.endAction ?? "fade";
  const autoStart = Boolean(routine?.autoStart ?? defaults.autoStart ?? false);
  const hasCategory = selectedCategory !== "" && categories.some(item => item.id === selectedCategory);
  const missingChoice = selectedCategory !== "" && !hasCategory
    ? [option(selectedCategory, `${selectedCategory}, unavailable`, selectedCategory)]
    : [];
  const sourceChoices = [
    option("", "Keep current source", selectedCategory),
    ...missingChoice,
    ...categories.map(item => option(item.id, item.label, selectedCategory)),
  ].join("");
  return `<form data-form="routine" data-id="${html(routine?.id)}" class="editor-form">
    <label>Routine name, up to 20 characters
      <input name="name" maxlength="20" value="${html(routine?.name)}" placeholder="Morning focus" required>
    </label>
    <label>Audio source
      <select name="categoryId">${sourceChoices}</select>
    </label>
    <label>Clock mode
      <select name="clockMode">
        ${option("countdown", "Countdown", clockMode)}
        ${option("stopwatch", "Stopwatch", clockMode)}
      </select>
    </label>
    <label>Countdown duration in minutes, 1 to 240
      <input type="number" name="durationMinutes" min="1" max="240" value="${clampedMinutes}" required>
    </label>
    <label>Volume percent, 0 to 100
      <input type="number" name="volume" min="0" max="100" value="${volume}" required>
    </label>
    <label>When countdown ends
      <select name="endAction">${Object.entries(endActionLabels).map(([id, label]) => option(id, label, endAction)).join("")}</select>
    </label>
    <label class="consent-check">
      <input type="checkbox" name="autoStart"${autoStart ? " checked" : ""}>
      <span>Start audio and timer when applied</span>
    </label>
    ${routine?.requiresEdit ? '<p class="form-error">This routine had a countdown above 240 minutes. Save a duration between 1 and 240 minutes to apply it.</p>' : ""}
    <p class="form-error" role="alert"></p>
    <div class="calendar-controls">
      <button class="button button-primary" type="submit">${routine ? "Update saved routine" : "Save routine"}</button>
      ${routine ? button("Cancel editing", "routine-cancel") : button("Close", "close")}
    </div>
  </form>`;
}

export function routinesDialogMarkup(routines = [], categories = [], editingRoutine = null, defaults = {}) {
  const rows = routines.map(routine => {
    const modeLabel = routine.clockMode === "stopwatch" ? "Stopwatch" : `${routine.durationMinutes} min countdown`;
    const warn = routine.requiresEdit ? '<span class="routine-warning">Edit duration before applying</span>' : "";
    return `<li>
      <span><strong>${html(routine.name)}</strong><small>${html(modeLabel)}, volume ${routine.volume}%</small>${warn}</span>
      <div class="task-actions">
        ${button("Edit", "routine-edit", `data-routine-id="${html(routine.id)}"`, "button button-light button-sm")}
        ${button(icon("trash"), "routine-delete", `data-routine-id="${html(routine.id)}" aria-label="Delete ${html(routine.name)}"`, "icon-button button-danger-subtle")}
      </div>
    </li>`;
  }).join("");
  const limitReached = routines.length >= 3 && !editingRoutine;
  return `<div class="editor-form">
    <p class="section-note">Save up to three clock and audio setups. Applying a routine never overwrites an active timer draft.</p>
    ${rows ? `<ul class="routine-list">${rows}</ul>` : empty("No routines saved yet", "Save your preferred audio source, volume, and timer setup below.")}
    ${limitReached
      ? `<p class="section-note">Three routines are saved. Remove one to add another.</p><div class="calendar-controls">${button("Close", "close")}</div>`
      : routineForm(editingRoutine, categories, defaults)}
  </div>`;
}

function hasPostSessionRecovery(timer) {
  return !timer.active && Boolean(timer.recoveryReason) && timer.nextRest > 0;
}

export function recoveryBanner(data, state, now = state.now ?? Date.now()) {
  const {timer} = state;
  if (timer.rest) return "";
  if (hasPostSessionRecovery(timer)) {
    const mins = Math.round(timer.nextRest / 60000);
    return `<div class="pulse-banner" role="status">
      <div><strong>Recovery Pulse</strong><span>${html(timer.recoveryReason)}</span></div>
      ${button(`Start ${mins} min break`, "start-rest", "", "button button-primary button-sm")}
    </div>`;
  }
  const activeMs = activeElapsedMs(timer.active, now);
  const pulse = recoveryPulse(data, state.today, activeMs);
  if (!pulse) return "";
  const actionBtn = timer.active
    ? button("Finish session", "timer-finish", "", "button button-light button-sm")
    : button(`Start ${pulse.suggestedMinutes} min break`, "pulse-rest", `data-minutes="${pulse.suggestedMinutes}"`, "button button-primary button-sm");
  return `<div class="pulse-banner" role="status">
    <div><strong>Recovery Pulse</strong><span>You studied for ${duration(pulse.stretchSeconds)} without a break. Rest for ${pulse.suggestedMinutes} minutes.</span></div>
    ${actionBtn}
  </div>`;
}

export function idleGapForm(gap) {
  const mins = Math.max(1, Math.round(gap.gapMs / 60000));
  return `<form data-form="idle-gap" class="editor-form">
    <p><strong>Idle gap detected.</strong> Recovery Pulse paused your timer after an idle gap of <strong>${duration(mins * 60)}</strong>.</p>
    <p class="section-note">Choose how to handle this gap so your study log stays accurate.</p>
    <div class="calendar-controls">
      ${button("Trim to before idle", "idle-trim", "", "button button-primary")}
      ${button("Keep full elapsed time", "idle-keep", "", "button button-light")}
      ${button("Discard session", "idle-discard", "", "button button-danger-subtle")}
    </div></form>`;
}

function syllabusRow(node, isChild) {
  const id = `data-id="${html(node.id)}"`;
  const stage = node.stage;
  const subBtn = isChild
    ? ""
    : button(`${icon("plus")} Add subtopic`, "syllabus-create", `data-subject-id="${html(node.subjectId)}" data-parent-id="${html(node.id)}"`, "button button-light button-sm");
  return `<li class="mastery-node${isChild ? " is-child" : ""} stage-${stage}">
    <button type="button" class="stage-chip" data-action="syllabus-cycle" ${id} aria-label="Cycle mastery for ${html(node.title)}, currently ${masteryLabels[stage]}">
      ${icon(stageIcons[stage])}<small>${masteryLabels[stage]}</small>
    </button>
    <span class="mastery-title">${html(node.title)}</span>
    <div class="task-actions">${subBtn}${button("Edit", "syllabus-edit", id, "button button-light button-sm")}${button(icon("x"), "syllabus-delete", `${id} aria-label="Delete ${html(node.title)}"`, "icon-button button-danger-subtle")}</div>
  </li>`;
}

export function renderMasteryMapPanel(data, state) {
  const activeSubjects = data.subjects.filter(row => !row.archived);
  const chosenId = findSubject(data, state.masterySubjectId) ? state.masterySubjectId : (activeSubjects[0]?.id ?? null);
  const subject = findSubject(data, chosenId);
  const picker = activeSubjects.length
    ? `<label><span class="sr-only">Mastery map subject</span><select data-control="mastery-subject">
        ${activeSubjects.map(row => option(row.id, row.name, chosenId)).join("")}</select></label>`
    : "";
  const addChapterBtn = subject ? button(`${icon("plus")} Add chapter`, "syllabus-create", `data-subject-id="${html(subject.id)}"`) : "";
  const summary = subject ? subjectMastery(data, subject.id) : {total: 0, mastered: 0, percent: 0};
  const tree = subject ? syllabusTree(data, subject.id) : [];
  const emptyCta = subject
    ? button(`${icon("plus")} Add chapter`, "syllabus-create", `data-subject-id="${html(subject.id)}"`, "button button-primary button-sm")
    : `<a class="button button-primary button-sm" href="#timer">Open Timer</a>`;
  const listMarkup = tree.length
    ? `<div class="mastery-summary"><div class="mastery-summary-row"><span>${subjectDot(subject.color)}<strong>${html(subject.name)}</strong></span>
        <small>${summary.mastered} of ${plural(summary.total, "topic", "topics")} mastered</small></div>
        <div class="goal-track" role="progressbar" aria-label="Overall mastery" aria-valuenow="${summary.percent}" aria-valuemin="0" aria-valuemax="100"><span class="goal-fill" style="width:${summary.percent}%"></span></div>
        <small class="mastery-score">Overall mastery ${summary.percent}%</small></div>
      <div class="mastery-tree">${tree.map(group => `<div class="mastery-group">
        <ul class="mastery-list">${syllabusRow(group.chapter, false)}${group.children.map(child => syllabusRow(child, true)).join("")}</ul>
      </div>`).join("")}</div>`
    : empty(
      subject ? `No chapters in ${html(subject.name)} yet` : "Add a subject to build a mastery map",
      subject
        ? "Add syllabus chapters and subtopics, then select any stage pill to cycle Untouched, Learning, Practiced, or Mastered."
        : "Create a subject in Timer first, then map its chapters and subtopics here.",
      emptyCta,
    );
  return `<section class="panel mastery-panel">
    <div class="panel-heading"><div><h2>Mastery map</h2><p>Track syllabus chapters and subtopics by subject.</p></div>
      <div class="calendar-controls">${picker}${addChapterBtn}</div></div>
    ${listMarkup}
  </section>`;
}

export function syllabusForm(data, subjectId, node, parentId = null) {
  const targetSubject = node?.subjectId ?? subjectId;
  const chapters = (data.syllabus ?? []).filter(row => row.subjectId === targetSubject && row.parentId === null && row.id !== node?.id);
  const effectiveParent = node ? (node.parentId ?? "") : (parentId ?? "");
  const stages = Object.entries(masteryLabels).map(([k, v]) => option(k, v, node?.stage ?? "untouched")).join("");
  return `<form data-form="syllabus" data-id="${html(node?.id)}" data-subject-id="${html(targetSubject)}" class="editor-form">
    <label>Chapter or subtopic title<input name="title" maxlength="140" value="${html(node?.title)}" placeholder="Chapter 3, Kinematics" required></label>
    <label>Parent chapter<select name="parentId">${option("", "Top-level chapter", effectiveParent)}${chapters.map(row => option(row.id, row.title, effectiveParent)).join("")}</select></label>
    <label>Mastery stage<select name="stage">${stages}</select></label>
    <p class="form-error" role="alert"></p>
    <div class="calendar-controls"><button class="button button-primary" type="submit">Save syllabus item</button>${button("Cancel", "close")}</div></form>`;
}

export function renderArcsDialog(data, state) {
  const rows = arcSummaries(data, state.today);
  const list = rows.map(({arc, studySeconds, resultCount}) => `<li class="arc-row">
    <div class="arc-row-copy"><strong>${html(arc.name)}</strong>${arc.active ? '<span class="arc-pill">Current</span>' : ""}
      <small>${dateLabel(arc.startDate, {month: "short", day: "numeric", year: "numeric"})} to ${arc.endDate ? dateLabel(arc.endDate, {month: "short", day: "numeric", year: "numeric"}) : "Ongoing"}</small>
      <small>${duration(studySeconds)} recorded, ${plural(resultCount, "imported result", "imported results")}</small></div>
    <div class="task-actions">${button("Edit", "arc-edit", `data-id="${html(arc.id)}"`, "button button-light button-sm")}${button("Delete", "arc-delete", `data-id="${html(arc.id)}"`, "button button-danger-subtle button-sm")}</div>
  </li>`).join("");
  return `<div class="editor-form">
    <p class="section-note">Group your history into named academic terms or study periods. Deleting an arc never removes your sessions or imported results.</p>
    ${list ? `<ul class="arc-list">${list}</ul>` : empty("No Focus arcs yet", "Create a Focus arc such as Spring Term or Finals Sprint to filter Stats, Progress, and Focus capsules.", button(`${icon("plus")} New Focus arc`, "arc-create", "", "button button-primary button-sm"))}
    <div class="calendar-controls">${list ? button(`${icon("plus")} New Focus arc`, "arc-create", "", "button button-primary") : ""}${button("Close", "close")}</div>
  </div>`;
}

export function arcForm(arc, today) {
  return `<form data-form="arc" data-id="${html(arc?.id)}" class="editor-form">
    <label>Focus arc name<input name="name" maxlength="80" value="${html(arc?.name)}" placeholder="Spring Semester 2026" required></label>
    <label>Start date<input type="date" name="startDate" value="${html(arc?.startDate ?? today)}" required></label>
    <label>End date, optional if ongoing<input type="date" name="endDate" value="${html(arc?.endDate ?? "")}"></label>
    <label class="consent-check"><input type="checkbox" name="active"${arc?.active ? " checked" : ""}><span>Mark as current Focus arc</span></label>
    <p class="form-error" role="alert"></p>
    <div class="calendar-controls"><button class="button button-primary" type="submit">Save Focus arc</button>${button("Cancel", "close")}</div></form>`;
}

function capsuleSubjects(capsule) {
  if (!capsule.subjects.length) return `<p class="capsule-empty">No focus sessions logged during this window.</p>`;
  return `<ul class="capsule-subjects">${capsule.subjects.map(([name, seconds, color]) => {
    const share = capsule.insights.totalStudy > 0 ? Math.round((seconds / capsule.insights.totalStudy) * 100) : 0;
    return `<li><div class="capsule-sub-row"><span>${subjectDot(color)}<strong>${html(name)}</strong></span><span>${duration(seconds)}, ${share}%</span></div>
      <div class="capsule-bar"><span style="width:${share}%"></span></div></li>`;
  }).join("")}</ul>`;
}

export function renderFocusCapsule(data, state) {
  const arc = (data.seasons ?? []).find(row => row.id === state.arcId) ?? null;
  const scope = state.capsuleScope ?? "week";
  const capsule = buildFocusCapsule(data, state.today, scope, arc);
  const scopeButtons = arc ? "" : `<div class="capsule-tabs">
    ${button("Weekly", "capsule-scope", `data-scope="week" aria-pressed="${checked(scope === "week")}"`, "button button-light button-sm")}
    ${button("Monthly", "capsule-scope", `data-scope="month" aria-pressed="${checked(scope === "month")}"`, "button button-light button-sm")}
  </div>`;
  const wowNote = capsule.wow && (capsule.wow.currentTotal > 0 || capsule.wow.priorTotal > 0)
    ? `<span class="capsule-wow">${capsule.wow.deltaSeconds >= 0 ? "+" : "-"}${duration(Math.abs(capsule.wow.deltaSeconds))} versus prior week</span>`
    : "";
  const bestDay = capsule.bestDay ? `${dateLabel(capsule.bestDay.date)}, ${duration(capsule.bestDay.durationSeconds)}` : "None";
  const longest = capsule.longestSession ? `${capsule.longestSession.subject}, ${duration(capsule.longestSession.seconds)}` : "None";
  const breakShare = capsule.insights.breakShare == null ? "" : `, ${percent(capsule.insights.breakShare)}`;
  const peakWindow = capsule.peakWindow ? replaceDashes(capsule.peakWindow) : "None";
  return `<div class="capsule-wrap">
    <div class="capsule-toolbar">${scopeButtons}${button("Download SVG card", "capsule-download", "", "button button-primary button-sm")}</div>
    <article class="capsule-card">
      <header><h3>${html(capsule.heading)}</h3><p class="capsule-period">${html(replaceDashes(capsule.rangeLabel))}</p></header>
      ${wowNote}
      <div class="capsule-kpis">
        <div><span>Total study</span><strong>${duration(capsule.insights.totalStudy)}</strong></div>
        <div><span>Streak</span><strong>${plural(capsule.streak, "day", "days")}</strong></div>
        <div><span>Active days</span><strong>${number(capsule.insights.activeDays)}</strong></div>
        <div><span>Mastered</span><strong>${capsule.mastery.masteredCount}/${capsule.mastery.totalTopics}</strong></div>
      </div>
      <div class="capsule-section"><h4>Top subjects</h4>${capsuleSubjects(capsule)}</div>
      <dl class="capsule-facts">
        <div><dt>Best day</dt><dd>${html(bestDay)}</dd></div>
        <div><dt>Longest session</dt><dd>${html(longest)}</dd></div>
        <div><dt>Peak focus hour</dt><dd>${html(peakWindow)}</dd></div>
        <div><dt>Breaks logged</dt><dd>${duration(capsule.insights.totalBreak)}${breakShare}</dd></div>
        <div><dt>Imported results</dt><dd>${plural(capsule.practice.count, "record", "records")}${capsule.practice.highlight ? `<small>${html(capsule.practice.highlight.subject)}, ${html(capsule.practice.highlight.summary)}</small>` : ""}</dd></div>
      </dl>
    </article>
  </div>`;
}
