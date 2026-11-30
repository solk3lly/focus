const MILLISECONDS_PER_MINUTE = 60_000;
const DEFAULT_COUNTDOWN_MINUTES = 25;
export const MIN_COUNTDOWN_MINUTES = 1;
export const MAX_COUNTDOWN_MINUTES = 720;

export function createSessionClock({now = Date.now, onComplete = () => {}} = {}) {
  let mode = 'countdown';
  let durationMs = DEFAULT_COUNTDOWN_MINUTES * MILLISECONDS_PER_MINUTE;
  let status = 'idle';
  let elapsedAtPause = 0;
  let startedAt = null;

  function reset() {
    elapsedAtPause = 0;
    startedAt = null;
    status = 'idle';
  }

  function setMode(nextMode) {
    if (nextMode !== 'countdown' && nextMode !== 'stopwatch') return false;
    if (mode === nextMode) return true;
    mode = nextMode;
    reset();
    return true;
  }

  function setDuration(minutes) {
    if (!Number.isSafeInteger(minutes)) return false;
    if (minutes < MIN_COUNTDOWN_MINUTES || minutes > MAX_COUNTDOWN_MINUTES) return false;
    durationMs = minutes * MILLISECONDS_PER_MINUTE;
    reset();
    return true;
  }

  function start() {
    if (status === 'running') return;
    if (status === 'finished') reset();
    startedAt = now();
    status = 'running';
  }

  function pause() {
    if (status !== 'running') return;
    const reading = read();
    if (reading.status !== 'running') return;
    elapsedAtPause = reading.elapsedMs;
    startedAt = null;
    status = 'paused';
  }

  function snapshot(elapsedMs) {
    const countdown = mode === 'countdown';
    const seconds = countdown
      ? Math.ceil((durationMs - elapsedMs) / 1000)
      : Math.floor(elapsedMs / 1000);
    return {mode, status, seconds, elapsedMs, durationMs: countdown ? durationMs : null};
  }

  function read() {
    if (startedAt === null) return snapshot(elapsedAtPause);
    const elapsedMs = elapsedAtPause + Math.max(0, now() - startedAt);
    if (mode === 'stopwatch' || elapsedMs < durationMs) {
      return snapshot(elapsedMs);
    }

    elapsedAtPause = durationMs;
    startedAt = null;
    status = 'finished';
    const finished = snapshot(elapsedAtPause);
    onComplete({lateByMs: elapsedMs - durationMs});
    return finished;
  }

  return {setMode, setDuration, start, pause, reset, read};
}

export function formatSessionTime({mode, seconds}) {
  const minutes = Math.floor(seconds / 60);
  const remainder = String(seconds % 60).padStart(2, '0');
  if (minutes < (mode === 'stopwatch' ? 60 : 100)) {
    return `${String(minutes).padStart(2, '0')}:${remainder}`;
  }
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}:${remainder}`;
}

export function formatTabTitle(time, status) {
  switch (status) {
    case 'running': return `${time} | Undertone`;
    case 'paused': return `${time} (Paused) | Undertone`;
    case 'finished': return '00:00 (Done) | Undertone';
    default: return 'Undertone';
  }
}
