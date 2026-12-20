import assert from "node:assert/strict";
import test from "node:test";
import {createAudioEngine} from "../src/public/core/audio-engine.mjs";

function makeFakeAudioContext() {
  const state = {created: 0, gains: [], oscStarted: 0, oscStopped: 0, sourcesStopped: 0};
  class FakeAudioContext {
    constructor() { state.created += 1; this.currentTime = 0; this.destination = {}; this.sampleRate = 48000; }
    createGain() {
      const node = {gain: {value: 1, setValueAtTime(v) { this.value = v; }, exponentialRampToValueAtTime() {}}, connect() {}, disconnect() {}};
      state.gains.push(node);
      return node;
    }
    createOscillator() {
      return {type: "sine", frequency: {value: 440}, connect() {}, start() { state.oscStarted += 1; }, stop() { state.oscStopped += 1; }};
    }
    createBuffer(_ch, len) { return {getChannelData: () => new Float32Array(len)}; }
    createBufferSource() { return {buffer: null, loop: false, connect() {}, start() {}, stop() { state.sourcesStopped += 1; }, disconnect() {}}; }
    createBiquadFilter() { return {type: "lowpass", frequency: {value: 800}, connect() {}}; }
    close() { return Promise.resolve(); }
  }
  return {FakeAudioContext, state};
}

test("audio engine creates AudioContext lazily and fails safely when unavailable", () => {
  const safe = createAudioEngine({AudioContextCtor: null});
  assert.doesNotThrow(() => safe.playCue("start"));
  assert.doesNotThrow(() => safe.setAmbient("rain"));
  assert.doesNotThrow(() => safe.dispose());

  const {FakeAudioContext, state} = makeFakeAudioContext();
  const engine = createAudioEngine({AudioContextCtor: FakeAudioContext});
  assert.equal(state.created, 0);
  engine.playCue("start", {cueSound: "soft-bell", cueVolume: 1.8});
  assert.equal(state.created, 1);
  assert.ok(state.oscStarted >= 1);
  assert.ok(state.gains.every(g => g.gain.value <= 1 && g.gain.value >= 0));
});

test("audio engine mute silences cues and dispose stops ambient noise", () => {
  const {FakeAudioContext, state} = makeFakeAudioContext();
  const engine = createAudioEngine({AudioContextCtor: FakeAudioContext});
  engine.setMuted(true);
  engine.playCue("finish", {cueSound: "chime", cueVolume: 0.9});
  assert.equal(state.oscStarted, 0);

  engine.setMuted(false);
  engine.setAmbient("pink", {ambientVolume: 0.4});
  engine.setAmbient("off");
  assert.equal(state.sourcesStopped, 1);

  engine.setAmbient("rain", {ambientVolume: 0.3});
  engine.dispose();
  assert.equal(state.sourcesStopped, 2);
});
