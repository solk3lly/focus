import assert from "node:assert/strict";
import test from "node:test";
import {monthGrid} from "../src/shared/data.mjs";
import {bestStreakCount, emptyState, goalForDay, streakCount} from "../src/shared/model.mjs";
import {goalHitRate, rangeSummary} from "../src/public/core/insights.mjs";

test("goalForDay applies per-weekday overrides and feeds into goalHitRate and rangeSummary", () => {
  const settings = {dailyGoalMinutes: 240};
  const prefs = {dailyGoalsByWeekday: {mon: 300, sun: 60}};
  // 2026-12-21 is Monday, 2026-12-20 is Sunday, 2026-12-22 is Tuesday
  assert.equal(goalForDay(settings, prefs, "2026-12-21"), 300);
  assert.equal(goalForDay(settings, prefs, "2026-12-20"), 60);
  assert.equal(goalForDay(settings, prefs, "2026-12-22"), 240);

  const data = emptyState();
  data.settings = {dailyGoalMinutes: 240, streakMinMinutes: 60, timeZone: "Asia/Singapore"};
  data.studyDays = [
    {date: "2026-12-20", durationSeconds: 4200, subjects: []}, // Sun: 70m >= 60m custom target -> hit
    {date: "2026-12-21", durationSeconds: 15000, subjects: []}, // Mon: 250m < 300m custom target -> miss
  ];
  const hit = goalHitRate(data, [
    {date: "2026-12-20", durationSeconds: 4200, dayOff: false},
    {date: "2026-12-21", durationSeconds: 15000, dayOff: false},
  ], prefs);
  assert.equal(hit.hitDays, 1);
  assert.equal(hit.percent, 50);

  const summary = rangeSummary(data, "2026-12-20", "2026-12-21", null, prefs);
  assert.equal(summary.hitRate.hitDays, 1);
});

test("streakCount and bestStreakCount skip streakRestDays without faking study seconds", () => {
  const data = emptyState();
  data.settings = {dailyGoalMinutes: 120, streakMinMinutes: 60, timeZone: "Asia/Singapore"};
  data.subjects = [{id: "math", name: "Math", color: "hijau", archived: false, pinned: false, sortOrder: 0}];
  // 2026-12-20 (Sun) rest day, 2026-12-19 (Sat) rest day, 2026-12-18 (Fri) & 2026-12-17 (Thu) studied 90m
  data.studyDays = [
    {date: "2026-12-21", durationSeconds: 5400, subjects: [{subjectId: "math", durationSeconds: 5400}]},
    {date: "2026-12-18", durationSeconds: 5400, subjects: [{subjectId: "math", durationSeconds: 5400}]},
    {date: "2026-12-17", durationSeconds: 5400, subjects: [{subjectId: "math", durationSeconds: 5400}]},
  ];
  assert.equal(streakCount(data, "2026-12-21", null, {restDays: [0, 6]}), 3);
  assert.equal(streakCount(data, "2026-12-21", null, {restDays: []}), 1);
  assert.equal(bestStreakCount(data, null, {restDays: [0, 6]}), 3);
  assert.equal(bestStreakCount(data, null, {restDays: []}), 2);
});

test("monthGrid respects weekStart Monday (1), Sunday (0), and Saturday (6)", () => {
  const mon = monthGrid("2026-12-01", 1);
  assert.equal(mon[0].day, "2026-11-30");
  const sun = monthGrid("2026-12-01", 0);
  assert.equal(sun[0].day, "2026-11-29");
  const sat = monthGrid("2026-12-01", 6);
  assert.equal(sat[0].day, "2026-11-28");
});
