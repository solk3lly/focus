import assert from "node:assert/strict";
import test from "node:test";
import {resolveRoute, resolveNavState, resolveDefaultProductHref} from "../src/public/core/app-forms.mjs";

test("resolveRoute uses defaultView when hash is absent and prefers explicit hash", () => {
  assert.equal(resolveRoute("", "calendar"), "calendar");
  assert.equal(resolveRoute("#stats", "calendar"), "stats");
  assert.equal(resolveRoute("#unknown", "progress"), "progress");
  assert.equal(resolveRoute(""), "timer");
});

test("resolveNavState reorders tabs and prevents hiding all 4 navigation items", () => {
  const res = resolveNavState(["progress", "timer", "stats", "calendar"], ["calendar", "stats"]);
  assert.deepEqual(res.order, ["progress", "timer", "stats", "calendar"]);
  assert.deepEqual(res.visible, ["progress", "timer"]);

  const guarded = resolveNavState(["timer", "calendar", "stats", "progress"], ["timer", "calendar", "stats", "progress"]);
  assert.equal(guarded.visible.length, 1);
  assert.equal(guarded.visible[0], "timer");
});

test("resolveDefaultProductHref respects explicit next param and otherwise uses defaultProduct", () => {
  assert.equal(resolveDefaultProductHref({defaultProduct: "focus"}), "/focus/");
  assert.equal(resolveDefaultProductHref({defaultProduct: "odd-subject"}), "/");
  assert.equal(resolveDefaultProductHref({defaultProduct: "focus", explicitNext: "/?view=library"}), "/?view=library");
  assert.equal(resolveDefaultProductHref({defaultProduct: "last-used", lastProduct: "focus"}), "/focus/");
});
