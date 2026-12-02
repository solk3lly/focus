const PLAY_FADE_SECONDS = 0.14;
const PAUSE_FADE_SECONDS = 0.12;
const COUNTDOWN_FADE_SECONDS = 2.0;
const MAX_FADE_SECONDS = 2_147_483.647; // Maximum setTimeout delay in seconds.
const VOLUME_TIME_CONSTANT = 0.015;
const TARGET_LUFS = -18;
const MAX_TRUE_PEAK_DB = -1.5;
const MIN_TRACK_GAIN_DB = -24;
const MAX_TRACK_GAIN_DB = 12;
const LONG_MIX_THRESHOLD_SECONDS = 900;
const MIN_START_OFFSET_SECONDS = 30;
const MAX_START_OFFSET_FRACTION = 0.75;
const EOF_GUARD_SECONDS = 2;
const EOF_MIN_DURATION_SECONDS = 10;
const METADATA_WAIT_MS = 4000;
const SEEK_WAIT_MS = 2500;
const CHIME_SECONDS = 2.2;
const CHIME_RESUME_TIMEOUT_MS = 500;
const CHIME_PARTIALS = [[392, 0.06], [784, 0.018], [1176, 0.008]];

export function levelToGain(level) {
  if (!Number.isFinite(level)) return 0;
  return Math.pow(Math.max(0, Math.min(1, level)), 2);
}

export function computeTrackGain(track) {
  if (!track || !Number.isFinite(track.loudnessLufs)) return 1;
  let gainDb = TARGET_LUFS - track.loudnessLufs;
  if (Number.isFinite(track.truePeakDb)) {
    gainDb = Math.min(gainDb, MAX_TRUE_PEAK_DB - track.truePeakDb);
  }
  gainDb = Math.max(MIN_TRACK_GAIN_DB, Math.min(MAX_TRACK_GAIN_DB, gainDb));
  return Math.pow(10, gainDb / 20);
}

export function normalizeTrack(entry) {
  if (typeof entry === 'string') {
    return {
      id: entry,
      url: entry,
      title: '',
      author: '',
      durationSeconds: null,
      loudnessLufs: null,
      truePeakDb: null,
    };
  }
  if (!entry || typeof entry !== 'object' || typeof entry.url !== 'string' || !entry.url) {
    return null;
  }
  return {
    id: typeof entry.id === 'string' ? entry.id : entry.url,
    url: entry.url,
    title: typeof entry.title === 'string' ? entry.title : '',
    author: typeof entry.author === 'string' ? entry.author : '',
    durationSeconds: Number.isFinite(entry.durationSeconds) && entry.durationSeconds > 0
      ? entry.durationSeconds
      : null,
    loudnessLufs: Number.isFinite(entry.loudnessLufs) ? entry.loudnessLufs : null,
    truePeakDb: Number.isFinite(entry.truePeakDb) ? entry.truePeakDb : null,
  };
}

function shuffleInPlace(list, random) {
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.max(0, Math.min(0.9999999999, random())) * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
}

function avoidImmediateRepeat(list, freshCount, avoidFirst, random) {
  if (list.length <= 1 || avoidFirst === null) return;
  const urlOf = item => typeof item === 'string' ? item : item?.url;
  const avoidUrl = urlOf(avoidFirst);
  if (!avoidUrl || urlOf(list[0]) !== avoidUrl) return;
  const preferredEnd = freshCount || list.length;
  const alternatives = [];
  for (let i = 1; i < list.length; i += 1) {
    if (i === preferredEnd && alternatives.length) break;
    if (urlOf(list[i]) !== avoidUrl) alternatives.push(i);
  }
  if (!alternatives.length) return;
  const choice = Math.floor(Math.max(0, Math.min(0.9999999999, random())) * alternatives.length);
  const swapIndex = alternatives[choice];
  if (swapIndex < preferredEnd) [list[0], list[swapIndex]] = [list[swapIndex], list[0]];
  else list.unshift(...list.splice(swapIndex, 1));
}

