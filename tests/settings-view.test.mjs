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

test("appearance controls protect custom themes on themeId reset, show contrast pills, and explain disabled search results", () => {
  const resolved = resolveEffectiveSettings({
    clientState: {
      ui_preferences: {
        themeId: "lunar-graphite",
        accentHex: "#ffff00",
        separateModeThemes: false,
        oddThemeMode: "follow",
      },
    },
  });
  const html = renderCategoryBody("appearance", {
    resolved,
    locale: "en-GB",
    errors: {customThemes: "Custom theme error"},
    uiState: {colorWarning: "Low contrast warning"},
    overriddenCount: 2,
  });
  // Color warning banner and customThemes error slot appear without wiring customThemes to themeId reset
  assert.match(html, /data-color-warning[^>]*>Low contrast warning</);
  assert.match(html, /data-error-for="customThemes"[^>]*>Custom theme error</);
  assert.doesNotMatch(html, /data-reset-extra="customThemes"/);
  // Contrast pill displays for accentHex even when bgHex is empty
  assert.match(html, /data-contrast-for="accentHex"[^>]*>[\d.]+:1</);

  // Disabled controls reached via search show explanatory hints
  const searchResolved = resolveEffectiveSettings({
    clientState: {ui_preferences: {separateModeThemes: false, oddThemeMode: "follow"}},
  });
  const searchHtml = renderSearchResults(
    searchLocalizedSettings("override", "en-GB", {desktop: false}),
    {query: "override", resolved: searchResolved, locale: "en-GB", desktop: false},
  );
  assert.match(searchHtml, /data-control="mode-override-hex"[^>]*disabled/);
  assert.match(searchHtml, /Turn on Separate Light and Dark Themes/);

  const oddSearchHtml = renderSearchResults(
    searchLocalizedSettings("odd subject theme pack", "en-GB", {desktop: false}),
    {query: "odd subject theme pack", resolved: searchResolved, locale: "en-GB", desktop: false},
  );
  assert.match(oddSearchHtml, /data-setting-key="oddThemeId"[^>]*disabled/);
  assert.match(oddSearchHtml, /Odd Subject currently follows your main theme selection/);
});

