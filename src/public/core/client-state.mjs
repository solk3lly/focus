// In-memory client state backed strictly by PostgreSQL (user_client_state, odd_focus_handoffs, client_backups).
// No browser storage (localStorage, sessionStorage, IndexedDB) is used anywhere in this module.

const VALID_APPEARANCES = new Set(["auto", "light", "dark"]);
const VALID_ACCENTS = new Set(["spruce", "cobalt", "ochre"]);
const VALID_LOCALES = new Set(["id-ID", "en-GB", "en-US", "es-ES", "fr-FR", "ru-RU"]);
const VALID_PRESETS = new Set(["stopwatch", "spark5", "focus25", "focus50", "custom"]);
const DEFAULT_CARD_ORDER = Object.freeze(["duration", "sessions", "days", "streak", "avgDay", "progress"]);

export function defaultClientState() {
  return {
    appearance: "auto",
    accent: "spruce",
    locale: "id-ID",
    shortcuts_enabled: true,
    pace_echo: true,
    warn_on_close: false,
    custom_work: 45,
    custom_rest: 10,
    timer_preset: "stopwatch",
    last_subject_id: null,
    card_order: [...DEFAULT_CARD_ORDER],
    reading_preferences: {},
    recent_topics: [],
    topic_subject_map: {},
    timer_claims: [],
    timer_pending: [],
    updated_at: null,
  };
}

