import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeTrackGain,
  createBackgroundAudio,
  levelToGain,
  pickStartOffsetSeconds,
  shouldAdvanceNearEof,
  shuffleQueue,
} from '../public/background-audio.mjs';

function flushMicrotasks() {
  return Promise.resolve().then(() => Promise.resolve());
}

function createFakeTimers() {
  let now = 0;
  let nextId = 1;
  const scheduled = new Map();
  return {
    setTimer(fn, ms) {
      const id = nextId++;
      scheduled.set(id, {fn, at: now + Math.max(0, ms)});
      return id;
    },
    clearTimer(id) {
      scheduled.delete(id);
    },
    tick(ms) {
      const target = now + ms;
      while (true) {
        let next = null;
        for (const [id, entry] of scheduled) {
          if (entry.at <= target && (!next || entry.at < next.entry.at)) {
            next = {id, entry};
          }
        }
        if (!next) break;
        scheduled.delete(next.id);
        now = next.entry.at;
        next.entry.fn();
      }
      now = target;
    },
  };
}

function setup({
  random = () => 0.5, onError = assert.fail, onPlaybackStarted, initialTracks = ['/audio/test.wav'],
} = {}) {
  const timers = createFakeTimers();

  const media = new EventTarget();
  media.preload = '';
  media.paused = true;
  media.ended = false;
  media.seeking = false;
  media.currentTime = 0;
  media.duration = NaN;
  media.readyState = 1;
  media.pauseCalls = 0;
  media.playCalls = 0;
  media.loadCalls = 0;
  media.playStartTimes = [];
  media.removeAttribute = (name) => {
    if (name === 'src') delete media.src;
  };
  media.load = () => { media.loadCalls += 1; };
  media.play = async () => {
    media.paused = false;
    media.playCalls += 1;
    media.playStartTimes.push(media.currentTime);
  };
  media.pause = () => {
    media.paused = true;
    media.pauseCalls += 1;
  };

  const connected = [];
  const makeGain = () => {
    const events = [];
    return {
      events,
      connect(node) { connected.push(node); return node; },
      disconnect() { events.push(['disconnect']); },
      gain: {
        cancelScheduledValues: (time) => events.push(['cancel', time]),
        setValueAtTime: (value, time) => events.push(['set', value, time]),
        linearRampToValueAtTime: (value, time) => events.push(['ramp', value, time]),
        exponentialRampToValueAtTime: (value, time) => events.push(['exponential', value, time]),
        setTargetAtTime: (value, time, constant) => events.push(['target', value, time, constant]),
      },
    };
  };
  const [trackGain, fade, master] = Array.from({length: 3}, makeGain);
  const gains = [trackGain, fade, master];
  const oscillators = [];
  const context = {
    state: 'suspended',
    currentTime: 0,
    destination: {},
    resumeCalls: 0,
    suspendCalls: 0,
    createGain: () => gains.shift() ?? makeGain(),
    createOscillator() {
      const oscillator = {
        frequency: {value: 440},
        connect(node) { this.destination = node; return node; },
        disconnect() { this.destination = null; },
        start(time) { this.startTime = time; },
        stop(time) { this.stopTime = time; },
      };
      oscillators.push(oscillator);
      return oscillator;
    },
    createMediaElementSource: () => ({connect(node) { connected.push(node); return node; }}),
    resume: async () => { context.state = 'running'; context.resumeCalls += 1; },
    suspend: async () => { context.state = 'suspended'; context.suspendCalls += 1; },
  };

  const audio = createBackgroundAudio({
    onChange() {},
    onError,
    onPlaybackStarted,
    random,
    createMedia: () => media,
    createAudioContext: () => context,
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });
  if (initialTracks) audio.setTracks(initialTracks);
  return {audio, media, context, trackGain, fade, master, connected, oscillators, tick: timers.tick};
}

test('playback-start feedback waits for the media to play successfully', async () => {
  let starts = 0;
  const {audio, media} = setup({onPlaybackStarted: () => { starts += 1; }});
  const pending = Promise.withResolvers();
  const playMedia = media.play;
  media.play = () => pending.promise.then(playMedia);

  const play = audio.play();
  assert.equal(starts, 0);
  pending.resolve();
  await play;
  assert.equal(starts, 1);
});

