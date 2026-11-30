import assert from 'node:assert/strict';
import test from 'node:test';

test('intention shuffle covers every prompt before repeating across a boundary', async () => {
  const {INTENTION_PROMPTS, pickNextIntentionPrompt} = await import('../public/intention.mjs');
  assert.equal(INTENTION_PROMPTS.length, 30);
  assert.equal(new Set(INTENTION_PROMPTS).size, 30);
  assert.equal(INTENTION_PROMPTS[0], 'Working on…');

  let state = {bag: [], index: null};
  const seen = new Set();
  for (let index = 0; index < 30; index += 1) {
    state = pickNextIntentionPrompt(state.bag, state.index, () => 0.5);
    seen.add(state.index);
  }
  assert.equal(seen.size, 30);
  assert.notEqual(pickNextIntentionPrompt([], 0, () => 0).index, 0);
  assert.deepEqual(pickNextIntentionPrompt([300, 5, 5, 6], 5), {index: 6, bag: []});
});

test('simultaneous playback claims elect one tab even when delivered out of order', async () => {
  const {createPlaybackCoordinator} = await import('../public/tab-sync.mjs');
  const claims = [];
  const makeTab = (id) => {
    const channel = new EventTarget();
    channel.postMessage = (data) => claims.push(data);
    channel.close = () => {};
    let pauses = 0;
    const sync = createPlaybackCoordinator({
      tabId: id, now: () => 10, createChannel: () => channel,
      onRemotePlayback: () => { pauses += 1; },
    });
    return {sync, pauses: () => pauses, receive: (data) => channel.dispatchEvent(new MessageEvent('message', {data}))};
  };

  const first = makeTab('a');
  const second = makeTab('b');
  first.sync.claim();
  second.sync.claim();
  first.receive(claims[1]);
  second.receive(claims[0]);
  first.receive(claims[0]);
  first.receive(claims[1]);
  assert.equal(first.pauses(), 1);
  assert.equal(second.pauses(), 0);
  first.sync.claim();
  second.receive(claims[2]);
  assert.equal(second.pauses(), 1);
});

test('a missing BroadcastChannel leaves local playback operable', async () => {
  const {createPlaybackCoordinator} = await import('../public/tab-sync.mjs');
  const sync = createPlaybackCoordinator({createChannel: () => { throw new Error('unavailable'); }});
  assert.doesNotThrow(() => sync.claim());
  assert.doesNotThrow(() => sync.close());
});
