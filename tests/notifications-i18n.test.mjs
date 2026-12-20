import assert from "node:assert/strict";
import test from "node:test";
import {
  FOCUS_LOCALES,
  FOCUS_CATALOGUES,
  tFocus,
  isQuietHours,
  formatNotificationTemplate,
} from "../src/public/core/focus-locales.mjs";

test("isQuietHours handles overnight windows accurately", () => {
  const quiet = {enabled: true, start: "22:00", end: "07:00"};
  assert.equal(isQuietHours("23:15", quiet), true);
  assert.equal(isQuietHours("06:59", quiet), true);
  assert.equal(isQuietHours("08:00", quiet), false);
  assert.equal(isQuietHours("23:15", {...quiet, enabled: false}), false);
});

test("formatNotificationTemplate substitutes known tokens safely", () => {
  const msg = formatNotificationTemplate("Selesai {duration} di {subject} ({streak}d)", {
    duration: "50m",
    subject: "Math",
    streak: 7,
  });
  assert.equal(msg, "Selesai 50m di Math (7d)");
});

test("focus-locales defines matching keys across all 6 supported locales", () => {
  assert.deepEqual(FOCUS_LOCALES, ["en-GB", "en-US", "id-ID", "es-ES", "fr-FR", "ru-RU"]);
  const baseKeys = Object.keys(FOCUS_CATALOGUES["en-GB"]).sort();
  for (const locale of FOCUS_LOCALES) {
    assert.deepEqual(Object.keys(FOCUS_CATALOGUES[locale]).sort(), baseKeys, `mismatch for ${locale}`);
  }
  assert.equal(tFocus("nav.timer", {}, {focusLocale: "id-ID", accountLocale: "en-GB"}), "Timer");
  assert.equal(tFocus("timer.start", {}, {focusLocale: "follow", accountLocale: "id-ID"}), "Mulai");
  assert.equal(tFocus("timer.start", {}, {focusLocale: "en-GB", accountLocale: "id-ID"}), "Start");
});
