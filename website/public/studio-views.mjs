import {clockText, dateLabel, duration} from "./data.mjs";
import {findSubject, studyFor} from "./model.mjs";
import {deskFaceNames} from "./preferences.mjs";
import {activeElapsedMs, presetDurations, timerReading} from "./timer.mjs";
import {
  arcSummaries, buildFocusCapsule, masteryLabels, oledDriftOffset,
  recoveryPulse, subjectMastery, syllabusTree,
} from "./insights.mjs";
import {button, checked, empty, html, icon, number, option, percent, plural, sessionFeedback, subjectDot} from "./views.mjs";

const HALO_CIRCUMFERENCE = 2 * Math.PI * 108;
const stageIcons = {untouched: "circle", learning: "circle-dashed", practiced: "list", mastered: "check"};

export function haloRatio(timer, todaySeconds, goalSeconds, now) {
  if (timer.rest?.until != null) {
    const total = Math.max(1000, timer.rest.until - timer.rest.started);
    return Math.min(1, Math.max(0, (now - timer.rest.started) / total));
  }
  const {work, rollover} = presetDurations(timer);
  const ms = activeElapsedMs(timer.active, now);
  if (work && !rollover) return Math.min(1, ms / work);
  return Math.min(1, (todaySeconds + ms / 1000) / Math.max(60, goalSeconds));
}

function clockFaceMarkup(face, reading, ratio, drift) {
  const formatted = clockText(reading.seconds);
  if (face === "flip") {
    const [hh, mm, ss] = formatted.split(":");
    return `<div class="flip-clock" aria-live="off">
      <div class="flip-unit"><strong data-clock-h>${hh}</strong><span>Hours</span></div>
      <span class="flip-sep" aria-hidden="true">:</span>
      <div class="flip-unit"><strong data-clock-m>${mm}</strong><span>Minutes</span></div>
      <span class="flip-sep" aria-hidden="true">:</span>
      <div class="flip-unit"><strong data-clock-s>${ss}</strong><span>Seconds</span></div>
    </div>`;
  }
  if (face === "halo") {
    const offset = HALO_CIRCUMFERENCE * (1 - ratio);
    return `<div class="halo-clock">
      <svg class="halo-svg" viewBox="0 0 240 240" aria-hidden="true">
        <circle class="halo-track" cx="120" cy="120" r="108"/>
        <circle class="halo-progress" data-halo-ring cx="120" cy="120" r="108"
          stroke-dasharray="${HALO_CIRCUMFERENCE.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}"/>
      </svg>
      <strong class="desk-clock halo-digits" data-timer-clock>${formatted}</strong>
    </div>`;
  }
  const driftStyle = face === "oled" ? ` style="--drift-x:${drift.x}px;--drift-y:${drift.y}px"` : "";
  return `<div class="desk-digits-wrap"${driftStyle}><strong class="desk-clock" data-timer-clock>${formatted}</strong></div>`;
}

export function deskAudioMarkup(audio) {
  const status = audio?.status ?? "idle";
  if (status !== "ready") {
    const text = status === "unavailable" ? "Audio unavailable. Ambient sound is available in Timer." : "Loading audio…";
    return `<span class="desk-audio-label">${icon("headphones")} Undertone</span><span class="desk-audio-message" role="status">${text}</span>`;
  }
  const playing = audio.playback === "playing";
  const loading = audio.playback === "loading";
  const label = playing ? "Pause audio" : loading ? "Cancel playback" : "Play audio";
  return `<span class="desk-audio-label">${icon("headphones")} Undertone</span>
    <label><span class="sr-only">Undertone category</span><select data-control="undertone-category">
      ${audio.categories.map(item => option(item.id, item.label, audio.categoryId)).join("")}
    </select></label>
    ${button(`${icon(playing || loading ? "pause" : "play")} ${label}`, "undertone-toggle", "", "button button-on-dark")}
    <label class="desk-volume">${icon("volume-2")}<span class="sr-only">Undertone volume</span>
      <input type="range" min="0" max="100" value="${Math.round(audio.volume * 100)}" data-control="undertone-volume">
    </label>
    ${audio.error ? `<p class="desk-audio-error" role="status">${html(audio.error)}</p>` : ""}`;
}

