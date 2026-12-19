import {
  consumeOddFocusHandoffApi, createOddFocusHandoffApi, getClientState, patchClientState,
} from "./client-state.mjs";
import {FOCUS_HOME} from "./project-routes.mjs";

const HANDOFF_PREFIX = "focus:odd-handoff:";
const NONCE = /^[A-Za-z0-9_-]{16,80}$/;

function safeText(value, max = 180) {
  if (typeof value !== "string") return "";
  const clean = value.normalize("NFC").trim();
  return clean.length <= max && !/[\p{Cc}\p{Cf}]/u.test(clean) ? clean : "";
}

function currentOwnerId(storage = null) {
  const guarded = globalThis.focusSession?.user?.id ?? globalThis.FOCUS_SESSION?.user?.id;
  if (typeof guarded === "string" && guarded) return guarded;
  if (storage) {
    try {
      const stored = JSON.parse(storage.getItem?.("focus:session") ?? "null");
      if (typeof stored?.user?.id === "string" && stored.user.id) return stored.user.id;
    } catch { /* no signed-in client session */ }
  }
  return null;
}

export async function handoffToFocusAsync({topicId, topicTitle, subjectTitle, subjectId = null}, {
  fetch: fetchFn = globalThis.fetch?.bind(globalThis),
  ownerId = currentOwnerId(),
  sessionId = globalThis.focusSession?.sessionId || globalThis.focusSessionId || "",
} = {}) {
  const topic = safeText(topicId, 180);
  const title = safeText(topicTitle);
  const subject = safeText(subjectTitle);
  if (!topic || !title || !subject) throw new TypeError("A topic ID, topic title, and subject title are required.");
  if (typeof ownerId !== "string" || !ownerId) throw new TypeError("Sign in before opening a private topic in Focus.");
  const payload = {
    topicId: topic,
    topicTitle: title,
    subjectTitle: subject,
    ...(typeof subjectId === "string" && safeText(subjectId, 120) ? {subjectId: safeText(subjectId, 120)} : {}),
  };
  const nonce = await createOddFocusHandoffApi(payload, {fetchFn, sessionId});
  if (!NONCE.test(String(nonce ?? ""))) throw new TypeError("Could not create a secure topic handoff.");
  return nonce;
}

export function handoffToFocus({topicId, topicTitle, subjectTitle, subjectId = null}, {
  storage = null,
  ownerId = currentOwnerId(),
  randomId = () => globalThis.crypto.randomUUID(),
  now = () => Date.now(),
} = {}) {
  const topic = safeText(topicId, 180);
  const title = safeText(topicTitle);
  const subject = safeText(subjectTitle);
  if (!topic || !title || !subject) throw new TypeError("A topic ID, topic title, and subject title are required.");
  if (typeof ownerId !== "string" || !ownerId) throw new TypeError("Sign in before opening a private topic in Focus.");
  const nonce = String(randomId()).replace(/[^A-Za-z0-9_-]/g, "");
  if (!NONCE.test(nonce)) throw new TypeError("Could not create a secure topic handoff.");
  if (!storage) {
    throw new TypeError("Use handoffToFocusAsync to store topic handoffs in PostgreSQL.");
  }
  const payload = {
    version: 1, topicId: topic, topicTitle: title, subjectTitle: subject,
    ...(typeof subjectId === "string" && safeText(subjectId, 120) ? {subjectId: safeText(subjectId, 120)} : {}),
    ownerId, createdAt: now(),
  };
  storage.setItem(`${HANDOFF_PREFIX}${nonce}`, JSON.stringify(payload));
  return nonce;
}

export function focusHref(nonce) {
  const token = String(nonce ?? "");
  if (!NONCE.test(token)) throw new TypeError("Invalid topic handoff.");
  return `${FOCUS_HOME}?focusHandoff=${encodeURIComponent(token)}#timer`;
}

export async function consumeFocusHandoffAsync({
  search = globalThis.location?.search ?? "",
  fetch: fetchFn = globalThis.fetch?.bind(globalThis),
  sessionId = globalThis.focusSession?.sessionId || globalThis.focusSessionId || "",
} = {}) {
  const params = new URLSearchParams(search);
  const nonce = params.get("focusHandoff");
  if (!nonce || !NONCE.test(nonce)) return null;
  const value = await consumeOddFocusHandoffApi(nonce, {fetchFn, sessionId});
  if (!value) return null;
  const topicId = safeText(value.topicId, 180);
  const topicTitle = safeText(value.topicTitle);
  const subjectTitle = safeText(value.subjectTitle);
  if (!topicId || !topicTitle || !subjectTitle) return null;
  return {
    topicId, topicTitle, subjectTitle,
    ...(safeText(value.subjectId, 120) ? {subjectId: safeText(value.subjectId, 120)} : {}),
  };
}

