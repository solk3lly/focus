import assert from "node:assert/strict";
import test from "node:test";
import {
  resolveEffectiveSettings,
  evaluateScheduledProfile,
  STARTER_PROFILES,
} from "../src/shared/settings-registry.mjs";

test("Exam Mode starter profile overrides strictMode and notification settings without deleting user overrides", () => {
  const exam = STARTER_PROFILES.find(p => p.id === "exam-mode");
  assert.ok(exam);
  assert.equal(exam.overrides.strictMode, "locked");

  const active = resolveEffectiveSettings({
    clientState: {ui_preferences: {profiles: STARTER_PROFILES, activeProfileId: "exam-mode", density: "compact"}},
  });
  assert.equal(active.values.strictMode, "locked");
  assert.equal(active.values.density, "compact");
  assert.equal(active.sources.strictMode, "profile");
  assert.equal(active.sources.density, "user");

  const off = resolveEffectiveSettings({
    clientState: {ui_preferences: {profiles: STARTER_PROFILES, activeProfileId: "", density: "compact"}},
  });
  assert.equal(off.values.strictMode, "off");
  assert.equal(off.values.density, "compact");
});

test("evaluateScheduledProfile selects matching profile for weekday and time window in account timezone", () => {
  const profiles = [{
    id: "morning-exam",
    name: "Morning Exam",
    overrides: {strictMode: "locked"},
    schedule: {days: [1, 2, 3, 4, 5], start: "08:00", end: "12:00"},
  }];
  // 2026-12-21 is Monday; 09:30 Asia/Singapore = 01:30 UTC
  assert.equal(evaluateScheduledProfile(profiles, Date.UTC(2026, 11, 21, 1, 30), "Asia/Singapore")?.id, "morning-exam");
  // 14:00 Asia/Singapore = 06:00 UTC -> outside window
  assert.equal(evaluateScheduledProfile(profiles, Date.UTC(2026, 11, 21, 6, 0), "Asia/Singapore"), null);
  // 2026-12-20 is Sunday -> excluded weekday
  assert.equal(evaluateScheduledProfile(profiles, Date.UTC(2026, 11, 20, 1, 30), "Asia/Singapore"), null);
});
