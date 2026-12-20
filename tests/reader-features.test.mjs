import assert from "node:assert/strict";
import test from "node:test";
import {createReaderTts} from "../src/public/study/reader-tts.mjs";
import {normalizeReadingPreferences} from "../src/public/study/reader-model.mjs";

test("reader-tts falls back safely when Web Speech synthesis is unavailable", () => {
  const tts = createReaderTts({speechSynthesis: null, UtteranceCtor: null});
  assert.equal(tts.supported, false);
  assert.deepEqual(tts.voices(), []);
  assert.equal(tts.speak("Hello"), false);
  assert.doesNotThrow(() => tts.stop());
});

test("reader-tts clamps rate and pitch and calls speechSynthesis without touching speech-worker.js", () => {
  const spoken = [];
  let cancelled = 0;
  class FakeUtterance {
    constructor(text) { this.text = text; this.rate = 1; this.pitch = 1; this.voice = null; }
  }
  const fakeSynth = {
    getVoices: () => [{name: "Voice A", voiceURI: "va"}],
    speak: u => spoken.push(u),
    cancel: () => { cancelled += 1; },
  };
  const tts = createReaderTts({speechSynthesis: fakeSynth, UtteranceCtor: FakeUtterance});
  assert.equal(tts.supported, true);
  assert.equal(tts.voices().length, 1);
  assert.equal(tts.speak("Test reading", {voice: "va", rate: 5, pitch: -2}), true);
  assert.equal(spoken[0].rate, 2);
  assert.equal(spoken[0].pitch, 0.5);
  assert.equal(spoken[0].voice.voiceURI, "va");
  tts.stop();
  assert.ok(cancelled >= 1);
});

test("normalizeReadingPreferences validates highlight, ruler, autoScroll, math, and tts fields", () => {
  const prefs = normalizeReadingPreferences({
    highlightColor: "#fde68a",
    highlightStyle: "underline",
    readingRuler: "band",
    readingRulerOpacity: 0.9,
    autoScrollWpm: 250,
    renderMath: false,
    ttsRate: 1.5,
  });
  assert.equal(prefs.highlightStyle, "underline");
  assert.equal(prefs.readingRuler, "band");
  assert.equal(prefs.renderMath, false);
  assert.equal(prefs.autoScrollWpm, 250);
  assert.equal(prefs.ttsRate, 1.5);
});
