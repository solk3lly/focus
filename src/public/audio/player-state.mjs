import {MAX_COUNTDOWN_MINUTES, MIN_COUNTDOWN_MINUTES} from '../core/durations.mjs';

const DEFAULT_AUDIBLE_VOLUME = 75;
const MIN_AUDIBLE_VOLUME = 5;
const MIN_CLOCK_TICK_MS = 50;
const CLOCK_BOUNDARY_BUFFER_MS = 15;

export const DEFAULT_PRESETS = Object.freeze([15, 25, 45, 60]);
export const ROUTINE_LIMIT = 3;

export function readPreference(key, fallback = null, storage) {
  try {
    const value = (storage === undefined ? globalThis.localStorage : storage)?.getItem(key);
    return value === null || value === undefined ? fallback : value;
  } catch {
    return fallback;
  }
}

export function writePreference(key, value, storage) {
  try {
    (storage === undefined ? globalThis.localStorage : storage)?.setItem(key, String(value));
  } catch {
    // Ignore storage errors in restricted browsing contexts.
  }
}

export function readJSONPreference(key, fallback) {
  try {
    const stored = readPreference(key);
    return stored === null ? fallback : JSON.parse(stored);
  } catch {
    return fallback;
  }
}

export function isCountdownDuration(minutes) {
  return Number.isSafeInteger(minutes) && minutes >= MIN_COUNTDOWN_MINUTES && minutes <= MAX_COUNTDOWN_MINUTES;
}

export function normalizePresets(values, fallback = [...DEFAULT_PRESETS]) {
  if (!Array.isArray(values) || values.length !== 4) return fallback;
  if (new Set(values).size !== 4 || ![...values].every(isCountdownDuration)) return fallback;
  return [...values].sort((first, second) => first - second);
}

export function normalizeEndAction(value, fallback = 'fade') {
  return ['fade', 'sleep-fade', 'keep-playing'].includes(value) ? value : fallback;
}

export function normalizeDeckMode(value) {
  return value === 'zen' ? 'zen' : 'full';
}

export function normalizeRoutines(values) {
  if (!Array.isArray(values)) return [];
  const routines = [];
  const usedIds = new Set();
  for (const value of values) {
    if (!value || typeof value !== 'object') continue;
    const {id, name, categoryId, clockMode, durationMinutes, volume, endAction, autoStart} = value;
    const label = typeof name === 'string' ? name.trim() : '';
    if (!label || label.length > 20 || typeof id !== 'string' || !id.trim() || usedIds.has(id)) continue;
    if (categoryId !== null && (typeof categoryId !== 'string' || !categoryId)) continue;
    if (!['countdown', 'stopwatch'].includes(clockMode) || !isCountdownDuration(durationMinutes)) continue;
    if (!Number.isInteger(volume) || volume < 0 || volume > 100) continue;
    if (!normalizeEndAction(endAction, null) || typeof autoStart !== 'boolean') continue;

    routines.push({id, name: label, categoryId, clockMode, durationMinutes, volume, endAction, autoStart});
    usedIds.add(id);
    if (routines.length === ROUTINE_LIMIT) break;
  }
  return routines;
}

export function recentTrackIds(recent, categoryId) {
  const entries = recent && typeof recent === 'object' && Object.hasOwn(recent, categoryId) ? recent[categoryId] : null;
  return Array.isArray(entries) ? entries.filter((id) => typeof id === 'string' && id) : [];
}

export function recordRecentTrack(recent, categoryId, trackId, categorySize) {
  const list = recent && typeof recent === 'object' && !Array.isArray(recent) ? recent : {};
  const size = Math.min(Math.floor(categorySize / 2), 4);
  if (!categoryId || !trackId || !(size > 0)) return list;
  const ids = recentTrackIds(list, categoryId);
  return {...list, [categoryId]: [...new Set([trackId, ...ids])].slice(0, size)};
}

function clampVolume(raw) {
  if (raw === null || raw === undefined || (typeof raw === 'string' && raw.trim() === '')) {
    return DEFAULT_AUDIBLE_VOLUME;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return DEFAULT_AUDIBLE_VOLUME;
  return Math.round(Math.min(100, Math.max(0, parsed)));
}

export function createVolumeState({
  initial = DEFAULT_AUDIBLE_VOLUME,
  minAudible = MIN_AUDIBLE_VOLUME,
} = {}) {
  let value = clampVolume(initial);
  let lastAudible = value >= minAudible ? value : DEFAULT_AUDIBLE_VOLUME;

  function set(next) {
    value = clampVolume(next);
    if (value >= minAudible) lastAudible = value;
    return value;
  }

  function toggleMute() {
    if (value === 0) {
      value = lastAudible;
    } else {
      if (value >= minAudible) lastAudible = value;
      value = 0;
    }
    return value;
  }

  function step(delta) {
    return set(value + delta);
  }

  function read() {
    return {value, muted: value === 0, lastAudible};
  }

  return {set, toggleMute, step, read};
}

export function parseAudioCatalog(data) {
  const rawCategories = Array.isArray(data?.categories) ? data.categories : [];
  const categories = rawCategories
    .filter(
      (category) =>
        category &&
        typeof category.id === 'string' &&
        typeof category.label === 'string' &&
        Array.isArray(category.tracks),
    )
    .map((category) => ({
      id: category.id,
      label: category.label,
      tracks: category.tracks.filter((entry) => entry && typeof entry.url === 'string' && entry.url),
    }))
    .filter((category) => category.tracks.length > 0);

  const flatTracks = Array.isArray(data?.tracks)
    ? data.tracks.filter((entry) => entry && typeof entry.url === 'string' && entry.url)
    : [];

  return {
    defaultCategory: typeof data?.defaultCategory === 'string' ? data.defaultCategory : null,
    categories,
    tracks: flatTracks,
  };
}

export function parseStaticManifest(manifest) {
  const names = Array.isArray(manifest?.tracks) ? manifest.tracks : [];
  return names
    .filter((name) => typeof name === 'string' && name.length > 0)
    .map((name) => ({id: name, url: `/audio/${encodeURIComponent(name)}`}));
}

export function pickInitialCategoryId({categories, savedId, defaultId}) {
  if (!Array.isArray(categories) || categories.length === 0) return null;
  if (savedId && categories.some((category) => category.id === savedId)) return savedId;
  if (defaultId && categories.some((category) => category.id === defaultId)) return defaultId;
  return categories[0].id;
}

export function nextClockTickDelayMs({mode, elapsedMs, durationMs}) {
  let untilBoundary;
  if (mode === 'countdown' && Number.isFinite(durationMs)) {
    const remaining = Math.max(0, durationMs - elapsedMs);
    const mod = remaining % 1000;
    untilBoundary = mod === 0 ? 1000 : mod;
  } else {
    const mod = Math.max(0, elapsedMs) % 1000;
    untilBoundary = 1000 - mod;
  }
  return Math.max(MIN_CLOCK_TICK_MS, Math.ceil(untilBoundary) + CLOCK_BOUNDARY_BUFFER_MS);
}
