import assert from "node:assert/strict";
import test from "node:test";
import {validatePracticeResult} from "../src/shared/practice-result.mjs";
import {
  BUILT_IN_RESULT_TEMPLATES,
  buildTemplateCommands,
  filterPracticeColumns,
  formatStageLabel,
} from "../src/shared/study-templates.mjs";

test("UTBK Tryout built-in template defines all 7 subtests on 0-1000 scale", () => {
  const utbk = BUILT_IN_RESULT_TEMPLATES.find(t => t.id === "utbk-tryout");
  assert.ok(utbk);
  assert.deepEqual(utbk.subtests.map(s => s.code), ["PU", "PPU", "PBM", "PK", "LBI", "LBE", "PM"]);
  assert.ok(utbk.subtests.every(s => s.scoreMax === 1000));
});

test("buildTemplateCommands creates deterministic UUIDs safe for retry and validates metrics", () => {
  const utbk = BUILT_IN_RESULT_TEMPLATES.find(t => t.id === "utbk-tryout");
  const draftId = "11111111-1111-4111-8111-111111111111";
  const scores = {PU: 720, PPU: 680, PBM: 700, PK: 650, LBI: 750, LBE: 710, PM: 690};
  const first = buildTemplateCommands(utbk, {draftId, title: "TO 1", date: "2026-12-20", scores, subjectMap: {}});
  const second = buildTemplateCommands(utbk, {draftId, title: "TO 1", date: "2026-12-20", scores, subjectMap: {}});
  assert.equal(first.length, 7);
  assert.deepEqual(first.map(c => c.id), second.map(c => c.id));
  for (const cmd of first) {
    assert.ok(validatePracticeResult(cmd));
  }
});

test("filterPracticeColumns keeps at least one metric column and formatStageLabel preserves canonical IDs", () => {
  assert.deepEqual(filterPracticeColumns([]), ["score"]);
  assert.deepEqual(filterPracticeColumns(["score", "correct", "bad"]), ["score", "correct"]);
  assert.equal(formatStageLabel("untouched", {untouched: "Belum mulai"}), "Belum mulai");
  assert.equal(formatStageLabel("mastered", {}), "Mastered");
});