export function deskStudioMarkup(data, state, statusLabel, controlsMarkup, undertone) {
  const {timer} = state;
  const now = Date.now();
  const face = state.preferences.deskFace ?? "minimal";
  const reading = timerReading(timer, now);
  const subject = findSubject(data, timer.active?.subjectId ?? state.subjectId);
  const todayData = studyFor(data, state.today);
  const goalSec = (data.settings?.dailyGoalMinutes ?? 240) * 60;
  const ratio = haloRatio(timer, todayData.durationSeconds, goalSec, now);
  const drift = oledDriftOffset(Math.floor(now / 60000));
  const faceButtons = Object.entries(deskFaceNames).map(([id, label]) => button(
    label, "desk-face", `data-face="${id}" aria-pressed="${checked(id === face)}"`, "desk-face-pill",
  )).join("");
  const oledBadge = face === "oled" ? `<span class="oled-badge">OLED pixel drift active</span>` : "";
  return `<div class="desk-shell" data-desk-face="${face}">
    <div class="desk-top">
      <div class="desk-meta"><span>Desk Studio</span><strong>${html(subject?.name ?? "No subject selected")}</strong></div>
      ${button(`${icon("x")} Exit`, "desk-close", 'aria-label="Exit Desk Studio" autofocus', "button button-on-dark")}
      <div class="desk-face-bar" role="group" aria-label="Desk clock face">${faceButtons}</div>
    </div>
    <div class="desk-clock-wrap">
      ${clockFaceMarkup(face, reading, ratio, drift)}
      <span class="desk-status">${statusLabel}</span>
      ${oledBadge}
    </div>
    <div class="desk-bottom">
      <div class="timer-actions">${controlsMarkup}</div>
      <div class="desk-audio" data-desk-audio>${deskAudioMarkup(undertone)}</div>
      ${sessionFeedback(state)}
    </div>
  </div>`;
}

function hasPostSessionRecovery(timer) {
  return !timer.active && Boolean(timer.recoveryReason) && timer.nextRest > 0;
}

export function recoveryBanner(data, state) {
  const {timer} = state;
  if (timer.rest) return "";
  if (hasPostSessionRecovery(timer)) {
    const mins = Math.round(timer.nextRest / 60000);
    return `<div class="pulse-banner" role="status">
      <div><strong>Recovery Pulse</strong><span>${html(timer.recoveryReason)}</span></div>
      ${button(`Start ${mins}m Break`, "start-rest", "", "button button-primary button-sm")}
    </div>`;
  }
  const activeMs = activeElapsedMs(timer.active, Date.now());
  const pulse = recoveryPulse(data, state.today, activeMs);
  if (!pulse) return "";
  const actionBtn = timer.active
    ? button("Finish & Rest", "timer-finish", "", "button button-light button-sm")
    : button(`Start ${pulse.suggestedMinutes}m Break`, "pulse-rest", `data-minutes="${pulse.suggestedMinutes}"`, "button button-primary button-sm");
  return `<div class="pulse-banner" role="status">
    <div><strong>Recovery Pulse</strong><span>You’ve studied for ${duration(pulse.stretchSeconds)} without a break. Try resting for ${pulse.suggestedMinutes} min.</span></div>
    ${actionBtn}
  </div>`;
}

export function idleGapForm(gap) {
  const mins = Math.max(1, Math.round(gap.gapMs / 60000));
  return `<form data-form="idle-gap" class="editor-form">
    <p><strong>Recovery Pulse</strong> paused your timer after detecting an idle or sleep gap of <strong>${duration(mins * 60)}</strong>.</p>
    <p class="section-note">Choose how to handle the unmonitored gap so your heatmap stays accurate.</p>
    <div class="calendar-controls">
      ${button("Trim to Before Idle", "idle-trim", "", "button button-primary")}
      ${button("Keep Full Elapsed Time", "idle-keep", "", "button button-light")}
      ${button("Discard Session", "idle-discard", "", "button button-danger-subtle")}
    </div></form>`;
}

