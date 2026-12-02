import {dateLabel, dateRange, duration, shiftDay} from "../../shared/data.mjs";
import {
  datesInPeriod, dayStart, displaySubject, durationsBySubject,
  formatResultSummary, insightsFor, streakCount, studyFor,
} from "../../shared/model.mjs";

export const masteryWeights = {untouched: 0, learning: 1 / 3, practiced: 2 / 3, mastered: 1};
export const masteryLabels = {untouched: "Untouched", learning: "Learning", practiced: "Practiced", mastered: "Mastered"};

const IDLE_THRESHOLD_MS = 15 * 60000;
const STRETCH_ALERT_SEC = 90 * 60;
const DRIFT_POINTS = [[0, 0], [8, -4], [12, 5], [4, 10], [-8, 8], [-12, -2], [-6, -9], [3, -8]];

export function oledDriftOffset(minuteTick) {
  const [x, y] = DRIFT_POINTS[Math.abs(Math.floor(minuteTick)) % DRIFT_POINTS.length];
  return {x, y};
}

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

function latestBreakEnd(data, date) {
  const origin = dayStart(date);
  const cutoff = origin + 24 * 3600000;
  let latest = origin;
  for (const row of data.breaks ?? []) {
    for (const [, end] of row.segments ?? []) {
      if (end > latest && end <= cutoff) latest = end;
    }
  }
  return latest;
}

export function studySinceLastBreak(data, date, activeMs = 0) {
  const after = latestBreakEnd(data, date);
  const cutoff = dayStart(date) + 24 * 3600000;
  let seconds = Math.max(0, activeMs / 1000);
  for (const session of data.sessions ?? []) {
    for (const [start, end] of session.segments ?? []) {
      const clampedStart = Math.max(start, after);
      const clampedEnd = Math.min(end, cutoff);
      if (clampedEnd > clampedStart) seconds += (clampedEnd - clampedStart) / 1000;
    }
  }
  return Math.round(seconds);
}

export function recoveryPulse(data, today, activeMs = 0) {
  const stretchSeconds = studySinceLastBreak(data, today, activeMs);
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
  const chapters = nodes.filter(row => row.parentId === null);
  return chapters.map(chapter => {
    const children = nodes.filter(row => row.parentId === chapter.id);
    const group = children.length ? children : [chapter];
    const weighted = group.reduce((sum, row) => sum + (masteryWeights[row.stage] ?? 0), 0);
    return {chapter, children, percent: Math.round((weighted / group.length) * 100)};
  });
}

export function arcDateSpan(arc, today) {
  if (!arc) return null;
  const end = arc.endDate && arc.endDate <= today ? arc.endDate : (arc.endDate ?? today);
  const clampedEnd = end < arc.startDate ? arc.startDate : end;
  const days = Math.round((dayStart(clampedEnd) - dayStart(arc.startDate)) / (24 * 3600000)) + 1;
  return {start: arc.startDate, end: clampedEnd, dates: dateRange(arc.startDate, Math.min(days, 730))};
}

export function arcSummaries(data, today) {
  return (data.seasons ?? []).map(arc => {
    const span = arcDateSpan(arc, today);
    const days = span.dates.map(date => studyFor(data, date));
    const studySeconds = days.reduce((sum, day) => sum + day.durationSeconds, 0);
    const dateSet = new Set(span.dates);
    const resultCount = data.practice.filter(item => item.date && dateSet.has(item.date)).length;
    return {arc, span, studySeconds, resultCount};
  });
}

export function weekOverWeek(data, today) {
  const currentDates = dateRange(shiftDay(today, -6), 7);
  const priorDates = dateRange(shiftDay(today, -13), 7);
  const current = currentDates.map(date => studyFor(data, date));
  const prior = priorDates.map(date => studyFor(data, date));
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

function peakHourWindow(days) {
  const buckets = new Array(24).fill(0);
  for (const session of days.flatMap(day => day.sessions)) {
    const first = session.segments?.[0]?.[0];
    if (first == null) continue;
    const hour = new Date(first + 8 * 3600000).getUTCHours();
    buckets[hour] += session.durationSeconds;
  }
  const bestSeconds = Math.max(...buckets);
  if (bestSeconds <= 0) return null;
  const hour = buckets.indexOf(bestSeconds);
  const next = (hour + 1) % 24;
  const fmt = h => `${String(h).padStart(2, "0")}:00`;
  return `${fmt(hour)} to ${fmt(next)}`;
}

function capsulePractice(data, dateSet) {
  const rows = data.practice.filter(item => item.date && dateSet.has(item.date));
  const highlight = rows[0] ? {
    title: rows[0].title,
    subject: displaySubject(data, rows[0].results[0]?.subjectId, rows[0].results[0]?.subjectName),
    summary: formatResultSummary(rows[0].results),
  } : null;
  return {count: rows.length, highlight};
}

function capsuleDates(today, scope, arc) {
  if (arc) return arcDateSpan(arc, today).dates;
  return datesInPeriod(today, scope === "month" ? "bulan" : "minggu");
}

export function buildFocusCapsule(data, today, scope = "week", arc = null) {
  const dates = capsuleDates(today, scope, arc);
  const days = dates.map(date => studyFor(data, date));
  const insights = insightsFor(data, days);
  const subjects = durationsBySubject(data, days).slice(0, 3);
  const bestDay = [...days].sort((a, b) => b.durationSeconds - a.durationSeconds)[0] ?? null;
  const masteredCount = (data.syllabus ?? []).filter(row => row.stage === "mastered").length;
  const totalTopics = (data.syllabus ?? []).length;
  const wow = scope === "week" && !arc ? weekOverWeek(data, today) : null;
  const heading = arc ? `${arc.name} capsule` : scope === "month" ? "Monthly Focus capsule" : "Weekly Focus capsule";
  return {
    heading,
    rangeLabel: `${dateLabel(dates[0])} to ${dateLabel(dates.at(-1), {month: "short", day: "numeric", year: "numeric"})}`,
    insights,
    streak: streakCount(data, today),
    subjects,
    bestDay: bestDay?.durationSeconds > 0 ? bestDay : null,
    longestSession: longestSessionIn(data, days),
    peakWindow: peakHourWindow(days),
    mastery: {masteredCount, totalTopics},
    practice: capsulePractice(data, new Set(dates)),
    wow,
  };
}

function escapeXml(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[ch]));
}

export function capsuleSvg(capsule) {
  const palette = {paper: "#23342b", ink: "#f4f2de", muted: "#c6d2c3", rule: "#536458", key: "#e0ebc5"};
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