test('an interrupted or blocked play request emits no playback-start feedback', async () => {
  let starts = 0;
  const errors = [];
  const {audio, media} = setup({
    onPlaybackStarted: () => { starts += 1; },
    onError: () => { errors.push('failed'); },
  });
  const pending = Promise.withResolvers();
  media.play = () => pending.promise;

  const play = audio.play();
  audio.pause();
  pending.resolve();
  await play;

  media.play = () => Promise.reject(new DOMException('Blocked', 'NotAllowedError'));
  await audio.play();
  assert.equal(starts, 0);
  assert.deepEqual(errors, ['failed']);
});

test('playback-start feedback reports the committed track and category after a preempted switch', async () => {
  const starts = [];
  const {audio, media, tick} = setup({
    initialTracks: null,
    onPlaybackStarted: (track, categoryId) => starts.push([track?.id, categoryId]),
  });
  audio.setTracks([{id: 'a', url: '/audio/a.webm'}], {categoryId: 'late-night'});
  await audio.play();
  assert.deepEqual(starts, [['a', 'late-night']]);

  const pending = Promise.withResolvers();
  const playMedia = media.play;
  media.play = () => pending.promise;
  const preemptedPlay = audio.play();
  audio.setTracks([{id: 'b', url: '/audio/b.webm'}], {categoryId: 'deep-calm', preservePlayback: true});
  audio.setTracks([{id: 'c', url: '/audio/c.webm'}], {categoryId: 'study-beats', preservePlayback: true});
  pending.resolve();
  await preemptedPlay;
  assert.deepEqual(starts, [['a', 'late-night']]);

  media.play = playMedia;
  tick(130);
  await flushMicrotasks();
  assert.deepEqual(starts, [['a', 'late-night'], ['c', 'study-beats']]);

  audio.setTracks(['/audio/legacy.wav']);
  await audio.play();
  assert.deepEqual(starts.at(-1), ['/audio/legacy.wav', null]);
});

test('volume clamps invalid values and follows a squared gain curve', () => {
  const inputs = [-1, NaN, Infinity, 0, 0.1, 0.25, 0.5, 1, 2];
  const gains = inputs.map(levelToGain);
  assert.deepEqual(gains.slice(0, 4), [0, 0, 0, 0]);
  assert.ok(Math.abs(gains[4] - 0.01) < 1e-10);
  assert.deepEqual(gains.slice(5), [0.0625, 0.25, 1, 1]);
  assert.ok(gains.slice(4, 8).every((gain, index) => gain > gains[index + 3]));
});

test('computeTrackGain normalizes loudness to -18 LUFS while respecting -1.5 dBTP headroom', () => {
  assert.equal(computeTrackGain(null), 1);
  assert.equal(computeTrackGain({loudnessLufs: null}), 1);
  // Hot track (-9.9 LUFS, +2.0 dBTP) -> -8.1 dB gain (~0.3936)
  const hotGain = computeTrackGain({loudnessLufs: -9.9, truePeakDb: 2.0});
  assert.ok(Math.abs(hotGain - Math.pow(10, -8.1 / 20)) < 1e-6);
  // Quiet track (-23.2 LUFS, -8.3 dBTP) -> +5.2 dB gain (~1.8197)
  const quietGain = computeTrackGain({loudnessLufs: -23.2, truePeakDb: -8.3});
  assert.ok(Math.abs(quietGain - Math.pow(10, 5.2 / 20)) < 1e-6);
  // Quiet track with high peak (-23.0 LUFS, -2.0 dBTP) -> capped at +0.5 dB (-1.5 - (-2.0))
  const cappedGain = computeTrackGain({loudnessLufs: -23.0, truePeakDb: -2.0});
  assert.ok(Math.abs(cappedGain - Math.pow(10, 0.5 / 20)) < 1e-6);
});

