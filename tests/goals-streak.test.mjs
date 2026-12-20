import assert from "node:assert/strict";
import test from "node:test";
import {monthGrid} from "../src/shared/data.mjs";
import {emptyState, goalForDay, streakCount} from "../src/shared/model.mjs";
import {subjectGoalProgress} from "../src/public/core/insights.mjs";

test("goalForDay applies per-weekday overrides and falls back to dailyGoalMinutes", () => {
  const settings = {dailyGoalMinutes: 240};
  const prefs = {dailyGoalsByWeekday: {mon: 300, sun: 120}};
  // 2026-12-21 is Monday, 2026-12-20 is Sunday, 2026-12-22 is Tuesday
  assert.equal(goalForDay(settings, prefs, "2026-12-21"), 300);
  assert.equal(goalForDay(settings, prefs, "2026-12-20"), 120);
  assert.equal(goalForDay(settings, prefs, "2026-12-22"), 240);
});

test("streakCount skips streakRestDays and explicit freezeDates without faking study seconds", () => {
  const data = emptyState();
  data.settings = {dailyGoalMinutes: 120, streakMinMinutes: 60, timeZone: "Asia/Singapore"};
  data.subjects = [{id: "math", name: "Math", color: "hijau", archived: false, pinned: false, sortOrder: 0}];
  // 2026-12-20 (Sun) rest day, 2026-12-19 (Sat) freeze, 2026-12-18 (Fri) studied 90m, 2026-12-17 (Thu) studied 90m
  data.studyDays = [
    {date: "2026-12-18", durationSeconds: 5400, bySubject: {math: 5400}},
    {date: "2026-12-17", durationSeconds: 5400, bySubject: {math: 5400}},
  ];
  assert.equal(streakCount(data, "2026-12-20", null, {restDays: [0], freezeDates: new Set(["2026-12-19"])}), 2);
  assert.equal(streakCount(data, "2026-12-20", null, {restDays: [0], freezeDates: new Set()}), 0);
});

test("monthGrid respects weekStart Monday (1), Sunday (0), and Saturday (6)", () => {
  // 2026-12-01 is Tuesday (UTCDay 2)
  const mon = monthGrid("2026-12-01", 1);
  assert.equal(mon[0].day, "2026-11-30"); // Monday
  const sun = monthGrid("2026-12-01", 0);
  assert.equal(sun[0].day, "2026-11-29"); // Sunday
  const sat = monthGrid("2026-12-01", 6);
  assert.equal(sat[0].day, "2026-11-28"); // Saturday
});

test("subjectGoalProgress evaluates weekly total and per-subject goal ratios", () => {
  const data = emptyState();
  data.subjects = [{id: "phys", name: "Physics", color: "biru", archived: false, pinned: false, sortOrder: 0}];
  data.studyDays = [{date: "2026-12-20", durationSeconds: 7200, subjects: [{subjectId: "phys", durationSeconds: 7200}]}];
  const res = subjectGoalProgress(data, "2026-12-20", {weeklyGoalMinutes: 600, subjectGoals: {phys: {weekly: 240}}});
  assert.equal(res.weeklyMinutes, 120);
  assert.equal(res.weeklyRatio, 0.2);
  assert.equal(res.bySubject.phys.minutes, 120);
  assert.equal(res.bySubject.phys.ratio, 0.5);
});