function syllabusRow(node, isChild) {
  const id = `data-id="${html(node.id)}"`;
  const stage = node.stage;
  const subBtn = isChild ? "" : button(`${icon("plus")} Subtopic`, "syllabus-create", `data-subject-id="${html(node.subjectId)}" data-parent-id="${html(node.id)}"`);
  return `<li class="mastery-node${isChild ? " is-child" : ""} stage-${stage}">
    <button type="button" class="stage-chip" data-action="syllabus-cycle" ${id} aria-label="Cycle mastery for ${html(node.title)} (currently ${masteryLabels[stage]})">
      ${icon(stageIcons[stage])}<small>${masteryLabels[stage]}</small>
    </button>
    <span class="mastery-title">${html(node.title)}</span>
    <div class="task-actions">${subBtn}${button("Edit", "syllabus-edit", id)}${button(icon("x"), "syllabus-delete", `${id} aria-label="Delete ${html(node.title)}"`, "button button-danger-subtle")}</div>
  </li>`;
}

export function renderMasteryMapPanel(data, state) {
  const activeSubjects = data.subjects.filter(row => !row.archived);
  const chosenId = findSubject(data, state.masterySubjectId) ? state.masterySubjectId : (activeSubjects[0]?.id ?? null);
  const subject = findSubject(data, chosenId);
  const picker = activeSubjects.length
    ? `<label><span class="sr-only">Mastery Map subject</span><select data-control="mastery-subject">
        ${activeSubjects.map(row => option(row.id, row.name, chosenId)).join("")}</select></label>`
    : "";
  const addChapterBtn = subject ? button(`${icon("plus")} Add Chapter`, "syllabus-create", `data-subject-id="${html(subject.id)}"`) : "";
  const summary = subject ? subjectMastery(data, subject.id) : {total: 0, mastered: 0, percent: 0};
  const tree = subject ? syllabusTree(data, subject.id) : [];
  const listMarkup = tree.length
    ? `<div class="mastery-summary"><div class="mastery-summary-row"><span>${subjectDot(subject.color)}<strong>${html(subject.name)}</strong></span>
        <small>${summary.mastered} of ${plural(summary.total, "topic", "topics")} mastered</small></div>
        <div class="goal-track" role="progressbar" aria-label="Overall mastery" aria-valuenow="${summary.percent}"><span class="goal-fill" style="width:${summary.percent}%"></span></div>
        <small class="mastery-score">Overall mastery ${summary.percent}%</small></div>
      <div class="mastery-tree">${tree.map(group => `<div class="mastery-group">
        <ul class="mastery-list">${syllabusRow(group.chapter, false)}${group.children.map(child => syllabusRow(child, true)).join("")}</ul>
      </div>`).join("")}</div>`
    : empty(
      subject ? `No chapters in ${html(subject.name)} yet` : "Add a subject to build a Mastery Map",
      subject
        ? "Add syllabus chapters and subtopics, then tap any stage pill to track Untouched, Learning, Practiced, or Mastered."
        : "Create a subject in Focus Timer first, then map out its chapters and subtopics here.",
    );
  return `<section class="panel mastery-panel">
    <div class="panel-heading"><div><h2>Mastery Map</h2><p>Per-subject syllabus tree &amp; chapter mastery progress.</p></div>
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
    <label>Chapter or subtopic title<input name="title" maxlength="140" value="${html(node?.title)}" placeholder="e.g., Chapter 3: Kinematics" required></label>
    <label>Parent chapter<select name="parentId">${option("", "Top-level chapter", effectiveParent)}${chapters.map(row => option(row.id, row.title, effectiveParent)).join("")}</select></label>
    <label>Mastery stage<select name="stage">${stages}</select></label>
    <p class="form-error" role="alert"></p>
    <button class="button button-primary" type="submit">Save Syllabus Item</button></form>`;
}

export function renderArcsDialog(data, state) {
  const rows = arcSummaries(data, state.today);
  const list = rows.map(({arc, studySeconds, resultCount}) => `<li class="arc-row">
    <div class="arc-row-copy"><strong>${html(arc.name)}</strong>${arc.active ? '<span class="arc-pill">Current</span>' : ""}
      <small>${dateLabel(arc.startDate, {month: "short", day: "numeric", year: "numeric"})} – ${arc.endDate ? dateLabel(arc.endDate, {month: "short", day: "numeric", year: "numeric"}) : "Ongoing"}</small>
      <small>${duration(studySeconds)} recorded, ${plural(resultCount, "imported result", "imported results")}</small></div>
    <div class="task-actions">${button("Edit", "arc-edit", `data-id="${html(arc.id)}"`)}${button("Delete", "arc-delete", `data-id="${html(arc.id)}"`, "button button-danger-subtle")}</div>
  </li>`).join("");
  return `<div class="editor-form">
    <p class="section-note">Group your history into named academic terms or study eras. Deleting an arc never removes your sessions or imported results.</p>
    ${list ? `<ul class="arc-list">${list}</ul>` : empty("No Focus Arcs yet", "Create an arc like Spring Term or Finals Sprint to filter Stats, Progress, and Focus Capsules by era.")}
    <div class="calendar-controls">${button(`${icon("plus")} New Focus Arc`, "arc-create", "", "button button-primary")}${button("Close", "close")}</div>
  </div>`;
}

