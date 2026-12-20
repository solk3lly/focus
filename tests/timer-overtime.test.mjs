import assert from "node:assert/strict";
import test from "node:test";
import {initialTimer, MAX_STUDY_SESSION_MS, pause, timerReading} from "../src/public/core/timer.mjs";
import {transitionFinishStudy} from "../src/public/core/timer-session.mjs";

test("overtimeMode continue keeps counting past deadline and caps at 12h", () => {
  const timer = initialTimer();
  timer.preset = "focus25";
  timer.active = {id: "s1", subjectId: "math", started: 0, segments: []};
  const over = timerReading(timer, 30 * 60000, {overtimeMode: "continue"});
  assert.equal(over.overtime, true);
  assert.equal(over.overtimeSeconds, 300);
  assert.equal(over.done, false);

  const capped = timerReading(timer, MAX_STUDY_SESSION_MS + 60000, {overtimeMode: "continue"});
  assert.equal(capped.done, true);

  pause(timer, 30 * 60000, {overtimeMode: "continue"});
  assert.equal(timer.active.segments[0][1], 30 * 60000);
});

test("overtimeMode stop preserves deadline auto-finish behavior", () => {
  const timer = initialTimer();
  timer.preset = "focus25";
  timer.active = {id: "s1", subjectId: "math", started: 0, segments: []};
  const atEnd = timerReading(timer, 25 * 60000, {overtimeMode: "stop"});
  assert.equal(atEnd.done, true);
  assert.equal(atEnd.overtime, false);
});

test("minSessionSeconds discards short sessions and saves threshold sessions", () => {
  const shortTimer = initialTimer();
  shortTimer.preset = "stopwatch";
  shortTimer.active = {id: "s1", subjectId: "math", started: 0, segments: []};
  const discarded = transitionFinishStudy(shortTimer, [], {now: 90 * 1000, autoFinished: false, minSessionSeconds: 120});
  assert.equal(discarded.shouldSave, false);
  assert.equal(discarded.command, null);
  assert.equal(discarded.discardedShort, true);

  const kept = transitionFinishStudy(shortTimer, [], {now: 120 * 1000, autoFinished: false, minSessionSeconds: 120});
  assert.equal(kept.shouldSave, true);
  assert.equal(kept.command.id, "s1");
});

test("timerDirection countup displays elapsed time on fixed presets", () => {
  const timer = initialTimer();
  timer.preset = "focus25";
  timer.active = {id: "s1", subjectId: "math", started: 0, segments: []};
  const r = timerReading(timer, 120 * 1000, {timerDirection: "countup"});
  assert.equal(r.seconds, 120);
  assert.equal(r.progress, 120000 / (25 * 60000));
});
