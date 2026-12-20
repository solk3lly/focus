import {dateLabel, dateRange, duration, localHourOf, shiftDay, timeZoneOffsetMs} from "../../shared/data.mjs";
import {
  datesInPeriod, dayDiff, dayStart, displaySubject, durationsBySubject,
  formatResultSummary, goalForDay, indexStudyData, streakCount, studyFor, studyTimestamp,
} from "../../shared/model.mjs";

export const masteryWeights = {untouched: 0, learning: 1 / 3, practiced: 2 / 3, mastered: 1};
export const masteryLabels = {untouched: "Untouched", learning: "Learning", practiced: "Practiced", mastered: "Mastered"};

export function dailyGoalProgress(data, studySeconds, prefs = null, date = "") {
  const goalMinutes = prefs && date ? goalForDay(data.settings, prefs, date) : (data.settings?.dailyGoalMinutes ?? 240);
  const goalSeconds = goalMinutes * 60;
  const percent = Math.min(100, Math.floor(studySeconds / goalSeconds * 100));
  return {goalSeconds, percent};
}

export function goalHitRate(data, days) {
  const goalSeconds = (data.settings?.dailyGoalMinutes ?? 240) * 60;
  let eligibleDays = 0;
  let hitDays = 0;
  for (let i = 0; i < days.length; i++) {
    const day = days[i];
    if (day.dayOff) continue;
    eligibleDays += 1;
    if (day.durationSeconds >= goalSeconds) hitDays += 1;
  }
  const percent = eligibleDays ? Math.round((hitDays / eligibleDays) * 100) : 0;
  return {hitDays, eligibleDays, percent};
}

const IDLE_THRESHOLD_MS = 15 * 60000;
const STRETCH_ALERT_SEC = 90 * 60;

export function proportionalBreakMs(studyMs) {
  if (!Number.isFinite(studyMs) || studyMs < 25 * 60000) return 0;
  const minutes = studyMs / 60000;
  const raw = Math.round(minutes / 5 / 5) * 5;
  return Math.min(30, Math.max(5, raw)) * 60000;
}

export function detectIdleGap(lastTickAt, now, thresholdMs = IDLE_THRESHOLD_MS) {
  if (!Number.isFinite(lastTickAt) || now <= lastTickAt) return null;
  const gapMs = now - lastTickAt;
  return gapMs >= thresholdMs ? {lastTickAt, now, gapMs} : null;
}

function baseStudySinceLastBreak(data, date, index = null) {
  const cached = index?.stretchBaseByDay?.get(date);
  if (cached !== undefined) return cached;
  const origin = dayStart(date);
  const cutoff = dayStart(shiftDay(date, 1));
  const breakRows = index ? (index.breaksByDay.get(date) ?? []) : (data.breaks ?? []);
  let after = origin;
  for (let i = 0; i < breakRows.length; i++) {
    const segs = breakRows[i].segments;
    if (!segs) continue;
    for (let j = 0; j < segs.length; j++) {
      const end = segs[j][1];
      if (end > after && end <= cutoff) after = end;
    }
  }
  const sessionRows = index ? (index.sessionsByDay.get(date) ?? []) : (data.sessions ?? []);
  let seconds = 0;
  for (let i = 0; i < sessionRows.length; i++) {
    const segs = sessionRows[i].segments;
    if (!segs) continue;
    for (let j = 0; j < segs.length; j++) {
      const clampedStart = segs[j][0] > after ? segs[j][0] : after;
      const clampedEnd = segs[j][1] < cutoff ? segs[j][1] : cutoff;
      if (clampedEnd > clampedStart) seconds += (clampedEnd - clampedStart) / 1000;
    }
  }
  index?.stretchBaseByDay?.set(date, seconds);
  return seconds;
}

export function studySinceLastBreak(data, date, activeMs = 0, index = null) {
  const base = baseStudySinceLastBreak(data, date, index);
  return Math.round(base + Math.max(0, activeMs / 1000));
}

export function recoveryPulse(data, today, activeMs = 0, index = null) {
  const stretchSeconds = studySinceLastBreak(data, today, activeMs, index);
  if (stretchSeconds < STRETCH_ALERT_SEC) return null;
  const breakMs = proportionalBreakMs(stretchSeconds * 1000);
  return {stretchSeconds, suggestedMinutes: Math.round(breakMs / 60000), breakMs};
}

export function subjectMastery(data, subjectId, index = null) {
  if (index?.masteryBySubject) {
    return index.masteryBySubject.get(subjectId) ?? {total: 0, mastered: 0, percent: 0};
  }
  let total = 0;
  let mastered = 0;
  let weighted = 0;
  for (const row of data.syllabus ?? []) {
    if (row.subjectId !== subjectId) continue;
    total += 1;
    if (row.stage === "mastered") mastered += 1;
    weighted += masteryWeights[row.stage] ?? 0;
  }
  if (!total) return {total: 0, mastered: 0, percent: 0};
  return {total, mastered, percent: Math.round((weighted / total) * 100)};
}

