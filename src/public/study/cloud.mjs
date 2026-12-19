// Focus owns authentication. Only the workspace and reading-position RPCs are shared here.
import { createAccountAuth } from '../core/auth.mjs';
import { LocalisedError } from './i18n.mjs';
import { assertCloudCapacity } from './learning-model.mjs';
import { validateReadingPosition } from './reader-model.mjs';

export function createStudyCloud(storage = null, fetchFn = globalThis.fetch) {
  const project = globalThis.focusDesktop?.origin ?? globalThis.location?.origin ?? "local";
  const auth = createAccountAuth({storage, fetch:fetchFn});
  let user = null, epoch = 0, listener;

  async function refreshAuth() {
    const before = epoch;
    const session = await auth.getValidSession();
    if (before !== epoch) return;
    if (user?.id !== session?.user?.id) epoch++;
    user = session?.user ?? null;
    listener?.({ user, project });
  }
  function watchAuth(callback) {
    listener = callback;
    window.addEventListener('storage', event => {
      if (!event.key || event.key === 'focus:session') refreshAuth();
    });
    window.addEventListener('pageshow', refreshAuth);
    window.addEventListener('focus', refreshAuth);
    refreshAuth();
  }
  function assertCurrentContext(context) {
    if (!context?.userId || context.project !== project || context.epoch !== epoch ||
        context.userId !== user?.id || context.userId !== auth.readSession()?.user?.id)
      throw new LocalisedError('error.accountChanged');
  }
  async function request(context, path, body, keepalive = false) {
    const session = await auth.getValidSession();
    assertCurrentContext(context);
    const response = await fetchFn('/api/data/' + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        'X-Focus-Session': session.sessionId,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: globalThis.focusSession ? AbortSignal.any([globalThis.focusSession.signal, AbortSignal.timeout(30000)]) : AbortSignal.timeout(30000),
      keepalive,
    });
    const result = await response.json();
    assertCurrentContext(context);
    if (!response.ok) {
      if (result?.message === 'CLOUD_CONFLICT') throw new LocalisedError('error.cloudConflict');
      if (result?.message === 'ACCOUNT_CHANGED') throw new LocalisedError('error.accountChanged');
      throw new LocalisedError('error.cloudNetwork');
    }
    if (body) {
      if (!Number.isSafeInteger(result) || result !== body.p_expected_revision + 1)
        throw new LocalisedError('http.invalidResponse');
      return result;
    }
    if (!Array.isArray(result) || result.length > 1 ||
        (result.length && (!Number.isSafeInteger(result[0]?.revision) || result[0].revision < 1)))
      throw new LocalisedError('http.invalidResponse');
    return result[0];
  }
  async function load(knownRevision) {
    const context = { userId: user?.id, project, epoch };
    const path = 'ruang_workspaces?user_id=eq.' + encodeURIComponent(context.userId) + '&select=';
    if (knownRevision > 0) {
      const row = await request(context, path + 'revision');
      if (row?.revision === knownRevision) return { context, revision: knownRevision, notModified: true };
    }
    const row = await request(context, path + 'data,revision,updated_at');
    if (row && !row.data) throw new LocalisedError('http.invalidResponse');
    return { context, data: row?.data ?? null, revision: row?.revision ?? 0 };
  }
  async function save(data, revision, context) {
    assertCloudCapacity(data);
    return request(context, 'rpc/save_ruang_workspace', {
      p_data: data, p_expected_revision: revision, p_expected_user_id: context.userId,
    });
  }
  async function readingPosition(body, { keepalive } = {}) {
    const context = { userId: body.expectedUserId, project, epoch };
    if (body.action === 'save') {
      const position = validateReadingPosition(body.position);
      if (position.materialId !== body.materialId) throw new LocalisedError('http.invalid');
      const revision = await request(context, 'rpc/save_reading_position', {
        p_position: position, p_expected_revision: body.revision, p_expected_user_id: context.userId,
      }, keepalive);
      return { context, revision, position };
    }
    const row = await request(context, 'reading_positions?user_id=eq.' + encodeURIComponent(context.userId)
      + '&material_id=eq.' + encodeURIComponent(body.materialId) + '&limit=1');
    const position = row ? validateReadingPosition({
      materialId: row.material_id, contentVersion: row.content_version, pageId: row.page_id,
      anchorId: row.anchor_id, offset: row.offset_fraction, clientUpdatedAt: row.client_updated_at,
    }) : null;
    return { context, revision: row?.revision ?? 0, position };
  }
  async function signOut() {
    await auth.signOut();
    await refreshAuth();
  }
  return {
    enabled: true, getConfig: () => ({ url: project }), watchAuth, refreshAuth,
    assertCurrentContext, checkContext: assertCurrentContext, load, save, readingPosition, signOut,
  };
}

export default createStudyCloud(null);
