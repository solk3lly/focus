import { createAccountAuth } from '../core/auth.mjs';
import { LocalisedError } from './i18n.mjs';

// Separate private document and revision from the legacy Odd workspace.
export function createLibraryCloud(storage, fetchFn = globalThis.fetch) {
  const project = globalThis.focusDesktop?.origin ?? globalThis.location?.origin ?? "local";
  const auth = createAccountAuth({storage, fetch:fetchFn});
  let identity = null, generation = 0, authListener = null;
  async function session() {
    const before = generation, value = await auth.getValidSession();
    if (before !== generation || !value?.user?.id) throw new LocalisedError('error.accountChanged');
    if (identity && identity !== value.user.id) generation++;
    identity = value.user.id;
    return value;
  }
  async function request(path, body, userId) {
    const s = await session(), e = generation;
    if (userId && s.user.id !== userId) throw new LocalisedError('error.accountChanged');
    const response = await fetchFn('/api/data/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'X-Focus-Session': s.sessionId,
        'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}), signal: globalThis.focusSession ? AbortSignal.any([globalThis.focusSession.signal, AbortSignal.timeout(30000)]) : AbortSignal.timeout(30000),
    });
    const payload = await response.json();
    if (e !== generation || identity !== s.user.id || auth.readSession()?.user?.id !== s.user.id) throw new LocalisedError('error.accountChanged');
    if (!response.ok) {
      if (payload?.message === 'CLOUD_CONFLICT') throw new LocalisedError('error.cloudConflict');
      if (payload?.message === 'ACCOUNT_CHANGED') throw new LocalisedError('error.accountChanged');
      throw new LocalisedError('error.cloudNetwork');
    }
    return { payload, userId: s.user.id };
  }
  async function refreshAuth() {
    try {
      const value = await auth.getValidSession();
      const userId = value?.user?.id ?? null;
      if (identity && identity !== userId) generation++;
      identity = userId; authListener?.({ user: value?.user ?? null, project });
    } catch {
      if (identity) generation++;
      identity = null; authListener?.({ user: null, project });
    }
  }
  function watchAuth(callback) {
    authListener = callback;
    if (storage) {
      globalThis.window?.addEventListener('storage', (event) => {
        if (!event.key || event.key === 'focus:session') refreshAuth();
      });
    }
    globalThis.window?.addEventListener('pageshow', refreshAuth);
    globalThis.window?.addEventListener('focus', refreshAuth);
    refreshAuth();
  }
  return {
    enabled: true,
    watchAuth,
    async loadLibrary() {
      const s = await session(), userId = s.user.id;
      const { payload } = await request('odd_library_workspaces?user_id=eq.' + encodeURIComponent(userId) + '&select=data,revision&limit=1', null, userId);
      if (!Array.isArray(payload) || payload.length > 1) throw new LocalisedError('http.invalidResponse');
      const row = payload[0];
      if (row && (!Number.isSafeInteger(row.revision) || row.revision < 1 || !row.data)) throw new LocalisedError('http.invalidResponse');
      return { data: row?.data ?? null, revision: row?.revision ?? 0, context: { userId, project, revision: row?.revision ?? 0 } };
    },
    async saveLibrary(data, context) {
      if (!context?.userId || context.project !== project) throw new LocalisedError('error.accountChanged');
      const { payload } = await request('rpc/save_odd_library', {
        p_data: data, p_expected_revision: context.revision, p_expected_user_id: context.userId,
      }, context.userId);
      if (!Number.isSafeInteger(payload) || payload !== context.revision + 1) throw new LocalisedError('http.invalidResponse');
      return payload;
    },
    clear() { generation++; identity = null; },
  };
}
