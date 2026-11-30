import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createVolumeState,
  nextClockTickDelayMs,
  parseAudioCatalog,
  parseStaticManifest,
  pickInitialCategoryId,
  readPreference,
  writePreference,
} from '../public/player-state.mjs';

test('readPreference and writePreference handle missing keys, values, and throwing storage safely', () => {
  const backing = new Map();
  const storage = {
    getItem: (key) => (backing.has(key) ? backing.get(key) : null),
    setItem: (key, value) => { backing.set(key, String(value)); },
  };
  assert.equal(readPreference('undertone.volume', '75', storage), '75');
  writePreference('undertone.volume', '35', storage);
  assert.equal(readPreference('undertone.volume', '75', storage), '35');

  const broken = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('quota'); },
  };
  assert.equal(readPreference('undertone.volume', '75', broken), '75');
  assert.doesNotThrow(() => writePreference('undertone.volume', '35', broken));
});

test('volume state preserves last audible level when dragging down through 1% to 0%', () => {
  const volume = createVolumeState({initial: 60});
  for (const step of [40, 20, 10, 5, 4, 2, 1, 0]) {
    volume.set(step);
  }
  assert.deepEqual(volume.read(), {value: 0, muted: true, lastAudible: 5});

  volume.toggleMute();
  assert.equal(volume.read().value, 5);
  assert.equal(volume.read().muted, false);

  volume.set(42);
  volume.toggleMute();
  assert.equal(volume.read().value, 0);
  volume.toggleMute();
  assert.equal(volume.read().value, 42);
});

test('volume state clamps bounds and treats empty or invalid values as default 75%', () => {
  assert.equal(createVolumeState({initial: ''}).read().value, 75);
  assert.equal(createVolumeState({initial: '   '}).read().value, 75);
  assert.equal(createVolumeState({initial: null}).read().value, 75);
  assert.equal(createVolumeState({initial: 'abc'}).read().value, 75);

  const volume = createVolumeState({initial: 0});
  assert.equal(volume.read().value, 0);
  assert.equal(volume.read().muted, true);
  volume.toggleMute();
  assert.equal(volume.read().value, 75);

  volume.step(50);
  assert.equal(volume.read().value, 100);
  volume.step(-200);
  assert.equal(volume.read().value, 0);
});

test('parseAudioCatalog normalizes categorized and flat payloads and picks initial category', () => {
  const categorized = parseAudioCatalog({
    defaultCategory: 'study-beats',
    categories: [
      {id: 'empty', label: 'Empty', tracks: []},
      {id: 'late-night', label: 'Late Night', tracks: [{url: '/audio/a.webm'}]},
      {id: 'study-beats', label: 'Study Beats', tracks: [{url: '/audio/b.webm'}]},
    ],
    tracks: [],
  });
  assert.equal(categorized.categories.length, 2);
  assert.equal(
    pickInitialCategoryId({
      categories: categorized.categories,
      savedId: 'late-night',
      defaultId: categorized.defaultCategory,
    }),
    'late-night',
  );
  assert.equal(
    pickInitialCategoryId({
      categories: categorized.categories,
      savedId: 'removed',
      defaultId: categorized.defaultCategory,
    }),
    'study-beats',
  );

  const flat = parseAudioCatalog({
    defaultCategory: null,
    categories: [],
    tracks: [{name: 'rain.mp3', url: '/audio/rain.mp3'}, {name: 'broken'}],
  });
  assert.equal(flat.categories.length, 0);
  assert.deepEqual(flat.tracks, [{name: 'rain.mp3', url: '/audio/rain.mp3'}]);
});

test('parseStaticManifest maps valid track names to encoded /audio/ URLs', () => {
  assert.deepEqual(
    parseStaticManifest({tracks: ['rain mix.mp3', '', 42, 'piano.ogg']}),
    [
      {id: 'rain mix.mp3', url: '/audio/rain%20mix.mp3'},
      {id: 'piano.ogg', url: '/audio/piano.ogg'},
    ],
  );
});

test('nextClockTickDelayMs aligns wakeups to the next whole-second boundary', () => {
  // Countdown: remaining = 60000ms -> wait 1000 + 15 = 1015ms
  assert.equal(
    nextClockTickDelayMs({mode: 'countdown', elapsedMs: 0, durationMs: 60_000}),
    1015,
  );
  // Countdown: remaining = 59400ms -> wait 400 + 15 = 415ms
  assert.equal(
    nextClockTickDelayMs({mode: 'countdown', elapsedMs: 600, durationMs: 60_000}),
    415,
  );
  // Countdown: remaining = 10ms -> minimum floor 50ms
  assert.equal(
    nextClockTickDelayMs({mode: 'countdown', elapsedMs: 59_990, durationMs: 60_000}),
    50,
  );
  // Stopwatch: elapsed = 0 -> wait 1000 + 15 = 1015ms
  assert.equal(
    nextClockTickDelayMs({mode: 'stopwatch', elapsedMs: 0, durationMs: null}),
    1015,
  );
  // Stopwatch: elapsed = 400 -> wait 600 + 15 = 615ms
  assert.equal(
    nextClockTickDelayMs({mode: 'stopwatch', elapsedMs: 400, durationMs: null}),
    615,
  );
});
