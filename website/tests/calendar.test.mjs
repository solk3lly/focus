import assert from "node:assert/strict";
import test from "node:test";
import {emptyState} from "../public/model.mjs";
import * as planner from "../public/planner-views.mjs";

const date = "2026-11-26";
const priorDate = "2026-11-25";
const timestamp = (day, time) => Date.parse(`${day}T${time}:00+08:00`);

function fixture() {
  return {
    ...emptyState(),
    subjects: [{id: "physics", name: "Physics", color: "biru"}],
    sessions: [
      {id: "stopwatch", subjectId: "physics", kind: "timer", segments: [
        [timestamp(date, "04:55"), timestamp(date, "05:12")],
        [timestamp(date, "05:30"), timestamp(date, "06:00")],
      ]},
      {id: "without-time", subjectId: "physics", kind: "legacy", date, durationSeconds: 3600, startTime: null},
      {id: "with-time", subjectId: "physics", kind: "legacy", date, durationSeconds: 1800, startTime: "05:20"},
    ],
    studyDays: [{date, durationSeconds: 5400, subjects: [{subjectId: "physics", durationSeconds: 5400}]}],
    breaks: [{id: "pause", segments: [[timestamp(date, "06:00"), timestamp(date, "06:15")]]}],
    tasks: [{id: "practice", date, subjectId: "physics", title: "Practice kinematics", status: "half"}],
    ddays: [{id: "exam", date: "2026-12-01", title: "Physics exam"}],
    dayOffs: [date],
  };
}

const render = (day = date, pickerOpen = false) => planner.renderCalendar(fixture(), {
  calendarDay: day, today: date, calendarPickerOpen: pickerOpen,
});

function sessionActions(markup) {
  return Array.from(markup.matchAll(/<button\b([^>]*\bdata-action="session-detail"[^>]*)>([\s\S]*?)<\/button>/g),
    ([, attributes, content]) => ({id: attributes.match(/\bdata-id="([^"]+)"/)[1], content}));
}

test("shows the two timer segments in time order around an imported session", () => {
  const entries = sessionActions(render()).filter(entry => entry.id !== "without-time");
  assert.deepEqual(entries.map(entry => entry.id), ["stopwatch", "with-time", "stopwatch"]);
  assert.match(entries[0].content, /05:00–05:12/);
  assert.match(entries[1].content, /05:20/);
  assert.match(entries[2].content, /05:30–06:00/);
});

test("clips a timer at the fixed 05:00 study-day boundary", () => {
  const entries = sessionActions(render(priorDate));
  assert.deepEqual(entries.map(entry => entry.id), ["stopwatch"]);
  assert.match(entries[0].content, /04:55–05:00/);
  assert.match(entries[0].content, /5m/);
});

test("keeps imported rows without start times in the untimed agenda", () => {
  const markup = render();
  const start = markup.indexOf("Untimed sessions");
  assert.ok(start >= 0);
  const untimed = markup.slice(start);
  assert.deepEqual(sessionActions(untimed).map(entry => entry.id), ["without-time"]);
  const entry = sessionActions(untimed)[0];
  assert.match(entry.content, /Physics/);
  assert.match(entry.content, /1h/);
  assert.doesNotMatch(entry.content, /\b\d{2}:\d{2}\b/);
});

test("preserves daily totals and planner actions around the agenda", () => {
  const markup = render();
  assert.match(markup, /Study<\/dt>\s*<dd>2h 12m<\/dd>/);
  assert.match(markup, /Breaks<\/dt>\s*<dd>15m<\/dd>/);
  assert.match(markup, /data-action="dayoff-toggle"[^>]*>[^<]*Remove Day Off/);
  assert.match(markup, /data-action="session-create"/);
  assert.match(markup, /Practice kinematics/);
  assert.match(markup, /Physics exam/);
});

test("updates the month disclosure state while keeping date navigation available", () => {
  const closed = render();
  const opened = render(date, true);
  assert.match(closed, /data-action="calendar-picker"[^>]*aria-expanded="false"[^>]*aria-controls="calendar-month-picker"/);
  assert.match(opened, /data-action="calendar-picker"[^>]*aria-expanded="true"[^>]*aria-controls="calendar-month-picker"/);
  assert.match(opened, /id="calendar-month-picker"/);
  assert.match(opened, /data-action="calendar-day" data-day="2026-11-26"[^>]*aria-pressed="true"[^>]*aria-current="date"/);
  assert.match(opened, /data-action="previous-month"/);
  assert.match(opened, /data-action="next-month"/);
  assert.match(opened, /data-action="this-week"/);
});

test("session details show the selected day's intervals and retain the edit action", () => {
  assert.equal(typeof planner.sessionDetailMarkup, "function");
  const detail = planner.sessionDetailMarkup(fixture(), date, "stopwatch");
  assert.match(detail, /Physics/);
  assert.match(detail, /42m/);
  assert.match(detail, /05:00–05:12/);
  assert.match(detail, /05:30–06:00/);
  assert.doesNotMatch(detail, /04:55/);
  assert.match(detail, /data-action="session-edit"[^>]*data-id="stopwatch"/);
});
