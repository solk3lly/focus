import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {createTimerFavicon} from "../src/public/core/timer-favicon.mjs";

test("timer favicon swaps to a high-contrast SVG while running and restores the project mark when idle", () => {
  const values = {"--stage": "#17231d", "--stage-rule": "#34473d", "--stage-key": "#d9e8b8"};
  const root = {dataset: {appearance: "light", resolvedMode: "light", accent: "spruce"}};
  const icon = {href: "/favicon.svg?v=2"};
  const favicon = createTimerFavicon({
    root, icon, getStyle: () => ({getPropertyValue: name => values[name] ?? ""}),
  });

  assert.equal(icon.href, "/favicon.svg?v=2");
  favicon.setTimerRunning(true);
  const runningHref = icon.href;
  assert.match(runningHref, /^data:image\/svg\+xml,/);
  const svg = decodeURIComponent(runningHref);
  assert.ok(svg.includes("#17231d"));
  assert.ok(svg.includes("#34473d"));
  assert.ok(svg.includes(values["--stage-key"]));
  const idle = readFileSync(new URL("../src/public/favicon.svg", import.meta.url), "utf8");
  const geometry = source => source.match(/<rect\b[^>]*|transform="[^"]+"/g)
    .map(part => part.replace(/ fill="[^"]+"/g, ""));
  assert.equal(geometry(idle).filter(part => part.startsWith("<rect")).length, 4);
  assert.deepEqual(geometry(svg), geometry(idle));
  assert.ok(!svg.includes('r="3.2"'), "must not render removed audio playback dot");

  values["--stage"] = "#111b16";
  root.dataset.resolvedMode = "dark";
  favicon.refreshAppearance();
  assert.match(icon.href, /^data:image\/svg\+xml,/);
  assert.ok(decodeURIComponent(icon.href).includes("#111b16"));

  favicon.setTimerRunning(false);
  assert.equal(icon.href, "/favicon.svg?v=2");

  favicon.setTimerRunning(true);
  assert.match(icon.href, /^data:image\/svg\+xml,/);
  favicon.dispose();
  assert.equal(icon.href, "/favicon.svg?v=2");
});

test("timer favicon handles missing root or icon gracefully", () => {
  const icon = {href: "/favicon.svg?v=2"};
  const noRoot = createTimerFavicon({icon, root: null});
  noRoot.setTimerRunning(true);
  assert.match(icon.href, /^data:image\/svg\+xml,/);
  noRoot.setTimerRunning(false);
  assert.equal(icon.href, "/favicon.svg?v=2");

  const noIcon = createTimerFavicon({icon: null, root: null});
  assert.doesNotThrow(() => {
    noIcon.setTimerRunning(true);
    noIcon.refreshAppearance();
    noIcon.dispose();
  });
});
