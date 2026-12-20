import assert from "node:assert/strict";
import test from "node:test";
import {getActiveTimeZone, setActiveTimeZone} from "../src/shared/data.mjs";
import {emptyState} from "../src/shared/model.mjs";
import {buildSessionCommand} from "../src/public/core/app-forms.mjs";
import {createAppHandlers} from "../src/public/views/app-handlers.mjs";
import {pendingSessionForm, sessionDefaults, sessionForm} from "../src/public/views/views.mjs";
import {renderCalendar, sessionDetailMarkup} from "../src/public/views/planner-views.mjs";

const date = "2026-10-31";
const start = Date.parse("2026-11-01T01:30:15.123-05:00");
const form = {dataset: {id: "run"}};
const fields = {subjectId: "art", date, startTime: "01:30", minutes: "2"};

function fixture(t) {
  const zone = getActiveTimeZone();
  t.after(() => setActiveTimeZone(zone));
  setActiveTimeZone("America/New_York");
  const row = {id: "run", kind: "timer", subjectId: "old", subjectName: "A & B",
    segments: [[start, start + 20000], [start + 75000, start + 90000]]};
  return {...emptyState(), subjects: [{id: "art", name: "Art"}], sessions: [row]};
}

test("both editors require a deliberate replacement for a missing subject", t => {
  const data = fixture(t);
  const row = data.sessions[0];
  for (const markup of [sessionForm(data, "art", date, row), pendingSessionForm(data, row, date)]) {
    assert.match(markup, /<select name="subjectId" required><option value="" selected>[^<]*A &amp; B/);
    assert.match(markup, /<option value="art">Art<\/option>/);
  }
});

test("a pending duration change keeps the exact start, a start change uses the new time", t => {
  const snapshot = fixture(t);
  const pending = [{...snapshot.sessions[0], action: "session-save", taskId: "task", interruptions: 1}];
  const state = {snapshot, pending, today: date, pendingErrors: {run: {blocked: true}}};
  let draft;
  const {formActions} = createAppHandlers({state, setDraft(_, rows) { draft = rows; }, syncPending() {}});
  const submit = changes => formActions["pending-session"](form, {...fields, ...changes});
  submit({});
  assert.deepEqual(draft, [{...pending[0], subjectId: "art", segments: [[start, start + 120000]]}]);
  submit({startTime: "03:30"});
  const moved = Date.parse("2026-11-01T03:30:00-05:00");
  assert.deepEqual(draft[0].segments, [[moved, moved + 120000]]);
  assert.deepEqual(buildSessionCommand(form, fields, {snapshot, calendarDay: date}).segments,
    [[start, start + 120000]]);
});

test("invalid or stale retries keep the blocked record and never start sync", t => {
  const snapshot = fixture(t);
  const state = {snapshot, today: date, pending: [{...snapshot.sessions[0], action: "session-save"}],
    pendingErrors: {run: {blocked: true}}};
  let writes = 0;
  const {formActions} = createAppHandlers({state, setDraft() { writes++; }, syncPending() { writes++; }});
  for (const change of [{minutes: "0"}, {minutes: "721"}, {date: "2026-02-30"}, {subjectId: ""}]) {
    assert.throws(() => formActions["pending-session"](form, {...fields, ...change}));
  }
  state.syncing = true;
  assert.throws(() => formActions["pending-session"](form, fields), /sync/);
  state.syncing = false;
  state.pending = [];
  assert.throws(() => formActions["pending-session"](form, fields));
  assert.equal(writes, 0);
  assert.ok(state.pendingErrors.run.blocked);
});

test("moving a session without changing its duration preserves every millisecond of study", t => {
  const snapshot = fixture(t);
  const {minutes} = sessionDefaults(snapshot.sessions[0], date);
  const command = buildSessionCommand(form, {...fields, minutes, startTime: "03:30"}, {snapshot, calendarDay: date});
  const [[from, to]] = command.segments;
  assert.equal(to - from, 35000);
});

test("a session crossing the clock change labels each endpoint with its own offset", t => {
  const data = fixture(t);
  data.sessions[0].segments = [[Date.parse("2026-11-01T05:55Z"), Date.parse("2026-11-01T06:05Z")]];
  assert.match(sessionDetailMarkup(data, date, "run"), /01:55 UTC-4 to 01:05 UTC-5/);
  assert.match(renderCalendar(data, {today:date}), /05:00 UTC-4 to 04:59 UTC-5/);
});

test("repeated hours in one session are distinguished by the actual offsets", t => {
  const data = fixture(t);
  data.sessions[0].segments = [[start - 3600000, start - 3000000], [start, start + 600000]];
  const detail = sessionDetailMarkup(data, date, "run");
  assert.match(detail, /01:30 to 01:40 UTC-4/);
  assert.match(detail, /01:30 to 01:40 UTC-5/);
});
