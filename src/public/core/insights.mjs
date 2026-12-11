import {dateLabel, dateRange, duration, localHourOf, shiftDay, timeZoneOffsetMs} from "../../shared/data.mjs";
import {
  datesInPeriod, dayDiff, dayStart, displaySubject, durationsBySubject,
  formatResultSummary, indexStudyData, insightsFor, streakCount, studyFor, studyTimestamp,
} from "../../shared/model.mjs";

export const masteryWeights = {untouched: 0, learning: 1 / 3, practiced: 2 / 3, mastered: 1};
export const masteryLabels = {untouched: "Untouched", learning: "Learning", practiced: "Practiced", mastered: "Mastered"};

export function dailyGoalProgress(data, studySeconds) {
  const goalSeconds = (data.settings?.dailyGoalMinutes ?? 240) * 60;
  const percent = Math.min(100, Math.floor(studySeconds / goalSeconds * 100));
  return {goalSeconds, percent};
}

export function goalHitRate(data, days) {
  const goalSeconds = (data.settings?.dailyGoalMinutes ?? 240) * 60;
  const eligible = days.filter(day => !day.dayOff);
  const hitDays = eligible.filter(day => day.durationSeconds >= goalSeconds).length;
  const percent = eligible.length ? Math.round((hitDays / eligible.length) * 100) : 0;
  return {hitDays, eligibleDays: eligible.length, percent};
}

const IDLE_THRESHOLD_MS = 15 * 60000;
const STRETCH_ALERT_SEC = 90 * 60;

export function proportionalBreakMs(studyMs) {
  const minutes = studyMs / 60000;
  if (minutes < 25) return 0;
  const raw = Math.round(minutes / 5 / 5) * 5;
  return Math.min(30, Math.max(5, raw)) * 60000;
}

export function detectIdleGap(lastTickAt, now, thresholdMs = IDLE_THRESHOLD_MS) {
  if (!Number.isFinite(lastTickAt) || now <= lastTickAt) return null;
  const gapMs = now - lastTickAt;
  return gapMs >= thresholdMs ? {lastTickAt, now, gapMs} : null;
}

function latestBreakEnd(data, date, index = null) {
  const origin = dayStart(date);
  const cutoff = dayStart(shiftDay(date, 1));
  const rows = index ? (index.breaksByDay.get(date) ?? []) : (data.breaks ?? []);
  let latest = origin;
  for (const row of rows) {
    for (const [, end] of row.segments ?? []) {
      if (end > latest && end <= cutoff) latest = end;
    }
  }
  return latest;
}

export function studySinceLastBreak(data, date, activeMs = 0, index = null) {
  const after = latestBreakEnd(data, date, index);
  const cutoff = dayStart(shiftDay(date, 1));
  const rows = index ? (index.sessionsByDay.get(date) ?? []) : (data.sessions ?? []);
  let seconds = Math.max(0, activeMs / 1000);
  for (const session of rows) {
    for (const [start, end] of session.segments ?? []) {
      const clampedStart = Math.max(start, after);
      const clampedEnd = Math.min(end, cutoff);
      if (clampedEnd > clampedStart) seconds += (clampedEnd - clampedStart) / 1000;
    }
  }
  return Math.round(seconds);
}

export function recoveryPulse(data, today, activeMs = 0, index = null) {
  const stretchSeconds = studySinceLastBreak(data, today, activeMs, index);
  if (stretchSeconds < STRETCH_ALERT_SEC) return null;
  const breakMs = proportionalBreakMs(stretchSeconds * 1000);
  return {stretchSeconds, suggestedMinutes: Math.round(breakMs / 60000), breakMs};
}

export function subjectMastery(data, subjectId) {
  const nodes = (data.syllabus ?? []).filter(row => row.subjectId === subjectId);
  const total = nodes.length;
  if (!total) return {total: 0, mastered: 0, percent: 0};
  const mastered = nodes.filter(row => row.stage === "mastered").length;
  const weighted = nodes.reduce((sum, row) => sum + (masteryWeights[row.stage] ?? 0), 0);
  return {total, mastered, percent: Math.round((weighted / total) * 100)};
}