test('play fades in while manual pause becomes silent before pausing media and suspending context', async () => {
  const {audio, trackGain, fade, master, connected, context, media, tick} = setup({
    initialTracks: [{id: 'hot', url: '/audio/hot.webm', durationSeconds: 300, loudnessLufs: -12, truePeakDb: 0}],
  });
  assert.equal(media.preload, 'metadata');
  await audio.play();
  assert.deepEqual(connected, [trackGain, fade, master, context.destination]);
  assert.ok(Math.abs(trackGain.events.at(-1)[1] - Math.pow(10, -6 / 20)) < 1e-6);
  assert.deepEqual(fade.events.at(-1), ['ramp', 1, 0.14]);

  context.currentTime = 0.5;
  audio.pause();
  assert.equal(audio.status(), 'paused');
  assert.equal(media.paused, false);
  assert.deepEqual(fade.events.at(-1), ['ramp', 0, 0.62]);
  tick(125);
  assert.equal(media.paused, true);
  assert.equal(context.suspendCalls, 1);

  await audio.play();
  assert.equal(context.resumeCalls, 2);
});

test('a quick resume continues the current envelope and cancels the pending pause', async () => {
  const {audio, fade, context, media, tick} = setup();
  await audio.play();
  context.currentTime = 0.5;
  audio.pause();
  const pauseCalls = media.pauseCalls;
  context.currentTime = 0.56;
  await audio.play();
  const [, resumeValue] = fade.events.at(-2);
  assert.ok(Math.abs(resumeValue - 0.5) < 1e-10);
  const [operation, target, end] = fade.events.at(-1);
  assert.equal(operation, 'ramp');
  assert.equal(target, 1);
  assert.ok(Math.abs(end - 0.7) < 1e-10);
  tick(150);
  assert.equal(media.pauseCalls, pauseCalls);
  assert.equal(audio.status(), 'playing');
});

test('changing the master volume leaves the exponential countdown fade and next play level intact', async () => {
  const {audio, fade, master, context, media, tick} = setup();
  await audio.play();
  context.currentTime = 1;
  audio.fadeOut();
  assert.equal(audio.status(), 'fading');
  const scheduledFade = fade.events.at(-1);
  assert.equal(scheduledFade[0], 'target');
  assert.equal(scheduledFade[1], 0);
  assert.equal(scheduledFade[2], 1);
  assert.ok(scheduledFade[3] > 0 && scheduledFade[3] <= 0.6);

  context.currentTime = 1.2;
  audio.setLevel(0.5);
  assert.deepEqual(master.events.at(-1), ['target', 0.25, 1.2, 0.015]);
  assert.deepEqual(fade.events.at(-1), scheduledFade);

  context.currentTime = 3.2;
  tick(2050);
  assert.equal(media.paused, true);
  assert.equal(audio.status(), 'paused');
  await audio.play();
  assert.deepEqual(master.events.at(-1), ['set', 0.25, 3.2]);
});

test('resuming during an exponential countdown fade continues smoothly from current gain', async () => {
  const {audio, fade, context, tick} = setup();
  await audio.play();
  context.currentTime = 1;
  audio.fadeOut();
  context.currentTime = 1.4; // 1 tau (0.4s = 2.0s / 5) -> gain = e^-1
  await audio.play();
  const [, resumedValue] = fade.events.at(-2);
  assert.ok(Math.abs(resumedValue - Math.exp(-1)) < 1e-6);
  const [op, target, end] = fade.events.at(-1);
  assert.equal(op, 'ramp');
  assert.equal(target, 1);
  assert.ok(Math.abs(end - 1.54) < 1e-6);
  tick(2100);
  assert.equal(audio.status(), 'playing');
});

test('a 45-second sleep fade keeps playing quietly until its requested duration elapses', async () => {
  const {audio, fade, context, media, tick} = setup();
  await audio.play();
  context.currentTime = 1;
  audio.fadeOut({seconds: 45});
  assert.equal(audio.status(), 'fading');
  assert.deepEqual(fade.events.at(-1), ['target', 0, 1, 9]);

  tick(44_999);
  assert.equal(media.paused, false);
  assert.equal(audio.status(), 'fading');
  tick(1);
  assert.equal(media.paused, true);
  assert.equal(audio.status(), 'paused');
});

