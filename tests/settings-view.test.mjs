import {test} from "node:test";
import assert from "node:assert/strict";
import {
  createSettingsController,
  preferencesDownload,
  previewPreferencesImport,
  resetEntries,
} from "../src/public/core/settings-controller.mjs";
import {renderCategoryBody, renderSearchResults} from "../src/public/views/settings-controls.mjs";
import {SETTINGS_SECTIONS, buildRegistryPatch, resolveEffectiveSettings} from "../src/shared/settings-registry.mjs";
import {searchLocalizedSettings} from "../src/shared/settings-locales.mjs";

test("settings controller supports draft, live preview, exact dirty tracking, undo, discard, and coherent resets", async () => {
  let client = {
    appearance: "auto",
    accent: "spruce",
    locale: "en-GB",
    timer_preset: "custom-a",
    ui_preferences: {
      contrast: 120,
      themeId: "ocean",
      timerPresets: [{id: "custom-a", name: "Sprint A", workMinutes: 35, restMinutes: 7}],
      lightOverrides: {accentHex: "#123456", bgHex: "#ffffff"},
    },
    study_options: {desktop: {studyEnabled: true, studyText: ""}},
    reading_preferences: {},
  };
  let userSettings = {daily_goal_minutes: 240, streak_min_minutes: 60, time_zone: "Asia/Jakarta", day_start_hour: 5};
  const previews = [];
  let reverted = 0;
  const savedUserCalls = [];
  const savedClientPatches = [];

  const ctrl = createSettingsController({
    getClient: () => client,
    getUserSettings: () => userSettings,
    isDesktop: () => true,
    isSafeMode: () => false,
    saveUserSettings: async v => { savedUserCalls.push(v); },
    persistClientState: async patch => {
      savedClientPatches.push(patch);
      client = {
        ...client,
        ...patch,
        ui_preferences: {...client.ui_preferences, ...(patch.ui_preferences ?? {})},
        study_options: {...client.study_options, ...(patch.study_options ?? {})},
      };
      return true;
    },
    onPreview: vals => previews.push(vals),
    onRevert: () => { reverted += 1; },
  });

  const initial = ctrl.open();
  assert.equal(initial.dirty, false);
  assert.equal(initial.canUndo, false);
  assert.equal(initial.overriddenByCategory.appearance, 3); // contrast + themeId + lightOverrides

  // Edit and undo returns dirty to false
  ctrl.setValue("contrast", 110);
  assert.equal(ctrl.getStatus().dirty, true);
  assert.equal(ctrl.getStatus().dirtyCount, 1);
  assert.equal(ctrl.getStatus().canUndo, true);
  assert.equal(previews.at(-1).contrast, 110);

  ctrl.undo();
  assert.equal(ctrl.getStatus().dirty, false);
  assert.equal(ctrl.getStatus().resolved.values.contrast, 120);

  // Changing accent clears conflicting themeId atomically (single undo restores both)
  ctrl.setValue("accent", "cobalt");
  assert.equal(ctrl.getStatus().resolved.values.accent, "cobalt");
  assert.equal(ctrl.getStatus().resolved.values.themeId, "");
  ctrl.undo();
  assert.equal(ctrl.getStatus().resolved.values.accent, "spruce");
  assert.equal(ctrl.getStatus().resolved.values.themeId, "ocean");

  // Deleting active custom timer preset falls back to stopwatch
  ctrl.setValue("timerPresets", []);
  assert.equal(ctrl.getStatus().resolved.values.timerPreset, "stopwatch");

  // Nested unset inside lightOverrides updates draft cleanly
  ctrl.setValue("lightOverrides", {bgHex: "#ffffff"});
  assert.equal(ctrl.getStatus().resolved.values.lightOverrides.accentHex, undefined);
  assert.equal(ctrl.getStatus().resolved.values.lightOverrides.bgHex, "#ffffff");

  // Discard reverts all live previews
  ctrl.discard();
  assert.equal(reverted, 1);
  assert.equal(ctrl.getStatus().dirty, false);

  // Validation error blocks save
  ctrl.setError("dailyGoalMinutes", "Enter a valid number");
  const blocked = await ctrl.save();
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, "validation");
  ctrl.clearError("dailyGoalMinutes");

  // Real save persists user_settings + desktop notifications + ui_preferences together
  ctrl.batchSet({dayStartHour: 4, studyCompleteMessage: "Well done!", contrast: 105});
  const ok = await ctrl.save();
  assert.equal(ok.ok, true);
  assert.equal(savedUserCalls.length, 1);
  assert.equal(savedUserCalls[0].dayStartHour, 4);
  assert.equal(savedClientPatches.at(-1).study_options.desktop.studyText, "Well done!");
  assert.equal(savedClientPatches.at(-1).ui_preferences.contrast, 105);
  assert.equal(ctrl.getStatus().dirty, false);
});

