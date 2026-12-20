import assert from "node:assert/strict";
import test from "node:test";
import {getAppearanceTokens} from "../src/public/study/appearance.mjs";
import {
  DEFAULT_READING_PREFERENCES,
  normalizeReadingPreferences,
  DYSLEXIA_READING_PRESET,
} from "../src/public/study/reader-model.mjs";

test("normalizeReadingPreferences preserves valid readerTheme and falls back safely", () => {
  assert.equal(DEFAULT_READING_PREFERENCES.readerTheme, "match");
  assert.equal(normalizeReadingPreferences({readerTheme: "sepia"}).readerTheme, "sepia");
  assert.equal(normalizeReadingPreferences({readerTheme: "night"}).readerTheme, "night");
  assert.equal(normalizeReadingPreferences({readerTheme: "high-contrast"}).readerTheme, "high-contrast");
  assert.equal(normalizeReadingPreferences({readerTheme: "unknown"}).readerTheme, "match");
});

test("DYSLEXIA_READING_PRESET uses OpenDyslexic and generous spacing", () => {
  assert.equal(DYSLEXIA_READING_PRESET.fontFamily, "dyslexic");
  assert.ok(DYSLEXIA_READING_PRESET.lineHeight >= 1.8);
  assert.ok(DYSLEXIA_READING_PRESET.letterSpacing > 0);
  assert.ok(DYSLEXIA_READING_PRESET.wordSpacing > 0);
});

test("getAppearanceTokens supports Odd Subject theme selection while keeping default parity", () => {
  const defaultLight = getAppearanceTokens("light");
  assert.equal(defaultLight.accentMain, "#20496b");
  const ocean = getAppearanceTokens("light", {themeId: "ocean"});
  assert.notEqual(ocean.accentMain, defaultLight.accentMain);
  assert.match(ocean.accentMain, /^#[0-9a-f]{6}$/i);
});
