import {DEFAULT_TIMEZONE, isValidIsoDate, isValidTimeZone, shiftDay} from "../../shared/data.mjs";
import {
  defaultSettings, emptyState, findSubject, studyDay, subjectColors, subjectKey, subjectName,
} from "../../shared/model.mjs";
import {
  MAX_BREAK_MS, MAX_MANUAL_SESSION_MS, MAX_TIMER_SESSION_MS, MASTERY_STAGES, TASK_STATES,
  parseSegments, segmentsEqual, sessionsOverlap,
} from "../../shared/commands.mjs";
import {validatePracticeResult} from "../../shared/practice-result.mjs";
import {isSupabaseConfigured, parseAuthHash} from "./data-client.mjs";
import {readTimerDraft} from "./preferences.mjs";
import {writeCanonical} from "./storage.mjs";

export {isSupabaseConfigured, parseAuthHash};

const SESSION_KEY = "focus:supabase:session";
const PAGE_SIZE = 1000;
const REQUEST_TIMEOUT_MS = 30000;
const MAX_CONSENTS = 250;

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

function cleanBaseUrl(url) {
  return String(url ?? "").trim().replace(/\/+$/, "");
}

function checkedSubjectName(value) {
  try { return subjectName(value); } catch (error) { throw httpError(error.message, 400); }
}

function validText(value, max = 160) {
  if (typeof value !== "string") throw httpError("Field must be text.");
  const trimmed = value.normalize("NFC").trim();
  if (!trimmed || trimmed.length > max || /[\p{Cc}\p{Cf}]/u.test(trimmed)) {
    throw httpError("Enter valid text.");
  }
  return trimmed;
}

function validDateStr(value) {
  if (!isValidIsoDate(value)) throw httpError("Invalid date.");
  return value;
}

function timeoutSignal() {
  return typeof AbortSignal !== "undefined" && AbortSignal.timeout
    ? AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    : undefined;
}

function safeParseJson(text, fallback = null) {
  if (!text) return fallback;
  try { return JSON.parse(text); } catch { return null; }
}

function pgQuote(value) {
  return `"${String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

export function createSupabaseAuth({url, anonKey, fetch: fetchFn = globalThis.fetch?.bind(globalThis), storage, now = () => Date.now()}) {
  const base = cleanBaseUrl(url);
  let refreshPromise = null;
  let memorySession = null;
  let lastRawSession = null;
  let recoverySession = null;
  let useMemoryFallback = !storage;

  function readSession() {
    if (useMemoryFallback) return memorySession;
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
    // Avoid re-parsing unchanged localStorage JSON on every REST call while still noticing cross-tab signout/refresh.
    if (raw === lastRawSession) return memorySession;
    try {
      const parsed = JSON.parse(raw);
      const valid = Boolean(parsed && typeof parsed.access_token === "string" && typeof parsed.user?.id === "string");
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
    memorySession = session ?? null;
    if (!session) {
      lastRawSession = null;
      try { storage?.removeItem?.(SESSION_KEY); } catch { /* ignore blocked storage */ }
      return true;
    }
    const encoded = JSON.stringify(session);
    const ok = writeCanonical({storage, key: SESSION_KEY, value: encoded, encode: v => v});
    lastRawSession = ok ? encoded : null;
    useMemoryFallback = !ok;
    return ok;
  }

  function normalizeAuthPayload(payload) {
    const expiresIn = Number(payload?.expires_in) || 3600;
    const expiresAt = Number.isFinite(payload?.expires_at)
      ? payload.expires_at * 1000
      : now() + expiresIn * 1000;
    if (!payload?.access_token || !payload?.user?.id) {
      throw httpError("Invalid authentication response.", 502);
    }
    return {
      access_token: payload.access_token,
      refresh_token: payload.refresh_token ?? "",
      expires_at: expiresAt,
      user: {id: payload.user.id, email: payload.user.email ?? ""},
    };
  }

  async function authRequest(path, body, bearer = null, method = "POST") {
    const headers = {apikey: anonKey, "Content-Type": "application/json"};
    if (bearer) headers.Authorization = `Bearer ${bearer}`;
    const signal = timeoutSignal();
    const response = await fetchFn(`${base}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      ...(signal ? {signal} : {}),
    });
    const text = await response.text();
    const parsed = safeParseJson(text, {});
    if (!response.ok) {
      const message = parsed?.error_description || parsed?.msg || parsed?.message || "Authentication failed.";
      throw httpError(message, response.status);
    }
    if (text && parsed === null) throw httpError("Unexpected response from authentication server.", 502);
    return parsed ?? {};
  }

  async function signIn(email, password) {
    const cleanEmail = validEmail(email);
    if (typeof password !== "string" || !password) throw httpError("Enter your password.");
    const data = await authRequest("/auth/v1/token?grant_type=password", {email: cleanEmail, password});
    const session = normalizeAuthPayload(data);
    recoverySession = null;
    writeSession(session);
    return session;
  }

  async function signUp(email, password) {
    const cleanEmail = validEmail(email);
    const cleanPassword = validatePassword(password);
    const data = await authRequest("/auth/v1/signup", {email: cleanEmail, password: cleanPassword});
    const sessionPayload = data?.access_token ? data : data?.session?.access_token ? data.session : null;
    if (sessionPayload?.access_token && (sessionPayload?.user?.id || data?.user?.id)) {
      const session = normalizeAuthPayload({...sessionPayload, user: sessionPayload.user ?? data.user});
      recoverySession = null;
      writeSession(session);
      return {session, needsEmailConfirmation: false, email: cleanEmail};
    }
    return {session: null, needsEmailConfirmation: true, email: cleanEmail};
  }

  async function requestPasswordReset(email, redirectTo = "") {
    const cleanEmail = validEmail(email);
    const path = redirectTo
      ? `/auth/v1/recover?redirect_to=${encodeURIComponent(redirectTo)}`
      : "/auth/v1/recover";
    await authRequest(path, {email: cleanEmail});
    return {sent: true, email: cleanEmail};
  }

  function beginRecovery(tokens) {
    if (!tokens?.accessToken) return false;
    writeSession(null);
    recoverySession = {
      access_token: tokens.accessToken,
      refresh_token: tokens.refreshToken ?? "",
      expires_at: now() + (Number(tokens.expiresIn) || 3600) * 1000,
    };
    return true;
  }

  function clearRecovery() {
    recoverySession = null;
  }

  async function updatePassword(newPassword) {
    const cleanPassword = validatePassword(newPassword);
    if (!recoverySession?.access_token || recoverySession.expires_at <= now()) {
      recoverySession = null;
      throw httpError("Your password reset link has expired. Request a new reset link.", 401);
    }
    const bearer = recoverySession.access_token;
    const data = await authRequest("/auth/v1/user", {password: cleanPassword}, bearer, "PUT");
    recoverySession = null;
    writeSession(null);
    return {updated: true, email: data?.email ?? data?.user?.email ?? ""};
  }

  async function refreshSession(staleAccessToken = null) {
    const current = readSession();
    if (!current?.refresh_token) {
      writeSession(null);
      return null;
    }
    if (staleAccessToken && current.access_token !== staleAccessToken) {
      return current;
    }
    if (refreshPromise) return refreshPromise;
    const tokenUsed = current.refresh_token;
    refreshPromise = (async () => {
      try {
        const data = await authRequest("/auth/v1/token?grant_type=refresh_token", {refresh_token: tokenUsed});
        const session = normalizeAuthPayload(data);
        if (readSession()?.refresh_token !== tokenUsed) return readSession();
        writeSession(session);
        return session;
      } catch (error) {
        if ((error.status === 400 || error.status === 401) && readSession()?.refresh_token === tokenUsed) writeSession(null);
        throw error;
      } finally {
        refreshPromise = null;
      }
    })();
    return refreshPromise;
  }

  async function getValidSession({allowTransientFallback = false} = {}) {
    const current = readSession();
    if (!current) return null;
    if (current.expires_at && current.expires_at - now() <= 60000 && current.refresh_token) {
      try {
        return await refreshSession(current.access_token);
      } catch (error) {
        if (error.status === 400 || error.status === 401) return null;
        if (allowTransientFallback) return readSession();
        throw error;
      }
    }
    return current;
  }

  async function signOut() {
    const current = readSession();
    recoverySession = null;
    writeSession(null);
    if (current?.access_token) {
      try { await authRequest("/auth/v1/logout", null, current.access_token); } catch { /* best-effort logout */ }
    }
  }

  function getUserEmail() {
    return readSession()?.user?.email ?? "";
  }

  return {
    readSession, getValidSession, signIn, signUp, requestPasswordReset,
    beginRecovery, clearRecovery, updatePassword, refreshSession, signOut, getUserEmail,
  };
}

