// Focused regression tests targeting surviving risk-based mutants.
import test from "node:test";
import assert from "node:assert/strict";
import {
  resetClientState, getClientState, patchClientState, flushClientState,
  refreshClientState, clientStateDirty,
} from "../src/public/core/client-state.mjs";
import {duration} from "../src/shared/data.mjs";

const savedClient = structuredClone(getClientState());
test.afterEach(() => resetClientState(savedClient));

// Kills CS-2: flushClientState retry merge order combine(queuedPatch, batch) vs combine(batch, queuedPatch).
test("failed flush retry preserves newer overlapping edit made while batch was in flight", async () => {
  resetClientState({appearance: "auto", ui_preferences: {density: "comfortable"}});
  let releaseFirst;
  const firstInFlight = new Promise(resolve => { releaseFirst = resolve; });
  const sent = [];
  const failOnce = async (_, opts) => {
    sent.push(JSON.parse(opts.body).p_patch);
    await firstInFlight;
    return {ok: false};
  };

  const first = patchClientState(
    {appearance: "dark", ui_preferences: {density: "compact"}},
    {immediate: true, sessionId: "s1", fetchFn: failOnce},
  );
  // Queue a newer overlapping edit while the first request is still in flight.
  const second = patchClientState(
    {appearance: "light", ui_preferences: {density: "spacious"}},
    {delayMs: 60000, sessionId: "s1"},
  );
  releaseFirst();
  assert.deepEqual(await Promise.all([first, second]), [false, false]);

  const retryFetch = async (_, opts) => {
    const patch = JSON.parse(opts.body).p_patch;
    sent.push(patch);
    return Response.json(patch);
  };
  assert.equal(await flushClientState({sessionId: "s1", fetchFn: retryFetch}), true);
  assert.equal(sent.length, 2);
  assert.equal(sent[1].appearance, "light");
  assert.equal(sent[1].ui_preferences.density, "spacious");
  assert.equal(getClientState().appearance, "light");
  assert.equal(getClientState().ui_preferences.density, "spacious");
});

// Kills CS-3: refreshClientState ignoring clientStateDirty().
test("refreshClientState does not overwrite unsaved local edits while dirty", async () => {
  resetClientState({appearance: "auto", accent: "spruce"});
  void patchClientState({appearance: "dark"}, {delayMs: 60000, sessionId: "s1"});
  assert.equal(clientStateDirty(), true);

  const staleServerRow = {appearance: "light", accent: "cobalt", updated_at: "2026-12-20T00:00:00Z"};
  const result = await refreshClientState({
    sessionId: "s1",
    fetchFn: async () => Response.json([staleServerRow]),
  });
  assert.equal(result.appearance, "dark");
  assert.equal(result.accent, "spruce");
  assert.equal(getClientState().appearance, "dark");
});

// Kills CS-4: BroadcastChannel handler ignoring clientStateDirty().
test("BroadcastChannel update does not overwrite dirty local edits for the same owner", async () => {
  const prevBC = globalThis.BroadcastChannel;
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevSession = globalThis.focusSession;
  let listener = null;
  globalThis.BroadcastChannel = class FakeBroadcastChannel {
    constructor() {}
    unref() {}
    addEventListener(type, fn) { if (type === "message") listener = fn; }
    postMessage() {}
  };
  globalThis.window = {addEventListener() {}};
  globalThis.document = {documentElement: {lang: "en"}};
  globalThis.focusSession = {user: {id: "user-a"}, sessionId: "s-a"};

  let fresh = null;
  try {
    fresh = await import("../src/public/core/client-state.mjs?guard=cs4");
    assert.equal(typeof listener, "function");
    fresh.resetClientState({appearance: "auto", accent: "spruce"});
    void fresh.patchClientState({appearance: "dark"}, {delayMs: 60000, sessionId: "s-a"});
    assert.equal(fresh.clientStateDirty(), true);

    listener({data: {owner: "user-a", state: {appearance: "light", accent: "ochre"}}});
    assert.equal(fresh.getClientState().appearance, "dark");
    assert.equal(fresh.getClientState().accent, "spruce");

    // Clean state still accepts same-owner broadcasts.
    fresh.resetClientState({appearance: "auto", accent: "spruce"});
    listener({data: {owner: "user-a", state: {appearance: "light", accent: "ochre"}}});
    assert.equal(fresh.getClientState().appearance, "light");
    assert.equal(fresh.getClientState().accent, "ochre");
  } finally {
    fresh?.resetClientState();
    globalThis.BroadcastChannel = prevBC;
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
    globalThis.focusSession = prevSession;
  }
});

// Kills DA-3: decimal duration precision regression (toFixed(1) vs toFixed(2)).
test("duration formats decimal hours to one decimal place for non-terminating values", () => {
  assert.equal(duration(20 * 60, "decimal"), "0.3h");
  assert.equal(duration(105 * 60, "decimal"), "1.8h");
  assert.equal(duration(90 * 60, "decimal"), "1.5h");
});

test("client-state hydrates non-empty focusClientState.ui_preferences on module load without TDZ error", async () => {
  const prev = globalThis.focusClientState;
  globalThis.focusClientState = {
    appearance: "dark",
    accent: "cobalt",
    ui_preferences: {streakRestDays: [0, 6], shortcutBindings: {viewStats: "x"}},
  };
  try {
    const fresh = await import("../src/public/core/client-state.mjs?guard=tdz-hydrate");
    assert.deepEqual(fresh.getClientState().ui_preferences, {
      streakRestDays: [0, 6],
      shortcutBindings: {viewStats: "x"},
    });
    fresh.resetClientState();
  } finally {
    globalThis.focusClientState = prev;
  }
});