function isObject(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

export function normalizeClientState(raw) {
  const base = defaultClientState();
  if (!isObject(raw)) return base;
  if (VALID_APPEARANCES.has(raw.appearance)) base.appearance = raw.appearance;
  if (VALID_ACCENTS.has(raw.accent)) base.accent = raw.accent;
  if (VALID_LOCALES.has(raw.locale)) base.locale = raw.locale;
  if (typeof raw.shortcuts_enabled === "boolean") base.shortcuts_enabled = raw.shortcuts_enabled;
  if (typeof raw.pace_echo === "boolean") base.pace_echo = raw.pace_echo;
  if (typeof raw.warn_on_close === "boolean") base.warn_on_close = raw.warn_on_close;
  if (Number.isInteger(raw.custom_work) && raw.custom_work >= 1 && raw.custom_work <= 240) base.custom_work = raw.custom_work;
  if (Number.isInteger(raw.custom_rest) && raw.custom_rest >= 0 && raw.custom_rest <= 180) base.custom_rest = raw.custom_rest;
  if (VALID_PRESETS.has(raw.timer_preset)) base.timer_preset = raw.timer_preset;
  if (typeof raw.last_subject_id === "string" && raw.last_subject_id.trim()) base.last_subject_id = raw.last_subject_id.trim().slice(0, 120);
  if (Array.isArray(raw.card_order)) base.card_order = raw.card_order.filter(v => typeof v === "string").slice(0, 16);
  if (isObject(raw.reading_preferences)) base.reading_preferences = structuredClone(raw.reading_preferences);
  if (Array.isArray(raw.recent_topics)) {
    base.recent_topics = raw.recent_topics
      .filter(row => row && typeof row.id === "string" && Number.isFinite(row.at))
      .slice(0, 8);
  }
  if (isObject(raw.topic_subject_map)) base.topic_subject_map = {...raw.topic_subject_map};
  if (Array.isArray(raw.timer_claims)) base.timer_claims = raw.timer_claims.filter(v => typeof v === "string" && v).slice(-32);
  if (Array.isArray(raw.timer_pending)) base.timer_pending = structuredClone(raw.timer_pending);
  if (typeof raw.updated_at === "string") base.updated_at = raw.updated_at;
  return base;
}

const listeners = new Set();
const channel = typeof BroadcastChannel === "function" && typeof window !== "undefined" && typeof document !== "undefined"
  ? (() => {
    const bc = new BroadcastChannel("focus:client-state");
    bc.unref?.();
    return bc;
  })()
  : null;

let currentState = normalizeClientState(globalThis.focusClientState ?? null);
let queuedPatch = null;
let flushTimer = null;
let activeFlush = Promise.resolve(true);

export async function clientStateSaved() {
  const saving = activeFlush;
  return await saving && saving === activeFlush && !queuedPatch;
}

function sessionHeader(explicit) {
  const sid = explicit || globalThis.focusSession?.sessionId || globalThis.focusSessionId || "";
  return sid ? {"X-Focus-Session": sid} : {};
}

function signalFor() {
  const limit = typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined;
  const active = globalThis.focusSession?.signal;
  return active && limit ? AbortSignal.any([active, limit]) : limit;
}

function applyMerge(base, patch) {
  const next = {...base};
  for (const [key, value] of Object.entries(patch)) {
    if (key === "topic_subject_map" && isObject(value)) {
      next.topic_subject_map = {...next.topic_subject_map, ...value};
    } else if (value !== undefined) {
      next[key] = value;
    }
  }
  return normalizeClientState(next);
}

function notify(source = "local") {
  globalThis.focusClientState = currentState;
  for (const listener of listeners) {
    try { listener(currentState, source); } catch { /* listener errors must not break sync */ }
  }
}

channel?.addEventListener("message", event => {
  if (!isObject(event.data?.state)) return;
  currentState = normalizeClientState(event.data.state);
  notify("broadcast");
});

export function getClientState() {
  return currentState;
}

export function resetClientState(raw = null) {
  queuedPatch = null;
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  currentState = normalizeClientState(raw);
  notify("reset");
}

export function onClientStateChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

async function sendPatch(patch, {fetchFn = globalThis.fetch?.bind(globalThis), sessionId, keepalive = false} = {}) {
  if (typeof fetchFn !== "function") return false;
  const sid = sessionId || globalThis.focusSession?.sessionId || globalThis.focusSessionId;
  if (!sid) return false;
  try {
    const response = await fetchFn("/api/data/rpc/save_user_client_state", {
      method: "POST",
      headers: {"Content-Type": "application/json", ...sessionHeader(sid)},
      body: JSON.stringify({p_patch: patch}),
      keepalive,
      signal: signalFor(),
    });
    if (!response.ok) return false;
    const saved = await response.json();
    if (isObject(saved)) {
      currentState = queuedPatch ? applyMerge(normalizeClientState(saved), queuedPatch) : normalizeClientState(saved);
      notify("remote");
      channel?.postMessage({state: currentState});
    }
    return true;
  } catch {
    return false;
  }
}

export function patchClientState(patch, options = {}) {
  if (!isObject(patch) || !Object.keys(patch).length) return Promise.resolve(true);
  currentState = applyMerge(currentState, patch);
  notify("local");
  channel?.postMessage({state: currentState});
  if (options.persist === false) return Promise.resolve(true);
  queuedPatch = queuedPatch ? {...queuedPatch, ...patch,
    ...(isObject(patch.topic_subject_map) && isObject(queuedPatch.topic_subject_map)
      ? {topic_subject_map: {...queuedPatch.topic_subject_map, ...patch.topic_subject_map}}
      : {})} : {...patch};
  if (options.immediate || options.keepalive) {
    if (flushTimer !== null) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    const batch = queuedPatch;
    queuedPatch = null;
    const run = activeFlush.then(() => sendPatch(batch, options));
    activeFlush = run.catch(() => false);
    return run;
  }
  return new Promise(resolve => {
    if (flushTimer !== null) clearTimeout(flushTimer);
    flushTimer = setTimeout(() => {
      flushTimer = null;
      const batch = queuedPatch;
      queuedPatch = null;
      if (!batch) { resolve(true); return; }
      const run = activeFlush.then(() => sendPatch(batch, options));
      activeFlush = run.catch(() => false);
      run.then(resolve);
    }, options.delayMs ?? 120);
  });
}

export async function refreshClientState({fetchFn = globalThis.fetch?.bind(globalThis), sessionId} = {}) {
  const sid = sessionId || globalThis.focusSession?.sessionId || globalThis.focusSessionId;
  if (typeof fetchFn !== "function" || !sid) return currentState;
  const response = await fetchFn("/api/data/user_client_state", {
    method: "GET",
    headers: sessionHeader(sid),
    signal: signalFor(),
  });
  if (!response.ok) return currentState;
  const rows = await response.json();
  if (Array.isArray(rows) && rows[0]) {
    currentState = normalizeClientState(rows[0]);
    notify("remote");
  }
  return currentState;
}

export async function createOddFocusHandoffApi(payload, {fetchFn = globalThis.fetch?.bind(globalThis), sessionId} = {}) {
  const sid = sessionId || globalThis.focusSession?.sessionId || globalThis.focusSessionId;
  if (typeof fetchFn !== "function" || !sid) throw new TypeError("Sign in before opening a private topic in Focus.");
  const response = await fetchFn("/api/data/rpc/create_odd_focus_handoff", {
    method: "POST",
    headers: {"Content-Type": "application/json", ...sessionHeader(sid)},
    body: JSON.stringify({p_handoff: payload}),
    signal: signalFor(),
  });
  if (!response.ok) throw new Error("Could not create topic handoff.");
  return response.json();
}

export async function consumeOddFocusHandoffApi(nonce, {fetchFn = globalThis.fetch?.bind(globalThis), sessionId} = {}) {
  const sid = sessionId || globalThis.focusSession?.sessionId || globalThis.focusSessionId;
  if (typeof fetchFn !== "function" || !sid) return null;
  const response = await fetchFn("/api/data/rpc/consume_odd_focus_handoff", {
    method: "POST",
    headers: {"Content-Type": "application/json", ...sessionHeader(sid)},
    body: JSON.stringify({p_nonce: nonce}),
    signal: signalFor(),
  });
  if (!response.ok || response.status === 204) return null;
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

export async function createUserBackup(kind = "full", label = "", {fetchFn = globalThis.fetch?.bind(globalThis), sessionId} = {}) {
  const sid = sessionId || globalThis.focusSession?.sessionId || globalThis.focusSessionId;
  if (typeof fetchFn !== "function" || !sid) throw new Error("Sign in to create a backup.");
  const response = await fetchFn("/api/data/rpc/create_user_backup", {
    method: "POST",
    headers: {"Content-Type": "application/json", ...sessionHeader(sid)},
    body: JSON.stringify({p_kind: kind, p_label: label}),
    signal: signalFor(),
  });
  if (!response.ok) throw new Error("Could not create database backup.");
  return response.json();
}

export async function listUserBackups({fetchFn = globalThis.fetch?.bind(globalThis), sessionId} = {}) {
  const sid = sessionId || globalThis.focusSession?.sessionId || globalThis.focusSessionId;
  if (typeof fetchFn !== "function" || !sid) return [];
  const response = await fetchFn("/api/data/client_backups", {
    method: "GET",
    headers: sessionHeader(sid),
    signal: signalFor(),
  });
  if (!response.ok) throw new Error("Could not load backups.");
  return response.json();
}

export function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial).map(([k, v]) => [k, String(v)]));
  return {
    getItem: key => map.has(key) ? map.get(key) : null,
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: key => { map.delete(key); },
    clear: () => { map.clear(); },
    key: index => [...map.keys()][index] ?? null,
    get length() { return map.size; },
    snapshot: () => Object.fromEntries(map),
  };
}
