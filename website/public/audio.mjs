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

export function createAudio() {
  let context = null;
  let source = null;
  let gain = null;
  let activeKind = "off";

  function ensureContext() {
    const Ctx = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (!Ctx) return null;
    if (!context) context = new Ctx();
    if (context.state === "suspended") void context.resume();
    return context;
  }

  function stopNoise() {
    if (source) {
      try { source.stop(); } catch {}
      source.disconnect();
      source = null;
    }
    if (gain) {
      gain.disconnect();
      gain = null;
    }
    activeKind = "off";
  }

  function setNoise(kind) {
    if (kind === activeKind) return;
    stopNoise();
    if (!kind || kind === "off") return;
    const ctx = ensureContext();
    if (!ctx) return;
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    fillNoise(buffer.getChannelData(0), kind);
    source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    gain = ctx.createGain();
    gain.gain.value = 0.28;
    source.connect(gain);
    gain.connect(ctx.destination);
    source.start();
    activeKind = kind;
  }

  function chime() {
    const ctx = ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(528, now);
    osc.frequency.exponentialRampToValueAtTime(660, now + 0.28);
    env.gain.setValueAtTime(0.001, now);
    env.gain.exponentialRampToValueAtTime(0.16, now + 0.04);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
    osc.connect(env);
    env.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.56);
  }

  return {setNoise, stopNoise, chime, current: () => activeKind};
}
