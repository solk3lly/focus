import {test} from "node:test";
import assert from "node:assert/strict";
import {installCustomization} from "../src/public/core/customization.mjs";
import {contrastRatio} from "../src/shared/color-contrast.mjs";
import {validateSettingValue} from "../src/shared/settings-registry.mjs";

function fixture(product = "focus") {
  const css = {}, warnings = [];
  const root = {dataset: {resolvedMode: "light"}, style: {setProperty: (k, v) => css[k] = v, removeProperty: k => delete css[k]}};
  return {root, css, warnings, ...installCustomization({root, product, getSettings: () => ({}), onWarning: w => warnings.push(w)})};
}

test("contrast, per mode and preview use only temporary properties", () => {
  const {css, warnings, apply, preview, clearPreview, root} = fixture("focus");
  apply({accentHex: "#0e0eff", bgHex: "#fff", fgHex: "#f0f0f0", contrast: 125});
  assert.ok(contrastRatio(css["--accent"], css["--accent-ink"]) >= 4.5);
  assert.ok(warnings.length && css["--line"] && css["--control-line"]);
  apply({contrast: 100});
  assert.deepEqual(css, {});
  preview({bgHex: "#fff", fgHex: "#eee", autoAdjustContrast: true});
  assert.ok(contrastRatio(css["--ink"], css["--panel"]) >= 4.5);
  clearPreview();
  assert.deepEqual(css, {});
  const v = {separateModeThemes: true, lightThemeId: "ocean", darkThemeId: "ember", darkOverrides: {accentHex: "#eee"}};
  apply(v);
  assert.equal(css["--accent"], "#3b6374");
  root.dataset.resolvedMode = "dark";
  apply(v);
  assert.equal(css["--accent"], "#eeeeee");
  apply(v, {safeMode: true});
  assert.deepEqual(css, {});
});

test("Odd Subject preserves classic palette at defaults and maps Focus/custom themes when chosen", () => {
  const {root, css, apply} = fixture("odd-subject");
  // Default follow mode with no themeId/overrides leaves Odd Subject classic palette untouched while applying layout/fonts
  apply({oddThemeMode: "follow", themeId: "", contrast: 100, density: "compact", uiFont: "nunito", privacyMode: true});
  assert.equal(css["--paper"], undefined);
  assert.equal(css["--accent-main"], undefined);
  assert.equal(root.dataset.density, "compact");
  assert.equal(root.dataset.privacy, "on");
  assert.ok(css["--font-body"].includes("Nunito"));

  // Selecting a Focus theme maps onto both Focus and Odd Subject CSS tokens
  apply({oddThemeMode: "follow", themeId: "ember", contrast: 100});
  assert.equal(css["--accent"], "#913325");
  assert.equal(css["--accent-main"], "#913325");
  assert.ok(css["--paper"]);

  // Choosing a separate Odd Subject theme overrides Focus theme
  apply({oddThemeMode: "custom", themeId: "ember", oddThemeId: "ocean", contrast: 100});
  assert.equal(css["--accent-main"], "#3b6374");
});

test("local font IDs and layout preferences are reversible", () => {
  for (const key of ["timerFont", "uiFont", "contentFont"]) assert.equal(validateSettingValue(key, "url(https://example.org)").valid, false);
  const {root, css, apply} = fixture("focus");
  apply({timerFont: "mono", glassOpacity: 80, density: "compact", radius: "round", reduceMotion: "on", contentWidth: "wide"});
  assert.equal(root.dataset.density, "compact");
  assert.equal(root.dataset.motion, "on");
  assert.equal(root.dataset.radius, "round");
  assert.equal(css["--glass-opacity"], "0.8");
  assert.ok(css["--timer-font"].includes("monospace"));
  apply({}, {safeMode: true});
  assert.equal(root.dataset.motion, undefined);
});

test("customCss overrides inline theme tokens and separateModeThemes ignores hidden global hex overrides", () => {
  const styleNodes = new Map();
  const css = {};
  const root = {
    dataset: {resolvedMode: "light", accent: "spruce"},
    style: {
      getPropertyValue: k => css[k] ?? "",
      setProperty: (k, v) => { css[k] = v; },
      removeProperty: k => { delete css[k]; },
    },
    ownerDocument: {
      head: {appendChild: el => { styleNodes.set(el.id, el); }},
      getElementById: id => styleNodes.get(id) ?? null,
      createElement: () => ({id: "", textContent: ""}),
    },
  };
  const cust = installCustomization({root, product: "focus", getSettings: () => ({})});
  cust.apply({themeId: "lunar-graphite", customCss: "--accent: #0f766e;"});
  assert.equal(css["--accent"], "#0f766e");
  assert.match(styleNodes.get("focus-custom-tokens")?.textContent ?? "", /--accent: #0f766e;/);

  cust.apply({separateModeThemes: true, accentHex: "#ff0000", lightOverrides: {}, darkOverrides: {}});
  assert.equal(css["--accent"], undefined);

  cust.apply({separateModeThemes: true, accentHex: "#ff0000", lightOverrides: {accentHex: "#123456"}});
  assert.equal(css["--accent"], "#123456");

  cust.apply({}, {safeMode: true});
  assert.equal(css["--accent"], undefined);
  assert.equal(styleNodes.get("focus-custom-tokens")?.textContent ?? "", "");
});

test("Odd Subject mode switch followed by dispose prevents clearing back to stale light tokens", () => {
  const css = {"--paper": "#f8f7f2"};
  const root = {
    dataset: {resolvedMode: "light"},
    style: {
      getPropertyValue: k => css[k] ?? "",
      setProperty: (k, v) => { css[k] = v; },
      removeProperty: k => { delete css[k]; },
    },
  };
  const cust = installCustomization({root, product: "odd-subject", getSettings: () => ({themeId: "spruce"})});
  assert.equal(css["--paper"], "#fcfcf8");
  // Simulate applyOddSurfaceMode disposing before applying dark base palette
  cust.dispose();
  root.dataset.resolvedMode = "dark";
  css["--paper"] = "#161e26";
  cust.preview({themeId: ""});
  assert.equal(css["--paper"], "#161e26");
});
