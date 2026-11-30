import assert from "node:assert/strict";
import {test} from "node:test";
import {applyOwner} from "../mutations.mjs";
import {emptyState} from "../public/model.mjs";
import {defaultPreferences} from "../public/preferences.mjs";
import {deskStudioMarkup} from "../public/studio-views.mjs";
import {initialTimer} from "../public/timer.mjs";
import {helpMarkup, renderTimer, sessionForm, timerControls} from "../public/views.mjs";

const today = "2026-11-29";
const physics = {id: "physics", name: "Physics", color: "biru", archived: false};
const data = {...emptyState(), subjects: [physics]};

function ui(extra) {
  return {
    today, timer: initialTimer(), preferences: defaultPreferences(),
    subjectId: physics.id, pending: [], ...extra,
  };
}

test("a subject can be started directly and secondary actions sit behind one control", () => {
  const markup = renderTimer(data, ui());
  assert.match(markup, /data-action="subject-play"[^>]+aria-label="Start timer for Physics"/);
  assert.match(markup, /data-action="subject-manage"[^>]+aria-label="Manage Physics"/);
  assert.doesNotMatch(markup, /data-action="subject-(edit|delete|archive|up|down)"/);
});

test("an active subject offers Pause, then Resume when paused", () => {
  const timer = {...initialTimer(), active: {id: "work", subjectId: physics.id, started: Date.now(), segments: []}};
  assert.match(renderTimer(data, ui({timer})), /aria-label="Pause timer for Physics"/);
  timer.active.started = null;
  assert.match(renderTimer(data, ui({timer})), /aria-label="Resume timer for Physics"/);
});

test("Desk Studio shows the same focus controls alongside optional Undertone audio", () => {
  const timer = {...initialTimer(), active: {id: "work", subjectId: physics.id, started: null, segments: []}};
  const audio = {
    status: "ready", categories: [{id: "study", label: "Study Beats"}],
    categoryId: "study", volume: .7, playback: "paused",
  };
  const markup = deskStudioMarkup(data, ui({timer}), "Paused", timerControls(timer, true), audio);
  assert.match(markup, /Physics/);
  assert.match(markup, /data-action="timer-toggle"/);
  assert.match(markup, /Resume/);
  assert.match(markup, /data-action="undertone-toggle"/);
  assert.match(markup, /Study Beats/);
});

test("a just-saved study record links to its calendar date", () => {
  const markup = renderTimer(data, ui({lastSavedStudyDay: today}));
  assert.match(markup, /Session saved/);
  assert.match(markup, /data-action="calendar-day"[^>]+data-day="2026-11-29"[^>]*>View in Calendar/);
});

test("the UTBK import guide distinguishes the general study tracker from its agent skill", () => {
  assert.match(helpMarkup(), /UTBK/);
  assert.doesNotMatch(helpMarkup(), /any subject|universal/i);
});

test("correcting a timer's subject preserves the original paused segments and timer kind", () => {
  const math = {id: "math", name: "Mathematics", color: "ungu", archived: false};
  const snapshot = {...emptyState(), subjects: [physics, math]};
  const at = Date.parse("2026-11-29T04:50:17+08:00");
  const segments = [[at, at + 20 * 60000], [at + 30 * 60000, at + 45 * 60000]];
  const now = at + 60 * 60000;
  applyOwner(snapshot, {action: "session-save", id: "timer-1", subjectId: physics.id, kind: "timer", segments}, null, now);
  const result = applyOwner(snapshot, {action: "session-edit", id: "timer-1", subjectId: math.id, preserveTime: true}, null, now);
  assert.equal(result.status, "saved");
  assert.deepEqual(snapshot.sessions[0], {id: "timer-1", subjectId: math.id, kind: "timer", segments});
});

test("the editor shows an after-midnight interval under its FocusRoom study day", () => {
  const at = Date.parse("2026-11-30T01:15:17+08:00");
  const session = {id: "timer-2", subjectId: physics.id, kind: "timer", segments: [[at, at + 60000]]};
  const markup = sessionForm(data, physics.id, today, session);
  assert.match(markup, /Study day<input type="date" name="date" value="2026-11-29"/);
  assert.match(markup, /name="startTime" value="01:15"/);
});
