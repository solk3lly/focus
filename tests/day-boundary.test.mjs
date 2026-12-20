import assert from "node:assert/strict";
import test from "node:test";
import {setActiveDayStartHour, getActiveDayStartHour} from "../src/shared/data.mjs";
import {studyDay, studyTimestamp} from "../src/shared/model.mjs";

test("studyDay and studyTimestamp honor configurable dayStartHour and restore default cleanly", () => {
  try {
    setActiveDayStartHour(5);
    assert.equal(getActiveDayStartHour(), 5);
    const ts0330 = Date.UTC(2026, 11, 20, 3 - 8, 30); // 2026-12-20 03:30 Asia/Singapore
    assert.equal(studyDay(ts0330, "Asia/Singapore"), "2026-12-19");

    setActiveDayStartHour(3);
    assert.equal(studyDay(ts0330, "Asia/Singapore"), "2026-12-20");

    const rebuilt = studyTimestamp("2026-12-20", "02:30", "Asia/Singapore");
    assert.equal(studyDay(rebuilt, "Asia/Singapore"), "2026-12-20");
    // 02:30 < dayStartHour(3) maps to next calendar date (Dec 21 02:30 SGT = Dec 20 18:30 UTC)
    assert.equal(new Date(rebuilt).toISOString(), "2026-12-20T18:30:00.000Z");

    setActiveDayStartHour(99);
    assert.equal(getActiveDayStartHour(), 12);
    setActiveDayStartHour(-5);
    assert.equal(getActiveDayStartHour(), 0);
  } finally {
    setActiveDayStartHour(5);
  }
});
