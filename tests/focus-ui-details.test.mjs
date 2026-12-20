import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {emptyState} from "../src/shared/model.mjs";
import {initialTimer} from "../src/public/core/timer.mjs";
import {transitionStartOrToggle} from "../src/public/core/timer-session.mjs";
import {installTooltips} from "../src/public/views/tooltips.mjs";
import {createAppHandlers} from "../src/public/views/app-handlers.mjs";
import {renderCalendar, renderSummary, sessionDetailMarkup} from "../src/public/views/planner-views.mjs";
import {renderTimer} from "../src/public/views/views.mjs";

const home = readFileSync(new URL("../src/public/index.html", import.meta.url), "utf8");
const today = "2026-12-20";
const now = Date.parse(`${today}T12:00:00+08:00`);

// Use the shipped links, including their child keycaps. textContent includes
// hidden descendants. Model both the sidebar and the compact bottom bar.
function control(markup, attr, value) {
  const tag = markup.match(new RegExp(`<(a|button)\\b([^>]*${attr}="${value}"[^>]*)>([\\s\\S]*?)<\\/\\1>`));
  assert.ok(tag, `Missing ${attr}=${value}`);
  const attrs = Object.fromEntries([...tag[2].matchAll(/([\w-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));
  const title = tag[3].match(/<span>([^<]+)<\/span>/)?.[1];
  return {
    isConnected: true, disabled: /\bdisabled\b/.test(tag[2]),
    dataset: {tooltip: attrs["data-tooltip"], shortcutKey: attrs["data-shortcut-key"], view: attrs["data-view"]},
    textContent: tag[3].replace(/<[^>]+>/g, ""),
    getAttribute: key => attrs[key] ?? null,
    querySelector(selector) {
      if (selector === "span" && title) return {textContent: title};
      if (selector === "kbd" && tag[3].includes("<kbd")) {
        return {getClientRects: () => globalThis.innerWidth >= 960 ? [{}] : []};
      }
      return null;
    },
    closest(selector) { return selector.includes("[data-shortcut-key]") || selector.includes("[data-tooltip]") ? this : null; },
    contains(target) { return target === this; },
    matches: selector => selector === ":focus-visible",
    getBoundingClientRect: () => globalThis.innerWidth >= 960
      ? {left: 12, right: 204, width: 192, top: 100, bottom: 144, height: 44}
      : {left: 12, right: 112, width: 100, top: 738, bottom: 782, height: 44},
  };
}

function hints(t, enabled = true, width = 1280) {
  const events = new Map();
  const label = {}, key = {};
  const tooltip = {
    hidden: true, style: {},
    querySelector: selector => ({"[data-tooltip-text]": label, "[data-tooltip-key]": key})[selector],
    getBoundingClientRect: () => ({width: 100, height: 36}),
  };
  const globals = {
    document: {querySelector: () => null, addEventListener: (type, fn) => events.set(type, fn)},
    addEventListener() {}, innerWidth: width, innerHeight: 800,
  };
  const saved = Object.getOwnPropertyDescriptors(globalThis);
  let dispose;
  t.after(() => {
    try {
      dispose?.();
    } finally {
      for (const name of Object.keys(globals)) {
        if (saved[name]) Object.defineProperty(globalThis, name, saved[name]);
        else delete globalThis[name];
      }
    }
  });
  Object.assign(globalThis, globals);
  t.mock.timers.enable({apis: ["setTimeout"]});
  dispose = installTooltips({tooltip, shortcutsEnabled: () => enabled});
  return {
    tooltip,
    open(target, type = "pointerover", pointerType = "mouse") {
      events.get(type)({target, pointerType});
      t.mock.timers.tick(400);
      return tooltip.hidden ? null : [label.textContent, key.hidden ? null : key.textContent];
    },
    escape() { events.get("keydown")({key: "Escape", preventDefault() {}}); },
  };
}

const pages = ["Timer", "Calendar", "Stats", "Progress"];
for (const enabled of [true, false]) {
  test(`Sidebar links never repeat their labels on hover or focus with shortcuts ${enabled ? "on" : "off"}`, t => {
    const ui = hints(t, enabled);
    for (const event of ["pointerover", "focusin"]) {
      for (const page of pages) {
        assert.equal(ui.open(control(home, "data-view", page.toLowerCase()), event), null, page);
      }
    }
  });

  test(`Compact navigation only reveals enabled shortcuts with shortcuts ${enabled ? "on" : "off"}`, t => {
    const ui = hints(t, enabled, 959);
    for (const event of ["pointerover", "focusin"]) {
      const actual = pages.map(page => ui.open(control(home, "data-view", page.toLowerCase()), event));
      assert.deepEqual(actual, pages.map((page, i) => enabled ? [page, String(i + 1)] : null));
    }
  });
}

test("Entering the sidebar clears an open toolbar hint", t => {
  const ui = hints(t, true, 960);
  assert.deepEqual(ui.open(control(home, "data-action", "theme")), ["Settings", null]);
  assert.equal(ui.open(control(home, "data-view", "timer")), null);
});

test("The compact Timer hint leaves the bottom bar readable", t => {
  const ui = hints(t, true, 959);
  const timer = control(home, "data-view", "timer");
  ui.open(timer);
  assert.equal(ui.tooltip.hidden, false);
  const top = parseFloat(ui.tooltip.style.insetBlockStart);
  assert.ok(top + ui.tooltip.getBoundingClientRect().height <= timer.getBoundingClientRect().top);
});

test("Timer shortcuts leave the phase readable above the controls in landscape", t => {
  const ui = hints(t, true, 568);
  const data = emptyState();
  data.subjects.push({id: "art", name: "Art", color: "teal"});
  const toggle = control(renderTimer(data, {today, timer: initialTimer(), subjectId: "art", now}), "data-action", "timer-toggle");
  globalThis.innerHeight = 320;
  toggle.getBoundingClientRect = () => ({top: 266, bottom: 314, left: 82, right: 292});
  ui.tooltip.getBoundingClientRect = () => ({width: 200, height: 36});
  let phase = {top: 233, bottom: 254, left: 262, right: 306};
  const closest = toggle.closest.bind(toggle);
  toggle.closest = selector => selector === ".timer-stage"
    ? {querySelector: () => ({getBoundingClientRect: () => phase})} : closest(selector);
  assert.deepEqual(ui.open(toggle), ["Start or pause study timer", "S"]);
  assert.ok(parseFloat(ui.tooltip.style.insetInlineStart) + 200 < phase.left);
  ui.escape();
  phase = {...phase, left: 140, right: 428};
  assert.equal(ui.open(toggle), null, "Skip the hint if neither side has room");
});

test("Toolbar, timer, Calendar and Stats hints keep explicit labels and clear the previous key", t => {
  const ui = hints(t);
  const data = emptyState();
  data.subjects.push({id: "art", name: "Art", color: "teal"});
  const timer = renderTimer(data, {today, timer: initialTimer(), subjectId: "art", now});
  for (const [markup, action, text, key] of [
    [home, "shortcuts-open", "Keyboard shortcuts", "?"],
    [home, "theme", "Settings", null],
    [home, "refresh", "Refresh data", null],
    [timer, "timer-toggle", "Start or pause study timer", "S"],
    [renderCalendar(data, {today, now}), "previous-day", "Previous day", null],
    [renderSummary(data, {today}), "stats-prev", "Previous period", null],
  ]) assert.deepEqual(ui.open(control(markup, "data-action", action)), [text, key]);
  ui.escape();
  assert.equal(ui.tooltip.hidden, true);
});

test("Touch, disabled Next period and disabled shortcuts do not advertise active keys", t => {
  const ui = hints(t, false);
  assert.equal(ui.open(control(home, "data-view", "timer"), "pointerover", "touch"), null);
  assert.equal(ui.open(control(renderSummary(emptyState(), {today}), "data-action", "stats-next")), null);
  assert.deepEqual(ui.open(control(home, "data-action", "shortcuts-open")), ["Keyboard shortcuts", null]);
});

test("Timer uses singular after one pause, including after resuming", () => {
  const data = emptyState();
  data.subjects.push({id: "art", name: "Art", color: "teal"});
  let timer = initialTimer();
  const labels = [];
  for (let i = 0; i < 4; i++) {
    const context = {subjectId: "art", now: now + i * 10000, randomId: () => "run"};
    timer = transitionStartOrToggle(timer, context).timer;
    const markup = renderTimer(data, {...context, timer, today});
    labels.push(markup.match(/<p class="timer-intention">(\d+ pauses?)<\/p>/)?.[1]);
  }
  assert.deepEqual(labels, [undefined, "1 pause", "1 pause", "2 pauses"]);
});

function details(context) {
  const data = emptyState();
  data.subjects.push({id: "art", name: "Art", color: "teal"});
  data.sessions.push({id: "run", subjectId: "art", kind: "timer", segments: [[now - 600000, now]], context});
  return sessionDetailMarkup(data, today, "run");
}

test("Calendar has no leading separator when the session intention was blank", () => {
  assert.doesNotMatch(details({interruptions: 0}), /<p>\s*·/);
});

test("Calendar keeps each supplied reflection field and escapes punctuation", () => {
  const markup = details({intention: "Notes & examples", interruptions: 2,
    reflection: {difficulty: "Easy", understanding: "Confident", next: "Study <angles>"}});
  assert.match(markup, /Notes &amp; examples · 2 pauses/);
  assert.match(markup, /Easy · Confident · Study &lt;angles&gt;/);
});

test("Calendar has no trailing separator when the reflection has no next step", () => {
  const markup = details({intention: "Practice", interruptions: 2,
    reflection: {difficulty: "Easy", understanding: "Confident", next: ""}});
  assert.match(markup, /Practice · 2 pauses/);
  assert.match(markup, /Easy · Confident/);
  assert.doesNotMatch(markup, /·\s*<\/p>/);
});

test("Calendar offers one Add target action in the D-Day panel with or without targets", () => {
  const counts = [[], [{id: "exam", title: "Exam", date: "2026-12-25"}]].map(ddays => {
    const markup = renderCalendar({...emptyState(), ddays}, {today, now});
    const panel = markup.match(/<section class="panel ddays-panel">[\s\S]*?<\/section>/)[0];
    return [...panel.matchAll(/<button[^>]*data-action="dday-create"[^>]*>.*?Add target<\/button>/g)].length;
  });
  assert.deepEqual(counts, [1, 1]);
});

test("Calendar color legend does not label a seven-minute session as under seven minutes", () => {
  const data = emptyState();
  data.settings.dailyGoalMinutes = 15;
  data.studyDays = [420, 449, 450, 1320, 1349, 1350].map((durationSeconds, i) =>
    ({date: `2026-12-${10 + i}`, durationSeconds, subjects: []}));
  const markup = renderCalendar(data, {today, now});
  const colors = [...markup.matchAll(/data-day="2026-12-1[0-5]"\s+data-heat="(\d)"/g)].map(m => m[1]);
  assert.deepEqual(colors, ["1", "1", "2", "3", "3", "4"]);
  const legend = markup.match(/class="calendar-heat-legend"[^>]*>(.*?)<\/div>/)[1];
  const bands = [...legend.matchAll(/<\/i>([^<]*)<\/span>/g)].map(m => m[1]);
  assert.equal(bands.length, 5);
  assert.doesNotMatch(bands.join(", "), /under 7m(?:,|$)|22m or more/);
});

test("Stats stops calling historical periods Today, Last 7 days or This month", () => {
  const data = emptyState();
  const labels = [];
  for (const [period, header] of [
    ["hari", "Saturday, December 19, 2026"],
    ["minggu", "Dec 7 to Dec 13, 2026"],
    ["bulan", "Nov 1 to Nov 30, 2026"],
  ]) {
    const state = {today, period};
    const {actions} = createAppHandlers({state, render() {}});
    const selected = () => renderSummary(data, state).match(/<select data-control="period"[^>]*>.*?<option[^>]* selected>([^<]+)/)[1];
    const current = selected();
    actions["stats-prev"]();
    const previous = renderSummary(data, state);
    assert.equal(previous.match(/<h1>Stats<\/h1><p>([^<]+)<\/p>/)[1], header);
    labels.push(selected());
    actions["stats-next"]();
    assert.equal(selected(), current);
  }
  assert.deepEqual(labels.filter(text => /^(Today|Last 7 days|This month)$/.test(text)), []);
});