test("settings modal validates Theme Studio, handles 24-theme limit, and updates color warning in place", async () => {
  const {mountSettingsModal} = await import("../src/public/views/settings-modal.mjs");
  const {duplicateTheme, FOCUS_THEME_PRESETS} = await import("../src/shared/theme-packs.mjs");

  const makeEl = (tag = "div", props = {}) => {
    const attrs = new Map();
    const listeners = new Map();
    const el = {
      tagName: tag.toUpperCase(),
      dataset: {},
      innerHTML: "",
      textContent: "",
      hidden: false,
      open: false,
      value: "",
      disabled: false,
      classList: {
        set: new Set(),
        add(...cs) { cs.forEach(c => this.set.add(c)); },
        remove(...cs) { cs.forEach(c => this.set.delete(c)); },
        toggle(c, on) { if (on ?? !this.set.has(c)) this.set.add(c); else this.set.delete(c); },
        contains(c) { return this.set.has(c); },
      },
      addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); },
      removeEventListener(type, fn) { listeners.set(type, (listeners.get(type) ?? []).filter(x => x !== fn)); },
      dispatch(type, event = {}) { for (const fn of listeners.get(type) ?? []) fn({preventDefault() {}, stopPropagation() {}, ...event}); },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.get(k) ?? null; },
      showModal() { this.open = true; },
      close() { this.open = false; },
      focus() {},
      contains() { return true; },
      querySelector(sel) { return nodes.get(sel) ?? null; },
      querySelectorAll(sel) { return lists.get(sel) ?? []; },
      closest() { return null; },
      ...props,
    };
    return el;
  };

  const nodes = new Map();
  const lists = new Map();
  const warnEl = makeEl("output", {hidden: true});
  nodes.set("[data-color-warning]", warnEl);
  nodes.set(".settings-shell", makeEl("div"));
  nodes.set("[data-settings-pane]", makeEl("div"));
  const editor = makeEl("div", {
    dataset: {themeStudioEditor: "custom-one"},
    querySelector(sel) { return sel === "[data-studio-name]" ? nameInput : null; },
    querySelectorAll(sel) {
      if (sel === '[data-studio-hex-mode="light"]') return [badHexInput];
      if (sel === '[data-studio-hex-mode="dark"]') return [validDarkHexInput];
      return [];
    },
  });
  const nameInput = makeEl("input", {value: "   "});
  const badHexInput = makeEl("input", {value: "not-a-hex", dataset: {studioHexToken: "accent"}});
  const validDarkHexInput = makeEl("input", {value: "#91d1aa", dataset: {studioHexToken: "accent"}});
  nodes.set("[data-theme-studio-editor]", editor);

  const customOne = {...structuredClone(FOCUS_THEME_PRESETS[0]), id: "custom-one", name: "Custom One"};
  let client = {appearance: "light", accent: "spruce", locale: "en-GB", ui_preferences: {customThemes: [customOne], themeId: "custom-one"}};
  const dialog = makeEl("dialog", {ownerDocument: makeEl("document")});

  const modal = mountSettingsModal({
    dialog,
    getClient: () => client,
    getUserSettings: () => ({}),
    getColorWarning: () => "Initial warning",
    saveUserSettings: async () => true,
    persistClientState: async () => true,
    isSafeMode: () => false,
    isDesktop: () => false,
  });

  modal.open({section: "appearance"});
  assert.match(nodes.get("[data-settings-pane]").innerHTML, /Initial warning/);

  // setColorWarning updates existing node in place without rebuilding the pane
  const prevPaneHtml = nodes.get("[data-settings-pane]").innerHTML;
  modal.setColorWarning("Low contrast for accent");
  assert.equal(warnEl.textContent, "Low contrast for accent");
  assert.equal(warnEl.hidden, false);
  assert.equal(nodes.get("[data-settings-pane]").innerHTML, prevPaneHtml);

  // Open Theme Studio for custom-one first so uiState.editingThemeId is active
  const editStudioBtn = makeEl("button", {dataset: {action: "theme-edit"}});
  editStudioBtn.closest = () => editStudioBtn;
  dialog.dispatch("click", {target: editStudioBtn});
  assert.match(nodes.get("[data-settings-pane]").innerHTML, /data-theme-studio-editor="custom-one"/);

  // Blank name rejected in Theme Studio (keeps editor open with notice)
  const saveStudioBtn = makeEl("button", {dataset: {action: "theme-studio-save"}});
  saveStudioBtn.closest = () => saveStudioBtn;
  dialog.dispatch("click", {target: saveStudioBtn});
  assert.match(nodes.get("[data-settings-pane]").innerHTML, /Enter a valid value\./);
  assert.match(nodes.get("[data-settings-pane]").innerHTML, /data-theme-studio-editor="custom-one"/);

  // Invalid hex rejected in Theme Studio (keeps editor open, names bad token)
  nameInput.value = "Renamed";
  dialog.dispatch("click", {target: saveStudioBtn});
  assert.match(nodes.get("[data-settings-pane]").innerHTML, /light accent/);
  assert.match(nodes.get("[data-settings-pane]").innerHTML, /data-theme-studio-editor="custom-one"/);

  // Low-contrast Theme Studio save keeps editor open with warning notice
  badHexInput.value = "#ffffff";
  dialog.dispatch("click", {target: saveStudioBtn});
  assert.match(nodes.get("[data-settings-pane]").innerHTML, /Low contrast in light mode/);
  assert.match(nodes.get("[data-settings-pane]").innerHTML, /data-theme-studio-editor="custom-one"/);

  // 24-theme limit on theme-create shows inline notice instead of throwing
  const fullList = [];
  for (let i = 0; i < 24; i++) fullList.push(duplicateTheme(FOCUS_THEME_PRESETS[0], fullList));
  client = {appearance: "light", accent: "spruce", locale: "en-GB", ui_preferences: {customThemes: fullList, themeId: fullList[0].id}};
  modal.open({section: "appearance"});
  const createBtn = makeEl("button", {dataset: {action: "theme-create"}});
  createBtn.closest = () => createBtn;
  dialog.dispatch("click", {target: createBtn});
  await Promise.resolve();
  assert.match(nodes.get("[data-settings-pane]").innerHTML, /keep up to 24 copies/);

  // Oversized theme file shows inline notice and clears file input value
  const fileInput = makeEl("input", {dataset: {control: "theme-file-input"}, value: "big.json", files: [{size: 9000}]});
  dialog.dispatch("change", {target: fileInput});
  assert.equal(fileInput.value, "");
  assert.match(nodes.get("[data-settings-pane]").innerHTML, /Enter a valid value\./);

  modal.dispose();
});
