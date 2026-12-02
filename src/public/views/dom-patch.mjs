import {clockText} from "../../shared/data.mjs";
import {studyFor} from "../../shared/model.mjs";
import {oledDriftOffset} from "../core/insights.mjs";
import {timerReading} from "../core/timer.mjs";
import {isAudioActive, timerNoiseSelection} from "../core/timer-session.mjs";
import {checked, sessionFeedback, timerControls, timerStatus} from "./views.mjs";
import {
  activeAudioSource, audioNoteText, clockFaceMarkup, haloHeadCoords, haloRatio, intentionBarMarkup,
  recoveryBanner, routineStripMarkup, sourcePillsMarkup, sourceSignature,
  studioAudioMarkup, studioMetaMarkup, volumePercentFrom,
} from "./studio-views.mjs";

const HALO_CIRCUMFERENCE = 2 * Math.PI * 108;

function setSvgUse(el, symbol) {
  const use = el?.querySelector?.("use");
  use?.setAttribute?.("href", `/icons.svg#${symbol}`);
}

function setIfChanged(el, nextMarkup) {
  if (!el || el.innerHTML === nextMarkup) return false;
  el.innerHTML = nextMarkup;
  return true;
}

export function syncNowPlaying({el, labelEl, toggleEl}, {view, media, audioTouched}) {
  if (!el) return;
  const active = isAudioActive(media);
  const show = view !== "studio" && (active || (audioTouched && Boolean(media?.source)));
  el.hidden = !show;
  el.dataset.playing = active ? "true" : "false";
  if (labelEl) {
    labelEl.textContent = media?.track?.title
      ? `${media.sourceLabel || "Studio audio"}, ${media.track.title}`
      : (media?.sourceLabel || "Studio audio");
  }
  if (toggleEl) {
    toggleEl.setAttribute("aria-label", active ? "Pause audio" : "Play audio");
    setSvgUse(toggleEl, active ? "pause" : "play");
  }
}

export function syncStudioShellActivity(content, {timer, media}) {
  const shell = content?.querySelector?.(".studio-shell");
  if (!shell) return;
  const active = Boolean(timer.active?.started != null || timer.rest || isAudioActive(media));
  shell.dataset.active = active ? "true" : "false";
}

export function patchTimerNoise(content, media) {
  const noiseEl = content?.querySelector?.('[data-control="noise"]');
  if (noiseEl) noiseEl.value = timerNoiseSelection(media);
}

export function patchRecoverySlot(content, data, state, now) {
  const slot = content?.querySelector?.("[data-recovery-slot]");
  if (!slot) return false;
  return setIfChanged(slot, recoveryBanner(data, state, now));
}

function patchSourcePills(container, media, bindRadioGroups) {
  const pillsGroup = container.querySelector?.(".source-pills");
  if (!pillsGroup) return;
  const sig = sourceSignature(media);
  if (container.dataset.sourceSignature !== sig) {
    pillsGroup.innerHTML = sourcePillsMarkup(media);
    container.dataset.sourceSignature = sig;
    bindRadioGroups?.(pillsGroup);
    return;
  }
  const current = activeAudioSource(media);
  const buttons = [...(pillsGroup.querySelectorAll?.('[data-action="audio-source"]') ?? [])];
  const selectedIdx = buttons.findIndex(btn => current && btn.dataset.sourceKind === current.kind && btn.dataset.sourceId === current.id);
  buttons.forEach((btn, idx) => {
    const isSelected = idx === selectedIdx;
    const focusable = isSelected || (selectedIdx === -1 && idx === 0);
    btn.setAttribute("aria-checked", checked(isSelected));
    btn.setAttribute("tabindex", focusable ? "0" : "-1");
  });
}

function patchAudioTransport(container, media) {
  const playing = media?.playback === "playing" || media?.playback === "fading";
  const loading = media?.playback === "loading";
  const toggleBtn = container.querySelector?.('[data-action="audio-toggle"]');
  if (toggleBtn) {
    setSvgUse(toggleBtn, playing || loading ? "pause" : "play");
    const labelEl = toggleBtn.querySelector?.("[data-audio-toggle-label]");
    const text = playing ? "Pause audio" : loading ? "Cancel loading" : "Play audio";
    if (labelEl) labelEl.textContent = text;
    toggleBtn.dataset.tooltip = playing ? "Pause audio" : "Play audio";
  }
  const volumePct = volumePercentFrom(media);
  const muted = Boolean(media?.muted || volumePct === 0);
  const muteBtn = container.querySelector?.('[data-action="audio-mute"]');
  if (muteBtn) {
    const muteLabel = muted ? "Unmute audio" : "Mute audio";
    setSvgUse(muteBtn, muted ? "volume-x" : "volume-2");
    muteBtn.setAttribute("aria-label", muteLabel);
    muteBtn.setAttribute("aria-pressed", checked(muted));
    muteBtn.dataset.tooltip = muteLabel;
  }
  const slider = container.querySelector?.('[data-control="audio-volume"]');
  if (slider) {
    if (Number(slider.value) !== volumePct) slider.value = String(volumePct);
    slider.style?.setProperty?.("--volume-pct", `${volumePct}%`);
    slider.setAttribute?.("aria-valuetext", `${volumePct} percent`);
  }
  const valueEl = container.querySelector?.("[data-volume-value]");
  if (valueEl) valueEl.textContent = `${volumePct}%`;
}

