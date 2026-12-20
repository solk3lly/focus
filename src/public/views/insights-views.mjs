import {dateLabel, duration} from "../../shared/data.mjs";
import {findSubject} from "../../shared/model.mjs";
import {ODD_HOME} from "../core/project-routes.mjs";
import {activeElapsedMs} from "../core/timer.mjs";
import {
  arcSummaries, buildFocusCapsule, masteryLabels,
  recoveryPulse, subjectMastery, syllabusTree,
} from "../core/insights.mjs";
import {
  button, checked, empty, html, icon, number, option, percent, plural, subjectDot,
} from "./views.mjs";

const stageIcons = {untouched: "circle", learning: "circle-dashed", practiced: "list", mastered: "check"};

function replaceDashes(value) {
  return String(value ?? "").replace(/\s*[–—]\s*/g, " to ");
}

function hasPostSessionRecovery(timer) {
  return !timer.active && Boolean(timer.recoveryReason) && timer.nextRest > 0;
}

export function recoveryBanner(data, state, now = state.now ?? Date.now(), index = null) {
  const {timer} = state;
  if (timer.rest) return "";
  if (hasPostSessionRecovery(timer)) {
    return `<div class="pulse-banner" role="status">
      <div><strong>Recovery Pulse</strong><span>${html(timer.recoveryReason)}</span></div>
    </div>`;
  }
  const activeMs = activeElapsedMs(timer.active, now);
  const pulse = recoveryPulse(data, state.today, activeMs, index);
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
    <p class="section-note">Choose how to handle this gap so your study log stays accurate. Single sessions are capped at 12 hours, and timers left idle for 24 hours expire automatically.</p>
    <div class="calendar-controls">
      ${button("Trim to before idle", "idle-trim", "", "button button-primary")}
      ${button("Keep full elapsed time", "idle-keep", "", "button button-light")}
      ${button("Discard session", "idle-discard", "", "button button-danger-subtle")}
    </div></form>`;
}

function syllabusRow(node, isChild, collapseControl = "", locale = "en") {
  const id = `data-id="${html(node.id)}"`;
  const stage = node.stage;
  const linked = locale === "id" ? "Penguasaan dikelola di Odd Subject" : "Mastery is managed in Odd Subject";
  const subBtn = isChild
    ? ""
    : button(`${icon("plus")} Add subtopic`, "syllabus-create", `data-subject-id="${html(node.subjectId)}" data-parent-id="${html(node.id)}"`, "button button-light button-sm");
  const stageKey = Object.hasOwn(masteryLabels, stage) ? stage : "untouched";
  const stageLabel = masteryLabels[stageKey];
  const stageIcon = Object.hasOwn(stageIcons, stageKey) ? stageIcons[stageKey] : stageIcons.untouched;
  return `<li class="mastery-node${isChild ? " is-child" : ""} stage-${html(stageKey)}">
    <button type="button" class="stage-chip" data-action="syllabus-cycle" ${id}${node.oddTopicId ? " disabled" : ""} aria-label="${node.oddTopicId ? linked : `Cycle mastery for ${html(node.title)}, currently ${html(stageLabel)}`} ">
      ${icon(stageIcon)}<small>${html(stageLabel)}</small>
    </button>
    <span class="mastery-title">${collapseControl}${html(node.title)}</span>
    <div class="task-actions">${node.oddTopicId ? `<a class="linked-mastery" href="${ODD_HOME}?view=mastery#review-${encodeURIComponent(node.oddTopicId)}">${locale === "id" ? "Tertaut ke Odd Subject" : "Linked to Odd Subject"}</a>` : ""}${subBtn}${button(locale === "id" ? "Edit" : "Edit", "syllabus-edit", id, "button button-light button-sm")}${button(icon("x"), "syllabus-delete", `${id} aria-label="Delete ${html(node.title)}"`, "icon-button button-danger-subtle")}</div>
  </li>`;
}

export function renderMasteryMapPanel(data, state, index = null) {
  const activeSubjects = data.subjects.filter(row => !row.archived);
  const chosenId = findSubject(data, state.masterySubjectId, index) ? state.masterySubjectId : (activeSubjects[0]?.id ?? null);
  const subject = findSubject(data, chosenId, index);
  const masteryFilter = ["all", "active", "mastered"].includes(state.masteryFilter) ? state.masteryFilter : "all";
  const collapsedSet = state.collapsedChapters instanceof Set ? state.collapsedChapters : new Set();
  const key = JSON.stringify([chosenId, masteryFilter, [...collapsedSet], state.locale]);
  const cached = index?.masteryPanel;
  if (cached?.key === key && cached.syllabus === data.syllabus && cached.subjects === data.subjects) return cached.markup;
  const picker = activeSubjects.length
    ? `<label><span class="sr-only">Mastery map subject</span><select data-control="mastery-subject">
        ${activeSubjects.map(row => option(row.id, row.name, chosenId)).join("")}</select></label>`
    : "";
  const filterSelect = subject
    ? `<label><span class="sr-only">Filter mastery topics</span><select data-control="mastery-filter">
        ${option("all", "All stages", masteryFilter)}${option("active", "Not mastered", masteryFilter)}${option("mastered", "Mastered", masteryFilter)}</select></label>`
    : "";
  const addChapterBtn = subject ? button(`${icon("plus")} Add chapter`, "syllabus-create", `data-subject-id="${html(subject.id)}"`) : "";
  const summary = subject ? subjectMastery(data, subject.id, index) : {total: 0, mastered: 0, percent: 0};
  const tree = subject ? syllabusTree(data, subject.id) : [];
  const matchesFilter = row => masteryFilter === "all" || (masteryFilter === "mastered" ? row.stage === "mastered" : row.stage !== "mastered");
  const filteredTree = tree
    .map(group => ({...group, visibleChildren: group.children.filter(matchesFilter)}))
    .filter(group => matchesFilter(group.chapter) || group.visibleChildren.length > 0);
  const emptyCta = subject
    ? button(`${icon("plus")} Add chapter`, "syllabus-create", `data-subject-id="${html(subject.id)}"`, "button button-primary button-sm")
    : `<a class="button button-primary button-sm" href="#timer">Open Timer</a>`;
  const treeMarkup = filteredTree.length
    ? `<div class="mastery-tree">${filteredTree.map(group => {
        const hasChildren = group.visibleChildren.length > 0;
        const collapsed = hasChildren && collapsedSet.has(group.chapter.id);
        const masteredChildren = group.children.filter(row => row.stage === "mastered").length;
        const toggle = hasChildren
          ? `<button type="button" class="mastery-chapter-toggle" data-action="chapter-toggle" data-id="${html(group.chapter.id)}" aria-expanded="${checked(!collapsed)}" aria-label="${collapsed ? "Expand" : "Collapse"} ${html(group.chapter.title)}">${icon("chevron-right")}<span class="mastery-count tabular">${masteredChildren}/${group.children.length}</span></button>`
          : "";
        return `<div class="mastery-group${collapsed ? " is-collapsed" : ""}">
        <ul class="mastery-list">${syllabusRow(group.chapter, false, toggle, state.locale)}${collapsed ? "" : group.visibleChildren.map(child => syllabusRow(child, true, "", state.locale)).join("")}</ul>
      </div>`;
      }).join("")}</div>`
    : '<p class="section-note">No topics match this mastery filter.</p>';
  const listMarkup = tree.length
    ? `<div class="mastery-summary"><div class="mastery-summary-row"><span>${subjectDot(subject.color)}<strong>${html(subject.name)}</strong></span>
        <small>${summary.mastered} of ${plural(summary.total, "topic", "topics")} mastered</small></div>
        <div class="goal-track" role="progressbar" aria-label="Overall mastery" aria-valuenow="${summary.percent}" aria-valuemin="0" aria-valuemax="100"><span class="goal-fill" style="width:${summary.percent}%"></span></div>
        <small class="mastery-score">Overall mastery ${summary.percent}%</small></div>
      ${treeMarkup}`
    : empty(
      subject ? `No chapters in ${html(subject.name)} yet` : "Add a subject to build a mastery map",
      subject
        ? "Add syllabus chapters and subtopics, then select any stage pill to cycle Untouched, Learning, Practiced, or Mastered."
        : "Create a subject in Timer first, then map its chapters and subtopics here.",
      emptyCta,
    );
  const markup = `<section class="panel mastery-panel">
    <div class="panel-heading"><div><h2>Mastery map</h2><p>Track syllabus chapters and subtopics by subject.</p></div>
      <div class="calendar-controls">${picker}${filterSelect}${addChapterBtn}</div></div>
    ${listMarkup}
  </section>`;
  if (index) index.masteryPanel = {key, markup, syllabus:data.syllabus, subjects:data.subjects};
  return markup;
}

export function syllabusForm(data, subjectId, node, parentId = null, locale = "en", oddTopics = []) {
  const targetSubject = node?.subjectId ?? subjectId;
  const hasChildren = Boolean(node && (data.syllabus ?? []).some(row => row.parentId === node.id));
  const chapters = hasChildren
    ? []
    : (data.syllabus ?? []).filter(row => row.subjectId === targetSubject && row.parentId === null && row.id !== node?.id);
  const effectiveParent = hasChildren ? "" : (node ? (node.parentId ?? "") : (parentId ?? ""));
  const stages = Object.entries(masteryLabels).map(([k, v]) => option(k, v, node?.stage ?? "untouched")).join("");
  const savedStageLabel = locale === "id"
    ? ({untouched: "Belum dipelajari", learning: "Sedang dipelajari", practiced: "Berlatih", mastered: "Dikuasai"}[node?.legacyStage ?? node?.stage] ?? "Belum dipelajari")
    : (masteryLabels[node?.legacyStage ?? node?.stage] ?? "Untouched");
  const parentField = hasChildren
    ? `<label>Parent chapter<select name="parentId" disabled>${option("", "Top-level chapter", "")}</select></label>
    <input type="hidden" name="parentId" value="">
    <p class="section-note">Move or remove subtopics before nesting this chapter under another chapter.</p>`
    : `<label>Parent chapter<select name="parentId">${option("", "Top-level chapter", effectiveParent)}${chapters.map(row => option(row.id, row.title, effectiveParent)).join("")}</select></label>`;
  return `<form data-form="syllabus" data-id="${html(node?.id)}" data-subject-id="${html(targetSubject)}" class="editor-form">
    <label>Chapter or subtopic title<input name="title" maxlength="140" value="${html(node?.title)}" placeholder="Chapter 3, Kinematics" required></label>
    ${parentField}
    <label>Mastery stage<select name="stage"${node?.oddTopicId ? " disabled" : ""}>${stages}</select></label>
    ${node ? (locale === "id"
      ? `<label>Topik Odd Subject, opsional<select name="oddTopicId">${option("", "Tidak ditautkan", node.oddTopicId ?? "")}${oddTopics.map(topic => option(topic.id, `${topic.subjectTitle} · ${topic.title}`, node.oddTopicId ?? "")).join("")}</select></label>
        <p class="section-note">Tautkan secara eksplisit untuk mengelola penguasaan di Odd Subject. Pilih <strong>Tidak ditautkan</strong> lalu simpan untuk memulihkan tahap penguasaan sebelumnya (${savedStageLabel}).</p>`
      : `<label>Odd Subject topic, optional<select name="oddTopicId">${option("", "Not linked", node.oddTopicId ?? "")}${oddTopics.map(topic => option(topic.id, `${topic.subjectTitle} · ${topic.title}`, node.oddTopicId ?? "")).join("")}</select></label>
        <p class="section-note">Link explicitly to manage mastery in Odd Subject. Choose <strong>Not linked</strong> and save to restore the previous mastery stage (${savedStageLabel}).</p>`) : ""}
    <p class="form-error" role="alert"></p>
    <div class="calendar-controls"><button class="button button-primary" type="submit">Save syllabus item</button>${button("Cancel", "close")}</div></form>`;
}

export function renderArcsDialog(data, state, index = null) {
  const prefs = state.settings ?? state.preferences ?? {};
  const arcLabel = typeof prefs.arcLabel === "string" && prefs.arcLabel.trim() ? prefs.arcLabel.trim() : "Focus arc";
  const durFmt = prefs.durationFormat ?? "compact";
  const rows = arcSummaries(data, state.today, index);
  const list = rows.map(({arc, studySeconds, resultCount}) => `<li class="arc-row">
    <div class="arc-row-copy"><strong>${html(arc.name)}</strong>${arc.active ? '<span class="arc-pill">Current</span>' : ""}
      <small>${dateLabel(arc.startDate, {month: "short", day: "numeric", year: "numeric"})} to ${arc.endDate ? dateLabel(arc.endDate, {month: "short", day: "numeric", year: "numeric"}) : "Ongoing"}</small>
      <small>${duration(studySeconds, durFmt)} recorded, ${plural(resultCount, "practice result", "practice results")}</small></div>
    <div class="task-actions">${button("Edit", "arc-edit", `data-id="${html(arc.id)}"`, "button button-light button-sm")}${button("Delete", "arc-delete", `data-id="${html(arc.id)}"`, "button button-danger-subtle button-sm")}</div>
  </li>`).join("");
  return `<div class="editor-form">
    <p class="section-note">Group your history into named academic terms or study periods. Deleting an entry never removes your sessions or practice results.</p>
    ${list ? `<ul class="arc-list">${list}</ul>` : empty(`No ${html(arcLabel)}s yet`, `Create a ${html(arcLabel)} such as Spring Term or Finals Sprint to filter Statistics, Progress, and Focus capsules.`, button(`${icon("plus")} New ${html(arcLabel)}`, "arc-create", "", "button button-primary button-sm"))}
    <div class="calendar-controls">${list ? button(`${icon("plus")} New ${html(arcLabel)}`, "arc-create", "", "button button-primary") : ""}${button("Close", "close")}</div>
  </div>`;
}

export function arcForm(arc, today, arcLabel = "Focus arc") {
  return `<form data-form="arc" data-id="${html(arc?.id)}" class="editor-form">
    <label>${html(arcLabel)} name<input name="name" maxlength="80" value="${html(arc?.name)}" placeholder="Spring Semester 2026" required></label>
    <label>Start date<input type="date" name="startDate" value="${html(arc?.startDate ?? today)}" required></label>
    <label>End date, optional if ongoing<input type="date" name="endDate" value="${html(arc?.endDate ?? "")}"></label>
    <label class="consent-check"><input type="checkbox" name="active"${arc?.active ? " checked" : ""}><span>Mark as current ${html(arcLabel)}</span></label>
    <p class="form-error" role="alert"></p>
    <div class="calendar-controls"><button class="button button-primary" type="submit">Save ${html(arcLabel)}</button>${button("Cancel", "close")}</div></form>`;
}

function capsuleSubjects(capsule) {
  if (!capsule.subjects.length) return `<p class="capsule-empty">No focus sessions logged during this window.</p>`;
  return `<ul class="capsule-subjects">${capsule.subjects.map(([name, seconds, color]) => {
    const share = capsule.insights.totalStudy > 0 ? Math.round((seconds / capsule.insights.totalStudy) * 100) : 0;
    return `<li><div class="capsule-sub-row"><span>${subjectDot(color)}<strong>${html(name)}</strong></span><span>${duration(seconds)}, ${share}%</span></div>
      <div class="capsule-bar"><span style="width:${share}%"></span></div></li>`;
  }).join("")}</ul>`;
}

export function renderFocusCapsule(data, state, index = null) {
  const prefs = state.settings ?? state.preferences ?? {};
  const arc = (data.seasons ?? []).find(row => row.id === state.arcId) ?? null;
  const scope = state.capsuleScope ?? "week";
  const capsule = buildFocusCapsule(data, state.today, scope, arc, index, prefs);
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
        <div><dt>Practice results</dt><dd>${plural(capsule.practice.count, "record", "records")}${capsule.practice.highlight ? `<small>${html(capsule.practice.highlight.subject)}, ${html(capsule.practice.highlight.summary)}</small>` : ""}</dd></div>
      </dl>
    </article>
  </div>`;
}
