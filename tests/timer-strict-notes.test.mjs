import assert from "node:assert/strict";
import test from "node:test";
import {initialTimer} from "../src/public/core/timer.mjs";
import {transitionStartOrToggle, transitionFinishStudy, validateSessionNoteRequired} from "../src/public/core/timer-session.mjs";

test("strictMode locked blocks manual pause but still allows finishing and saving", () => {
  const timer = initialTimer();
  timer.active = {id: "s1", subjectId: "math", started: 0, segments: [], interruptions: 0};
  assert.throws(() => transitionStartOrToggle(timer, {subjectId: "math", now: 60000, randomId: () => "x", strictMode: "locked"}), /strict/i);

  const finished = transitionFinishStudy(timer, [], {now: 60000, autoFinished: false, strictMode: "locked"});
  assert.equal(finished.shouldSave, true);
  assert.equal(finished.command.id, "s1");
});

test("strictMode limited allows maxPauses then rejects additional pauses", () => {
  const timer = initialTimer();
  timer.active = {id: "s1", subjectId: "math", started: 0, segments: [], interruptions: 2};
  assert.throws(
    () => transitionStartOrToggle(timer, {subjectId: "math", now: 60000, randomId: () => "x", strictMode: "limited", maxPauses: 2}),
    /pause limit|strict/i,
  );
  const allowed = transitionStartOrToggle(timer, {subjectId: "math", now: 60000, randomId: () => "x", strictMode: "limited", maxPauses: 3});
  assert.equal(allowed.timer.active.interruptions, 3);
});

test("validateSessionNoteRequired respects off, optional, and required modes", () => {
  assert.equal(validateSessionNoteRequired("off", "").ok, true);
  assert.equal(validateSessionNoteRequired("optional", "").ok, true);
  assert.equal(validateSessionNoteRequired("required", "   ").ok, false);
  assert.equal(validateSessionNoteRequired("required", "Solved 15 questions").ok, true);
});