export function shuffleQueue(items, {avoidFirst = null, recentIds = [], random = Math.random} = {}) {
  const recentSet = new Set(recentIds);
  const fresh = [];
  const recent = [];
  for (const item of items) {
    const id = typeof item === 'string' ? item : item?.id ?? item?.url;
    (recentSet.has(id) ? recent : fresh).push(item);
  }
  shuffleInPlace(fresh, random);
  shuffleInPlace(recent, random);
  const list = [...fresh, ...recent];
  avoidImmediateRepeat(list, fresh.length, avoidFirst, random);
  return list;
}

export function pickStartOffsetSeconds(durationSeconds, random = Math.random) {
  if (!Number.isFinite(durationSeconds) || durationSeconds < LONG_MIX_THRESHOLD_SECONDS) {
    return 0;
  }
  const factor = Math.max(0, Math.min(0.9999999999, random())) || 0;
  const upperBound = Math.floor(durationSeconds * MAX_START_OFFSET_FRACTION);
  const sampledOffset = Math.floor(factor * durationSeconds * MAX_START_OFFSET_FRACTION);
  return Math.max(MIN_START_OFFSET_SECONDS, Math.min(upperBound - 1, sampledOffset));
}

export function shouldAdvanceNearEof(currentTime, durationSeconds) {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= EOF_MIN_DURATION_SECONDS) {
    return false;
  }
  if (!Number.isFinite(currentTime) || currentTime < 0) return false;
  return currentTime >= durationSeconds - EOF_GUARD_SECONDS;
}

function createEnvelope(context, parameter) {
  let mode = 'linear';
  let from = 0;
  let to = 0;
  let start = context.currentTime;
  let end = start;
  let tau = 0;
  parameter.setValueAtTime(0, start);

  function currentAt(now) {
    if (mode === 'exponential') {
      return now > start ? to + (from - to) * Math.exp(-(now - start) / tau) : from;
    }
    return now < end ? from + (to - from) * (now - start) / (end - start) : to;
  }

  return (value, seconds = 0, {exponential = false} = {}) => {
    const now = context.currentTime;
    const current = currentAt(now);
    parameter.cancelScheduledValues(now);
    if (!seconds) {
      parameter.setValueAtTime(value, now);
      mode = 'linear';
      from = value;
      to = value;
      start = now;
      end = now;
      return;
    }

    parameter.setValueAtTime(current, now);
    if (exponential) {
      tau = seconds / 5;
      parameter.setTargetAtTime(value, now, tau);
      mode = 'exponential';
      from = current;
      to = value;
      start = now;
      end = Infinity;
      return;
    }

    parameter.linearRampToValueAtTime(value, now + seconds);
    mode = 'linear';
    from = current;
    to = value;
    start = now;
    end = now + seconds;
  };
}

function waitForEvent(target, eventName, timeoutMs, signal, {setTimer, clearTimer}) {
  if (signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimer(timer);
      target.removeEventListener(eventName, finish);
      target.removeEventListener('error', finish);
      signal?.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimer(finish, timeoutMs);
    target.addEventListener(eventName, finish, {once: true});
    target.addEventListener('error', finish, {once: true});
    signal?.addEventListener('abort', finish, {once: true});
  });
}