export function syllabusTree(data, subjectId) {
  const nodes = (data.syllabus ?? []).filter(row => row.subjectId === subjectId);
  const byParent = new Map();
  for (const row of nodes) {
    if (row.parentId === null) continue;
    let list = byParent.get(row.parentId);
    if (!list) { list = []; byParent.set(row.parentId, list); }
    list.push(row);
  }
  const visited = new Set();
  const collectDescendants = rootId => {
    const out = [];
    const stack = [...(byParent.get(rootId) ?? [])].reverse();
    while (stack.length) {
      const current = stack.pop();
      if (visited.has(current.id)) continue;
      visited.add(current.id);
      out.push(current);
      const nested = byParent.get(current.id);
      if (nested?.length) {
        for (let i = nested.length - 1; i >= 0; i--) stack.push(nested[i]);
      }
    }
    return out;
  };
  const buildGroup = chapter => {
    visited.add(chapter.id);
    const children = collectDescendants(chapter.id);
    const group = children.length ? children : [chapter];
    const weighted = group.reduce((sum, row) => sum + (masteryWeights[row.stage] ?? 0), 0);
    return {chapter, children, percent: Math.round((weighted / group.length) * 100)};
  };
  const tree = nodes.filter(row => row.parentId === null).map(buildGroup);
  const nodeIds = new Set(nodes.map(row => row.id));
  for (const row of nodes) {
    if (!visited.has(row.id) && !nodeIds.has(row.parentId)) tree.push(buildGroup(row));
  }
  for (const row of nodes) {
    if (!visited.has(row.id)) tree.push(buildGroup(row));
  }
  return tree;
}

export function arcDateSpan(arc, today) {
  if (!arc) return null;
  const end = arc.endDate || today;
  const clampedEnd = end < arc.startDate ? arc.startDate : end;
  const days = dayDiff(clampedEnd, arc.startDate) + 1;
  return {start: arc.startDate, end: clampedEnd, days};
}

export function dateInSpan(span, date) {
  return Boolean(span && date && date >= span.start && date <= span.end);
}

export function formatSpanLabel(start, end, {includeYear = true} = {}) {
  if (!start || !end) return "";
  const full = {month: "short", day: "numeric", year: "numeric"};
  if (start === end) return dateLabel(start, includeYear ? full : {month: "short", day: "numeric"});
  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  if (!sameYear) return `${dateLabel(start, full)} to ${dateLabel(end, full)}`;
  return includeYear ? `${dateLabel(start)} to ${dateLabel(end, full)}` : `${dateLabel(start)} to ${dateLabel(end)}`;
}

export function recordedDaysInSpan(data, start, end, index = null) {
  const idx = index ?? indexStudyData(data);
  const dates = new Set();
  for (const date of idx.sortedStudyDates) {
    if (date >= start && date <= end) dates.add(date);
  }
  for (const date of idx.breaksByDay.keys()) {
    if (date >= start && date <= end) dates.add(date);
  }
  return [...dates].sort().map(date => studyFor(data, date, idx));
}

export function rangeSummary(data, start, end, index = null) {
  const idx = index ?? indexStudyData(data);
  const totalDays = Math.max(1, dayDiff(end, start) + 1);
  const recordedDays = recordedDaysInSpan(data, start, end, idx);
  let dayOffCount = 0;
  for (const date of idx.dayOffSet) {
    if (date >= start && date <= end) dayOffCount++;
  }
  const base = insightsFor(data, recordedDays);
  const nonOffDays = Math.max(0, totalDays - dayOffCount);
  const studyOnNonOffDays = recordedDays
    .filter(day => !day.dayOff)
    .reduce((sum, day) => sum + day.durationSeconds, 0);
  const goalSeconds = (data.settings?.dailyGoalMinutes ?? 240) * 60;
  const hitDays = recordedDays.filter(day => !day.dayOff && day.durationSeconds >= goalSeconds).length;
  const insights = {
    ...base,
    dayOffCount,
    avgAllDays: totalDays ? Math.round(base.totalStudy / totalDays) : 0,
    avgWithoutDayOff: nonOffDays ? Math.round(studyOnNonOffDays / nonOffDays) : 0,
  };
  const hitRate = {
    hitDays,
    eligibleDays: nonOffDays,
    percent: nonOffDays ? Math.round((hitDays / nonOffDays) * 100) : 0,
  };
  return {start, end, totalDays, recordedDays, insights, hitRate};
}

export function arcSummaries(data, today, index = null) {
  const idx = index ?? indexStudyData(data);
  return (data.seasons ?? []).map(arc => {
    const span = arcDateSpan(arc, today);
    const recorded = recordedDaysInSpan(data, span.start, span.end, idx);
    const studySeconds = recorded.reduce((sum, day) => sum + day.durationSeconds, 0);
    const resultCount = data.practice.filter(item => dateInSpan(span, item.date)).length;
    return {arc, span, studySeconds, resultCount};
  });
}

