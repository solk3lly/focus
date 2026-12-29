import type { TimetableDayEntry } from "../types";

interface PositionedTimelineBlock {
  entry: TimetableDayEntry;
  startMins: number;
  endMins: number;
  /** Visual lane index (0..columnCount - 1) within its overlap cluster. */
  column: number;
  /** Total concurrent visual lanes in this overlap cluster. */
  columnCount: number;
  /** True when this active (non-skipped) entry overlaps another active entry. */
  hasConflict: boolean;
}

export interface DayTimelineLayout {
  allDayEntries: TimetableDayEntry[];
  timedBlocks: PositionedTimelineBlock[];
  /** Number of distinct conflict clusters (pairs/groups of active overlapping items). */
  conflictCount: number;
}

/** Parses `HH:MM` (including `24:00`) into minutes since midnight (`0..=1440`). */
export function parseHhMmMinutes(hhmm: string): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h === 24 && min === 0) return 1440;
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

function isSkippedEntry(entry: TimetableDayEntry): boolean {
  return entry.itemType === "schedule" && entry.skipped;
}

/**
 * Splits a day's entries into all-day/untimed entries and positioned timed blocks with
 * side-by-side overlap lanes and active conflict detection.
 */
export function computeDayTimelineLayout(entries: TimetableDayEntry[]): DayTimelineLayout {
  const allDayEntries: TimetableDayEntry[] = [];
  const rawTimed: { entry: TimetableDayEntry; startMins: number; endMins: number }[] = [];

  for (const entry of entries) {
    if (entry.itemType === "ics") {
      if (entry.isAllDay) {
        allDayEntries.push(entry);
        continue;
      }
      const s = parseHhMmMinutes(entry.startTime);
      const e = parseHhMmMinutes(entry.endTime);
      if (s === null) {
        allDayEntries.push(entry);
        continue;
      }
      const endMins = e !== null && e > s ? e : Math.min(1440, s + 30);
      rawTimed.push({ entry, startMins: s, endMins });
    } else if (entry.itemType === "schedule") {
      const s = parseHhMmMinutes(entry.startTime);
      const e = parseHhMmMinutes(entry.endTime);
      if (s === null) {
        allDayEntries.push(entry);
        continue;
      }
      const endMins = e !== null && e > s ? e : Math.min(1440, s + 30);
      rawTimed.push({ entry, startMins: s, endMins });
    } else {
      if (!entry.time) {
        allDayEntries.push(entry);
        continue;
      }
      const s = parseHhMmMinutes(entry.time);
      if (s === null) {
        allDayEntries.push(entry);
        continue;
      }
      rawTimed.push({ entry, startMins: s, endMins: Math.min(1440, s + 30) });
    }
  }

  rawTimed.sort(
    (a, b) =>
      a.startMins - b.startMins ||
      b.endMins - a.endMins ||
      a.entry.title.localeCompare(b.entry.title),
  );

  // Partition into connected overlap clusters.
  const clusters: typeof rawTimed[] = [];
  for (const item of rawTimed) {
    const lastCluster = clusters[clusters.length - 1];
    if (!lastCluster) {
      clusters.push([item]);
      continue;
    }
    const clusterEnd = Math.max(...lastCluster.map((x) => x.endMins));
    if (item.startMins < clusterEnd) {
      lastCluster.push(item);
    } else {
      clusters.push([item]);
    }
  }

  const timedBlocks: PositionedTimelineBlock[] = [];
  let conflictCount = 0;

  for (const cluster of clusters) {
    // Greedy interval coloring for visual lanes
    const laneEnds: number[] = [];
    const assigned = cluster.map((item) => {
      let lane = laneEnds.findIndex((end) => end <= item.startMins);
      if (lane === -1) {
        lane = laneEnds.length;
        laneEnds.push(item.endMins);
      } else {
        laneEnds[lane] = item.endMins;
      }
      return { ...item, column: lane };
    });

    const columnCount = Math.max(1, laneEnds.length);

    // Active conflict detection (ignores skipped schedule entries).
    const activeFlags = assigned.map((item, idx) => {
      if (isSkippedEntry(item.entry)) return false;
      return assigned.some(
        (other, j) =>
          j !== idx &&
          !isSkippedEntry(other.entry) &&
          item.startMins < other.endMins &&
          other.startMins < item.endMins,
      );
    });

    if (activeFlags.some(Boolean)) {
      conflictCount += 1;
    }

    assigned.forEach((item, idx) => {
      timedBlocks.push({
        entry: item.entry,
        startMins: item.startMins,
        endMins: item.endMins,
        column: item.column,
        columnCount,
        hasConflict: activeFlags[idx],
      });
    });
  }

  return { allDayEntries, timedBlocks, conflictCount };
}
