// In-memory client state backed strictly by PostgreSQL (user_client_state, odd_focus_handoffs, client_backups).


const VALID_APPEARANCES = new Set(["auto", "light", "dark"]);
const VALID_ACCENTS = new Set(["spruce", "cobalt", "ochre"]);
export const LOCALE_OPTIONS = Object.freeze([
  ["id-ID", "Bahasa Indonesia"],
  ["en-GB", "English (United Kingdom)"],
  ["en-US", "English (United States)"],
  ["es-ES", "Español"],
  ["fr-FR", "Français"],
  ["ru-RU", "Русский"],
]);
const VALID_LOCALES = new Set(LOCALE_OPTIONS.map(([code]) => code));
const VALID_PRESETS = new Set(["stopwatch", "spark5", "focus25", "focus50", "custom"]);
const CUSTOM_PRESET_RE = /^[a-zA-Z0-9_-]{1,100}$/;
const isValidPresetId = value => typeof value === "string"
  && (VALID_PRESETS.has(value) || (CUSTOM_PRESET_RE.test(value) && !["__proto__", "constructor", "prototype"].includes(value)));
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
    study_options: {},
    ui_preferences: {},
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

const safePart = key => /^[a-zA-Z0-9_:-]+$/.test(key) && !["__proto__","constructor","prototype"].includes(key);
function mergeTree(base, patch) {
  const tree = isObject(base) ? {...base} : {};
  for (const [key,value] of Object.entries(patch)) {
    if (!safePart(key)) continue;
    if (value==="__unset__") delete tree[key];
    else tree[key] = isObject(value) ? mergeTree(tree[key],value) : structuredClone(value);
  }
  return tree;
}
function removePaths(tree, paths=[]) {
  for (const path of paths) {
    const parts = path.split(".");
    if (!parts.every(safePart)) continue;
    const key = parts.pop();
    const parent = parts.reduce((node,k)=>node?.[k],tree);
    if (isObject(parent)) delete parent[key];
  }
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
  if (isValidPresetId(raw.timer_preset)) base.timer_preset = raw.timer_preset;
  if (typeof raw.last_subject_id === "string" && raw.last_subject_id.trim()) base.last_subject_id = raw.last_subject_id.trim().slice(0, 120);
  if (Array.isArray(raw.card_order)) base.card_order = raw.card_order.filter(v => typeof v === "string").slice(0, 16);
  if (isObject(raw.ui_preferences)) base.ui_preferences = mergeTree({},raw.ui_preferences);
  if (isObject(raw.study_options)) base.study_options = structuredClone(raw.study_options);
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
let epoch = 0, waiters = [], flushing = false, queuedOptions = {};
let failed = false;
export function clientStateDirty() { return Boolean(flushing || queuedPatch); }
export function clientStateFailed() { return failed; }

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

export function patchUiPreferences(patch,{unset=[],...options}={}) {
  const ui_preferences={};
  for (const [path,value] of Object.entries(patch)) {
    const parts=path.split(".");
    if (!parts.every(safePart) || parts.length>6) return Promise.resolve(false);
    const key=parts.pop();
    let node=ui_preferences;
    for (const part of parts) node=node[part]??={};
    node[key]=value;
  }
  // Expand known object resets to leaves so another edit in this batch can supersede just one.
  function leaves(path,value) {
    return isObject(value)&&Object.keys(value).length
      ? Object.entries(value).flatMap(([key,v])=>leaves(path+"."+key,v)) : [path];
  }
  const paths=unset.flatMap(path=>leaves(path,path.split(".").reduce((v,k)=>v?.[k],currentState.ui_preferences)));
  return patchClientState({ui_preferences,...(unset.length?{ui_preferences_unset:paths.length<=128?paths:unset}:{})},options);
}

function applyMerge(base, patch) {
  const next = {...base};
  for (const [key, value] of Object.entries(patch)) {
    if (["topic_subject_map","study_options"].includes(key) && isObject(value)) {
      next[key] = {...next[key], ...value};
    } else if (value !== undefined) {
      next[key] = value;
    }
  }
  next.ui_preferences=mergeTree(base.ui_preferences,patch.ui_preferences??{});
  removePaths(next.ui_preferences,patch.ui_preferences_unset);
  return normalizeClientState(next);
}

function notify(source = "local") {
  if (source === "remote" || source === "reset") {
    currentState = globalThis.focusDesktop?.applyPreferences?.(currentState) ?? currentState;
  }
  globalThis.focusClientState = currentState;
  for (const listener of listeners) {
    try { listener(currentState, source); } catch { /* listener errors must not break sync */ }
  }
}

channel?.addEventListener("message", event => {
  if (!isObject(event.data?.state) || !event.data.owner || event.data.owner !== globalThis.focusSession?.user?.id || clientStateDirty()) return;
  currentState = normalizeClientState(event.data.state);
  notify("broadcast");
});

export function getClientState() {
  return currentState;
}

export function resetClientState(raw = null) {
  epoch++;
  for (const resolve of waiters) resolve(false);
  waiters = [];
  failed = flushing = false;
  activeFlush = Promise.resolve(true);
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
    return isObject(saved) ? saved : false;
  } catch {
    return false;
  }
}