export function patchStudioAudio(container, media, studioPrefs, {bindRadioGroups} = {}) {
  if (!container) return false;
  const slider = container.querySelector?.('[data-control="audio-volume"]');
  if (!slider) {
    container.innerHTML = studioAudioMarkup(media, studioPrefs);
    container.dataset.sourceSignature = sourceSignature(media);
    bindRadioGroups?.(container);
    return true;
  }
  patchSourcePills(container, media, bindRadioGroups);
  patchAudioTransport(container, media);
  const endSelect = container.querySelector?.('[data-control="end-action"]');
  if (endSelect && endSelect.value !== (studioPrefs?.countdownEndAction ?? "fade")) {
    endSelect.value = studioPrefs?.countdownEndAction ?? "fade";
  }
  const chimeBox = container.querySelector?.('[data-control="countdown-chime"]');
  if (chimeBox) chimeBox.checked = Boolean(studioPrefs?.countdownChime);
  const noteEl = container.querySelector?.(".studio-note");
  if (noteEl) {
    const noteText = audioNoteText(media);
    noteEl.textContent = noteText;
    noteEl.hidden = !noteText;
  }
  return true;
}

function patchStudioHeader(shell, {data, currentSubjectId, locked, available, face, isZen, isFullscreen, quietActive, intentionEnabled}) {
  setIfChanged(shell.querySelector?.("[data-studio-meta]"), studioMetaMarkup(data, currentSubjectId, locked, available));
  for (const btn of shell.querySelectorAll?.('[data-action="studio-face"]') ?? []) {
    const isSelected = btn.dataset.face === face;
    btn.setAttribute("aria-checked", checked(isSelected));
    btn.setAttribute("tabindex", isSelected ? "0" : "-1");
  }
  const zenBtn = shell.querySelector?.('[data-action="zen-toggle"]');
  if (zenBtn) {
    zenBtn.setAttribute("aria-pressed", checked(isZen));
    const zenLabel = zenBtn.querySelector?.("[data-zen-label]");
    if (zenLabel) zenLabel.textContent = isZen ? "Full studio" : "Audio only";
  }
  const fsBtn = shell.querySelector?.('[data-action="fullscreen-toggle"]');
  if (fsBtn) {
    fsBtn.setAttribute("aria-pressed", checked(isFullscreen));
    setSvgUse(fsBtn, isFullscreen ? "minimize" : "maximize");
    const fsLabel = fsBtn.querySelector?.("[data-fullscreen-label]");
    if (fsLabel) fsLabel.textContent = isFullscreen ? "Exit fullscreen" : "Fullscreen";
  }
  const quietBox = shell.querySelector?.('[data-control="quiet-active"]');
  if (quietBox) quietBox.checked = quietActive;
  const intentBox = shell.querySelector?.('[data-control="intention-enabled"]');
  if (intentBox) intentBox.checked = intentionEnabled;
}

export function patchStudioMounted(content, data, state, media, intentionState, helpers) {
  const shell = content?.querySelector?.(".studio-shell");
  if (!shell) return false;
  const {timer} = state;
  const studio = state.studio ?? {};
  const now = helpers.now ?? Date.now();
  const face = state.preferences?.deskFace ?? "minimal";
  const isZen = studio.deckMode === "zen";
  const quietActive = Boolean(studio.quietActive);
  const intentionEnabled = Boolean(studio.intentionEnabled);
  const isFullscreen = Boolean(state.fullscreen);
  const reading = timerReading(timer, now);
  const available = data.subjects.some(subject => !subject.archived);
  const locked = Boolean(timer.active || timer.rest);
  const currentSubjectId = timer.active?.subjectId ?? state.subjectId;
  const faceState = timer.rest ? "break" : timer.active ? (timer.active.started === null ? "paused" : "running") : "idle";
  const active = Boolean(timer.active?.started != null || timer.rest || isAudioActive(media));

  shell.dataset.deskFace = face;
  shell.dataset.zen = checked(isZen);
  shell.dataset.quietActive = checked(quietActive);
  shell.dataset.active = checked(active);
  shell.dataset.timerState = faceState;

  patchStudioHeader(shell, {data, currentSubjectId, locked, available, face, isZen, isFullscreen, quietActive, intentionEnabled});

  const clockSlot = shell.querySelector?.("[data-studio-clock-slot]");
  if (clockSlot) {
    const todayData = studyFor(data, state.today);
    const goalSec = (data.settings?.dailyGoalMinutes ?? 240) * 60;
    const ratio = haloRatio(timer, todayData.durationSeconds, goalSec, now);
    const drift = oledDriftOffset(Math.floor(now / 60000));
    if (clockSlot.dataset.face !== face) {
      clockSlot.dataset.face = face;
      clockSlot.innerHTML = clockFaceMarkup(face, reading, ratio, drift);
    } else {
      updateClockElements(shell, shell, {snapshot: data, state, reading, now, view: "studio"});
    }
  }
  const statusEl = shell.querySelector?.("[data-timer-status]");
  if (statusEl) statusEl.textContent = timerStatus(timer, reading);
  setIfChanged(shell.querySelector?.("[data-oled-badge-slot]"), face === "oled" ? '<span class="oled-badge">OLED pixel drift is active</span>' : "");

  const intentionSlot = shell.querySelector?.("[data-intention-slot]");
  if (intentionSlot && intentionSlot.dataset.enabled !== checked(intentionEnabled)) {
    intentionSlot.dataset.enabled = checked(intentionEnabled);
    intentionSlot.innerHTML = intentionBarMarkup(intentionEnabled, intentionState);
    helpers.bindIntention?.();
  }
  const actionsSlot = shell.querySelector?.("[data-timer-actions-slot]");
  const nextControls = timerControls(timer, available);
  if (actionsSlot && actionsSlot.innerHTML !== nextControls) {
    helpers.replaceMarkup?.(actionsSlot, nextControls);
  }
  setIfChanged(shell.querySelector?.("[data-routine-strip-slot]"), routineStripMarkup(studio.routines ?? []));
  patchStudioAudio(shell.querySelector?.("[data-studio-audio]"), media, studio, {bindRadioGroups: helpers.bindRadioGroups});
  setIfChanged(content.querySelector?.("[data-session-feedback-slot]"), sessionFeedback(state));
  return true;
}

