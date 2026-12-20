import assert from "node:assert/strict";
import test from "node:test";
import {resolveShortcut, detectShortcutConflicts, DEFAULT_SHORTCUT_BINDINGS} from "../src/public/core/shortcuts.mjs";
import {searchPaletteItems, renderCommandPalette} from "../src/public/views/command-palette.mjs";

test("detectShortcutConflicts flags duplicate bindings and resolveShortcut honors remaps and safeMode", () => {
  const conflicts = detectShortcutConflicts({toggleTimer: "p", toggleBreak: "p"});
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].key, "p");

  const event = {key: "p", ctrlKey: false, metaKey: false, altKey: false, repeat: false, defaultPrevented: false, isComposing: false, target: {}};
  assert.deepEqual(resolveShortcut(event, {customBindings: {toggleTimer: "p"}}), {action: "toggleTimer"});
  assert.equal(resolveShortcut(event, {customBindings: {toggleTimer: "p"}, safeMode: true}), null);
  assert.equal(DEFAULT_SHORTCUT_BINDINGS.toggleTimer, "s");
});

test("Ctrl+K and Cmd+K trigger openPalette", () => {
  const ctrlK = {key: "k", ctrlKey: true, metaKey: false, altKey: false, repeat: false, defaultPrevented: false, isComposing: false, target: {}};
  assert.deepEqual(resolveShortcut(ctrlK, {}), {action: "openPalette"});
  const cmdK = {...ctrlK, ctrlKey: false, metaKey: true};
  assert.deepEqual(resolveShortcut(cmdK, {}), {action: "openPalette"});
});

test("searchPaletteItems finds actions, settings registry items, presets, and profiles", () => {
  const profiles = [{id: "exam", name: "Exam Mode"}];
  const presets = [{id: "utbk-195", name: "UTBK 195"}];
  assert.ok(searchPaletteItems("exam", {profiles, presets}).some(i => i.id === "profile:exam"));
  assert.ok(searchPaletteItems("utbk", {profiles, presets}).some(i => i.id === "preset:utbk-195"));
  assert.ok(searchPaletteItems("contrast", {profiles, presets}).some(i => i.id === "setting:contrast"));
  assert.ok(searchPaletteItems("calendar", {profiles, presets}).some(i => i.id === "nav:calendar"));
  assert.match(renderCommandPalette("exam", {profiles, presets}), /Exam Mode/);
});
