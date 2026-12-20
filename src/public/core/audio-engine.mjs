const CUE_PROFILES = {
  start: {"soft-bell": [523.25, 0.22], chime: [659.25, 0.28], beep: [880, 0.12]},
  pause: {"soft-bell": [392.0, 0.18], chime: [440.0, 0.18], beep: [440, 0.1]},
  finish: {"soft-bell": [783.99, 0.4], chime: [880.0, 0.45], beep: [1046.5, 0.2]},
  break: {"soft-bell": [587.33, 0.3], chime: [523.25, 0.32], beep: [660, 0.15]},
  tick: {"soft-bell": [1200, 0.03], chime: [1000, 0.03], beep: [1100, 0.03]},
};

const clamp01 = value => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0.4;
};

function fillNoiseBuffer(channel, mode) {
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < channel.length; i++) {
    const white = Math.random() * 2 - 1;
    if (mode === "white") {
      channel[i] = white * 0.4;
    } else {
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      channel[i] = (b0 + b1 + b2 + white * 0.18) * 0.45;
    }
  }
}

export function createAudioEngine({
  AudioContextCtor = globalThis.AudioContext ?? globalThis.webkitAudioContext ?? null,
} = {}) {
  let ctx = null;
  let muted = false;
  let ambientSource = null;
  let ambientGain = null;
  let ambientMode = "off";

  function ensureContext() {
    if (!AudioContextCtor) return null;
    if (!ctx) {
      try { ctx = new AudioContextCtor(); }
      catch { return null; }
    }
    return ctx;
  }

  function stopAmbient() {
    if (ambientSource) {
      try { ambientSource.stop(); ambientSource.disconnect?.(); } catch {}
      ambientSource = null;
    }
    if (ambientGain) {
      try { ambientGain.disconnect?.(); } catch {}
      ambientGain = null;
    }
    ambientMode = "off";
  }

  function playCue(eventName, {cueSound = "soft-bell", cueVolume = 0.4} = {}) {
    if (muted || cueSound === "off") return false;
    const profile = CUE_PROFILES[eventName]?.[cueSound];
    if (!profile) return false;
    const audio = ensureContext();
    if (!audio) return false;
    const [freq, dur] = profile;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = cueSound === "beep" ? "square" : "sine";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(clamp01(cueVolume), audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + dur);
    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start(audio.currentTime);
    osc.stop(audio.currentTime + dur);
    return true;
  }

  function setAmbient(mode, {ambientVolume = 0.25} = {}) {
    const normalized = ["off", "white", "pink", "rain"].includes(mode) ? mode : "off";
    if (normalized === "off" || muted) {
      stopAmbient();
      return false;
    }
    const audio = ensureContext();
    if (!audio) return false;
    stopAmbient();
    const size = Math.max(1024, Math.min(audio.sampleRate * 2, 96000));
    const buffer = audio.createBuffer(1, size, audio.sampleRate);
    fillNoiseBuffer(buffer.getChannelData(0), normalized);
    const source = audio.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const gain = audio.createGain();
    gain.gain.setValueAtTime(clamp01(ambientVolume), audio.currentTime);
    if (normalized === "rain" && typeof audio.createBiquadFilter === "function") {
      const filter = audio.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 900;
      source.connect(filter);
      filter.connect(gain);
    } else {
      source.connect(gain);
    }
    gain.connect(audio.destination);
    source.start();
    ambientSource = source;
    ambientGain = gain;
    ambientMode = normalized;
    return true;
  }

  return {
    playCue,
    setAmbient,
    setMuted(value) {
      muted = Boolean(value);
      if (muted) stopAmbient();
    },
    get state() { return {muted, ambientMode, active: Boolean(ambientSource)}; },
    dispose() {
      stopAmbient();
      if (ctx) {
        try { void ctx.close?.(); } catch {}
        ctx = null;
      }
    },
  };
}