export function weekOverWeek(data, today, offset = 0, index = null) {
  const idx = index ?? indexStudyData(data);
  const step = Math.min(0, Math.trunc(Number(offset) || 0));
  const currentDates = dateRange(shiftDay(today, step * 7 - 6), 7);
  const priorDates = dateRange(shiftDay(today, step * 7 - 13), 7);
  const current = currentDates.map(date => studyFor(data, date, idx));
  const prior = priorDates.map(date => studyFor(data, date, idx));
  const currentTotal = current.reduce((sum, day) => sum + day.durationSeconds, 0);
  const priorTotal = prior.reduce((sum, day) => sum + day.durationSeconds, 0);
  const deltaSeconds = Math.round(currentTotal - priorTotal);
  const deltaPercent = priorTotal > 0 ? Math.round(((currentTotal - priorTotal) / priorTotal) * 100) : null;
  const pairs = current.map((day, index) => ({
    date: day.date,
    currentSeconds: day.durationSeconds,
    priorSeconds: prior[index].durationSeconds,
    dayOff: day.dayOff,
  }));
  return {pairs, currentTotal, priorTotal, deltaSeconds, deltaPercent};
}

function longestSessionIn(data, days) {
  let best = null;
  for (const session of days.flatMap(day => day.sessions)) {
    if (!best || session.durationSeconds > best.durationSeconds) {
      best = {
        subject: displaySubject(data, session.subjectId, session.subjectName),
        seconds: session.durationSeconds,
      };
    }
  }
  return best;
}

function accumulateHourBuckets(buckets, startMs, endMs) {
  let cursor = startMs;
  for (let guard = 0; guard < 26 && cursor < endMs; guard++) {
    const offset = timeZoneOffsetMs(cursor);
    const shifted = cursor + offset;
    const nextHourBoundary = (Math.floor(shifted / 3600000) + 1) * 3600000 - offset;
    const sliceEnd = Math.min(endMs, nextHourBoundary);
    if (sliceEnd <= cursor) break;
    buckets[localHourOf(cursor, offset)] += (sliceEnd - cursor) / 1000;
    cursor = sliceEnd;
  }
}

function peakHourWindow(days) {
  const buckets = new Array(24).fill(0);
  for (const day of days) {
    const origin = dayStart(day.date);
    const cutoff = dayStart(shiftDay(day.date, 1));
    for (const session of day.sessions) {
      if (session.segments?.length) {
        for (const [start, end] of session.segments) {
          const a = Math.max(start, origin);
          const b = Math.min(end, cutoff);
          if (b > a) accumulateHourBuckets(buckets, a, b);
        }
      } else if (session.startTime && session.durationSeconds > 0) {
        const start = studyTimestamp(day.date, session.startTime);
        const end = Math.min(cutoff, start + session.durationSeconds * 1000);
        if (end > start) accumulateHourBuckets(buckets, start, end);
      }
    }
  }
  const bestSeconds = Math.max(...buckets);
  if (bestSeconds <= 0) return null;
  const hour = buckets.indexOf(bestSeconds);
  const next = (hour + 1) % 24;
  const fmt = h => `${String(h).padStart(2, "0")}:00`;
  return `${fmt(hour)} to ${fmt(next)}`;
}

function capsulePractice(data, span) {
  const rows = data.practice.filter(item => dateInSpan(span, item.date));
  const highlight = rows[0] ? {
    title: rows[0].title,
    subject: displaySubject(data, rows[0].results[0]?.subjectId, rows[0].results[0]?.subjectName),
    summary: formatResultSummary(rows[0].results),
  } : null;
  return {count: rows.length, highlight};
}

function capsuleSpan(today, scope, arc) {
  if (arc) return arcDateSpan(arc, today);
  const dates = datesInPeriod(today, scope === "month" ? "bulan" : "minggu");
  return {start: dates[0], end: dates.at(-1), days: dates.length};
}

export function buildFocusCapsule(data, today, scope = "week", arc = null, index = null) {
  const idx = index ?? indexStudyData(data);
  const span = capsuleSpan(today, scope, arc);
  const {recordedDays, insights} = rangeSummary(data, span.start, span.end, idx);
  const subjects = durationsBySubject(data, recordedDays).slice(0, 3);
  const bestDay = [...recordedDays].sort((a, b) => b.durationSeconds - a.durationSeconds)[0] ?? null;
  const masteredCount = (data.syllabus ?? []).filter(row => row.stage === "mastered").length;
  const totalTopics = (data.syllabus ?? []).length;
  const wow = scope === "week" && !arc ? weekOverWeek(data, today, 0, idx) : null;
  const heading = arc ? `${arc.name} capsule` : scope === "month" ? "Monthly Focus capsule" : "Weekly Focus capsule";
  return {
    heading,
    rangeLabel: formatSpanLabel(span.start, span.end, {includeYear: true}),
    insights,
    streak: streakCount(data, today, idx),
    subjects,
    bestDay: bestDay?.durationSeconds > 0 ? bestDay : null,
    longestSession: longestSessionIn(data, recordedDays),
    peakWindow: peakHourWindow(recordedDays),
    mastery: {masteredCount, totalTopics},
    practice: capsulePractice(data, span),
    wow,
  };
}

