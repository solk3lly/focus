// In-memory workspace transaction facade. Browser IndexedDB and localStorage are intentionally not used.
// Durable storage lives strictly in PostgreSQL (ruang_workspaces, odd_library_workspaces, client_backups).
import { LocalisedError } from './i18n.mjs';

const prefix = 'ruang.workspace.v3.';
let cache = new Map(),
  historyRows = [],
  activeTx = false,
  workingCache = null,
  commitCallbacks = [];
const pending = new Set();

export function setRepositoryScope() {}
export function afterWorkspaceCommit(operation) {
  if (activeTx) commitCallbacks.push(operation);
  else operation();
}

export const workspaceStorage = {
  getItem(key) {
    return (activeTx ? workingCache : cache).get(key) ?? null;
  },
  setItem(key, value) {
    if (key.startsWith(prefix) && !activeTx) throw new LocalisedError('error.lockFailed');
    (activeTx ? workingCache : cache).set(key, String(value));
    if (activeTx) pending.add(key);
  },
  removeItem(key) {
    if (key.startsWith(prefix) && !activeTx) throw new LocalisedError('error.lockFailed');
    (activeTx ? workingCache : cache).delete(key);
    if (activeTx) pending.add(key);
  },
  afterCommit: afterWorkspaceCommit,
};

let localTail = Promise.resolve();
export function withWorkspaceLock(operation) {
  const run = async () => {
    const previous = cache;
    workingCache = new Map(cache);
    activeTx = true;
    pending.clear();
    commitCallbacks = [];
    let result;
    try {
      result = operation();
      if (result?.then) throw new LocalisedError('error.lockSync');
      cache = workingCache;
      workingCache = null;
      activeTx = false;
      pending.clear();
      const callbacks = commitCallbacks;
      commitCallbacks = [];
      for (const callback of callbacks) callback();
      return result;
    } catch (error) {
      cache = previous;
      workingCache = null;
      activeTx = false;
      pending.clear();
      commitCallbacks = [];
      throw error;
    }
  };
  const result = localTail.then(run, run);
  localTail = result.catch(() => {});
  return result;
}

export function snapshot(key, raw, reason = 'change') {
  if (!activeTx || !raw) return;
  historyRows.push({ id: crypto.randomUUID(), key, at: Date.now(), reason, raw });
  const matching = historyRows.filter((row) => row.key === key).sort((a, b) => b.at - a.at);
  const keep = new Set(matching.slice(0, 10).map((row) => row.id));
  historyRows = historyRows.filter((row) => row.key !== key || keep.has(row.id));
}

export async function snapshots(key) {
  return historyRows.filter((row) => row.key === key).sort((a, b) => b.at - a.at);
}

export async function forgetWorkspace(key, options = {}) {
  return withWorkspaceLock(() => {
    if (
      Object.hasOwn(options, 'expectedRaw') &&
      workspaceStorage.getItem(key) !== options.expectedRaw
    ) {
      throw new LocalisedError('error.tabConflict');
    }
    workspaceStorage.removeItem(key);
    historyRows = historyRows.filter((row) => row.key !== key);
  }, [key]);
}

export async function storageEstimate() {
  return { usage: null, quota: null, persistent: true };
}
