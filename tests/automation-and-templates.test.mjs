import assert from "node:assert/strict";
import test from "node:test";
import {validateAutomationRule, evaluateAutomationRules} from "../src/shared/automation-rules.mjs";
import {applyStudyPlanTemplate} from "../src/shared/study-templates.mjs";

test("evaluateAutomationRules runs declarative rules safely without eval", () => {
  const rule = {
    id: "long-break-tip",
    name: "Long session break suggestion",
    enabled: true,
    trigger: "session-saved",
    when: [{field: "durationMin", op: ">=", value: 50}],
    action: {type: "suggest-break", minutes: 15},
  };
  assert.equal(validateAutomationRule(rule).ok, true);
  assert.deepEqual(evaluateAutomationRules([rule], "session-saved", {durationMin: 55}), [
    {ruleId: "long-break-tip", action: {type: "suggest-break", minutes: 15}},
  ]);
  assert.deepEqual(evaluateAutomationRules([rule], "session-saved", {durationMin: 30}), []);
});

test("validateAutomationRule rejects unknown operators or disallowed actions", () => {
  assert.equal(validateAutomationRule({
    id: "bad1", name: "Bad", enabled: true, trigger: "session-saved",
    when: [{field: "durationMin", op: "eval", value: "process.exit(1)"}],
    action: {type: "suggest-break", minutes: 10},
  }).ok, false);

  assert.equal(validateAutomationRule({
    id: "bad2", name: "Bad", enabled: true, trigger: "session-saved",
    when: [],
    action: {type: "run-js", code: "alert(1)"},
  }).ok, false);
});

test("applyStudyPlanTemplate creates roadmap and weekly tasks idempotently", () => {
  const tpl = {
    id: "utbk-week1",
    title: "UTBK Week 1",
    topicIds: ["math-17", "phys-01"],
    tasks: [{title: "Drill Himpunan", dayOffset: 0, estimateMinutes: 45, subjectId: "math"}],
  };
  const first = applyStudyPlanTemplate(tpl, {startDate: "2026-12-21", existingTasks: [], existingRoadmaps: []});
  assert.ok(first.roadmap);
  assert.equal(first.tasks.length, 1);
  assert.equal(first.tasks[0].date, "2026-12-21");

  const second = applyStudyPlanTemplate(tpl, {
    startDate: "2026-12-21",
    existingTasks: first.tasks,
    existingRoadmaps: [first.roadmap],
  });
  assert.equal(second.roadmap, null);
  assert.equal(second.tasks.length, 0);
});