function patchFlipUnit(doc, content, unitKey, nextValue) {
  const selector = `[data-flip-unit="${unitKey}"]`;
  const unit = content?.querySelector?.(selector) ?? doc?.querySelector?.(selector);
  if (!unit) return;
  const prev = unit.dataset?.flipValue;
  if (prev === nextValue) return;
  const setPart = (partSel, val) => {
    const node = unit.querySelector?.(partSel);
    if (node) node.textContent = val;
  };
  const oldVal = prev ?? nextValue;
  setPart("[data-flip-flap-top]", oldVal);
  setPart("[data-flip-prev-bottom]", oldVal);
  setPart("[data-flip-next-top]", nextValue);
  setPart("[data-flip-flap-bottom]", nextValue);
  unit.dataset.flipValue = nextValue;
  unit.dataset.flipPhase = unit.dataset.flipPhase === "a" ? "b" : "a";
}

export function patchHaloRing(doc, content, {snapshot, state, now}) {
  const ring = content?.querySelector?.("[data-halo-ring]") ?? doc?.querySelector?.("[data-halo-ring]");
  if (!ring) return false;
  const goalSec = (snapshot.settings?.dailyGoalMinutes ?? 240) * 60;
  const todaySec = studyFor(snapshot, state.today).durationSeconds;
  const ratio = haloRatio(state.timer, todaySec, goalSec, now);
  ring.setAttribute("stroke-dashoffset", (HALO_CIRCUMFERENCE * (1 - ratio)).toFixed(2));
  ring.dataset.empty = ratio <= 0 ? "true" : "false";
  ring.dataset.haloRatio = ratio.toFixed(6);
  const head = content?.querySelector?.("[data-halo-head]") ?? doc?.querySelector?.("[data-halo-head]");
  if (head) {
    const coords = haloHeadCoords(ratio);
    head.setAttribute("cx", coords.cx);
    head.setAttribute("cy", coords.cy);
    head.dataset.visible = coords.visible ? "true" : "false";
  }
  return true;
}

export function updateClockElements(doc, content, {snapshot, state, reading, now, view}) {
  const formatted = clockText(reading.seconds);
  const [hh, mm, ss] = formatted.split(":");
  const setAll = (selector, value) => {
    const seen = new Set();
    for (const root of [doc, content]) {
      for (const el of root?.querySelectorAll?.(selector) ?? []) {
        if (seen.has(el)) continue;
        seen.add(el);
        el.textContent = value;
      }
    }
  };
  setAll("[data-timer-clock]", formatted);
  setAll("[data-clock-h]", hh);
  setAll("[data-clock-m]", mm);
  setAll("[data-clock-s]", ss);
  patchFlipUnit(doc, content, "h", hh);
  patchFlipUnit(doc, content, "m", mm);
  patchFlipUnit(doc, content, "s", ss);
  patchHaloRing(doc, content, {snapshot, state, now});

  const oledOpen = view === "studio" && state.preferences.deskFace === "oled";
  const minute = Math.floor(now / 60000);
  if (oledOpen && minute !== state.lastDriftMinute) {
    const wrap = content?.querySelector?.("[data-oled-wrap]") ?? doc?.querySelector?.("[data-oled-wrap]");
    if (wrap) {
      state.lastDriftMinute = minute;
      const drift = oledDriftOffset(minute);
      wrap.style.setProperty("--drift-x", `${drift.x}px`);
      wrap.style.setProperty("--drift-y", `${drift.y}px`);
    }
  }
}
