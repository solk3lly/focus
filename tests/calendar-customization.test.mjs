import assert from "node:assert/strict";
import test from "node:test";
import {emptyState} from "../src/shared/model.mjs";
import {
  renderWeekCalendar,
  resolveSubjectVisual,
  materializeRecurringTasks,
  applyUnfinishedTaskPolicy,
} from "../src/public/views/week-calendar.mjs";

test("renderWeekCalendar renders 7 or 5 days respecting weekStart and hideWeekends", () => {
  const data = emptyState();
  data.subjects = [{id: "math", name: "Math", color: "hijau", archived: false, pinned: false, sortOrder: 0}];
  const full = renderWeekCalendar(data, "2026-12-20", {weekStart: 1, calendarStartHour: 6, calendarHideWeekends: false});
  assert.equal((full.match(/data-week-day="/g) ?? []).length, 7);
  assert.match(full, /data-start-hour="6"/);

  const noWeekend = renderWeekCalendar(data, "2026-12-20", {weekStart: 1, calendarStartHour: 6, calendarHideWeekends: true});
  assert.equal((noWeekend.match(/data-week-day="/g) ?? []).length, 5);
});

test("resolveSubjectVisual only accepts valid hex colors and allowlisted icon IDs", () => {
  const subject = {id: "math", name: "Math", color: "hijau"};
  const ok = resolveSubjectVisual(subject, {math: {colorHex: "#0f766e", icon: "book-open-text"}});
  assert.equal(ok.colorHex, "#0f766e");
  assert.equal(ok.icon, "book-open-text");

  const bad = resolveSubjectVisual(subject, {math: {colorHex: "javascript:x", icon: "<script>"}});
  assert.equal(bad.colorHex, null);
  assert.equal(bad.icon, null);
});

test("materializeRecurringTasks creates one task idempotently per template and date", () => {
  const templates = [{id: "daily-drill", title: "Math Drill", subjectId: "math", weekdays: [0, 1, 2, 3, 4, 5, 6], estimateMinutes: 30}];
  const first = materializeRecurringTasks([], templates, "2026-12-20");
  assert.equal(first.length, 1);
  assert.equal(first[0].id, "rec-daily-drill-2026-12-20");

  const second = materializeRecurringTasks(first, templates, "2026-12-20");
  assert.equal(second.length, 0);
});

test("applyUnfinishedTaskPolicy carries only incomplete tasks when carry-tomorrow is selected", () => {
  const tasks = [
    {id: "t1", title: "Todo", date: "2026-12-19", status: "todo"},
    {id: "t2", title: "Half", date: "2026-12-19", status: "half"},
    {id: "t3", title: "Done", date: "2026-12-19", status: "done"},
  ];
  assert.deepEqual(applyUnfinishedTaskPolicy(tasks, "2026-12-20", "keep"), []);
  const moved = applyUnfinishedTaskPolicy(tasks, "2026-12-20", "carry-tomorrow");
  assert.deepEqual(moved.map(t => t.id), ["t1", "t2"]);
  assert.ok(moved.every(t => t.date === "2026-12-20"));
});
