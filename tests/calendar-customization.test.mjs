import assert from "node:assert/strict";
import test from "node:test";
import {emptyState} from "../src/shared/model.mjs";
import {renderWeekCalendar, resolveSubjectVisual} from "../src/public/views/week-calendar.mjs";

test("renderWeekCalendar renders 7 or 5 days with sessions, tasks, subject visuals, weekStart and hideWeekends", () => {
  const data = emptyState();
  data.subjects = [{id: "math", name: "Mathematics", color: "hijau", archived: false, pinned: false, sortOrder: 0}];
  const t0 = Date.parse("2026-12-20T10:00:00+08:00");
  data.sessions = [{id: "s1", subjectId: "math", kind: "timer", segments: [[t0, t0 + 3600000]]}];
  data.tasks = [{id: "t1", subjectId: "math", date: "2026-12-20", title: "Review integrals", status: "todo"}];

  const full = renderWeekCalendar(data, "2026-12-20", {
    weekStart: 1,
    calendarStartHour: 6,
    calendarHideWeekends: false,
    subjectVisuals: {math: {colorHex: "#0f766e", icon: "book-open-text"}},
    durationFormat: "decimal",
  });
  assert.equal((full.match(/data-week-day="/g) ?? []).length, 7);
  assert.match(full, /data-start-hour="6"/);
  assert.match(full, /Mathematics/);
  assert.match(full, /Review integrals/);
  assert.match(full, /#0f766e/);
  assert.match(full, /#book-open-text/);
  assert.match(full, /1h/);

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