test('a chime can play from paused through the master gain, then suspend without starting media', async () => {
  const {audio, media, context, master, connected, oscillators} = setup({initialTracks: null});
  audio.setLevel(0.5);
  assert.equal(await audio.playSoftChime(), true);
  assert.equal(media.playCalls, 0);
  assert.equal(audio.status(), 'paused');
  assert.equal(context.state, 'running');
  assert.deepEqual(master.events.at(-1), ['set', 0.25, 0]);
  assert.equal(connected.filter((node) => node === master).length, 4);
  assert.deepEqual(oscillators.map((oscillator) => oscillator.stopTime), [2.2, 2.2, 2.2]);
  for (const oscillator of oscillators) {
    assert.deepEqual(oscillator.destination.events.at(-1), ['exponential', 0.0001, 2.2]);
  }

  oscillators[0].onended();
  assert.equal(context.state, 'suspended');
  assert.ok(oscillators.every((oscillator) => oscillator.destination === null));
});

test('a blocked chime settles promptly and a late context resume stays silent', async () => {
  const {audio, context, oscillators, tick} = setup({initialTracks: null});
  const pending = Promise.withResolvers();
  context.resume = () => pending.promise;
  const chime = audio.playSoftChime();
  tick(500);
  const result = await Promise.race([chime, new Promise((resolve) => setImmediate(() => resolve('pending')))]);
  assert.equal(result, false);

  context.state = 'running';
  pending.resolve();
  await flushMicrotasks();
  assert.equal(oscillators.length, 0);
  assert.equal(context.state, 'suspended');
});

test('arming attempts resume within the gesture and releases an idle context until the chime', async () => {
  const {audio, media, context, oscillators} = setup({initialTracks: null});
  const armed = audio.armChime();
  assert.equal(context.resumeCalls, 1);
  assert.equal(await armed, true);
  assert.equal(context.state, 'suspended');
  assert.equal(oscillators.length, 0);
  assert.equal(media.playCalls, 0);

  assert.equal(await audio.playSoftChime(), true);
  assert.equal(context.resumeCalls, 2);
  oscillators[0].onended();
  assert.equal(context.state, 'suspended');
});

test('a chime started while media suspension is pending resumes after it', async () => {
  const {audio, context, oscillators, tick} = setup();
  await audio.play();
  const pending = Promise.withResolvers();
  const suspend = context.suspend;
  const resume = context.resume;
  context.suspend = () => pending.promise.then(suspend);
  context.resume = () => pending.promise.then(resume);
  audio.pause();
  tick(120);

  const chime = audio.playSoftChime();
  await flushMicrotasks();
  assert.equal(oscillators.length, 0);
  pending.resolve();
  assert.equal(await chime, true);
  assert.equal(context.state, 'running');
  oscillators[0].onended();
});

test('an interrupted chime releases the graph even when no ended event arrives', async () => {
  const {audio, context, oscillators, tick} = setup({initialTracks: null});
  assert.equal(await audio.playSoftChime(), true);
  context.state = 'interrupted';
  tick(2700);
  assert.equal(context.state, 'suspended');
  assert.ok(oscillators.every((oscillator) => oscillator.destination === null));
});

test('a muted chime does not start or wake the context', async () => {
  const {audio, context, oscillators} = setup({initialTracks: null});
  audio.setLevel(0);
  assert.equal(await audio.playSoftChime(), false);
  assert.equal(context.resumeCalls, 0);
  assert.equal(oscillators.length, 0);
});

test('when the countdown fade ends before the chime, media stops but the chime can finish', async () => {
  const {audio, context, media, oscillators, tick} = setup();
  await audio.play();
  audio.fadeOut();
  assert.equal(await audio.playSoftChime(), true);
  tick(2000);
  assert.equal(media.paused, true);
  assert.equal(context.state, 'running');

  oscillators[0].onended();
  assert.equal(context.state, 'suspended');
});

test('adjusting volume while paused/suspended snaps master gain cleanly before next play', async () => {
  const {audio, master, context, tick} = setup();
  await audio.play();
  context.currentTime = 5;
  audio.pause();
  tick(130);
  assert.equal(context.state, 'suspended');

  const eventsBefore = master.events.length;
  audio.setLevel(0);
  const afterMute = master.events.slice(eventsBefore);
  assert.deepEqual(afterMute, [
    ['cancel', 5],
    ['set', 0, 5],
  ]);

  await audio.play();
  assert.deepEqual(master.events.at(-1), ['set', 0, 5]);
});

