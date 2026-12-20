import assert from "node:assert/strict";
import test from "node:test";
import {duration, clockLabel} from "../src/shared/data.mjs";
import {emptyState} from "../src/shared/model.mjs";
import {weekOverWeek} from "../src/public/core/insights.mjs";
import {filterVisibleCards} from "../src/public/views/planner-views.mjs";

test("duration supports compact, decimal, and minutes formats", () => {
  assert.equal(duration(5400, "compact"), "1h 30m");
  assert.equal(duration(5400, "decimal"), "1.5h");
  assert.equal(duration(5400, "minutes"), "90 min");
  assert.equal(duration(5400), "1h 30m");
});

test("clockLabel honors 24h and 12h formats", () => {
  const ts = Date.UTC(2026, 11, 20, 14 - 8, 5); // 14:05 SGT
  assert.match(clockLabel(ts, "24h", "Asia/Singapore"), /14:05/);
  assert.match(clockLabel(ts, "12h", "Asia/Singapore"), /2:05\s*PM/i);
});

test("weekOverWeek compares configurable 7, 14, or 30 day windows", () => {
  const data = emptyState();
  data.studyDays = [
    {date: "2026-12-20", durationSeconds: 3600, bySubject: {}},
    {date: "2026-12-10", durationSeconds: 1800, bySubject: {}},
  ];
  const w7 = weekOverWeek(data, "2026-12-20", 0, null, 7);
  assert.equal(w7.pairs.length, 7);
  assert.equal(w7.currentTotal, 3600);
  const w14 = weekOverWeek(data, "2026-12-20", 0, null, 14);
  assert.equal(w14.pairs.length, 14);
  assert.equal(w14.currentTotal, 5400);
  const w30 = weekOverWeek(data, "2026-12-20", 0, null, 30);
  assert.equal(w30.pairs.length, 30);
});

test("filterVisibleCards always keeps at least one card visible", () => {
  const order = ["duration", "sessions", "days", "streak", "avgDay", "progress"];
  assert.deepEqual(filterVisibleCards(order, ["sessions", "avgDay"]), ["duration", "days", "streak", "progress"]);
  assert.deepEqual(filterVisibleCards(order, order), ["duration"]);
});
