import { describe, expect, it } from "vitest";
import type { TimetableDayEntry } from "../types";
import { computeDayTimelineLayout, parseHhMmMinutes } from "./timetableLayout";

const sched = (id: string, startTime: string, endTime: string, skipped = false): TimetableDayEntry => ({
  itemType: "schedule",
  id,
  title: `Block ${id}`,
  kind: "class",
  date: "2026-12-28",
  staysDue: false,
  skipped,
  startTime,
  endTime,
  roadmapId: null,
  roadmapName: null,
  color: null,
  done: false,
});

const task = (id: string, time: string | null): TimetableDayEntry => ({
  itemType: "oneOff",
  id,
  title: `Task ${id}`,
  date: "2026-12-28",
  time,
  done: false,
});

describe("timetableLayout", () => {
  it("parses HH:MM including 24:00", () => {
    expect(parseHhMmMinutes("09:30")).toBe(570);
    expect(parseHhMmMinutes("24:00")).toBe(1440);
    expect(parseHhMmMinutes("invalid")).toBeNull();
  });

  it("places non-overlapping blocks in full width with zero conflicts", () => {
    const layout = computeDayTimelineLayout([
      sched("a", "09:00", "10:00"),
      sched("b", "10:00", "11:30"),
    ]);
    expect(layout.allDayEntries).toHaveLength(0);
    expect(layout.timedBlocks).toHaveLength(2);
    expect(layout.conflictCount).toBe(0);
    expect(layout.timedBlocks[0]).toMatchObject({
      startMins: 540,
      endMins: 600,
      column: 0,
      columnCount: 1,
      hasConflict: false,
    });
    expect(layout.timedBlocks[1]).toMatchObject({
      startMins: 600,
      endMins: 690,
      column: 0,
      columnCount: 1,
      hasConflict: false,
    });
  });

  it("assigns side-by-side lanes and conflict flags to overlapping blocks", () => {
    const layout = computeDayTimelineLayout([
      sched("a", "09:00", "11:00"),
      sched("b", "09:30", "10:30"),
      sched("c", "10:30", "11:30"),
    ]);
    expect(layout.conflictCount).toBe(1);
    const byId = Object.fromEntries(layout.timedBlocks.map((b) => [b.entry.id, b]));
    expect(byId.a.columnCount).toBe(2);
    expect(byId.b.columnCount).toBe(2);
    expect(byId.c.columnCount).toBe(2);
    expect(byId.a.column).toBe(0);
    expect(byId.b.column).toBe(1);
    // c starts right when b ends, so it can reuse lane 1 while still overlapping a
    expect(byId.c.column).toBe(1);
    expect(byId.a.hasConflict).toBe(true);
    expect(byId.b.hasConflict).toBe(true);
    expect(byId.c.hasConflict).toBe(true);
  });

  it("does not count skipped routines as active conflicts", () => {
    const layout = computeDayTimelineLayout([
      sched("a", "09:00", "10:00", true),
      sched("b", "09:00", "10:00", false),
    ]);
    expect(layout.conflictCount).toBe(0);
    const byId = Object.fromEntries(layout.timedBlocks.map((b) => [b.entry.id, b]));
    expect(byId.a.hasConflict).toBe(false);
    expect(byId.b.hasConflict).toBe(false);
    // Still visually separated into 2 lanes so neither covers the other
    expect(byId.a.columnCount).toBe(2);
    expect(byId.b.columnCount).toBe(2);
  });

  it("puts untimed tasks and all-day ICS events in allDayEntries, and gives timed tasks a 30m slot", () => {
    const layout = computeDayTimelineLayout([
      task("u", null),
      task("t", "14:00"),
    ]);
    expect(layout.allDayEntries.map((e) => e.id)).toEqual(["u"]);
    expect(layout.timedBlocks).toHaveLength(1);
    expect(layout.timedBlocks[0]).toMatchObject({
      startMins: 840,
      endMins: 870,
    });
  });
});