test('replacing or clearing the playlist stops a fade immediately and releases media resource', async () => {
  const {audio, media, tick} = setup();
  await audio.play();
  audio.pause();
  audio.setTracks(['/audio/new.wav']);
  assert.equal(media.paused, true);
  assert.equal(media.src, '/audio/new.wav');
  await audio.play();
  tick(150);
  assert.equal(media.paused, false);

  const loadsBefore = media.loadCalls;
  audio.setTracks([]);
  assert.equal(media.src, undefined);
  assert.equal(media.loadCalls, loadsBefore + 1);
});

test('setTracks starts with a fresh track even when the shuffle would put a recent track first', async () => {
  const {audio, media} = setup({initialTracks: null, random: () => 0.99});
  audio.setTracks(
    [{id: 'recent', url: '/audio/a.webm'}, {id: 'fresh', url: '/audio/b.webm'}],
    {recentIds: ['recent']},
  );
  await audio.play();
  assert.equal(media.src, '/audio/b.webm');
});

test('shuffleQueue avoids repeating the immediately preceding track at cycle boundary', () => {
  const items = [{url: '/audio/a.webm'}, {url: '/audio/b.webm'}, {url: '/audio/c.webm'}];
  const shuffled = shuffleQueue(items, {avoidFirst: items[0], random: () => 0.99});
  assert.equal(shuffled.length, 3);
  assert.notEqual(shuffled[0].url, '/audio/a.webm');
  assert.deepEqual(
    shuffled.map((item) => item.url).sort(),
    ['/audio/a.webm', '/audio/b.webm', '/audio/c.webm'],
  );
});

test('shuffleQueue puts shuffled fresh tracks before shuffled recent tracks', () => {
  const items = [
    {id: 'a', url: '/audio/a.webm'}, '/audio/b.webm',
    {id: 'c', url: '/audio/c.webm'}, '/audio/d.webm',
  ];
  const shuffled = shuffleQueue(items, {recentIds: ['a', '/audio/b.webm'], random: () => 0});
  assert.deepEqual(shuffled, [items[3], items[2], items[1], items[0]]);
});

test('pickStartOffsetSeconds starts short tracks at 0 and picks a safe random offset for long mixes', () => {
  assert.equal(pickStartOffsetSeconds(null, () => 0.5), 0);
  assert.equal(pickStartOffsetSeconds(221, () => 0.5), 0);
  assert.equal(pickStartOffsetSeconds(899, () => 0.9), 0);
  assert.equal(pickStartOffsetSeconds(3600, () => 0.5), 1350);
  assert.equal(pickStartOffsetSeconds(36000, () => 0.999), 26973);
});

test('long-mix offsets are at least 30s and below the existing 75% upper limit', () => {
  assert.equal(pickStartOffsetSeconds(900, () => 0), 30);
  assert.equal(pickStartOffsetSeconds(900, () => -1), 30);
  assert.equal(pickStartOffsetSeconds(900, () => NaN), 30);
  assert.equal(pickStartOffsetSeconds(901, () => 1), 674);
});

test('shouldAdvanceNearEof triggers 2 seconds before EOF only on tracks longer than 10s', () => {
  assert.equal(shouldAdvanceNearEof(8.5, 9), false);
  assert.equal(shouldAdvanceNearEof(3597.9, 3600), false);
  assert.equal(shouldAdvanceNearEof(3598, 3600), true);
  assert.equal(shouldAdvanceNearEof(3599.5, 3600), true);
});

test('long tracks seek synchronously before media.play when metadata is ready and resume without re-seeking', async () => {
  const {audio, media, tick} = setup({
    random: () => 0.5,
    initialTracks: [{id: 'long1', url: '/audio/long1.webm', durationSeconds: 3600}],
  });
  media.readyState = 1;
  media.duration = 3600;
  await audio.play();
  assert.equal(media.playStartTimes[0], 1350);
  assert.equal(media.currentTime, 1350);

  media.currentTime = 1400;
  audio.pause();
  tick(150);
  await audio.play();
  assert.equal(media.currentTime, 1400);
});

