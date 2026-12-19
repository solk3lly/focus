import {
  sameReadingLocation,
  validateReadingPosition,
} from './reader-model.mjs';

export function createReadingResume({
  request,
  delay = 900,
  onStatus = () => {},
}) {
  let account = null,
    epoch = 0,
    timer = null,
    running = null,
    error = null;
  const pending = new Map(),
    revisions = new Map(),
    acknowledged = new Map(),
    localChanges = new Map();
  const status = (materialId) => ({
    pending: pending.size,
    saving: !!running,
    error,
    authenticated: !!account,
    hasSavedPosition: materialId ? acknowledged.has(materialId) : false,
  });
  const emit = () => onStatus(status());
  const latestPosition = (materialId) => {
    const value = pending.get(materialId) || acknowledged.get(materialId);
    return value ? { ...value } : null;
  };
  const sameScope = (scope, token) =>
    epoch === token &&
    account?.userId === scope.userId &&
    account?.project === scope.project;
  const validContext = (response, scope) =>
    response?.context?.userId === scope.userId &&
    response?.context?.project === scope.project;
  function setAccount(next) {
    if (next?.userId === account?.userId && next?.project === account?.project)
      return;
    epoch++;
    clearTimeout(timer);
    timer = null;
    account = next?.userId ? { ...next } : null;
    pending.clear();
    revisions.clear();
    acknowledged.clear();
    localChanges.clear();
    error = null;
    emit();
  }
  function assertReadRevision(result, scope) {
    if (!validContext(result, scope))
      throw new Error('Invalid reading-position context');
    if (!Number.isSafeInteger(result.revision) || result.revision < 0)
      throw new Error('Invalid reading-position revision');
  }
  function readPosition(result, scope, materialId) {
    assertReadRevision(result, scope);
    const position = result.position
      ? validateReadingPosition(result.position)
      : null;
    if (position && position.materialId !== materialId)
      throw new Error('Reading-position material mismatch');
    return position;
  }
  function schedulePending(materialId) {
    if (!pending.has(materialId)) return;
    if (running || timer) return;
    timer = setTimeout(() => {
      timer = null;
      void flush();
    }, delay);
  }
  function readFailed(failure, scope, token) {
    if (!sameScope(scope, token)) return null;
    error = failure;
    emit();
    throw failure;
  }
  function locallyChanged(materialId, changesAtStart) {
    return pending.has(materialId) ||
      (localChanges.get(materialId) || 0) !== changesAtStart;
  }
  async function load(materialId) {
    if (!account) return null;
    const scope = { ...account },
      token = epoch,
      changesAtStart = localChanges.get(materialId) || 0;
    try {
      const result = await request({
        action: 'read',
        materialId,
        expectedUserId: scope.userId,
      });
      if (!sameScope(scope, token)) return null;
      const position = readPosition(result, scope, materialId);
      if (result.revision < (revisions.get(materialId) || 0)) return null;
      revisions.set(materialId, result.revision);
      if (position) acknowledged.set(materialId, position);
      error = null;
      emit();
      schedulePending(materialId);
      return locallyChanged(materialId, changesAtStart) ? null : position;
    } catch (failure) {
      return readFailed(failure, scope, token);
    }
  }
  function update(value) {
    const position = validateReadingPosition(value);
    if (!account) return;
    localChanges.set(
      position.materialId,
      (localChanges.get(position.materialId) || 0) + 1,
    );
    if (
      !pending.has(position.materialId) &&
      sameReadingLocation(position, acknowledged.get(position.materialId))
    )
      return;
    pending.set(position.materialId, position);
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void flush();
    }, delay);
    emit();
  }
  async function flush({ keepalive = false } = {}) {
    clearTimeout(timer);
    timer = null;
    if (running) return running;
    if (!account || !pending.size) return;
    const scope = { ...account },
      token = epoch;
    running = (async () => {
      while (sameScope(scope, token) && pending.size) {
        const materialId = pending.keys().next().value;
        try {
          if (!revisions.has(materialId)) {
            await load(materialId);
            if (!sameScope(scope, token) || !revisions.has(materialId)) break;
          }
          const position = pending.get(materialId);
          if (!position) continue;
          const result = await request(
            {
              action: 'save',
              materialId,
              position,
              revision: revisions.get(materialId) || 0,
              expectedUserId: scope.userId,
            },
            { keepalive },
          );
          if (!sameScope(scope, token)) return;
          if (
            !validContext(result, scope) ||
            !Number.isSafeInteger(result.revision) ||
            result.revision !== (revisions.get(materialId) || 0) + 1
          )
            throw new Error('Invalid reading-position acknowledgement');
          revisions.set(materialId, result.revision);
          acknowledged.set(materialId, position);
          if (pending.get(materialId) === position) pending.delete(materialId);
          error = null;
        } catch (failure) {
          if (sameScope(scope, token)) error = failure;
          break;
        }
      }
    })();
    emit();
    try {
      await running;
    } finally {
      running = null;
      emit();
      if (epoch !== token && account && pending.size)
        timer = setTimeout(() => {
          timer = null;
          void flush();
        }, delay);
    }
  }
  function dispose() {
    clearTimeout(timer);
    timer = null;
    epoch++;
    account = null;
    pending.clear();
  }
  return { setAccount, load, latestPosition, update, flush, status, dispose };
}