export function syllabusTree(data, subjectId) {
  const nodes = [];
  const byId = new Map();
  for (const row of data.syllabus ?? []) {
    if (row.subjectId !== subjectId) continue;
    nodes.push(row);
    byId.set(row.id, row);
  }
  if (!nodes.length) return [];

  // Map every node to its top-level chapter (or itself if orphaned/cyclic) in O(M) amortized time.
  const rootCache = new Map();
  const resolveRoot = node => {
    if (rootCache.has(node.id)) return rootCache.get(node.id);
    const trail = [];
    const seen = new Set();
    let cur = node;
    while (cur.parentId && byId.has(cur.parentId) && !seen.has(cur.id)) {
      if (rootCache.has(cur.id)) { cur = rootCache.get(cur.id); break; }
      seen.add(cur.id);
      trail.push(cur);
      cur = byId.get(cur.parentId);
    }
    const root = cur.parentId && byId.has(cur.parentId) ? node : cur;
    for (const item of trail) rootCache.set(item.id, root);
    rootCache.set(node.id, root);
    return root;
  };

  const roots = [];
  const childrenByRoot = new Map();
  for (const node of nodes) {
    const root = resolveRoot(node);
    if (root.id === node.id) {
      roots.push(node);
      if (!childrenByRoot.has(node.id)) childrenByRoot.set(node.id, []);
    } else {
      let list = childrenByRoot.get(root.id);
      if (!list) { list = []; childrenByRoot.set(root.id, list); }
      list.push(node);
    }
  }

  return roots.map(chapter => {
    const children = childrenByRoot.get(chapter.id) ?? [];
    const group = children.length ? children : [chapter];
    let weighted = 0;
    for (let i = 0; i < group.length; i++) weighted += masteryWeights[group[i].stage] ?? 0;
    return {chapter, children, percent: Math.round((weighted / group.length) * 100)};
  });
}

export function arcDateSpan(arc, today) {
  if (!arc) return null;
  const end = arc.endDate && arc.endDate <= today ? arc.endDate : (arc.endDate ?? today);
  const clampedEnd = end < arc.startDate ? arc.startDate : end;
  const days = dayDiff(clampedEnd, arc.startDate) + 1;
  return {start: arc.startDate, end: clampedEnd, days};
}

export function dateInSpan(span, date) {
  return Boolean(span && date && date >= span.start && date <= span.end);
}

export function formatSpanLabel(start, end, {includeYear = false} = {}) {
  const withYear = {month: "short", day: "numeric", year: "numeric"};
  if (!start) return "Unknown date";
  if (!end || start === end) return dateLabel(start, includeYear ? withYear : undefined);
  const crossYear = start.slice(0, 4) !== end.slice(0, 4);
  if (crossYear) return `${dateLabel(start, withYear)} to ${dateLabel(end, withYear)}`;
  return `${dateLabel(start)} to ${dateLabel(end, includeYear ? withYear : undefined)}`;
}

