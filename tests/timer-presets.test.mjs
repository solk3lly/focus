import assert from "node:assert/strict";
import test from "node:test";
import {initialTimer, presetDurations, timerReading, resolvePreset} from "../src/public/core/timer.mjs";
import {nextRecovery, transitionEndRest} from "../src/public/core/timer-session.mjs";

test("resolvePreset supports named custom presets while protecting built-ins", () => {
  const customPresets = [{id: "utbk-195", name: "UTBK 195", workMinutes: 195, restMinutes: 15, rollover: false}];
  const resolved = resolvePreset("utbk-195", {timerPresets: customPresets, sparkWarmupMinutes: 10});
  assert.equal(resolved.work, 195 * 60000);
  assert.equal(resolved.rest, 15 * 60000);
  assert.equal(resolved.rollover, false);

  const builtIn = resolvePreset("spark5", {timerPresets: customPresets, sparkWarmupMinutes: 10});
  assert.equal(builtIn.work, 10 * 60000);
  assert.equal(builtIn.rollover, true);

  const timer = initialTimer();
  timer.preset = "utbk-195";
  const d = presetDurations(timer, {timerPresets: customPresets});
  assert.equal(d.work, 195 * 60000);
});

test("sparkWarmupMinutes changes warmup phase rollover threshold", () => {
  const timer = initialTimer();
  timer.preset = "spark5";
  timer.active = {id: "s1", subjectId: "math", started: 0, segments: []};
  const before = timerReading(timer, 9 * 60000, {sparkWarmupMinutes: 10});
  assert.equal(before.sparkPhase, "warmup");
  assert.equal(before.seconds, 60);
  const after = timerReading(timer, 10 * 60000, {sparkWarmupMinutes: 10});
  assert.equal(after.sparkPhase, "ignited");
});

test("longBreakEvery and longBreakMinutes trigger long break every Nth cycle", () => {
  const timer = initialTimer();
  timer.preset = "focus25";
  timer.cycleCount = 3; // this completion is the 4th cycle
  const prefs = {longBreakEnabled: true, longBreakEvery: 4, longBreakMinutes: 20};
  const fourth = nextRecovery(timer, 25 * 60000, prefs);
  assert.equal(fourth.nextRest, 20 * 60000);
  assert.equal(fourth.nextCycleCount, 0);

  timer.cycleCount = 1;
  const second = nextRecovery(timer, 25 * 60000, prefs);
  assert.equal(second.nextRest, 5 * 60000);
  assert.equal(second.nextCycleCount, 2);
});

test("transitionEndRest returns shouldAutoStartFocus when autoStartNextFocus is enabled", () => {
  const timer = initialTimer();
  timer.rest = {id: "r1", started: 0, until: 5000, kind: "rest"};
  const out = transitionEndRest(timer, [], {now: 5000, autoFinished: true, autoStartNextFocus: true});
  assert.equal(out.shouldAutoStartFocus, true);
  const off = transitionEndRest(timer, [], {now: 5000, autoFinished: true, autoStartNextFocus: false});
  assert.equal(off.shouldAutoStartFocus, false);
});