export function arcForm(arc, today) {
  return `<form data-form="arc" data-id="${html(arc?.id)}" class="editor-form">
    <label>Focus Arc name<input name="name" maxlength="80" value="${html(arc?.name)}" placeholder="e.g., Spring Semester 2026" required></label>
    <label>Start date<input type="date" name="startDate" value="${html(arc?.startDate ?? today)}" required></label>
    <label>End date (leave blank if ongoing)<input type="date" name="endDate" value="${html(arc?.endDate ?? "")}"></label>
    <label class="consent-check"><input type="checkbox" name="active" ${arc?.active ? "checked" : ""}><span>Mark as current Focus Arc</span></label>
    <p class="form-error" role="alert"></p>
    <div class="calendar-controls"><button class="button button-primary" type="submit">Save Focus Arc</button>${button("Cancel", "close")}</div></form>`;
}

function capsuleSubjects(capsule) {
  if (!capsule.subjects.length) return `<p class="capsule-empty">No focus sessions logged during this window.</p>`;
  return `<ul class="capsule-subjects">${capsule.subjects.map(([name, seconds, color]) => {
    const share = capsule.insights.totalStudy > 0 ? Math.round((seconds / capsule.insights.totalStudy) * 100) : 0;
    return `<li><div class="capsule-sub-row"><span>${subjectDot(color)}<strong>${html(name)}</strong></span><span>${duration(seconds)} (${share}%)</span></div>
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
    ? `<span class="capsule-wow">${capsule.wow.deltaSeconds >= 0 ? "+" : "-"}${duration(Math.abs(capsule.wow.deltaSeconds))} vs. prior week</span>`
    : "";
  const bestDay = capsule.bestDay ? `${dateLabel(capsule.bestDay.date)} (${duration(capsule.bestDay.durationSeconds)})` : "—";
  const longest = capsule.longestSession ? `${capsule.longestSession.subject} (${duration(capsule.longestSession.seconds)})` : "—";
  return `<div class="capsule-wrap">
    <div class="capsule-toolbar">${scopeButtons}${button("Download SVG Card", "capsule-download", "", "button button-primary button-sm")}</div>
    <article class="capsule-card">
      <header><h3>${html(capsule.heading)}</h3><p class="capsule-period">${html(capsule.rangeLabel)}</p></header>
      ${wowNote}
      <div class="capsule-kpis">
        <div><span>Total Study</span><strong>${duration(capsule.insights.totalStudy)}</strong></div>
        <div><span>Streak</span><strong>${plural(capsule.streak, "day", "days")}</strong></div>
        <div><span>Active Days</span><strong>${number(capsule.insights.activeDays)}</strong></div>
        <div><span>Mastered</span><strong>${capsule.mastery.masteredCount}/${capsule.mastery.totalTopics}</strong></div>
      </div>
      <div class="capsule-section"><h4>Top Subjects</h4>${capsuleSubjects(capsule)}</div>
      <dl class="capsule-facts">
        <div><dt>Best day</dt><dd>${html(bestDay)}</dd></div>
        <div><dt>Longest session</dt><dd>${html(longest)}</dd></div>
        <div><dt>Peak focus hour</dt><dd>${html(capsule.peakWindow ?? "—")}</dd></div>
        <div><dt>Breaks logged</dt><dd>${duration(capsule.insights.totalBreak)} (${percent(capsule.insights.breakShare)})</dd></div>
        <div><dt>Imported results</dt><dd>${plural(capsule.practice.count, "record", "records")}${capsule.practice.highlight ? `<small>${html(capsule.practice.highlight.subject)} (${html(capsule.practice.highlight.summary)})</small>` : ""}</dd></div>
      </dl>
    </article>
  </div>`;
}
