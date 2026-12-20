import assert from "node:assert/strict";
import test from "node:test";
import {toCsv, buildDataExport, shouldRunAutoBackup, selectBackupsToPrune} from "../src/shared/export-format.mjs";

test("toCsv escapes commas, quotes, newlines, and spreadsheet formula prefixes", () => {
  const csv = toCsv(
    [{name: 'Math, "A"', note: "=CMD()", lines: "a\nb"}],
    ["name", "note", "lines"],
  );
  assert.equal(csv, 'name,note,lines\r\n"Math, ""A""",\'=CMD(),"a\nb"');
});

test("buildDataExport produces versioned JSON and RFC-4180 CSV per area", () => {
  const snapshot = {subjects: [{id: "m", name: "Math"}], sessions: [{id: "s1", durationSeconds: 1800}]};
  const json = buildDataExport(snapshot, "subjects", "json");
  assert.equal(json.mime, "application/json");
  assert.equal(JSON.parse(json.content).version, 1);

  const csv = buildDataExport(snapshot, "sessions", "csv");
  assert.equal(csv.mime, "text/csv;charset=utf-8");
  assert.match(csv.content, /s1/);
});

test("shouldRunAutoBackup and selectBackupsToPrune protect manual backups", () => {
  const now = Date.parse("2026-12-20T00:00:00Z");
  assert.equal(shouldRunAutoBackup([], 7, now), true);
  assert.equal(shouldRunAutoBackup([{label: "Auto backup", created_at: "2026-12-19T00:00:00Z"}], 7, now), false);
  assert.equal(shouldRunAutoBackup([{label: "Auto backup", created_at: "2026-12-10T00:00:00Z"}], 7, now), true);

  const backups = [
    {id: "m1", kind: "full", label: "Manual before exam", created_at: "2026-12-01T00:00:00Z"},
    {id: "a1", kind: "full", label: "Auto backup 2026-12-20", created_at: "2026-12-20T00:00:00Z"},
    {id: "a2", kind: "full", label: "Auto backup 2026-12-19", created_at: "2026-12-19T00:00:00Z"},
    {id: "a3", kind: "full", label: "Auto backup 2026-12-18", created_at: "2026-12-18T00:00:00Z"},
  ];
  assert.deepEqual(selectBackupsToPrune(backups, 2).map(b => b.id), ["a3"]);
});