export function consumeFocusHandoff({
  search = globalThis.location?.search ?? "",
  storage = null,
  ownerId = currentOwnerId(),
  now = () => Date.now(),
  maxAgeMs = 15 * 60_000,
} = {}) {
  if (!storage) return null;
  const params = new URLSearchParams(search);
  const nonce = params.get("focusHandoff");
  if (!nonce || !NONCE.test(nonce)) return null;
  const key = `${HANDOFF_PREFIX}${nonce}`;
  let raw;
  try { raw = storage.getItem?.(key); } catch { return null; }
  if (!raw) return null;
  let value;
  try { value = JSON.parse(raw); } catch { return null; }
  if (typeof ownerId !== "string" || value?.ownerId !== ownerId) return null;
  if (value?.version !== 1 || !Number.isFinite(value.createdAt) || now() - value.createdAt < 0 || now() - value.createdAt > maxAgeMs) {
    try { storage.removeItem?.(key); } catch { /* expired handoff remains unreadable */ }
    return null;
  }
  const topicId = safeText(value.topicId, 180), topicTitle = safeText(value.topicTitle), subjectTitle = safeText(value.subjectTitle);
  if (!topicId || !topicTitle || !subjectTitle) {
    try { storage.removeItem?.(key); } catch { /* invalid handoff remains unreadable */ }
    return null;
  }
  try { storage.removeItem?.(key); } catch { return null; }
  return {topicId, topicTitle, subjectTitle, ...(safeText(value.subjectId, 120) ? {subjectId: safeText(value.subjectId, 120)} : {})};
}

export async function loadOwnedOddTopics({
  storage = null,
  fetch: fetchFn = globalThis.fetch,
  ownerId = currentOwnerId(storage),
} = {}) {
  if (!ownerId) return [];
  const {createLibraryCloud} = await import("../study/library-cloud.mjs");
  const cloud = createLibraryCloud(storage, fetchFn);
  const {data, context} = await cloud.loadLibrary();
  if (context?.userId !== ownerId || data?.ownerId !== ownerId || !Array.isArray(data.topics) || !Array.isArray(data.subjects)) return [];
  const label = row => getClientState().locale?.startsWith("en") && row.titleEn || row.title;
  const subjects = new Map(data.subjects.filter(row => row && typeof row.id === "string").map(row => [row.id, row]));
  return data.topics.flatMap(topic => {
    const subject = subjects.get(topic?.subjectId);
    if (typeof topic?.id !== "string" || !topic.id || typeof topic.title !== "string" || !subject || typeof subject.title !== "string") return [];
    return [{id: topic.id, title: safeText(label(topic)) || "", subjectId: subject.id, subjectTitle: safeText(label(subject)) || ""}];
  }).filter(row => row.title && row.subjectTitle);
}

export function readFocusSubjectMapping(ownerId, topicId, storage = null) {
  if (!ownerId || !topicId) return null;
  if (!storage) {
    const map = getClientState().topic_subject_map;
    return Object.hasOwn(map, topicId) && typeof map[topicId] === "string" ? map[topicId] : null;
  }
  try {
    const value = JSON.parse(storage.getItem?.(`focus:odd-subject-map:${ownerId}:${topicId}`) ?? "null");
    return value?.ownerId === ownerId && value.topicId === topicId && typeof value.subjectId === "string" ? value.subjectId : null;
  } catch { return null; }
}

export function saveFocusSubjectMapping(ownerId, topicId, subjectId, storage = null) {
  if (!ownerId || !topicId || !subjectId) return false;
  if (!storage) {
    return patchClientState({topic_subject_map: {[topicId]: subjectId}},{immediate:true});
  }
  try {
    storage.setItem?.(`focus:odd-subject-map:${ownerId}:${topicId}`, JSON.stringify({ownerId, topicId, subjectId}));
    return true;
  } catch { return false; }
}

// Recent topic identifiers are persisted in PostgreSQL (user_client_state.recent_topics).
export function recentTopics(ownerId, storage = null) {
  if (!ownerId) return [];
  if (!storage) {
    const rows = getClientState().recent_topics;
    return Array.isArray(rows) ? rows.filter(row => typeof row?.id === "string" && Number.isFinite(row.at)).slice(0, 8) : [];
  }
  try {
    const rows = JSON.parse(storage.getItem(`focus:recent-topics:${ownerId}`) || "[]");
    return rows.filter(row => typeof row?.id === "string" && Number.isFinite(row.at)).slice(0, 8);
  } catch { return []; }
}

export function rememberTopic(topicId, storage = null, ownerId = currentOwnerId(storage)) {
  if (!ownerId || !topicId) return;
  if (!storage) {
    const other = recentTopics(ownerId, null).filter(row => row.id !== topicId);
    void patchClientState({recent_topics: [{id: topicId, at: Date.now()}, ...other.slice(0, 7)]});
    return;
  }
  try {
    const other = recentTopics(ownerId, storage).filter(row => row.id !== topicId);
    storage.setItem(`focus:recent-topics:${ownerId}`, JSON.stringify([{id: topicId, at: Date.now()}, ...other.slice(0, 7)]));
  } catch { /* ignore */ }
}
