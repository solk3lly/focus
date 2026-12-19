// Canonical browser storage helpers for Focus-Web.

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

/**
 * Reads one canonical key and decodes it safely.
 * Returns `fallback` when storage is unavailable, missing, or invalid.
 */
export function readCanonical({
  storage,
  key,
  decode = decodeJson,
  fallback = null,
} = {}) {
  if (!storage) return fallback;
  const raw = readRaw(storage, key);
  if (raw === null) return fallback;
  const decoded = decodeSafely(decode, raw);
  return decoded.valid ? decoded.value : fallback;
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