test("all 12 categories render human controls with zero raw JSON textareas", () => {
  const resolved = resolveEffectiveSettings({
    clientState: {
      ui_preferences: {
        contrast: 120,
        separateModeThemes: true,
        oddThemeMode: "custom",
        longBreakEnabled: true,
        strictMode: "limited",
        shortcutBindings: {toggleTimer: "p", toggleBreak: "p"},
      },
    },
  });
  const context = {
    subjects: [{id: "math", name: "Mathematics", color: "biru"}],
    userEmail: "student@example.com",
    canSignOut: true,
  };
  let fullHtml = "";
  for (const sec of SETTINGS_SECTIONS) {
    const html = renderCategoryBody(sec.id, {
      resolved,
      locale: "en-GB",
      desktop: true,
      context,
      overriddenCount: 1,
    });
    fullHtml += html;
  }
  // Only customCss should render a textarea (no raw JSON textareas for complex settings!)
  const textareas = [...fullHtml.matchAll(/<textarea[^>]*data-setting-key="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(textareas, ["customCss"]);

  // Verify key human controls exist
  assert.match(fullHtml, /data-action="rest-day-toggle"/);
  assert.match(fullHtml, /data-action="shortcut-record"/);
  assert.match(fullHtml, /settings-conflict-list/);
  assert.match(fullHtml, /data-control="quiet-start"/);
  assert.match(fullHtml, /data-action="preset-add"/);
  assert.match(fullHtml, /data-control="weekday-goal"/);
  assert.match(fullHtml, /data-control="timezone-filter"/);
  assert.match(fullHtml, /data-action="subject-icon-pick"/);
  assert.match(fullHtml, /data-action="manager-toggle"/);
  assert.match(fullHtml, /data-action="theme-duplicate"/);
  assert.match(fullHtml, /data-theme-id="ocean"/);
  assert.match(fullHtml, /<focus-desktop-settings/);

  // Cross-language search narrows cleanly
  const motionDefs = searchLocalizedSettings("motion", "en-GB", {desktop: false});
  const searchHtml = renderSearchResults(motionDefs, {query: "motion", resolved, locale: "en-GB", desktop: false});
  assert.match(searchHtml, /data-row="reduceMotion"/);
});

test("export and import preview are reversible, skip retired keys, and report broken active fields", async () => {
  const clientState = {ui_preferences: {contrast: 120}};
  const resolved = resolveEffectiveSettings({clientState});
  const file = preferencesDownload(clientState, {});
  assert.equal(file.name, "focus-preferences-v1.json");
  const changed = previewPreferencesImport(await file.blob.text(), {...resolved.values, contrast: 100});
  assert.deepEqual(changed.changes, [{key: "contrast", before: 100, after: 120}]);

  const legacySkipped = previewPreferencesImport('{"version":1,"preferences":{"contrast":110,"retiredLegacyKey":true}}', resolved.values);
  assert.equal(legacySkipped.ok, true);
  assert.deepEqual(legacySkipped.skippedKeys, ["retiredLegacyKey"]);

  const invalid = previewPreferencesImport('{"version":1,"preferences":{"contrast":300,"__proto__":1}}', resolved.values);
  assert.equal(invalid.ok, false);
  assert.equal(invalid.errors.length, 2);

  for (const selector of [{key: "contrast"}, {section: "appearance"}]) {
    assert.deepEqual(buildRegistryPatch(resetEntries(resolved, selector)).uiPreferencesUnset, ["contrast"]);
  }
});