function lowerBound(sorted, target) {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sorted[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function rangeSummary(data, start, end, index = null) {
  const idx = index ?? indexStudyData(data);
  const stats = data.viewMeta?.view === "stats" ? data.viewMeta : null;
  if (stats) {
    if (start !== stats.start || end !== stats.end) throw new Error("Refresh this statistics period.");
    if (!idx.statsReady) {
      for (const [date, durationSeconds, breakSeconds] of stats.durations ?? []) {
        if (date < start || date > end) continue;
        idx.days.set(date, {date, durationSeconds, breakSeconds, dayOff: idx.dayOffSet.has(date),
          sessions:[], breaks:[], totals:new Map()});
      }
      idx.statsReady = true;
    }
  }
  const totalDays = Math.max(1, dayDiff(end, start) + 1);
  idx.offDates ??= [...idx.dayOffSet].sort();
  const dayOffCount = lowerBound(idx.offDates, end + "~") - lowerBound(idx.offDates, start);
  idx.activeDates ??= [...new Set([...idx.sortedStudyDates, ...idx.breaksByDay.keys()])].sort();
  const activeDates = idx.activeDates.slice(lowerBound(idx.activeDates, start), lowerBound(idx.activeDates, end + "~"));

  const recordedDays = new Array(activeDates.length);
  const goalSeconds = (data.settings?.dailyGoalMinutes ?? 240) * 60;
  let totalStudy = 0;
  let totalBreak = 0;
  let activeDays = 0;
  let studyOnNonOffDays = 0;
  let sessionSeconds = 0;
  let hitDays = 0;
  const sessionIds = new Set();

  for (let i = 0; i < activeDates.length; i++) {
    const date = activeDates[i];
    const day = idx.days?.get(date) ?? studyFor(data, date, idx);
    idx.days?.set(date, day);
    recordedDays[i] = day;
    totalStudy += day.durationSeconds;
    totalBreak += day.breakSeconds;
    if (day.durationSeconds > 0) activeDays += 1;
    if (!day.dayOff) {
      studyOnNonOffDays += day.durationSeconds;
      if (day.durationSeconds >= goalSeconds) hitDays += 1;
    }
    for (const session of day.sessions) {
      sessionIds.add(session.id);
      sessionSeconds += session.durationSeconds;
    }
  }

  const eligibleDays = Math.max(0, totalDays - dayOffCount);
  const sessionCount = stats?.sessionCount ?? sessionIds.size;
  const insights = {
    totalStudy,
    totalBreak,
    sessionCount,
    activeDays,
    dayOffCount,
    avgAllDays: totalDays ? Math.round(totalStudy / totalDays) : 0,
    avgWithoutDayOff: eligibleDays ? Math.round(studyOnNonOffDays / eligibleDays) : 0,
    avgSession: sessionCount ? Math.round((stats?.sessionSeconds ?? sessionSeconds) / sessionCount) : 0,
    breakShare: totalStudy + totalBreak > 0 ? totalBreak / (totalStudy + totalBreak) : null,
  };
  const hitRate = {
    hitDays,
    eligibleDays,
    percent: eligibleDays ? Math.round((hitDays / eligibleDays) * 100) : 0,
  };
  return {recordedDays, insights, hitRate};
}

export function practiceCount(data, span, idx) {
  if (data.viewMeta?.view === "stats") return data.viewMeta.practiceCount;
  if (span.end < span.start) return 0;
  idx.practiceDates ??= (data.practice ?? []).map(row => row.date).filter(Boolean).sort();
  return lowerBound(idx.practiceDates, span.end + "~") - lowerBound(idx.practiceDates, span.start);
}

export function arcSummaries(data, today, index = null) {
  const idx = index ?? indexStudyData(data);
  const dates = idx.sortedStudyDates;
  if (!idx.studyPrefix) {
    const sums = [0];
    for (const date of dates) sums.push(sums.at(-1) + (idx.durationByDay.get(date) ?? 0));
    idx.studyPrefix = sums;
  }
  return (data.seasons ?? []).map(arc => {
    const span = arcDateSpan(arc, today);
    const studySeconds = span.end < span.start ? 0
      : idx.studyPrefix[lowerBound(dates, span.end + "~")] - idx.studyPrefix[lowerBound(dates, span.start)];
    return {arc, span, studySeconds, resultCount: practiceCount(data, span, idx)};
  });
}

export function subjectGoalProgress(data, today, prefs = {}, index = null) {
  const idx = index ?? indexStudyData(data);
  const dates = dateRange(shiftDay(today, -6), 7);
  let weeklySeconds = 0;
  const subjectSeconds = {};
  for (const date of dates) {
    const day = studyFor(data, date, idx);
    weeklySeconds += day.durationSeconds ?? 0;
    const map = day.totals instanceof Map ? day.totals.entries() : Object.entries(day.totals ?? day.bySubject ?? {});
    for (const [sid, sec] of map) {
      subjectSeconds[sid] = (subjectSeconds[sid] ?? 0) + (sec ?? 0);
    }
  }
  const weeklyMinutes = Math.round(weeklySeconds / 60);
  const weeklyGoal = Number(prefs.weeklyGoalMinutes) || 0;
  const bySubject = {};
  for (const [sid, target] of Object.entries(prefs.subjectGoals ?? {})) {
    const minutes = Math.round((subjectSeconds[sid] ?? 0) / 60);
    const goal = Number(target?.weekly) || Number(target?.daily) * 7 || 0;
    bySubject[sid] = {minutes, goal, ratio: goal > 0 ? Math.min(1, minutes / goal) : null};
  }
  return {weeklyMinutes, weeklyGoal, weeklyRatio: weeklyGoal > 0 ? Math.min(1, weeklyMinutes / weeklyGoal) : null, bySubject};
}

export function weekOverWeek(data, today, offset = 0, index = null, windowDays = 7) {
  const idx = index ?? indexStudyData(data);
  const days = [7, 14, 30].includes(Number(windowDays)) ? Number(windowDays) : 7;
  const step = Math.min(0, Math.trunc(Number(offset) || 0));
  const currentDates = dateRange(shiftDay(today, step * days - (days - 1)), days);
  const priorDates = dateRange(shiftDay(today, step * days - (days * 2 - 1)), days);
  const durations = idx.durationByDay;
  let currentTotal = 0;
  let priorTotal = 0;
  const pairs = new Array(days);
  for (let i = 0; i < days; i++) {
    const date = currentDates[i];
    const currentSeconds = durations ? (durations.get(date) ?? 0) : studyFor(data, date, idx).durationSeconds;
    const priorSeconds = durations ? (durations.get(priorDates[i]) ?? 0) : studyFor(data, priorDates[i], idx).durationSeconds;
    currentTotal += currentSeconds;
    priorTotal += priorSeconds;
    pairs[i] = {
      date,
      currentSeconds,
      priorSeconds,
      dayOff: idx.dayOffSet.has(date),
    };
  }
  const deltaSeconds = Math.floor(currentTotal) - Math.floor(priorTotal);
  const deltaPercent = priorTotal > 0 ? Math.round(((currentTotal - priorTotal) / priorTotal) * 100) : null;
  return {pairs, currentTotal, priorTotal, deltaSeconds, deltaPercent};
}

function longestSessionIn(data, days, index = null) {
  let best = null;
  // Only the daily slices inside this capsule's range count toward a session.
  const totals = new Map();
  for (const day of days) {
    for (const session of day.sessions) {
      const seconds = (totals.get(session.id) ?? 0) + session.durationSeconds;
      totals.set(session.id, seconds);
      if (!best || seconds > best.seconds) {
        best = {
          subject: displaySubject(data, session.subjectId, session.subjectName, index),
          seconds,
        };
      }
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
    if (!day.sessions.length) continue;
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
  let bestSeconds = 0;
  let bestHour = -1;
  for (let h = 0; h < 24; h++) {
    if (buckets[h] > bestSeconds) { bestSeconds = buckets[h]; bestHour = h; }
  }
  if (bestHour < 0) return null;
  const next = (bestHour + 1) % 24;
  const fmt = h => `${h < 10 ? "0" : ""}${h}:00`;
  return `${fmt(bestHour)} to ${fmt(next)}`;
}

function capsulePractice(data, span, index = null) {
  let count = 0;
  let first = null;
  for (const item of data.practice) {
    if (dateInSpan(span, item.date)) {
      if (!first) first = item;
      count += 1;
    }
  }
  const highlight = first ? {
    title: first.title,
    subject: displaySubject(data, first.results[0]?.subjectId, first.results[0]?.subjectName, index),
    summary: formatResultSummary(first.results),
  } : null;
  return {count, highlight};
}

function capsuleSpan(today, scope, arc) {
  if (arc) return arcDateSpan(arc, today);
  const dates = datesInPeriod(today, scope === "month" ? "bulan" : "minggu");
  return {start: dates[0], end: dates.at(-1), days: dates.length};
}

export function buildFocusCapsule(data, today, scope = "week", arc = null, index = null) {
  const idx = index ?? indexStudyData(data);
  const cached = idx.capsule;
  if (cached && cached.data === data && cached.today === today && cached.scope === scope && cached.arc === arc) {
    return cached.value;
  }
  const span = capsuleSpan(today, scope, arc);
  const {recordedDays, insights} = rangeSummary(data, span.start, span.end, idx);
  const subjects = durationsBySubject(data, recordedDays, idx).slice(0, 3);
  let bestDay = null;
  for (const day of recordedDays) {
    if (day.durationSeconds > 0 && (!bestDay || day.durationSeconds > bestDay.durationSeconds)) bestDay = day;
  }
  let masteredCount = 0;
  const syllabus = data.syllabus ?? [];
  for (let i = 0; i < syllabus.length; i++) if (syllabus[i].stage === "mastered") masteredCount += 1;
  const totalTopics = syllabus.length;
  const wow = scope === "week" && !arc ? weekOverWeek(data, today, 0, idx) : null;
  const heading = arc ? `${arc.name} capsule` : scope === "month" ? "Monthly Focus capsule" : "Weekly Focus capsule";
  const value = {
    heading,
    rangeLabel: formatSpanLabel(span.start, span.end, {includeYear: true}),
    insights,
    streak: streakCount(data, today, idx),
    subjects,
    bestDay,
    longestSession: longestSessionIn(data, recordedDays, idx),
    peakWindow: peakHourWindow(recordedDays),
    mastery: {masteredCount, totalTopics},
    practice: capsulePractice(data, span, idx),
    wow,
  };
  idx.capsule = {data, today, scope, arc, value};
  return value;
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
  const palette = Object.hasOwn(capsulePalettes, accent) ? capsulePalettes[accent] : capsulePalettes.spruce;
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