test('a long mix listed with the wrong duration does not seek past the actual media', async () => {
  const {audio, media} = setup({
    initialTracks: [{id: 'long', url: '/audio/long.webm', durationSeconds: 900}],
  });
  media.duration = 8;
  await audio.play();
  assert.equal(media.playStartTimes[0], 0);
});

test('pausing before loadedmetadata preserves pendingStartOffset for the next play', async () => {
  const {audio, media, tick} = setup({
    random: () => 0.5,
    initialTracks: [{id: 'long1', url: '/audio/long1.webm', durationSeconds: 3600}],
  });
  media.readyState = 0;
  media.duration = NaN;

  const firstPlay = audio.play();
  await flushMicrotasks();
  audio.pause();
  tick(150);
  await firstPlay;
  assert.equal(media.currentTime, 0);

  media.readyState = 1;
  media.duration = 3600;
  await audio.play();
  assert.equal(media.currentTime, 1350);
});

test('EOF safety guard advances smoothly to the next track before reaching the final 2 seconds', async () => {
  const {audio, media, tick} = setup({
    random: () => 0.99,
    initialTracks: [
      {id: 'a', url: '/audio/a.webm', durationSeconds: 3600},
      {id: 'b', url: '/audio/b.webm', durationSeconds: 300},
    ],
  });
  media.duration = 3600;
  const firstSrc = media.src;
  await audio.play();
  media.currentTime = 3598.2;
  media.dispatchEvent(new Event('timeupdate'));
  tick(130);
  await flushMicrotasks();
  assert.notEqual(media.src, firstSrc);
  assert.equal(audio.status(), 'playing');
});

test('natural ended event resets fade to 0 before starting and seeking the next track', async () => {
  const {audio, media, fade} = setup({
    random: () => 0.5,
    initialTracks: [
      {id: 'short', url: '/audio/short.webm', durationSeconds: 8},
      {id: 'long', url: '/audio/long.webm', durationSeconds: 3600},
    ],
  });
  await audio.play();
  media.readyState = 0;
  media.duration = 3600;
  const eventsBefore = fade.events.length;

  media.dispatchEvent(new Event('ended'));
  await flushMicrotasks();

  const afterEvents = fade.events.slice(eventsBefore);
  assert.ok(afterEvents.some(([op, val]) => op === 'set' && val === 0));
  assert.equal(afterEvents.some(([op, val]) => op === 'ramp' && val === 1), false);

  media.readyState = 1;
  media.dispatchEvent(new Event('loadedmetadata'));
  await flushMicrotasks();
  assert.deepEqual(fade.events.at(-1), ['ramp', 1, 0.14]);
});

test('switching category preserves playback when playing and stays paused when paused', async () => {
  const {audio, media, tick} = setup({
    initialTracks: [{id: 'a', url: '/audio/a.webm', durationSeconds: 300}],
  });
  audio.setTracks([{id: 'b', url: '/audio/b.webm', durationSeconds: 300}], {preservePlayback: true});
  assert.equal(audio.status(), 'paused');
  assert.equal(media.src, '/audio/b.webm');
  assert.equal(media.paused, true);

  await audio.play();
  assert.equal(audio.status(), 'playing');
  audio.setTracks([{id: 'c', url: '/audio/c.webm', durationSeconds: 300}], {preservePlayback: true});
  tick(130);
  await flushMicrotasks();
  assert.equal(media.src, '/audio/c.webm');
  assert.equal(audio.status(), 'playing');
  assert.equal(media.paused, false);
});

test('a single track error resets fade and auto-skips to the next track without halting playback', async () => {
  let errors = 0;
  const {audio, media, fade} = setup({
    random: () => 0.99,
    onError: () => { errors += 1; },
    initialTracks: [
      {id: 'bad', url: '/audio/bad.webm', durationSeconds: 300},
      {id: 'good', url: '/audio/good.webm', durationSeconds: 300},
    ],
  });
  const firstSrc = media.src;
  await audio.play();
  const eventsBefore = fade.events.length;
  media.dispatchEvent(new Event('error'));
  await flushMicrotasks();
  assert.notEqual(media.src, firstSrc);
  assert.equal(audio.status(), 'playing');
  assert.equal(errors, 0);
  assert.ok(fade.events.slice(eventsBefore).some(([op, val]) => op === 'set' && val === 0));
});

