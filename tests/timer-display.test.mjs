import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";
import {renderTimer} from "../src/public/views/views.mjs";
import {initialTimer} from "../src/public/core/timer.mjs";
import {installCustomization} from "../src/public/core/customization.mjs";
import {createTimerFavicon} from "../src/public/core/timer-favicon.mjs";
import {emptyState} from "../src/shared/model.mjs";

function makeState(timerStyle) {
  const data = emptyState();
  data.subjects = [{id: "math", name: "Math", color: "hijau", archived: false, pinned: false, sortOrder: 0}];
  const timer = initialTimer();
  timer.preset = "focus25";
  timer.active = {id: "s1", subjectId: "math", started: 1000, segments: []};
  return {data, timer, subjectId: "math", today: "2026-12-20", now: 601000, locale: "en-GB", preferences: {}, timerStyle};
}

test("renderTimer supports digits, ring, minimal, and split styles without forbidden names", () => {
  for (const style of ["digits", "ring", "minimal", "split"]) {
    const state = makeState(style);
    const html = renderTimer(state.data, state);
    assert.match(html, new RegExp(`data-timer-style="${style}"`));
    assert.match(html, /data-timer-clock/);
    assert.doesNotMatch(html, /flip-clock|halo-clock|--flip-seam/i);
    if (style === "ring") assert.match(html, /data-timer-ring/);
    if (style === "split") assert.match(html, /timer-split-card/);
  }
});

test("customization injects #focus-custom-tokens and clears it in safe mode", () => {
  const styleNodes = new Map();
  const rootStyle = new Map();
  const doc = {
    head: {appendChild(node) { styleNodes.set(node.id, node); }},
    getElementById(id) { return styleNodes.get(id) ?? null; },
    createElement() { return {id: "", textContent: ""}; },
  };
  const root = {
    ownerDocument: doc,
    dataset: {resolvedMode: "light", accent: "spruce"},
    style: {
      setProperty(k, v) { rootStyle.set(k, v); },
      removeProperty(k) { rootStyle.delete(k); },
      getPropertyValue(k) { return rootStyle.get(k) ?? ""; },
    },
  };
  const ctrl = installCustomization({
    root,
    getSettings: () => ({customCss: "--accent: #0f766e;", contrast: 100, glassOpacity: 100}),
  });
  ctrl.apply({customCss: "--accent: #0f766e;", contrast: 100, glassOpacity: 100}, {safeMode: false});
  assert.match(styleNodes.get("focus-custom-tokens")?.textContent ?? "", /--accent: #0f766e;/);
  ctrl.apply({customCss: "--accent: #0f766e;", contrast: 100, glassOpacity: 100}, {safeMode: true});
  assert.equal(styleNodes.get("focus-custom-tokens")?.textContent ?? "", "");
});

test("timer favicon supports ring, minutes, and off modes alongside bar default", () => {
  const values = {"--stage": "#17231d", "--stage-rule": "#34473d", "--stage-key": "#d9e8b8"};
  const root = {dataset: {appearance: "light", resolvedMode: "light", accent: "spruce"}};
  const icon = {href: "/favicon.svg?v=2"};
  const favicon = createTimerFavicon({
    root, icon, getStyle: () => ({getPropertyValue: name => values[name] ?? ""}),
  });

  favicon.setMode("ring");
  favicon.setTimerRunning(true, {progress: 0.5, seconds: 750});
  assert.match(decodeURIComponent(icon.href), /<circle[^>]*stroke-dashoffset=/);

  favicon.setMode("minutes");
  favicon.setTimerRunning(true, {progress: 0.5, seconds: 750});
  assert.match(decodeURIComponent(icon.href), /<text[^>]*>13<\/text>/);

  favicon.setMode("off");
  favicon.setTimerRunning(true, {progress: 0.5, seconds: 750});
  assert.equal(icon.href, "/favicon.svg?v=2");
});

test("customization.css stays separate and keeps tokens.css + focus.css under 1300 lines", async () => {
  const tokens = await readFile(new URL("../src/public/styles/tokens.css", import.meta.url), "utf8");
  const focus = await readFile(new URL("../src/public/styles/focus.css", import.meta.url), "utf8");
  assert.ok(tokens.split("\n").length + focus.split("\n").length <= 1300);
});