function subjectFromRow(row) {
  const out = {id: row.id, name: row.name, color: row.color, archived: Boolean(row.archived)};
  if (row.pinned) out.pinned = true;
  return out;
}

function sessionFromRow(row) {
  const out = {id: row.id, subjectId: row.subject_id, kind: row.kind};
  if (row.subject_name) out.subjectName = row.subject_name;
  if (Array.isArray(row.segments)) out.segments = row.segments;
  if (row.date) out.date = row.date;
  if (row.start_time) out.startTime = row.start_time;
  if (row.duration_seconds != null) out.durationSeconds = row.duration_seconds;
  return out;
}

function taskFromRow(row) {
  const out = {id: row.id, subjectId: row.subject_id ?? null, title: row.title, date: row.date, status: row.status};
  if (row.subject_name) out.subjectName = row.subject_name;
  return out;
}

function syllabusFromRow(row) {
  const out = {id: row.id, subjectId: row.subject_id, parentId: row.parent_id ?? null, title: row.title, stage: row.stage};
  if (row.subject_name) out.subjectName = row.subject_name;
  return out;
}

function seasonFromRow(row) {
  return {id: row.id, name: row.name, startDate: row.start_date, endDate: row.end_date ?? null, active: Boolean(row.active)};
}

function attemptFromRow(row) {
  const out = {
    id: row.id, date: row.date ?? null, title: row.title,
    source: row.source ?? "", verification: row.verification,
    durationSeconds: row.duration_seconds ?? null,
    results: Array.isArray(row.results) ? row.results : [],
  };
  if (row.duration_approximate) out.durationApproximate = true;
  if (row.provenance) out.provenance = row.provenance;
  return out;
}

function rowsToSnapshot(tables) {
  const snapshot = emptyState();
  const sortedSubjects = [...(tables.subjects ?? [])]
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || String(a.id).localeCompare(String(b.id)));
  snapshot.subjects = sortedSubjects.map(subjectFromRow);
  snapshot.sessions = (tables.study_sessions ?? []).map(sessionFromRow);
  snapshot.breaks = (tables.breaks ?? []).map(row => ({id: row.id, kind: row.kind, segments: row.segments}));
  snapshot.tasks = (tables.tasks ?? []).map(taskFromRow);
  snapshot.ddays = (tables.ddays ?? []).map(row => ({id: row.id, title: row.title, date: row.date}));
  snapshot.dayOffs = (tables.day_offs ?? []).map(row => row.date).sort();
  snapshot.syllabus = (tables.syllabus_nodes ?? []).map(syllabusFromRow);
  snapshot.seasons = (tables.focus_arcs ?? []).map(seasonFromRow).sort((a, b) => b.startDate.localeCompare(a.startDate));
  snapshot.practice = (tables.practice_attempts ?? []).map(attemptFromRow);
  snapshot.practiceVolume = (tables.practice_volumes ?? []).map(row => ({
    id: row.id, source: row.source, startDate: row.start_date ?? null,
    endDate: row.end_date ?? null, categories: Array.isArray(row.categories) ? row.categories : [],
  }));
  snapshot.studyDays = (tables.study_days ?? []).map(row => ({
    date: row.date, durationSeconds: row.duration_seconds, subjects: Array.isArray(row.subjects) ? row.subjects : [],
  }));
  const settingsRow = (tables.user_settings ?? [])[0];
  const savedTimeZone = isValidTimeZone(settingsRow?.time_zone) ? settingsRow.time_zone.trim() : DEFAULT_TIMEZONE;
  snapshot.settings = settingsRow
    ? {dailyGoalMinutes: settingsRow.daily_goal_minutes, streakMinMinutes: settingsRow.streak_min_minutes, timeZone: savedTimeZone}
    : defaultSettings();
  const activeRow = (tables.active_timer ?? [])[0];
  let remoteDraft = null;
  if (activeRow?.draft && typeof activeRow.draft === "object") {
    const fallbackMs = activeRow.updated_at ? Date.parse(activeRow.updated_at) : NaN;
    const updatedAt = Number.isFinite(activeRow.draft.updatedAt) ? activeRow.draft.updatedAt : fallbackMs;
    if (Number.isFinite(updatedAt)) remoteDraft = {...activeRow.draft, updatedAt};
  }
  return {snapshot, sortedSubjects, hasUserSettings: Boolean(settingsRow?.time_zone), remoteDraft};
}

