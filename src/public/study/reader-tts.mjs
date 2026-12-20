export function createReaderTts({
  speechSynthesis: synth = globalThis.speechSynthesis ?? null,
  UtteranceCtor = globalThis.SpeechSynthesisUtterance ?? null,
} = {}) {
  const supported = Boolean(synth && UtteranceCtor);
  const clamp = (value, min, max, fallback) => {
    const n = Number(value);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  };
  return {
    supported,
    voices() {
      if (!supported) return [];
      try { return Array.from(synth.getVoices?.() ?? []); }
      catch { return []; }
    },
    speak(text, {voice = '', rate = 1, pitch = 1} = {}) {
      if (!supported || typeof text !== 'string' || !text.trim()) return false;
      const utterance = new UtteranceCtor(text);
      utterance.rate = clamp(rate, 0.5, 2.0, 1);
      utterance.pitch = clamp(pitch, 0.5, 2.0, 1);
      if (voice) {
        const match = this.voices().find(v => v.voiceURI === voice || v.name === voice);
        if (match) utterance.voice = match;
      }
      synth.cancel?.();
      synth.speak(utterance);
      return true;
    },
    stop() {
      if (!supported) return;
      try { synth.cancel?.(); } catch {}
    },
  };
}
