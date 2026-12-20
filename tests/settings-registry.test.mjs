import {test} from "node:test";
import assert from "node:assert/strict";
import * as r from "../src/shared/settings-registry.mjs";

test("exact 98 active settings across 12 categories validate defaults and reject malformed input", () => {
  assert.equal(r.SETTINGS_SECTIONS.length, 12);
  assert.equal(r.SETTINGS_REGISTRY.length, 98);
  const keys = new Set();
  for (const d of r.SETTINGS_REGISTRY) {
    assert.ok(!keys.has(d.key) && r.SETTINGS_SECTIONS.some(s => s.id === d.section), d.key);
    keys.add(d.key);
    assert.ok(r.validateSettingValue(d.key, d.default).valid, d.key);
    for (const bad of [null, NaN, Infinity, JSON.parse('{"__proto__":1}'), {constructor: 1}, "<script>", 1e99]) {
      assert.equal(r.validateSettingValue(d.key, bad).valid, false, d.key);
    }
  }
  assert.ok(r.searchSettings("contrast").length > 0);
});

test("resolveEffectiveSettings resolves user overrides, safe mode, nested unsets, and deleted custom presets cleanly", () => {
  const clientState = {
    timer_preset: "deleted-custom",
    study_options: {
      autoBreak: true,
      desktop: {studyEnabled: false, studyText: "Done!", breakEnabled: true, breakText: "Back!"},
    },
    ui_preferences: {
      contrast: 120,
      accentHex: "#abc",
      customCss: "--ink: #ffffff;",
      shortcutBindings: {toggleTimer: "p"},
      lightOverrides: {accentHex: "#123456", bgHex: "#ffffff"},
      // Retired v0.1.8 keys must be safely ignored without crashing
      soundCue: "chime",
      activeProfileId: "exam",
      focusLocale: "es-ES",
    },
  };
  const normal = r.resolveEffectiveSettings({clientState});
  assert.equal(normal.values.contrast, 120);
  assert.equal(normal.values.accentHex, "#aabbcc");
  assert.equal(normal.values.autoBreak, true);
  assert.equal(normal.values.studyCompleteNotification, false);
  assert.equal(normal.values.studyCompleteMessage, "Done!");
  assert.equal(normal.values.breakCompleteMessage, "Back!");
  // Deleted custom preset falls back safely to stopwatch
  assert.equal(normal.values.timerPreset, "stopwatch");
  assert.equal(normal.sources.timerPreset, "default");

  // Valid custom preset resolves properly when present in timerPresets
  const withCustom = r.resolveEffectiveSettings({
    clientState: {
      timer_preset: "exam-sprint",
      ui_preferences: {timerPresets: [{id: "exam-sprint", name: "Exam Sprint", workMinutes: 40, restMinutes: 10}]},
    },
  });
  assert.equal(withCustom.values.timerPreset, "exam-sprint");
  assert.equal(withCustom.sources.timerPreset, "user");

  // Safe mode bypasses appearance, customCss, and shortcut overrides
  const safe = r.resolveEffectiveSettings({clientState, safeMode: true});
  assert.equal(safe.values.contrast, 100);
  assert.equal(safe.values.customCss, "");
  assert.equal(safe.values.accentHex, "");
  assert.deepEqual(safe.values.shortcutBindings, {});

  // Nested unset helper removes dotted paths cleanly
  const patch = r.buildRegistryPatch({lightOverrides: {bgHex: "#ffffff"}}, clientState);
  assert.deepEqual(patch.uiPreferencesUnset, ["lightOverrides.accentHex"]);
  const cloned = structuredClone(clientState.ui_preferences);
  r.applyUnsetPaths(cloned, patch.uiPreferencesUnset);
  assert.equal(cloned.lightOverrides.accentHex, undefined);
  assert.equal(cloned.lightOverrides.bgHex, "#ffffff");

  // Desktop notification patch merges cleanly inside study_options.desktop
  const notifPatch = r.buildRegistryPatch({studyCompleteMessage: "Great session!"}, clientState);
  assert.equal(notifPatch.studyOptionsPatch.desktop.studyText, "Great session!");
  assert.equal(notifPatch.studyOptionsPatch.desktop.breakText, "Back!");
});

test("preferences import skips retired v0.1.8 keys while rejecting prototype pollution and invalid active values", () => {
  const bundle = r.exportPreferencesBundle({ui_preferences: {contrast: 115}}, {});
  assert.ok(r.validatePreferencesImport(bundle).ok);

  const legacyImport = r.validatePreferencesImport({
    version: 1,
    preferences: {contrast: 110, soundCue: "bell", activeProfileId: "exam", recurringTasks: []},
  });
  assert.equal(legacyImport.ok, true);
  assert.equal(legacyImport.preferences.contrast, 110);
  assert.deepEqual(legacyImport.skippedKeys.sort(), ["activeProfileId", "recurringTasks", "soundCue"]);

  assert.equal(r.validatePreferencesImport(JSON.parse('{"version":1,"preferences":{"__proto__":1}}')).ok, false);
  assert.equal(r.validatePreferencesImport({version: 1, preferences: {contrast: 999}}).ok, false);
});