// Project only required columns (omitting user_id and created_at) to reduce JSON payload size.
const TABLE_SPECS = [
  ["subjects", "id,name,color,archived,pinned,sort_order", "sort_order.asc,id.asc"],
  ["study_sessions", "id,subject_id,subject_name,kind,date,start_time,duration_seconds,segments", "id.asc"],
  ["breaks", "id,kind,segments", "id.asc"],
  ["tasks", "id,subject_id,subject_name,title,date,status", "id.asc"],
  ["ddays", "id,title,date", "id.asc"],
  ["day_offs", "date", "date.asc"],
  ["syllabus_nodes", "id,subject_id,subject_name,parent_id,title,stage", "id.asc"],
  ["focus_arcs", "id,name,start_date,end_date,active", "id.asc"],
  ["practice_attempts", "id,date,title,source,verification,duration_seconds,duration_approximate,provenance,results", "id.asc"],
  ["practice_volumes", "id,source,start_date,end_date,categories", "id.asc"],
  ["study_days", "date,duration_seconds,subjects", "date.asc"],
  ["user_settings", "daily_goal_minutes,streak_min_minutes,time_zone", "user_id.asc"],
];

function replaceOrPush(list, record) {
  const idx = list.findIndex(r => r.id === record.id);
  if (idx < 0) return [...list, record];
  const next = list.slice();
  next[idx] = record;
  return next;
}

function replaceAt(list, idx, record) {
  const next = list.slice();
  next[idx] = record;
  return next;
}

function removeAt(list, idx) {
  const next = list.slice();
  next.splice(idx, 1);
  return next;
}

