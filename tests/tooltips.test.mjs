import assert from "node:assert/strict";
import {test} from "node:test";
import {installTooltips} from "../src/public/views/tooltips.mjs";

test("tooltips keep the 400ms hover delay after briefly passing over another control without opening", () => {
  const docListeners = new Map();
  const winListeners = new Map();
  const scheduled = [];
  let now = 1000;
  const origSetTimeout = globalThis.setTimeout;
  const origClearTimeout = globalThis.clearTimeout;
  const origDateNow = Date.now;
  const origDocument = globalThis.document;
  const origMatchMedia = globalThis.matchMedia;
  const origAddEvent = globalThis.addEventListener;
  const origInnerWidth = globalThis.innerWidth;
  const origInnerHeight = globalThis.innerHeight;

  const makeControl = label => ({
    isConnected: true,
    disabled: false,
    dataset: {tooltip: label},
    closest(selector) { return selector.includes("[data-tooltip]") ? this : null; },
    contains(target) { return target === this; },
    matches() { return false; },
    getAttribute() { return null; },
    getBoundingClientRect() { return {left: 40, top: 40, bottom: 80, width: 40, height: 40}; },
  });

  const labelEl = {textContent: ""};
  const keycapEl = {textContent: "", hidden: true};
  const tooltip = {
    hidden: true,
    style: {},
    contains() { return false; },
    querySelector(sel) {
      if (sel === "[data-tooltip-text]") return labelEl;
      if (sel === "[data-tooltip-key]") return keycapEl;
      return null;
    },
    getBoundingClientRect() { return {width: 120, height: 32}; },
  };

  globalThis.Date.now = () => now;
  globalThis.setTimeout = (fn, ms) => {
    const id = scheduled.length + 1;
    scheduled.push({id, fn, ms, cleared: false});
    return id;
  };
  globalThis.clearTimeout = id => {
    const entry = scheduled.find(item => item.id === id);
    if (entry) entry.cleared = true;
  };
  globalThis.document = {
    querySelector: () => null,
    addEventListener(type, fn) { docListeners.set(type, fn); },
  };
  globalThis.matchMedia = () => ({matches: false, addEventListener() {}});
  globalThis.addEventListener = (type, fn) => { winListeners.set(type, fn); };
  globalThis.innerWidth = 1280;
  globalThis.innerHeight = 800;

  try {
    installTooltips({tooltip});
    const first = makeControl("Appearance");
    const second = makeControl("Shortcuts");

    // Hover first control briefly (<400ms), then leave before tooltip ever opened
    docListeners.get("pointerover")({pointerType: "mouse", target: first});
    assert.equal(tooltip.hidden, true);
    now += 100;
    docListeners.get("pointerout")({target: first, relatedTarget: null});
    assert.equal(tooltip.hidden, true);

    // Hover second control 50ms later -> must still wait for 400ms delay (NOT open immediately as warm)
    now += 50;
    docListeners.get("pointerover")({pointerType: "mouse", target: second});
    assert.equal(tooltip.hidden, true, "Tooltip must not flash open immediately when prior control never opened a tooltip");

    // After 400ms timer fires, tooltip opens cleanly
    const activeTimer = scheduled.findLast(item => !item.cleared);
    assert.equal(activeTimer?.ms, 400);
    now += 400;
    activeTimer.fn();
    assert.equal(tooltip.hidden, false);
    assert.equal(labelEl.textContent, "Shortcuts");

    // Leaving an OPEN tooltip warms the window so hovering first control within 300ms opens immediately
    docListeners.get("pointerout")({target: second, relatedTarget: null});
    assert.equal(tooltip.hidden, true);
    now += 100;
    docListeners.get("pointerover")({pointerType: "mouse", target: first});
    assert.equal(tooltip.hidden, false);
    assert.equal(labelEl.textContent, "Appearance");
  } finally {
    globalThis.setTimeout = origSetTimeout;
    globalThis.clearTimeout = origClearTimeout;
    globalThis.Date.now = origDateNow;
    globalThis.document = origDocument;
    globalThis.matchMedia = origMatchMedia;
    globalThis.addEventListener = origAddEvent;
    globalThis.innerWidth = origInnerWidth;
    globalThis.innerHeight = origInnerHeight;
  }
});

test("installTooltips dispose removes all 9 listeners and hides any open tooltip", () => {
  const added = [];
  const removed = [];
  const origDocument = globalThis.document;
  const origMatchMedia = globalThis.matchMedia;
  const origAddEvent = globalThis.addEventListener;
  const origRemoveEvent = globalThis.removeEventListener;

  const media = {
    matches: false,
    addEventListener(type, fn) { added.push(["media", type, fn]); },
    removeEventListener(type, fn) { removed.push(["media", type, fn]); },
  };
  globalThis.document = {
    querySelector: () => null,
    addEventListener(type, fn) { added.push(["doc", type, fn]); },
    removeEventListener(type, fn) { removed.push(["doc", type, fn]); },
  };
  globalThis.matchMedia = () => media;
  globalThis.addEventListener = (type, fn, options) => { added.push(["win", type, fn, options?.capture]); };
  globalThis.removeEventListener = (type, fn, options) => { removed.push(["win", type, fn, options?.capture]); };

  try {
    const tooltip = {hidden: false, style: {}, contains: () => false, querySelector: () => null};
    const dispose = installTooltips({tooltip});
    assert.equal(added.length, 9);
    assert.equal(added.find(([, type]) => type === "scroll")[3], true,
      "Non-bubbling scrolls inside the workspace must dismiss the floating hint");
    dispose();
    assert.equal(tooltip.hidden, true);
    assert.equal(removed.length, 9);
    assert.deepEqual(removed, added);
  } finally {
    globalThis.document = origDocument;
    globalThis.matchMedia = origMatchMedia;
    globalThis.addEventListener = origAddEvent;
    globalThis.removeEventListener = origRemoveEvent;
  }
});