function escapeXml(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[ch]));
}

const capsulePalettes = {
  spruce: {paper: "#17231d", ink: "#f3f1e4", muted: "#b9c8be", rule: "#34473d", key: "#d9e8b8"},
  cobalt: {paper: "#152333", ink: "#f0f4f8", muted: "#b2c5d8", rule: "#2d455e", key: "#b8daf8"},
  ochre: {paper: "#291d14", ink: "#f7f1e8", muted: "#d4bfb0", rule: "#4f3a2b", key: "#f5cfa3"},
};

export function capsuleSvg(capsule, accent = "spruce") {
  const palette = capsulePalettes[accent] ?? capsulePalettes.spruce;
  const heading = exportLabel(capsule.heading, 36);
  const headingSize = Math.min(27, Math.floor(512 / Math.max(1, Array.from(heading).length)));
  const figures = [
    ["Study time", duration(capsule.insights.totalStudy)],
    ["Streak", `${capsule.streak}d`],
    ["Active days", capsule.insights.activeDays],
    ["Mastered", capsule.mastery.masteredCount],
    ["Results", capsule.practice.count],
  ].map(([label, value], index) => {
    const x = [44, 188, 282, 382, 480][index];
    return `<text x="${x}" y="138" fill="${palette.muted}" font-size="13">${label}</text>
      <text x="${x}" y="170" fill="${index === 0 ? palette.key : palette.ink}" font-size="23" font-weight="700">${escapeXml(value)}</text>`;
  }).join("");
  const rows = capsule.subjects.map(([name, seconds], idx) => {
    const y = 245 + idx * 38;
    const width = capsule.insights.totalStudy > 0 ? Math.round((seconds / capsule.insights.totalStudy) * 512) : 0;
    return `<text x="44" y="${y}" fill="${palette.ink}" font-size="14" font-weight="600"><title>${escapeXml(name)}</title>${escapeXml(exportLabel(name, 30))}</text>
      <text x="556" y="${y}" text-anchor="end" fill="${palette.key}" font-size="14" font-weight="650">${escapeXml(duration(seconds))}</text>
      <rect x="44" y="${y + 9}" width="512" height="4" rx="2" fill="${palette.rule}"/>
      <rect x="44" y="${y + 9}" width="${width}" height="4" rx="2" fill="${palette.key}"/>`;
  }).join("");
  const peak = capsule.peakWindow ?? "None";
  const best = capsule.bestDay ? `${dateLabel(capsule.bestDay.date)}, ${duration(capsule.bestDay.durationSeconds)}` : "None";
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="600" height="440" viewBox="0 0 600 440" font-family="system-ui,sans-serif" role="img" aria-labelledby="capsule-title">
  <title id="capsule-title">${escapeXml(capsule.heading)}</title>
  <rect width="600" height="440" rx="18" fill="${palette.paper}"/>
  <text x="44" y="62" fill="${palette.ink}" font-size="${headingSize}" font-weight="700">${escapeXml(heading)}</text>
  <text x="44" y="85" fill="${palette.muted}" font-size="14">${escapeXml(capsule.rangeLabel)}</text>
  <path d="M44 110H556M44 189H556M44 355H556" fill="none" stroke="${palette.rule}"/>
  ${figures}
  <text x="44" y="216" fill="${palette.muted}" font-size="13" font-weight="650">Top subjects</text>
  ${rows || `<text x="44" y="245" fill="${palette.muted}" font-size="14">No study sessions recorded in this period.</text>`}
  <text x="44" y="386" fill="${palette.muted}" font-size="13">Best day ${escapeXml(best)}</text>
  <text x="556" y="386" text-anchor="end" fill="${palette.muted}" font-size="13">Peak hour ${escapeXml(peak)}</text>
  <text x="44" y="415" fill="${palette.ink}" font-size="13" font-weight="650">Focus</text>
</svg>`;
}

function exportLabel(value, limit) {
  const chars = Array.from(value);
  return chars.length <= limit ? value : `${chars.slice(0, limit - 1).join("")}…`;
}