export function createSupabaseBackend({
  url, anonKey, fetch: fetchFn = globalThis.fetch?.bind(globalThis), storage, now = () => Date.now(), randomId = () => crypto.randomUUID(),
}) {
  const base = cleanBaseUrl(url);
  const host = new URL(base).host;
  const auth = createSupabaseAuth({url: base, anonKey, fetch: fetchFn, storage, now});
  const consents = new Map();
  const subjectOrders = new Map();
  const loadedViews = new WeakMap();
  let workspaceAvailable;


  function scopeFor(userId) {
    return `supabase:${host}:${String(userId).slice(0, 12)}`;
  }

  function pruneConsents(currentNow) {
    for (const [key, entry] of consents) {
      if (entry.expiresAt < currentNow) consents.delete(key);
    }
    if (consents.size >= MAX_CONSENTS) consents.delete(consents.keys().next().value);
  }

  async function rest(path, {method = "GET", body, prefer, headers: extraHeaders, range} = {}, retried = false) {
    const session = await auth.getValidSession();
    if (!session?.access_token) throw httpError("Sign in to your Supabase account to continue.", 401);
    const headers = {apikey: anonKey, Authorization: `Bearer ${session.access_token}`, ...extraHeaders};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (prefer) headers.Prefer = prefer;
    const signal = timeoutSignal();
    const response = await fetchFn(`${base}/rest/v1/${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      ...(signal ? {signal} : {}),
    });
    if (response.status === 401 && !retried && session.refresh_token) {
      await auth.refreshSession(session.access_token);
      return rest(path, {method, body, prefer, headers: extraHeaders, range}, true);
    }
    const text = await response.text();
    if (!response.ok) {
      const parsed = safeParseJson(text, null);
      const message = parsed?.message || parsed?.error_description || "Supabase request failed.";
      if (range && response.status === 416 && parsed?.code === "PGRST103"
          && response.headers?.get("content-range") === "*/" + range.offset) return [];
      const status = ["23P01","23505"].includes(parsed?.code) ? 409 : response.status;
      throw httpError(parsed?.code === "23P01" ? "This session overlaps with an existing session." : message, status);
    }
    if (range) range.value = response.headers?.get?.("content-range");
    if (!text) return null;
    const parsed = safeParseJson(text, null);
    if (parsed === null) throw httpError("Unexpected response from Supabase.", 502);
    return parsed;
  }

  async function fetchAllRows(table, columns, order) {
    const rows = [];
    const seen = new Set();
    let expected;
    const incomplete = () => httpError("Incomplete history from Supabase. Please refresh.", 502);
    for (;;) {
      const offset = rows.length;
      const range = {offset};
      const page = await rest(`${table}?select=${columns}&order=${order}`, {
        range, prefer: offset ? undefined : "count=exact",
        headers: {Range: `${offset}-${offset + PAGE_SIZE - 1}`, "Range-Unit": "items"},
      });
      if (!Array.isArray(page)) throw incomplete();
      if (range.value) {
        const match = /^(?:(\d+)-(\d+)|\*)\/(\d+|\*)$/.exec(range.value);
        if (!match || (page.length ? Number(match[1]) !== offset || Number(match[2]) !== offset + page.length - 1
          : match[1] !== undefined)) throw incomplete();
        if (match[3] !== "*") {
          const total = Number(match[3]);
          if (expected !== undefined && expected !== total) throw incomplete();
          expected = total;
        }
      }
      for (const row of page) {
        const key = row.id ?? row.date ?? "settings";
        if (seen.has(key)) throw incomplete();
        seen.add(key);
        rows.push(row);
      }
      if (expected !== undefined) {
        if (rows.length > expected || (!page.length && rows.length !== expected)) throw incomplete();
        if (rows.length === expected) break;
      } else if (!page.length || (range.value === undefined && page.length < PAGE_SIZE)) break;
    }
    return rows;
  }

  async function fetchActiveTimerRows() {
    try {
      const rows = await rest("active_timer?select=draft,updated_at&limit=1");
      return Array.isArray(rows) ? rows : [];
    } catch (error) {
      if (error.status === 404) return [];
      throw error;
    }
  }

  async function saveActiveTimer(draft, {keepalive = false} = {}) {
    const updatedIso = new Date(Number.isFinite(draft?.updatedAt) ? draft.updatedAt : now()).toISOString();
    if (keepalive) {
      const session = auth.readSession();
      if (!session?.access_token || !session?.user?.id) return false;
      try {
        const response = await fetchFn(`${base}/rest/v1/active_timer`, {
          method: "POST",
          headers: {
            apikey: anonKey,
            Authorization: `Bearer ${session.access_token}`,
            "Content-Type": "application/json",
            Prefer: "resolution=merge-duplicates",
          },
          body: JSON.stringify({user_id: session.user.id, draft, updated_at: updatedIso}),
          keepalive: true,
        });
        return Boolean(response?.ok);
      } catch {
        return false;
      }
    }
    const session = await auth.getValidSession();
    if (!session?.user?.id) return false;
    await rest("active_timer", {
      method: "POST",
      prefer: "resolution=merge-duplicates",
      body: {user_id: session.user.id, draft, updated_at: updatedIso},
    });
    return true;
  }

  async function loadProgress(view, previous) {
    const session = await auth.getValidSession();
    const owner = session?.user?.id;
    if (!owner) throw httpError("Sign in to your Supabase account to continue.", 401);
    const scope = scopeFor(owner);
    const key = JSON.stringify(view);
    const last = loadedViews.get(previous);
    let workspace;
    if (view?.view && workspaceAvailable !== false) {
      const draft = readTimerDraft(scope, {storage, fallback: null});
      const p_request = {...view, sessionId: draft?.timer?.active?.id, breakId: draft?.timer?.rest?.id};
      if (last?.key === key && last.owner === owner) p_request.revision = last.revision;
      try {
        workspace = await rest("rpc/focus_workspace", {method:"POST", body:{p_request}});
        if (!workspace || Array.isArray(workspace) || !workspace.revision) throw httpError("Invalid workspace response.", 502);
        workspaceAvailable = true;
      } catch (error) {
        if (error.status !== 404) throw error;
        workspaceAvailable = false;
      }
    }
    let tables;
    if (workspace && !workspace.full) {
      const {savedSessionIds, savedBreakIds, active_timer} = workspace;
      if (!Array.isArray(savedSessionIds) || !Array.isArray(savedBreakIds)) throw httpError("Invalid completion data.", 502);
      if (workspace.unchanged) {
        if (!pinnedToCurrentAccount() || !last || last.key !== key || last.owner !== owner || workspace.revision !== last.revision) {
          throw httpError("Workspace changed. Please refresh.", 409);
        }
        return {...last.payload, snapshot: previous, remoteDraft: rowsToSnapshot({active_timer}).remoteDraft,
          savedSessionIds, savedBreakIds};
      }
      if (!workspace.tables || workspace.viewMeta?.view !== view.view) throw httpError("Invalid workspace view.", 502);
      tables = {...workspace.tables, active_timer};
    } else {
      const [tableResults, activeTimerRows] = await Promise.all([
        Promise.all(TABLE_SPECS.map(([name, columns, order]) => fetchAllRows(name, columns, order))),
        fetchActiveTimerRows(),
      ]);
      tables = Object.fromEntries(TABLE_SPECS.map(([name], idx) => [name, tableResults[idx]]));
      tables.active_timer = activeTimerRows;
    }
    function pinnedToCurrentAccount() { return auth.readSession()?.user?.id === owner; }
    if (!pinnedToCurrentAccount()) throw httpError("Account changed. Please sign in again.", 401);
    const {snapshot, sortedSubjects, hasUserSettings, remoteDraft} = rowsToSnapshot(tables);
    subjectOrders.clear();
    for (const row of sortedSubjects) {
      subjectOrders.set(row.id, Number.isSafeInteger(row.sort_order) ? row.sort_order : 0);
    }
    const payload = {source:"supabase", scope, userEmail:session.user.email ?? "", hasUserSettings};
    loadedViews.set(snapshot, {owner, payload});
    if (workspace && !workspace.full) {
      snapshot.viewMeta = workspace.viewMeta;
      loadedViews.set(snapshot, {owner, key, revision:workspace.revision, payload});
      return {...payload, snapshot, remoteDraft, savedSessionIds:workspace.savedSessionIds, savedBreakIds:workspace.savedBreakIds};
    }
    return {...payload, snapshot, remoteDraft};
  }

  function issueConfirmation(action, id, snapshot) {
    if (!["subject-archive", "subject-restore", "subject-delete"].includes(action)) {
      throw httpError("Unknown confirmation action.");
    }
    const subject = findSubject(snapshot, id);
    if (!subject) throw httpError("Subject not found.", 404);
    const currentNow = now();
    pruneConsents(currentNow);
    const token = randomId();
    consents.set(token, {owner:auth.readSession()?.user?.id, action, id: subject.id, name: subject.name, expiresAt: currentNow + 5 * 60000});
    return {token, name: subject.name};
  }

  function consumeConsent(token, subject, action) {
    const currentNow = now();
    pruneConsents(currentNow);
    const entry = consents.get(token);
    consents.delete(token);
    if (!entry || entry.owner !== auth.readSession()?.user?.id || entry.expiresAt < currentNow || entry.id !== subject.id || entry.name !== subject.name || entry.action !== action) {
      throw httpError("User confirmation is required. Please reopen the confirmation dialog.", 409);
    }
  }

  const eq = value => `eq.${encodeURIComponent(value)}`;
  const eqOr = value => `eq.${encodeURIComponent(pgQuote(value))}`;

  async function applyCommand(command, currentSnapshot) {
    const session = await auth.getValidSession();
    if (!session?.user?.id) throw httpError("Sign in to your Supabase account to continue.", 401);
    const userId = session.user.id;
    const loaded = loadedViews.get(currentSnapshot);
    if (loaded && loaded.owner !== userId) throw httpError("Account changed. Please sign in again.", 401);
    // Copy-on-write: shallow-clone only the mutated array(s) instead of deep-cloning the entire study history.
    const data = {...currentSnapshot};
    const currentNow = now();
    let result = {status: "saved"};

    switch (command.action) {
      case "practice-save": {
        let input;
        try { input = validatePracticeResult(command); }
        catch (error) { throw httpError(error.message); }
        const saved = await rest("rpc/save_practice_result", {method: "POST", body: {p_command: input}});
        const attempt = attemptFromRow(saved.attempt);
        const {subjectId} = attempt.results[0];
        const subjectIndex = data.subjects.findIndex(row => row.id === subjectId);
        if (saved.subject) {
          const subject = subjectFromRow(saved.subject);
          data.subjects = subjectIndex < 0 ? [...data.subjects, subject] : replaceAt(data.subjects, subjectIndex, subject);
          subjectOrders.set(subjectId, saved.subject.sort_order);
        } else if (subjectIndex >= 0) {
          data.subjects = removeAt(data.subjects, subjectIndex);
          subjectOrders.delete(subjectId);
        }
        data.practice = replaceOrPush(data.practice, attempt);
        result = {status: saved.status, id: attempt.id, subjectId};
        break;
      }
      case "subject-create": {
        const name = checkedSubjectName(command.name);
        const match = data.subjects.find(s => subjectKey(s.name) === subjectKey(name));
        if (match?.archived) throw httpError("This subject is archived. Restore it from the Archived list instead.", 409);
        if (match) { result = {status: "unchanged", id: match.id}; break; }
        const id = validText(command.id, 120);
        if (findSubject(data, id)) throw httpError("Subject ID is already in use.", 409);
        const color = command.color ?? subjectColors[data.subjects.length % subjectColors.length];
        if (!subjectColors.includes(color)) throw httpError("Invalid color choice.");
        let maxOrder = -1;
        for (const row of data.subjects) {
          const ord = subjectOrders.has(row.id) ? subjectOrders.get(row.id) : maxOrder + 1;
          if (ord > maxOrder) maxOrder = ord;
        }
        const sortOrder = maxOrder + 1;
        await rest("subjects", {method: "POST", body: {user_id: userId, id, name, color, archived: false, pinned: false, sort_order: sortOrder}});
        subjectOrders.set(id, sortOrder);
        data.subjects = [...data.subjects, {id, name, color, archived: false}];
        result = {status: "saved", id};
        break;
      }
      case "subject-update": {
        const idx = data.subjects.findIndex(s => s.id === command.id);
        if (idx < 0) throw httpError("Subject not found.", 404);
        const subject = data.subjects[idx];
        const name = checkedSubjectName(command.name);
        const dup = data.subjects.find(s => s.id !== subject.id && subjectKey(s.name) === subjectKey(name));
        if (dup) throw httpError("A subject with this name already exists.", 409);
        if (!subjectColors.includes(command.color)) throw httpError("Invalid color choice.");
        if (subject.name === name && subject.color === command.color) { result = {status: "unchanged"}; break; }
        await rest(`subjects?id=${eq(subject.id)}`, {method: "PATCH", body: {name, color: command.color}});
        data.subjects = replaceAt(data.subjects, idx, {...subject, name, color: command.color});
        break;
      }
      case "subject-pin": {
        const idx = data.subjects.findIndex(s => s.id === command.id);
        if (idx < 0) throw httpError("Subject not found.", 404);
        const subject = data.subjects[idx];
        if (typeof command.pinned !== "boolean") throw httpError("Choose a valid pin state.");
        if (subject.archived) throw httpError("Select an active subject to pin.", 409);
        if ((subject.pinned === true) === command.pinned) { result = {status: "unchanged", id: subject.id}; break; }
        await rest(`subjects?id=${eq(subject.id)}`, {method: "PATCH", body: {pinned: command.pinned}});
        const nextSubject = {...subject};
        if (command.pinned) nextSubject.pinned = true;
        else delete nextSubject.pinned;
        data.subjects = replaceAt(data.subjects, idx, nextSubject);
        result = {status: "saved", id: subject.id};
        break;
      }
      case "subject-move": {
        const subject = findSubject(data, command.id);
        if (!subject) throw httpError("Subject not found.", 404);
        if (!["up", "down"].includes(command.direction)) throw httpError("Invalid sort direction.");
        const active = data.subjects.filter(row => !row.archived && (row.pinned === true) === (subject.pinned === true));
        const other = active[active.indexOf(subject) + (command.direction === "up" ? -1 : 1)];
        if (!other || subject.archived) { result = {status: "unchanged"}; break; }
        const i = data.subjects.indexOf(subject);
        const j = data.subjects.indexOf(other);
        const nextSubjects = data.subjects.slice();
        [nextSubjects[i], nextSubjects[j]] = [nextSubjects[j], nextSubjects[i]];
        const updates = [];
        for (let idx = 0; idx < nextSubjects.length; idx++) {
          const row = nextSubjects[idx];
          if (subjectOrders.get(row.id) !== idx) {
            updates.push([row.id, idx]);
          }
        }
        if (workspaceAvailable) {
          await rest("rpc/focus_order_subjects", {method:"POST", body:{p_ids:nextSubjects.map(row => row.id)}});
        } else {
          await Promise.all(updates.map(([rowId, ord]) =>
            rest(`subjects?id=${eq(rowId)}`, {method: "PATCH", body: {sort_order: ord}})));
        }
        for (const [rowId, ord] of updates) subjectOrders.set(rowId, ord);
        data.subjects = nextSubjects;
        break;
      }
      case "subject-archive":
      case "subject-restore": {
        const idx = data.subjects.findIndex(s => s.id === command.id);
        if (idx < 0) throw httpError("Subject not found.", 404);
        const subject = data.subjects[idx];
        consumeConsent(command.consent, subject, command.action);
        const archived = command.action === "subject-archive";
        if (subject.archived === archived) { result = {status: "unchanged"}; break; }
        await rest(`subjects?id=${eq(subject.id)}`, {method: "PATCH", body: {archived}});
        data.subjects = replaceAt(data.subjects, idx, {...subject, archived});
        break;
      }
      case "subject-delete": {
        const subject = findSubject(data, command.id);
        if (!subject) throw httpError("Subject not found.", 404);
        consumeConsent(command.consent, subject, "subject-delete");
        if (command.agreed !== true) throw httpError("Confirm the deletion checkbox before deleting this subject.", 409);
        const typed = typeof command.confirmName === "string" ? checkedSubjectName(command.confirmName) : "";
        if (typed !== subject.name) throw httpError(`Type "${subject.name}" exactly to confirm permanent deletion.`, 409);
        const practicePatches = [];
        let practiceChanged = false;
        const nextPractice = data.practice.map(attempt => {
          const rows = attempt.results ?? [];
          if (!rows.some(row => row.subjectId === subject.id && !row.subjectName)) return attempt;
          practiceChanged = true;
          const nextResults = rows.map(row => (row.subjectId === subject.id && !row.subjectName ? {...row, subjectName: subject.name} : row));
          if (!workspaceAvailable) practicePatches.push(rest(`practice_attempts?id=${eq(attempt.id)}`, {method: "PATCH", body: {results: nextResults}}));
          return {...attempt, results: nextResults};
        });
        if (workspaceAvailable) {
          await rest("rpc/focus_delete_subject", {method:"POST", body:{p_id:subject.id,p_name:typed}});
        } else {
          await Promise.all([
            rest(`study_sessions?subject_id=${eq(subject.id)}&subject_name=is.null`, {method: "PATCH", body: {subject_name: subject.name}}),
            rest(`tasks?subject_id=${eq(subject.id)}&subject_name=is.null`, {method: "PATCH", body: {subject_name: subject.name}}),
            rest(`syllabus_nodes?subject_id=${eq(subject.id)}&subject_name=is.null`, {method: "PATCH", body: {subject_name: subject.name}}),
            ...practicePatches,
          ]);
          await rest(`subjects?id=${eq(subject.id)}`, {method: "DELETE"});
        }
        const tag = rows => rows.map(row => (row.subjectId === subject.id && !row.subjectName ? {...row, subjectName: subject.name} : row));
        if (practiceChanged) data.practice = nextPractice;
        data.sessions = tag(data.sessions);
        data.tasks = tag(data.tasks);
        data.syllabus = tag(data.syllabus);
        subjectOrders.delete(subject.id);
        data.subjects = data.subjects.filter(s => s.id !== subject.id);
        result = {status: "saved", id: subject.id};
        break;
      }
      case "session-save":
      case "session-edit": {
        const id = validText(command.id, 120);
        const currentIdx = data.sessions.findIndex(r => r.id === id);
        const current = currentIdx >= 0 ? data.sessions[currentIdx] : undefined;
        const subject = findSubject(data, command.subjectId);
        if (!subject) throw httpError("Select an existing subject.");
        const isEdit = command.action === "session-edit";
        if (isEdit && !current) throw httpError("Session not found.", 404);
        if (!isEdit && current) {
          if (current.subjectId === subject.id && current.kind === command.kind && segmentsEqual(current.segments, command.segments)) {
            result = {status: "unchanged", id}; break;
          }
          throw httpError("Session ID is already in use.", 409);
        }
        let nextSession;
        if (isEdit && command.preserveTime === true) {
          const {subjectName: prevName, ...baseRow} = current;
          nextSession = subject.id === current.subjectId && prevName
            ? {...baseRow, subjectId: subject.id, subjectName: prevName}
            : {...baseRow, subjectId: subject.id};
        } else {
          const kind = isEdit ? "manual" : command.kind;
          if (!["timer", "manual"].includes(kind)) throw httpError("Invalid session type.");
          const maxMs = kind === "timer" ? MAX_TIMER_SESSION_MS : MAX_MANUAL_SESSION_MS;
          nextSession = {
            id, subjectId: subject.id, kind,
            segments: parseSegments(command.segments, currentNow, 1000, maxMs, msg => httpError(msg)),
          };
        }
        if (subject.archived && current?.subjectId !== subject.id && (current || nextSession.kind !== "timer")) {
          throw httpError("Select an active subject.");
        }
        if (sessionsOverlap(data.sessions, id, nextSession.segments ?? [])) {
          throw httpError("This session overlaps with an existing session.", 409);
        }
        const body = {
          user_id: userId, id: nextSession.id, subject_id: nextSession.subjectId,
          subject_name: nextSession.subjectName ?? null, kind: nextSession.kind,
          date: nextSession.date ?? null, start_time: nextSession.startTime ?? null,
          duration_seconds: nextSession.durationSeconds ?? null, segments: nextSession.segments ?? null,
        };
        if (workspaceAvailable) {
          await rest("rpc/focus_save_interval", {method:"POST", body:{p_row:body,p_edit:isEdit,p_break:false}});
        } else {
          await rest("study_sessions", {method:"POST", prefer:"resolution=merge-duplicates", body});
        }
        data.sessions = currentIdx >= 0 ? replaceAt(data.sessions, currentIdx, nextSession) : [...data.sessions, nextSession];
        result = {status: "saved", id};
        break;
      }
      case "session-delete": {
        const id = validText(command.id, 120);
        const idx = data.sessions.findIndex(r => r.id === id);
        if (idx < 0) throw httpError("Session not found.", 404);
        await rest(`study_sessions?id=${eq(id)}`, {method: "DELETE"});
        data.sessions = removeAt(data.sessions, idx);
        result = {status: "saved", id};
        break;
      }
      case "break-save": {
        const id = validText(command.id, 120);
        const kind = command.kind ?? "rest";
        if (!["rest", "manual"].includes(kind)) throw httpError("Invalid break type.");
        const segments = parseSegments(command.segments, currentNow, 1000, MAX_BREAK_MS, msg => httpError(msg));
        const record = {id, kind, segments};
        const current = data.breaks.find(r => r.id === id);
        if (current && current.kind === kind && segmentsEqual(current.segments, segments)) { result = {status: "unchanged", id}; break; }
        if (current) throw httpError("Break ID is already in use.", 409);
        const body = {user_id: userId, id, kind, segments};
        if (workspaceAvailable) {
          await rest("rpc/focus_save_interval", {method:"POST", body:{p_row:body,p_edit:false,p_break:true}});
        } else {
          await rest("breaks", {method:"POST", prefer:"resolution=merge-duplicates", body});
        }
        data.breaks = [...data.breaks, record];
        result = {status: "saved", id};
        break;
      }
      case "break-delete": {
        const id = validText(command.id, 120);
        const idx = data.breaks.findIndex(r => r.id === id);
        if (idx < 0) throw httpError("Break not found.", 404);
        await rest(`breaks?id=${eq(id)}`, {method: "DELETE"});
        data.breaks = removeAt(data.breaks, idx);
        result = {status: "saved", id};
        break;
      }
      case "task-save": {
        const id = validText(command.id, 120);
        const title = validText(command.title, 160);
        const date = validDateStr(command.date);
        const subjectId = command.subjectId ? validText(command.subjectId, 120) : null;
        if (subjectId && !findSubject(data, subjectId)) throw httpError("Select an existing subject.");
        const status = command.status ?? "todo";
        if (!TASK_STATES.includes(status)) throw httpError("Invalid task status.");
        await rest("tasks", {
          method: "POST", prefer: "resolution=merge-duplicates",
          body: {user_id: userId, id, subject_id: subjectId, subject_name: null, title, date, status},
        });
        data.tasks = replaceOrPush(data.tasks, {id, subjectId, title, date, status});
        result = {status: "saved", id};
        break;
      }
      case "task-reschedule": {
        const id = validText(command.id, 120);
        const fromDate = validDateStr(command.fromDate);
        const date = validDateStr(command.date);
        if (date !== shiftDay(fromDate, 1)) throw httpError("Select the next study day.");
        const idx = data.tasks.findIndex(r => r.id === id);
        if (idx < 0) throw httpError("Task not found.", 404);
        const task = data.tasks[idx];
        if (task.date === date) { result = {status: "unchanged", id}; break; }
        if (fromDate !== studyDay(currentNow, data.settings?.timeZone)) throw httpError("The current study day has changed.", 409);
        if (task.date !== fromDate) throw httpError("The task date has changed.", 409);
        if (task.status === "done") throw httpError("This task is already done.", 409);
        await rest(`tasks?id=${eq(id)}`, {method: "PATCH", body: {date}});
        data.tasks = replaceAt(data.tasks, idx, {...task, date});
        result = {status: "saved", id};
        break;
      }
      case "task-toggle": {
        const id = validText(command.id, 120);
        const idx = data.tasks.findIndex(r => r.id === id);
        if (idx < 0) throw httpError("Task not found.", 404);
        const task = data.tasks[idx];
        const nextStatus = command.status ?? TASK_STATES[(TASK_STATES.indexOf(task.status) + 1) % TASK_STATES.length];
        if (!TASK_STATES.includes(nextStatus)) throw httpError("Invalid task status.");
        if (task.status === nextStatus) { result = {status: "unchanged", id}; break; }
        await rest(`tasks?id=${eq(id)}`, {method: "PATCH", body: {status: nextStatus}});
        data.tasks = replaceAt(data.tasks, idx, {...task, status: nextStatus});
        result = {status: "saved", id};
        break;
      }
      case "task-delete": {
        const id = validText(command.id, 120);
        const idx = data.tasks.findIndex(r => r.id === id);
        if (idx < 0) throw httpError("Task not found.", 404);
        await rest(`tasks?id=${eq(id)}`, {method: "DELETE"});
        data.tasks = removeAt(data.tasks, idx);
        result = {status: "saved", id};
        break;
      }
      case "dday-save": {
        const id = validText(command.id, 120);
        const title = validText(command.title, 100);
        const date = validDateStr(command.date);
        await rest("ddays", {method: "POST", prefer: "resolution=merge-duplicates", body: {user_id: userId, id, title, date}});
        data.ddays = replaceOrPush(data.ddays, {id, title, date});
        result = {status: "saved", id};
        break;
      }
      case "dday-delete": {
        const id = validText(command.id, 120);
        const idx = data.ddays.findIndex(r => r.id === id);
        if (idx < 0) throw httpError("D-Day target not found.", 404);
        await rest(`ddays?id=${eq(id)}`, {method: "DELETE"});
        data.ddays = removeAt(data.ddays, idx);
        result = {status: "saved", id};
        break;
      }
      case "dayoff-toggle": {
        const date = validDateStr(command.date);
        const idx = data.dayOffs.indexOf(date);
        if (idx >= 0) {
          await rest(`day_offs?date=${eq(date)}`, {method: "DELETE"});
          data.dayOffs = removeAt(data.dayOffs, idx);
          result = {status: "saved", date, dayOff: false};
        } else {
          await rest("day_offs", {method: "POST", prefer: "resolution=ignore-duplicates", body: {user_id: userId, date}});
          data.dayOffs = [...data.dayOffs, date].sort();
          result = {status: "saved", date, dayOff: true};
        }
        break;
      }
      case "goal-update": {
        const dailyGoalMinutes = Number(command.dailyGoalMinutes);
        const streakMinMinutes = Number(command.streakMinMinutes);
        const ok = Number.isSafeInteger(dailyGoalMinutes) && dailyGoalMinutes >= 15 && dailyGoalMinutes <= 1440
          && Number.isSafeInteger(streakMinMinutes) && streakMinMinutes >= 5 && streakMinMinutes <= 720;
        if (!ok) throw httpError("Daily goal must be 15 to 1440 minutes and streak minimum must be 5 to 720 minutes.");
        let timeZone = data.settings?.timeZone ?? DEFAULT_TIMEZONE;
        if (command.timeZone !== undefined && command.timeZone !== null && command.timeZone !== "") {
          if (!isValidTimeZone(command.timeZone)) throw httpError("Select a valid IANA time zone.");
          timeZone = command.timeZone.trim();
        }
        await rest("user_settings", {
          method: "POST", prefer: "resolution=merge-duplicates",
          body: {
            user_id: userId, daily_goal_minutes: dailyGoalMinutes, streak_min_minutes: streakMinMinutes,
            time_zone: timeZone, updated_at: new Date(currentNow).toISOString(),
          },
        });
        data.settings = {dailyGoalMinutes, streakMinMinutes, timeZone};
        break;
      }
      case "syllabus-save": {
        const id = validText(command.id, 120);
        const subjectId = validText(command.subjectId, 120);
        if (!findSubject(data, subjectId)) throw httpError("Select an existing subject.");
        const title = validText(command.title, 140);
        const stage = command.stage ?? "untouched";
        if (!MASTERY_STAGES.includes(stage)) throw httpError("Invalid mastery stage.");
        const parentId = command.parentId ? validText(command.parentId, 120) : null;
        const existing = data.syllabus.find(r => r.id === id);
        const hasChildren = data.syllabus.some(r => r.parentId === id);
        if (parentId && hasChildren) {
          throw httpError("Move or remove subtopics before nesting this chapter under another chapter.");
        }
        if (existing && existing.subjectId !== subjectId && hasChildren) {
          throw httpError("Move or remove subtopics before moving this chapter to another subject.");
        }
        if (parentId) {
          const parent = data.syllabus.find(r => r.id === parentId);
          if (!parent || parent.subjectId !== subjectId || parent.parentId !== null || parent.id === id) {
            throw httpError("Select a valid top-level chapter in the same subject.");
          }
        }
        await rest("syllabus_nodes", {
          method: "POST", prefer: "resolution=merge-duplicates",
          body: {user_id: userId, id, subject_id: subjectId, subject_name: null, parent_id: parentId, title, stage},
        });
        data.syllabus = replaceOrPush(data.syllabus, {id, subjectId, parentId, title, stage});
        result = {status: "saved", id};
        break;
      }
      case "syllabus-cycle": {
        const id = validText(command.id, 120);
        const idx = data.syllabus.findIndex(r => r.id === id);
        if (idx < 0) throw httpError("Syllabus item not found.", 404);
        const node = data.syllabus[idx];
        const nextStage = command.stage ?? MASTERY_STAGES[(MASTERY_STAGES.indexOf(node.stage) + 1) % MASTERY_STAGES.length];
        if (!MASTERY_STAGES.includes(nextStage)) throw httpError("Invalid mastery stage.");
        if (node.stage === nextStage) { result = {status: "unchanged", id}; break; }
        await rest(`syllabus_nodes?id=${eq(id)}`, {method: "PATCH", body: {stage: nextStage}});
        data.syllabus = replaceAt(data.syllabus, idx, {...node, stage: nextStage});
        result = {status: "saved", id, stage: nextStage};
        break;
      }
      case "syllabus-delete": {
        const id = validText(command.id, 120);
        if (!data.syllabus.some(r => r.id === id)) throw httpError("Syllabus item not found.", 404);
        const toRemove = new Set([id]);
        let grew = true;
        while (grew) {
          grew = false;
          for (const row of data.syllabus) {
            if (row.parentId && toRemove.has(row.parentId) && !toRemove.has(row.id)) {
              toRemove.add(row.id);
              grew = true;
            }
          }
        }
        for (const row of data.syllabus) {
          if (toRemove.has(row.id) && row.id !== id && row.parentId !== id) {
            await rest(`syllabus_nodes?id=${eq(row.id)}`, {method: "DELETE"});
          }
        }
        await rest(`syllabus_nodes?or=(id.${eqOr(id)},parent_id.${eqOr(id)})`, {method: "DELETE"});
        data.syllabus = data.syllabus.filter(r => !toRemove.has(r.id));
        result = {status: "saved", id};
        break;
      }
      case "season-save": {
        const id = validText(command.id, 120);
        const name = validText(command.name, 80);
        const startDate = validDateStr(command.startDate);
        const endDate = command.endDate ? validDateStr(command.endDate) : null;
        if (endDate && endDate < startDate) throw httpError("End date cannot be earlier than start date.");
        const active = Boolean(command.active);
        const nextSeasons = active ? data.seasons.map(arc => arc.active ? {...arc, active:false} : arc) : data.seasons;
        const row = {id, name, start_date:startDate, end_date:endDate, active};
        if (workspaceAvailable) {
          await rest("rpc/focus_save_arc", {method:"POST", body:{p_arc:row}});
        } else {
          if (active) await rest("focus_arcs?active=eq.true", {method:"PATCH", body:{active:false}});
          await rest("focus_arcs", {method:"POST", prefer:"resolution=merge-duplicates", body:{user_id:userId, ...row}});
        }
        data.seasons = replaceOrPush(nextSeasons, {id, name, startDate, endDate, active})
          .sort((a, b) => b.startDate.localeCompare(a.startDate));
        result = {status: "saved", id};
        break;
      }
      case "season-delete": {
        const id = validText(command.id, 120);
        const idx = data.seasons.findIndex(r => r.id === id);
        if (idx < 0) throw httpError("Focus arc not found.", 404);
        await rest(`focus_arcs?id=${eq(id)}`, {method: "DELETE"});
        data.seasons = removeAt(data.seasons, idx);
        result = {status: "saved", id};
        break;
      }
      default:
        throw httpError("Unknown action.");
    }

    if (auth.readSession()?.user?.id !== userId) throw httpError("Account changed. Please sign in again.", 401);
    if (loaded) loadedViews.set(data, {...loaded, revision:undefined});
    return {source: "supabase", scope: scopeFor(userId), snapshot: result.status === "unchanged" && command.action !== "practice-save" ? currentSnapshot : data, userEmail: session.user.email ?? "", result};
  }

  return {
    mode: "supabase",
    auth,
    loadProgress,
    applyCommand,
    issueConfirmation,
    syncActiveTimer: saveActiveTimer,
    signIn: auth.signIn,
    signUp: auth.signUp,
    requestPasswordReset: auth.requestPasswordReset,
    beginRecovery: auth.beginRecovery,
    clearRecovery: auth.clearRecovery,
    updatePassword: auth.updatePassword,
    signOut: auth.signOut,
    getUserEmail: auth.getUserEmail,
    hasSession: async () => Boolean(await auth.getValidSession({allowTransientFallback: true})),
  };
}