function combine(left, right) {
  const out = {...left,...right};
  if (left?.ui_preferences || right?.ui_preferences || out.ui_preferences_unset) {
    out.ui_preferences=mergeTree(structuredClone(left?.ui_preferences),right?.ui_preferences??{});
    const unsets=new Set(left?.ui_preferences_unset);
    for (const path of unsets) {
      if (path.split(".").reduce((v,k)=>v?.[k],right?.ui_preferences)!==undefined) unsets.delete(path);
    }
    for (const path of right?.ui_preferences_unset??[]) unsets.add(path);
    out.ui_preferences_unset=[...unsets];
    removePaths(out.ui_preferences,unsets);
  }
  if (left?.timer_removed || right?.timer_removed) out.timer_removed = [...new Set([...(left?.timer_removed || []),...(right?.timer_removed || [])])];
  for (const key of ["topic_subject_map","study_options"]) {
    if (left?.[key] && right?.[key]) out[key] = {...left[key], ...right[key]};
  }
  return out;
}

export function flushClientState(options = {}) {
  clearTimeout(flushTimer);
  flushTimer = null;
  if (flushing || !queuedPatch) return activeFlush;
  const generation = epoch;
  flushing = true;
  activeFlush = (async () => {
    while (queuedPatch && generation === epoch) {
      const batch = queuedPatch, callbacks = waiters;
      const request = {...queuedOptions,...options};
      waiters = [];
      queuedPatch = null;
      const saved = await sendPatch(batch,request);
      const ok = Boolean(saved && generation === epoch);
      for (const done of callbacks) done(ok);
      if (generation !== epoch) return false;
      failed = !ok;
      if (!ok) {
        queuedPatch = combine(batch,queuedPatch);
        for (const done of waiters) done(false);
        waiters = [];
        flushing = false;
        notify("failed");
        return false;
      }
      currentState = applyMerge(normalizeClientState(saved),queuedPatch ?? {});
      notify("remote");
      channel?.postMessage({owner:globalThis.focusSession?.user?.id,state:saved});
    }
    flushing = false;
    return true;
  })();
  return activeFlush;
}

export function patchClientState(patch, options = {}) {
  if (!isObject(patch) || !Object.keys(patch).length) return Promise.resolve(true);
  currentState = applyMerge(currentState, patch);
  notify("local");
  if (options.persist === false) return Promise.resolve(true);
  const desktop = globalThis.focusDesktop;
  let localSave;
  if(desktop?.splitPatch){
    const {local,remote}=desktop.splitPatch(patch,currentState);
    patch=remote;
    if(Object.keys(local).length){
      const save=()=>desktop.profile.saveDirect(local).then(()=>{
        desktop.preferenceError=false;
        document.getElementById("file-retry")?.remove();
        return true;
      },()=>{
        desktop.preferenceError=true;
        const btn=document.getElementById("file-retry")||document.createElement("button");
        btn.id="file-retry";
        btn.textContent="Local settings not saved · Retry";
        btn.onclick=save;
        document.body.append(btn);
        return false;
      });
      localSave=save();
    }
    if(!Object.keys(patch).length)return localSave??Promise.resolve(true);
  }
  queuedPatch = combine(queuedPatch, structuredClone(patch));
  queuedOptions = {...options,sessionId:options.sessionId || globalThis.focusSession?.sessionId || globalThis.focusSessionId};
  const result = new Promise(resolve => waiters.push(resolve));
  clearTimeout(flushTimer);
  if (options.immediate || options.keepalive) void flushClientState();
  else if (!flushing) flushTimer = setTimeout(flushClientState, options.delayMs ?? 120);
  return localSave ? Promise.all([localSave,result]).then(values=>values.every(Boolean)) : result;
}

if (typeof window !== "undefined") {
  window.addEventListener?.("online", () => { if (failed) void flushClientState(); });
  window.addEventListener?.("pagehide", () => { if (queuedPatch) void flushClientState({keepalive:true}); });
  onClientStateChange((_,source) => {
    if (!globalThis.focusSession || !document.body?.append) return;
    const previous = document.getElementById?.("save-retry");
    if (source === "remote" || source === "reset") previous?.remove();
    if (source !== "failed" || previous) return;
    const retry = document.createElement("button");
    retry.id = "save-retry";
    retry.className = "button button-primary btn strong";
    retry.textContent = document.documentElement.lang.startsWith("id") ? "Perubahan belum tersimpan · Coba lagi" : "Changes unsaved · Retry";
    retry.onclick = () => void flushClientState();
    document.body.append(retry);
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
  if (!clientStateDirty() && Array.isArray(rows) && rows[0]) {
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

export async function studyRequest(name, body) {
  const response = await fetch("/api/data/rpc/"+name, {
    method:"POST", headers:{"Content-Type":"application/json", ...sessionHeader()},
    body:JSON.stringify(body), signal:signalFor(),
  });
  if (!response.ok) throw Error("Could not load or save study data.");
  return response.json();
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
