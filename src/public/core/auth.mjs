import {resetClientState} from "./client-state.mjs";
import {writeCanonical} from "./storage.mjs";

const SESSION_KEY = "focus:session";
const REQUEST_TIMEOUT_MS = 30000;
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;

function httpError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

export function validatePassword(password) {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    throw httpError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    throw httpError(`Password must be at most ${MAX_PASSWORD_LENGTH} characters.`);
  }
  return password;
}

function validEmail(value) {
  const clean = validText(value, 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
    throw httpError("Enter a valid email address.");
  }
  return clean;
}

function validText(value, max = 160) {
  if (typeof value !== "string") throw httpError("Field must be text.");
  const trimmed = value.normalize("NFC").trim();
  if (!trimmed || trimmed.length > max || /[\p{Cc}\p{Cf}]/u.test(trimmed)) {
    throw httpError("Enter valid text.");
  }
  return trimmed;
}

function timeoutSignal() {
  const limit = typeof AbortSignal !== "undefined" && AbortSignal.timeout
    ? AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    : undefined;
  const active = globalThis.focusSession?.signal;
  return active && limit ? AbortSignal.any([active, limit]) : limit;
}

function safeParseJson(text, fallback = null) {
  if (!text) return fallback;
  try { return JSON.parse(text); } catch { return null; }
}

function sessionFromGuard() {
  const guard = globalThis.focusSession;
  if (!guard?.user?.id || guard.signal?.aborted) return null;
  const sessionId = guard.sessionId || globalThis.focusSessionId || "";
  if (!sessionId) return null;
  return {
    sessionId,
    user: {id: guard.user.id, email: guard.user.email || globalThis.focusUserEmail || ""},
  };
}

export function createAccountAuth({fetch: fetchFn = globalThis.fetch?.bind(globalThis), storage = null} = {}) {
  let memorySession = storage ? null : sessionFromGuard();
  let lastRawSession = null;
  let useMemoryFallback = !storage;

  function readSession() {
    if (!storage || useMemoryFallback) return memorySession ?? sessionFromGuard();
    let raw = null;
    try {
      const value = storage.getItem(SESSION_KEY);
      raw = value === undefined ? null : value;
    } catch {
      raw = null;
    }
    if (raw === null) {
      lastRawSession = null;
      memorySession = null;
      return null;
    }
    if (raw === lastRawSession) return memorySession;
    try {
      const parsed = JSON.parse(raw);
      const valid = Boolean(parsed && typeof parsed.sessionId === "string" && typeof parsed.user?.id === "string");
      lastRawSession = raw;
      memorySession = valid ? parsed : null;
      return memorySession;
    } catch {
      lastRawSession = null;
      memorySession = null;
      return null;
    }
  }

  function writeSession(session) {
    const guard = globalThis.focusSession;
    if (guard && !guard.accept(session, readSession())) return false;
    memorySession = session ?? null;
    if (!storage) {
      if (!session) resetClientState(null);
      return true;
    }
    if (!session) {
      lastRawSession = null;
      try { storage.removeItem?.(SESSION_KEY); } catch { /* ignore */ }
      return true;
    }
    const encoded = JSON.stringify(session);
    const ok = writeCanonical({storage, key: SESSION_KEY, value: encoded, encode: v => v});
    lastRawSession = ok ? encoded : null;
    useMemoryFallback = !ok;
    return ok;
  }

  async function login(path, email, password) {
    const response = await fetchFn(path, {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({email: validEmail(email), password: validatePassword(password)}),
      signal: timeoutSignal(),
    });
    const data = safeParseJson(await response.text(), {});
    if (!response.ok) {
      const error = httpError(data?.message || "Authentication failed.", response.status);
      error.code = data?.error_code;
      throw error;
    }
    if (!data?.sessionId || !data.user?.id) throw httpError("Invalid session response.", 502);
    const session = {sessionId: data.sessionId, user: data.user};
    writeSession(session);
    return session;
  }

  async function signOut() {
    const session = readSession();
    if (session) {
      const response = await fetchFn("/auth/session", {
        method: "DELETE",
        headers: {"X-Focus-Session": session.sessionId},
        keepalive: true,
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok && response.status !== 401) throw httpError("Could not sign out.", response.status);
    }
    if (readSession()?.sessionId === session?.sessionId) writeSession(null);
  }

  async function getValidSession() {
    const session = readSession();
    const guard = globalThis.focusSession;
    if (!session || (guard && (guard.signal.aborted || session.user.id !== guard.user.id))) return null;
    return session;
  }

  return {
    readSession,
    getValidSession,
    signOut,
    signIn: (email, password) => login("/api/account/login", email, password),
    signUp: async (email, password) => ({session: await login("/api/account/signup", email, password)}),
    getUserEmail: () => readSession()?.user?.email ?? globalThis.focusUserEmail ?? "",
  };
}

export {httpError, validText, timeoutSignal, safeParseJson};
