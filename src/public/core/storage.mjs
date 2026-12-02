// Storage codecs and legacy migration primitives for Focus.
// These functions never delete or rewrite legacy keys. A value read from a
// legacy key is copied once to its canonical key, and only when that copy
// succeeds does the canonical key start winning on later reads.

export const LEGACY_UNDERTONE_LOCAL_KEYS = Object.freeze([
  "undertone.theme",
  "undertone.appearance",
  "undertone.category",
  "undertone.volume",
  "undertone.recentTracks",
  "undertone.clockMode",
  "undertone.clockDuration",
  "undertone.deckMode",
  "undertone.quietActive",
  "undertone.intentionEnabled",
  "undertone.countdownEndAction",
  "undertone.countdownChime",
  "undertone.presets",
  "undertone.routines",
  "undertone.shortcutsEnabled",
  "undertone.intentionPromptBag",
  "undertone.intentionPromptLast",
]);

export const LEGACY_UNDERTONE_SESSION_KEYS = Object.freeze([
  "undertone.intentionText",
]);

function decodeJson(raw) {
  try {
    return {valid: true, value: JSON.parse(raw)};
  } catch {
    return {valid: false};
  }
}

function encodeJson(value) {
  return JSON.stringify(value);
}

function readRaw(storage, key) {
  try {
    const value = storage.getItem(key);
    return value === undefined ? null : value;
  } catch {
    return null;
  }
}

function decodeSafely(decode, raw) {
  try {
    const decoded = decode(raw);
    return decoded && decoded.valid === true ? decoded : {valid: false};
  } catch {
    return {valid: false};
  }
}

function encodeSafely(encode, value) {
  try {
    const encoded = encode(value);
    return typeof encoded === "string" ? encoded : null;
  } catch {
    return null;
  }
}

function copyToCanonical(storage, key, encode, value) {
  const encoded = encodeSafely(encode, value);
  if (encoded === null) return;
  try {
    storage.setItem(key, encoded);
  } catch {
    // A failed copy still returns the validated legacy value to the caller.
  }
}

/**
 * Reads a canonical key, then each legacy key in order.
 *
 * `decode(raw)` must return `{valid: true, value}` or `{valid: false}`.
 * A corrupt canonical value never hides a valid legacy fallback. When a legacy
 * value wins, `encode` writes one canonical copy; the legacy key is untouched.
 */
export function readMigrated({
  storage,
  key,
  legacyKeys = [],
  decode = decodeJson,
  encode = encodeJson,
  fallback = null,
} = {}) {
  if (!storage) return fallback;

  const canonicalRaw = readRaw(storage, key);
  if (canonicalRaw !== null) {
    const decoded = decodeSafely(decode, canonicalRaw);
    if (decoded.valid) return decoded.value;
  }

  for (const legacyKey of legacyKeys) {
    const raw = readRaw(storage, legacyKey);
    if (raw === null) continue;
    const decoded = decodeSafely(decode, raw);
    if (!decoded.valid) continue;
    copyToCanonical(storage, key, encode, decoded.value);
    return decoded.value;
  }

  return fallback;
}

/**
 * Writes one canonical key. Returns false instead of throwing when storage is
 * unavailable, full, or the encoder fails.
 */
export function writeCanonical({storage, key, value, encode = encodeJson} = {}) {
  if (!storage) return false;
  const encoded = encodeSafely(encode, value);
  if (encoded === null) return false;
  try {
    storage.setItem(key, encoded);
    return true;
  } catch {
    return false;
  }
}

function readRawMap(storage, keys) {
  const values = {};
  if (!storage) return values;
  for (const key of keys) {
    const raw = readRaw(storage, key);
    if (raw !== null) values[key] = raw;
  }
  return values;
}

/**
 * Captures the exact Undertone legacy key allowlist as raw strings. The
 * session-only intention text stays in its own map and is never promoted to
 * local storage. Unrelated keys, credentials, and tokens are ignored.
 */
export function readLegacyUndertone({localStorage, sessionStorage} = {}) {
  return {
    version: 1,
    local: readRawMap(localStorage, LEGACY_UNDERTONE_LOCAL_KEYS),
    session: readRawMap(sessionStorage, LEGACY_UNDERTONE_SESSION_KEYS),
  };
}