export function createBackgroundAudio({
  onChange = () => {},
  onError = () => {},
  onPlaybackStarted = () => {},
  random = Math.random,
  createMedia = () => new Audio(),
  createAudioContext = () => new AudioContext(),
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
}) {
  const media = createMedia();
  media.preload = 'metadata';

  let sourceTracks = [];
  let queue = [];
  let queueCategoryId = null;
  let index = 0;
  let level = 0.75;
  let context;
  let trackGainNode;
  let master;
  let fade;
  let activeTimer;
  let inTransition = false;
  let playback = 'paused';
  let playRequest = 0;
  let waitController = null;
  let pendingStartOffset = 0;
  let pendingQueue = null;
  let advancingEof = false;
  let consecutiveErrors = 0;
  let suppressPause = false;
  let chimeActive = false;

  function setPlayback(state) {
    playback = state;
    onChange();
  }

  function applyTrackGain() {
    if (!trackGainNode || !context) return;
    trackGainNode.gain.setValueAtTime(computeTrackGain(currentTrack()), context.currentTime);
  }

  function snapMasterGain() {
    if (!master || !context) return;
    const now = context.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(levelToGain(level), now);
  }

  function setLevel(value) {
    level = value;
    if (!master || !context) return;
    if (context.state === 'suspended') {
      snapMasterGain();
      return;
    }
    master.gain.setTargetAtTime(levelToGain(level), context.currentTime, VOLUME_TIME_CONSTANT);
  }

  function cancelPendingWait() {
    waitController?.abort();
    waitController = null;
  }

  function cancelActiveTimer() {
    clearTimer(activeTimer);
    activeTimer = undefined;
    inTransition = false;
  }

  function invalidatePlayRequest() {
    playRequest += 1;
    cancelPendingWait();
  }

  function scheduleAfterFade(seconds, onComplete, {transition = false, exponential = false} = {}) {
    invalidatePlayRequest();
    cancelActiveTimer();
    inTransition = transition;
    fade?.(0, seconds, {exponential});
    activeTimer = setTimer(() => {
      activeTimer = undefined;
      inTransition = false;
      onComplete();
    }, seconds * 1000);
  }

  function pauseMediaSilently() {
    suppressPause = true;
    try {
      media.pause();
    } finally {
      suppressPause = false;
    }
  }

  function currentTrack() {
    return queue[index] ?? null;
  }

  function loadCurrentTrack({allowRandomOffset = true} = {}) {
    const track = currentTrack();
    advancingEof = false;
    if (!track) {
      pendingStartOffset = 0;
      if (typeof media.removeAttribute === 'function') media.removeAttribute('src');
      else media.src = '';
      if (typeof media.load === 'function') media.load();
      return;
    }
    media.src = track.url;
    const knownLongDuration = track.durationSeconds !== null && track.durationSeconds > EOF_MIN_DURATION_SECONDS;
    media.loop = queue.length === 1 && !knownLongDuration;
    pendingStartOffset = allowRandomOffset ? pickStartOffsetSeconds(track.durationSeconds, random) : 0;
    applyTrackGain();
  }

  function commitPendingTracks() {
    if (!pendingQueue) return false;
    const {tracks, recentIds, categoryId} = pendingQueue;
    pendingQueue = null;
    sourceTracks = tracks;
    queue = shuffleQueue(sourceTracks, {recentIds, random});
    queueCategoryId = categoryId;
    index = 0;
    consecutiveErrors = 0;
    loadCurrentTrack({allowRandomOffset: true});
    return true;
  }

  function stop() {
    invalidatePlayRequest();
    cancelActiveTimer();
    advancingEof = false;
    consecutiveErrors = 0;
    fade?.(0);
    pauseMediaSilently();
    if (!chimeActive) suspendContext();
    commitPendingTracks();
    setPlayback('paused');
  }

  function suspendContext() {
    try {
      void context?.suspend?.()?.catch?.(() => {});
    } catch {
      // Suspension can fail when the browser has disposed of the context.
    }
  }

  function suspendIfIdle() {
    const state = context?.state;
    if (playback === 'paused' && activeTimer === undefined && !chimeActive
      && (state === 'running' || state === 'interrupted')) {
      suspendContext();
    }
  }

  function createAudioGraph() {
    const audioContext = createAudioContext();
    const trackGain = audioContext.createGain();
    const fadeNode = audioContext.createGain();
    const masterGain = audioContext.createGain();
    const fadeEnvelope = createEnvelope(audioContext, fadeNode.gain);
    trackGain.gain.setValueAtTime(computeTrackGain(currentTrack()), audioContext.currentTime);
    masterGain.gain.setValueAtTime(levelToGain(level), audioContext.currentTime);
    audioContext
      .createMediaElementSource(media)
      .connect(trackGain)
      .connect(fadeNode)
      .connect(masterGain)
      .connect(audioContext.destination);
    context = audioContext;
    trackGainNode = trackGain;
    master = masterGain;
    fade = fadeEnvelope;
  }

  function preparePlayback() {
    if (!context) {
      createAudioGraph();
    } else {
      applyTrackGain();
      if (context.state === 'suspended') snapMasterGain();
    }
    return context.resume();
  }

  async function resumeForChime() {
    if (!context) createAudioGraph();
    if (context.state === 'suspended') snapMasterGain();
    let timer;
    let timedOut = false;
    try {
      // Resume even if state still says "running": a prior suspend() may be pending.
      const resume = context.resume().then(() => {
        if (timedOut) suspendIfIdle();
        return context.state === 'running';
      });
      // Autoplay policy can leave resume() pending until a later gesture.
      const timeout = new Promise((resolve) => {
        timer = setTimer(() => {
          timedOut = true;
          resolve(false);
        }, CHIME_RESUME_TIMEOUT_MS);
      });
      return await Promise.race([resume, timeout]);
    } finally {
      clearTimer(timer);
    }
  }

  async function armChime() {
    try {
      return await resumeForChime();
    } catch {
      return false;
    } finally {
      suspendIfIdle();
    }
  }

  function startChimeVoices(start, end) {
    const voices = [];
    for (const [frequency, peak] of CHIME_PARTIALS) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      voices.push({oscillator, gain});
      oscillator.frequency.value = frequency;
      oscillator.connect(gain).connect(master);
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(peak, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);
      oscillator.start(start);
      oscillator.stop(end);
    }
    return voices;
  }

  async function playSoftChime() {
    if (chimeActive || levelToGain(level) === 0) return false;
    chimeActive = true;
    let voices = [];
    let cleanupTimer;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimer(cleanupTimer);
      for (const {oscillator, gain} of voices) { oscillator.disconnect(); gain.disconnect(); }
      chimeActive = false;
      suspendIfIdle();
    };
    let scheduled = false;
    try {
      if (!(await resumeForChime()) || context.state !== 'running' || levelToGain(level) === 0) return false;
      const start = context.currentTime;
      voices = startChimeVoices(start, start + CHIME_SECONDS);
      voices[0].oscillator.onended = finish;
      cleanupTimer = setTimer(finish, (CHIME_SECONDS + 0.5) * 1000);
      scheduled = true;
      return true;
    } catch {
      return false;
    } finally {
      if (!scheduled) finish();
    }
  }

  function applyStartOffsetNow() {
    const offset = pendingStartOffset;
    if (offset <= 0) return;
    const limit = Number.isFinite(media.duration) && media.duration >= 0
      ? Math.max(0, media.duration - EOF_MIN_DURATION_SECONDS)
      : offset;
    const target = Math.min(offset, limit);
    pendingStartOffset = 0;
    if (target > 0) {
      try {
        media.currentTime = target;
      } catch {
        // Ignore seek failures if the browser rejects seeking before full buffering.
      }
    }
  }

  async function applyPendingStartOffset(request, signal) {
    if (pendingStartOffset > 0) {
      if (typeof media.readyState === 'number' && media.readyState < 1) {
        await waitForEvent(media, 'loadedmetadata', METADATA_WAIT_MS, signal, {setTimer, clearTimer});
      }
      if (request !== playRequest) {
        if (playback === 'paused') pauseMediaSilently();
        return;
      }
      applyStartOffsetNow();
    }
    if (request !== playRequest) return;
    if (media.seeking) {
      await waitForEvent(media, 'seeked', SEEK_WAIT_MS, signal, {setTimer, clearTimer});
    }
  }

  function handlePlayCatch(request, error) {
    if (request !== playRequest || error?.name === 'AbortError') return;
    if (error?.name === 'NotAllowedError') { stop(); onError(); return; }
    handlePlaybackFailure();
  }

  async function play() {
    if (pendingQueue) { fade?.(0); pauseMediaSilently(); commitPendingTracks(); }
    if (!queue.length) return;
    cancelActiveTimer();
    invalidatePlayRequest();
    const request = playRequest;
    const controller = new AbortController();
    waitController = controller;
    try {
      if (pendingStartOffset > 0 && typeof media.readyState === 'number' && media.readyState >= 1) applyStartOffsetNow();
      const pendingPlayback = Promise.all([preparePlayback(), media.play()]);
      setPlayback('playing');
      await pendingPlayback;
      if (request !== playRequest) { if (playback === 'paused') pauseMediaSilently(); return; }
      await applyPendingStartOffset(request, controller.signal);
      if (request !== playRequest) return;
      consecutiveErrors = 0;
      fade(1, PLAY_FADE_SECONDS);
      onPlaybackStarted(currentTrack(), queueCategoryId);
    } catch (error) {
      handlePlayCatch(request, error);
    } finally {
      if (waitController === controller) waitController = null;
    }
  }

  function advanceTrack({allowRandomOffset = true} = {}) {
    if (!queue.length) return;
    const previous = currentTrack();
    if (queue.length === 1) {
      loadCurrentTrack({allowRandomOffset: false});
      try {
        media.currentTime = 0;
      } catch {
        // Reloading src resets playback position when seeking is unavailable.
      }
      return;
    }
    if (index + 1 < queue.length) {
      index += 1;
    } else {
      queue = shuffleQueue(sourceTracks, {avoidFirst: previous, random});
      index = 0;
    }
    loadCurrentTrack({allowRandomOffset});
  }

  function handlePlaybackFailure() {
    consecutiveErrors += 1;
    if (queue.length > 1 && consecutiveErrors < queue.length) {
      fade?.(0);
      advanceTrack({allowRandomOffset: true});
      void play();
      return;
    }
    stop();
    onError();
  }

  function transitionToNextTrack() {
    if (playback !== 'playing' || !queue.length) return;
    scheduleAfterFade(
      PAUSE_FADE_SECONDS,
      () => {
        if (playback !== 'playing') return;
        pauseMediaSilently();
        advanceTrack({allowRandomOffset: true});
        void play();
      },
      {transition: true},
    );
  }

  function setTracks(entries, {preservePlayback = false, recentIds = [], categoryId = null} = {}) {
    const normalized = (Array.isArray(entries) ? entries : [])
      .map(normalizeTrack)
      .filter(Boolean);
    const shouldResume = preservePlayback && playback === 'playing' && normalized.length > 0;
    const nextQueue = {tracks: normalized, recentIds: [...(recentIds ?? [])], categoryId};

    if (!shouldResume) {
      pendingQueue = null;
      stop();
      pendingQueue = nextQueue;
      commitPendingTracks();
      return;
    }

    pendingQueue = nextQueue;
    scheduleAfterFade(
      PAUSE_FADE_SECONDS,
      () => {
        if (playback !== 'playing') return;
        pauseMediaSilently();
        commitPendingTracks();
        void play();
      },
      {transition: true},
    );
  }

  function pauseAfterFade(seconds, state, {exponential = false} = {}) {
    scheduleAfterFade(seconds, stop, {exponential});
    setPlayback(state);
  }

  function pause() {
    if (playback !== 'paused') pauseAfterFade(PAUSE_FADE_SECONDS, 'paused');
  }

  function fadeOut({seconds = COUNTDOWN_FADE_SECONDS} = {}) {
    if (playback === 'playing') {
      const duration = Number.isFinite(seconds) && seconds > 0 && seconds <= MAX_FADE_SECONDS
        ? seconds
        : COUNTDOWN_FADE_SECONDS;
      pauseAfterFade(duration, 'fading', {exponential: true});
    }
  }

  media.addEventListener('timeupdate', () => {
    if (playback !== 'playing' || advancingEof || inTransition || !queue.length) return;
    const track = currentTrack();
    const duration = Number.isFinite(media.duration) && media.duration > 0
      ? media.duration
      : track?.durationSeconds;
    if (!shouldAdvanceNearEof(media.currentTime, duration)) return;
    advancingEof = true;
    transitionToNextTrack();
  });

  media.addEventListener('ended', () => {
    if (playback !== 'playing' || advancingEof || inTransition || !queue.length) return;
    advancingEof = true;
    fade?.(0);
    advanceTrack({allowRandomOffset: true});
    void play();
  });

  media.addEventListener('error', () => {
    if (playback === 'paused' || inTransition) return;
    if ('error' in media && media.error === null) return;
    handlePlaybackFailure();
  });

  media.addEventListener('pause', () => {
    if (suppressPause || !media.paused || media.ended || inTransition) return;
    if (playback === 'playing') stop();
  });

  return {
    status: () => playback,
    currentTrack,
    setTracks,
    setLevel,
    play,
    pause,
    stopNow: stop,
    dispose() {
      stop();
      pendingQueue = null;
      sourceTracks = [];
      queue = [];
      loadCurrentTrack({allowRandomOffset: false});
      try { void context?.close?.()?.catch?.(() => {}); } catch {}
    },
    fadeOut,
    armChime,
    playSoftChime,
  };
}