test('NotAllowedError stops immediately without retrying every track in the category', async () => {
  let errors = 0;
  const {audio, media} = setup({
    onError: () => { errors += 1; },
    initialTracks: [
      {id: 'a', url: '/audio/a.webm', durationSeconds: 300},
      {id: 'b', url: '/audio/b.webm', durationSeconds: 300},
      {id: 'c', url: '/audio/c.webm', durationSeconds: 300},
    ],
  });
  media.play = async () => {
    media.playCalls += 1;
    throw Object.assign(new Error('Autoplay blocked'), {name: 'NotAllowedError'});
  };
  await audio.play();
  await flushMicrotasks();
  assert.equal(media.playCalls, 1);
  assert.equal(errors, 1);
  assert.equal(audio.status(), 'paused');
});

test('all tracks failing reports one error and resets cleanly for a later retry', async () => {
  let errors = 0;
  const {audio, media} = setup({
    random: () => 0.99,
    onError: () => { errors += 1; },
    initialTracks: [
      {id: 'bad1', url: '/audio/bad1.webm', durationSeconds: 300},
      {id: 'bad2', url: '/audio/bad2.webm', durationSeconds: 300},
    ],
  });
  let shouldFail = true;
  media.play = async () => {
    media.playCalls += 1;
    if (shouldFail) throw new Error('Decode failed');
    media.paused = false;
  };
  await audio.play();
  await flushMicrotasks();
  assert.equal(errors, 1);
  assert.equal(audio.status(), 'paused');

  shouldFail = false;
  await audio.play();
  assert.equal(audio.status(), 'playing');
  assert.equal(errors, 1);
});

test('fade-in waits for seeked event when long-mix start offset triggers seeking', async () => {
  const {audio, media, fade} = setup({
    random: () => 0.5,
    initialTracks: [{id: 'long1', url: '/audio/long1.webm', durationSeconds: 3600}],
  });
  media.duration = 3600;
  let storedTime = 0;
  Object.defineProperty(media, 'currentTime', {
    get: () => storedTime,
    set: (value) => {
      storedTime = value;
      if (value > 0) media.seeking = true;
    },
  });

  const playPromise = audio.play();
  await flushMicrotasks();
  assert.equal(storedTime, 1350);
  assert.equal(fade.events.some(([op, target]) => op === 'ramp' && target === 1), false);

  media.seeking = false;
  media.dispatchEvent(new Event('seeked'));
  await playPromise;
  assert.deepEqual(fade.events.at(-1), ['ramp', 1, 0.14]);
});

test('switching category and pausing mid-crossfade still commits the newly selected category', async () => {
  const {audio, media, tick} = setup({
    initialTracks: [{id: 'a', url: '/audio/a.webm', durationSeconds: 300}],
  });
  await audio.play();
  audio.setTracks([{id: 'b', url: '/audio/b.webm', durationSeconds: 300}], {preservePlayback: true});
  audio.pause();
  tick(130);
  await flushMicrotasks();
  assert.equal(audio.status(), 'paused');
  assert.equal(media.src, '/audio/b.webm');

  await audio.play();
  assert.equal(audio.status(), 'playing');
  assert.equal(media.src, '/audio/b.webm');
});

test('internal pause event during track transition does not cancel playback', async () => {
  const {audio, media, tick} = setup({
    initialTracks: [{id: 'a', url: '/audio/a.webm', durationSeconds: 300}],
  });
  media.pause = () => {
    media.paused = true;
    media.pauseCalls += 1;
    media.dispatchEvent(new Event('pause'));
  };
  await audio.play();
  audio.setTracks([{id: 'b', url: '/audio/b.webm', durationSeconds: 300}], {preservePlayback: true});
  tick(130);
  await flushMicrotasks();
  assert.equal(media.src, '/audio/b.webm');
  assert.equal(audio.status(), 'playing');
  assert.equal(media.paused, false);
});
