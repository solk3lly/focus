import {levelToGain} from "./background-audio.mjs";

function fillNoise(channel, kind) {
  let b0 = 0, b1 = 0, b2 = 0, last = 0;
  for (let i = 0; i < channel.length; i++) {
    const white = Math.random() * 2 - 1;
    if (kind === "white") channel[i] = white * 0.14;
    else if (kind === "pink") {
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      channel[i] = (b0 + b1 + b2 + white * 0.1848) * 0.05;
    } else {
      last = (last + 0.02 * white) / 1.02;
      channel[i] = last * 0.45;
    }
  }
}

export function createNoiseEngine({
  onChange = () => {}, createAudioContext = () => new (globalThis.AudioContext ?? globalThis.webkitAudioContext)(),
  setTimer = setTimeout, clearTimer = clearTimeout,
} = {}) {
  let context, source, master, envelope, timer;
  let level = 0.75;
  let playback = "paused";
  let generation = 0;
  let disposed = false;
  function notify() { onChange(); }
  function stopNow() {
    ++generation;
    clearTimer(timer);
    timer = undefined;
    if (source) {
      try { source.stop(); } catch {}
      source.disconnect();
      source = undefined;
    }
    envelope?.disconnect();
    envelope = undefined;
    playback = "paused";
    try { void context?.suspend?.()?.catch?.(() => {}); } catch {}
    notify();
  }
  function setLevel(value) {
    level = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0.75;
    if (master && context) {
      master.gain.cancelScheduledValues(context.currentTime);
      master.gain.setValueAtTime(levelToGain(level), context.currentTime);
    }
  }
  async function play(kind) {
    if (disposed || !["brown", "pink", "white"].includes(kind)) return false;
    stopNow();
    const request = generation;
    try {
      if (!context) {
        context = createAudioContext();
        master = context.createGain();
        master.connect(context.destination);
      }
      setLevel(level);
      await context.resume();
      if (disposed || request !== generation) {
        if (playback === "paused") void context.suspend?.()?.catch?.(() => {});
        return false;
      }
      const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
      fillNoise(buffer.getChannelData(0), kind);
      source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      envelope = context.createGain();
      envelope.gain.setValueAtTime(0, context.currentTime);
      envelope.gain.linearRampToValueAtTime(0.28, context.currentTime + 0.15);
      source.connect(envelope);
      envelope.connect(master);
      source.start();
      playback = "playing";
      notify();
      return true;
    } catch (error) {
      if (request === generation) stopNow();
      throw error;
    }
  }
  function fadeOut({seconds = 2} = {}) {
    if (playback !== "playing" || !envelope) return;
    const duration = Number.isFinite(seconds) && seconds > 0 && seconds <= 45 ? seconds : 2;
    clearTimer(timer);
    const request = generation;
    envelope.gain.cancelScheduledValues(context.currentTime);
    envelope.gain.setValueAtTime(0.28, context.currentTime);
    envelope.gain.exponentialRampToValueAtTime(0.00001, context.currentTime + duration);
    playback = "fading";
    timer = setTimer(() => { if (request === generation) stopNow(); }, duration * 1000);
    notify();
  }
  return {
    play, pause: stopNow, stopNow, setLevel, fadeOut, status: () => playback,
    dispose() { disposed = true; stopNow(); master?.disconnect(); try { void context?.close?.()?.catch?.(() => {}); } catch {} },
  };
}
