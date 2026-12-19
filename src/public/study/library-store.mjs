import { LocalisedError, validCivilDate } from './i18n.mjs';

// Private Odd Subject learning data. This module deliberately has no catalog
// imports: catalog IDs are references supplied by the signed-in app.
export const LIBRARY_VERSION = 1;
export const LIBRARY_CLOUD_BYTES = 3 * 1024 * 1024;
const ID = /^[A-Za-z0-9_-]{1,100}$/;
const UTBK_SUBTESTS = ['PU', 'PBM', 'PPU', 'PK', 'LBI', 'LBE', 'PM'];
const text = (v, max, { empty = true } = {}) => typeof v === 'string' &&
  v.length <= max && !v.includes('\0') && (v.isWellFormed?.() ?? true) &&
  (empty || !!v.trim());
const fail = () => { throw new LocalisedError('error.backupFormat'); };
const clone = (v) => structuredClone(v);
const idOk = (v) => typeof v === 'string' && ID.test(v);
const unique = (items, key = 'id') => {
  const ids = new Set();
  for (const item of items) {
    if (!idOk(item?.[key]) || ids.has(item[key])) fail();
    ids.add(item[key]);
  }
  return ids;
};

function removeRetiredRoadmap(value) {
  const retired = row => row?.kind === 'catalog' && row.catalogId === 'utbk';
  const collections = Array.isArray(value?.collections) ? value.collections.filter(row => !retired(row)) : value?.collections;
  const roadmaps = Array.isArray(value?.roadmaps) ? value.roadmaps.filter(row => !retired(row)) : value?.roadmaps;
  if (collections?.length === value?.collections?.length && roadmaps?.length === value?.roadmaps?.length) return value;
  return { ...value, collections, roadmaps };
}

export function newLibraryState() {
  return {
    version: LIBRARY_VERSION,
    ownerId: null,
    subjects: [], topics: [], collections: [], mastery: [], reviews: [], roadmaps: [], tryouts: [],
    // Required by the v1 library schema. Preserve private entries in older backups.
    resources: [], notes: [], legacy: { importFingerprint: null, snapshot: null, stageRecords: [], tryoutIds: [], timerDecision: null },
    updatedAt: Date.now(),
  };
}

export function validateLibraryState(value, expectedOwner = undefined) {
  if (!value || value.version !== LIBRARY_VERSION ||
      !(value.ownerId === null || idOk(value.ownerId)) ||
      !Number.isSafeInteger(value.updatedAt) || value.updatedAt < 0) fail();
  if (expectedOwner !== undefined && value.ownerId !== expectedOwner) fail();
  const out = newLibraryState();
  out.ownerId = value.ownerId;
  out.updatedAt = value.updatedAt;
  if (!Array.isArray(value.subjects) || value.subjects.length > 500 ||
      !Array.isArray(value.topics) || value.topics.length > 10000 ||
      !Array.isArray(value.collections) || value.collections.length > 2000 ||
      !Array.isArray(value.mastery) || value.mastery.length > 10000 ||
      !Array.isArray(value.roadmaps) || value.roadmaps.length > 1000 ||
      !Array.isArray(value.tryouts ?? []) || (value.tryouts?.length ?? 0) > 20000 ||
      !Array.isArray(value.resources) || value.resources.length > 10000 ||
      !Array.isArray(value.notes) || value.notes.length > 10000) fail();
  const subjects = unique(value.subjects), topics = unique(value.topics);
  unique(value.collections);
  for (const x of value.subjects) {
    if (!text(x.title, 160, { empty: false }) || !Number.isSafeInteger(x.createdAt) || x.createdAt < 0 || typeof x.archived !== 'boolean') fail();
    out.subjects.push({ id: x.id, title: x.title.trim(), ...(text(x.titleEn,160,{empty:false}) && {titleEn:x.titleEn}), createdAt: x.createdAt, archived: x.archived });
  }
  for (const x of value.topics) {
    if (!subjects.has(x.subjectId) || !text(x.title, 160, { empty: false }) ||
        !Number.isSafeInteger(x.createdAt) || x.createdAt < 0 || typeof x.archived !== 'boolean' ||
        (x.sourceTopicId != null && !idOk(x.sourceTopicId))) fail();
    out.topics.push({ id: x.id, subjectId: x.subjectId, title: x.title.trim(), ...(text(x.titleEn,160,{empty:false}) && {titleEn:x.titleEn}), createdAt: x.createdAt,
      archived: x.archived, ...(x.sourceTopicId ? { sourceTopicId: x.sourceTopicId } : {}) });
  }
  const kinds = new Set(['catalog', 'personal']);
  for (const x of value.collections) {
    if (!idOk(x.id) || !kinds.has(x.kind) || !Number.isSafeInteger(x.savedAt) || x.savedAt < 0 ||
        (x.kind === 'catalog' && !idOk(x.catalogId)) ||
        (x.kind === 'personal' && (!Array.isArray(x.subjectIds) || !Array.isArray(x.topicIds) ||
          x.subjectIds.some((id) => !subjects.has(id)) || x.topicIds.some((id) => !topics.has(id))))) fail();
    out.collections.push(x.kind === 'catalog'
      ? { id: x.id, kind: x.kind, catalogId: x.catalogId, savedAt: x.savedAt }
      : { id: x.id, kind: x.kind, subjectIds: [...new Set(x.subjectIds)], topicIds: [...new Set(x.topicIds)], savedAt: x.savedAt });
  }
  const masteryIds = new Set();
  for (const x of value.mastery) {
    if (!topics.has(x.topicId) || masteryIds.has(x.topicId) ||
        !['unlearned', 'learning', 'practicing', 'reviewing', 'mastered'].includes(x.level) ||
        !Number.isSafeInteger(x.updatedAt) || x.updatedAt < 0) fail();
    masteryIds.add(x.topicId); out.mastery.push({ topicId: x.topicId, level: x.level, updatedAt: x.updatedAt });
  }
  const reviews = value.reviews ?? [];
  if (!Array.isArray(reviews) || reviews.length > 10000) fail();
  unique(reviews,'topicId');
  for (const {topicId,due,interval,last,grade} of reviews) {
    if (!topics.has(topicId) || !validCivilDate(due) || !Number.isInteger(interval) || interval < 0 || interval > 365 ||
        (last != null && (!validCivilDate(last) || !['again','hard','good','easy'].includes(grade)))) fail();
    out.reviews.push({topicId,due,interval,...(last ? {last,grade} : {})});
  }
  unique(value.roadmaps);
  for (const x of value.roadmaps) {
    const catalog = x.kind === 'catalog';
    if (!text(x.title, 160, { empty: false }) || (catalog && !idOk(x.catalogId)) ||
        (!catalog && x.kind !== undefined && x.kind !== 'personal') || !Array.isArray(x.topicIds) ||
        (!catalog &&
        x.topicIds.some((id) => !topics.has(id)) || !Array.isArray(x.prerequisites) ||
        x.prerequisites.some((p) => !p || !topics.has(p.topicId) || !topics.has(p.requiresTopicId)))) fail();
    if (x.target && !validCivilDate(x.target)) fail();
    out.roadmaps.push({ id: x.id, ...(x.target && {target:x.target}), title: x.title.trim(), topicIds: [...x.topicIds], prerequisites: clone(x.prerequisites ?? []),
      ...(catalog ? { kind: 'catalog', catalogId: x.catalogId } : { kind: 'personal' }) });
  }
  // Keep existing v1 scores intact on unrelated saves. New recoveries retain the original snapshot only.
  const tryoutIds = unique(value.tryouts ?? []);
  for (const x of value.tryouts ?? []) {
    if (!validCivilDate(x.date) || !text(x.platform, 120, { empty: false }) ||
        !x.scores || typeof x.scores !== 'object' || Array.isArray(x.scores) ||
        Object.keys(x.scores).length !== UTBK_SUBTESTS.length || UTBK_SUBTESTS.some((code) => !Number.isFinite(x.scores[code]) || x.scores[code] < 0 || x.scores[code] > 10000)) fail();
    out.tryouts.push({ id: x.id, date: x.date, platform: x.platform.trim(), scores: Object.fromEntries(UTBK_SUBTESTS.map((code) => [code, x.scores[code]])) });
  }
  for (const field of ['resources', 'notes']) {
    unique(value[field]);
    for (const x of value[field]) {
      if (!topics.has(x.topicId) || !text(x.title, 160, { empty: false }) ||
          !text(x.body ?? '', 65536) || !['md', 'txt'].includes(x.format) ||
          !Number.isSafeInteger(x.updatedAt) || x.updatedAt < 0) fail();
      const row = { id: x.id, topicId: x.topicId, title: x.title.trim(), body: x.body ?? '', format: x.format, updatedAt: x.updatedAt };
      if (field === 'resources') {
        if (!['link', 'book', 'note'].includes(x.type)) fail();
        if (x.url !== undefined) {
          if (!text(x.url, 2000, { empty: false })) fail();
          let url; try { url = new URL(x.url); } catch { fail(); }
          if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) fail();
          row.type = x.type; row.url = x.url;
        } else row.type = x.type;
      }
      out[field].push(row);
    }
  }
  const legacy = value.legacy ?? {};
  if (legacy.importFingerprint != null && !/^[a-f0-9]{64}$/.test(legacy.importFingerprint)) fail();
  if (legacy.snapshot != null && (!legacy.snapshot || typeof legacy.snapshot !== 'object' ||
      new TextEncoder().encode(JSON.stringify(legacy.snapshot)).byteLength > 8 * 1024 * 1024)) fail();
  const stageRecords = legacy.stageRecords ?? [];
  const importedTryoutIds = legacy.tryoutIds ?? [];
  if (!Array.isArray(stageRecords) || stageRecords.length > 10000 || !Array.isArray(importedTryoutIds) || importedTryoutIds.length > 20000 ||
      (legacy.timerDecision != null && !['recovered', 'dismissed'].includes(legacy.timerDecision))) fail();
  if (legacy.finishedAt != null && (!Number.isSafeInteger(legacy.finishedAt) || legacy.finishedAt < 0)) fail();
  out.legacy = {
    ...(legacy.finishedAt != null ? {finishedAt:legacy.finishedAt} : {}),
    importFingerprint: legacy.importFingerprint ?? null,
    snapshot: legacy.snapshot == null ? null : clone(legacy.snapshot),
    stageRecords: stageRecords.map((x) => {
      if (!idOk(x.sourceId) || !Array.isArray(x.flags) || x.flags.length !== 3 || x.flags.some((f) => typeof f !== 'boolean') ||
          !['unlearned', 'learning', 'practicing', 'reviewing'].includes(x.stage) ||
          (x.oddTopicId != null && !topics.has(x.oddTopicId)) ||
          (x.previousMastery != null && (!['unlearned', 'learning', 'practicing', 'reviewing', 'mastered'].includes(x.previousMastery.level) ||
            !Number.isSafeInteger(x.previousMastery.updatedAt) || x.previousMastery.updatedAt < 0))) fail();
      return { sourceId: x.sourceId, flags: [...x.flags], stage: x.stage, oddTopicId: x.oddTopicId ?? null,
        ...(x.previousMastery ? { previousMastery: clone(x.previousMastery) } : {}) };
    }),
    tryoutIds: [...new Set(importedTryoutIds.map((id) => { if (!tryoutIds.has(id)) fail(); return id; }))],
    timerDecision: legacy.timerDecision ?? null,
  };
  return out;
}

async function fingerprint(value) {
  const canonical = (item) => Array.isArray(item)
    ? item.map(canonical)
    : item && typeof item === 'object'
      ? Object.fromEntries(Object.keys(item).sort().map((key) => [key, canonical(item[key])]))
      : item;
  const bytes = new TextEncoder().encode(JSON.stringify(canonical(value)));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export function previewLegacyRecovery(source) {
  let value = source;
  if (typeof value === 'string') value = JSON.parse(value);
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail();
  const doc = value.doc && typeof value.doc === 'object' ? value.doc : value;
  const academic = doc.academic ?? {};
  const stageRecords = Object.entries(academic.progress ?? {}).map(([sourceId, flags]) => {
    if (!idOk(sourceId) || !Array.isArray(flags) || flags.length !== 3 || flags.some((x) => typeof x !== 'boolean')) fail();
    const last = flags.lastIndexOf(true);
    return { sourceId, flags: [...flags], stage: ['unlearned', 'learning', 'practicing', 'reviewing'][last + 1], oddTopicId: null };
  });
  const timer = doc.timer;
  const activeTimer = !!timer && (timer.startedAt !== null || (Number.isFinite(timer.elapsedMs) && timer.elapsedMs > 0));
  return {
    counts: {
      subjects: Array.isArray(doc.subjects) ? doc.subjects.length : 0,
      topics: stageRecords.length,
      sessions: Array.isArray(doc.sessions) ? doc.sessions.length : 0,
      tasks: Array.isArray(doc.tasks) ? doc.tasks.length : 0,
      notes: Array.isArray(doc.learning?.notes) ? doc.learning.notes.length : 0,
      resources: Array.isArray(doc.learning?.resources) ? doc.learning.resources.length : 0,
    },
    stageRecords,
    activeTimer,
    timer: activeTimer ? clone(timer) : null,
  };
}

export function linkLegacyMastery(state, sourceId, topicId) {
  const next = validateLibraryState(state);
  const record = next.legacy.stageRecords.find((x) => x.sourceId === sourceId);
  if (!record || !next.topics.some((x) => x.id === topicId)) fail();
  if (record.oddTopicId && record.oddTopicId !== topicId) {
    next.mastery = next.mastery.filter((x) => x.topicId !== record.oddTopicId);
    if (record.previousMastery) next.mastery.push({ topicId: record.oddTopicId, ...record.previousMastery });
    delete record.previousMastery;
    record.oddTopicId = null;
  }
  if (!record.oddTopicId) {
    const prior = next.mastery.find((x) => x.topicId === topicId);
    record.previousMastery = prior ? { level: prior.level, updatedAt: prior.updatedAt } : null;
  }
  record.oddTopicId = topicId;
  next.mastery = next.mastery.filter((x) => x.topicId !== topicId);
  next.mastery.push({ topicId, level: record.stage, updatedAt: Date.now() });
  next.updatedAt = Date.now();
  return validateLibraryState(next);
}

export function unlinkLegacyMastery(state, sourceId) {
  const next = validateLibraryState(state);
  const record = next.legacy.stageRecords.find((x) => x.sourceId === sourceId);
  if (!record) return next;
  if (record.oddTopicId) {
    next.mastery = next.mastery.filter((x) => x.topicId !== record.oddTopicId);
    if (record.previousMastery) next.mastery.push({ topicId: record.oddTopicId, ...record.previousMastery });
  }
  record.oddTopicId = null;
  delete record.previousMastery;
  next.updatedAt = Date.now();
  return validateLibraryState(next);
}

// `cloud` must be an account-scoped adapter with loadLibrary() and
// saveLibrary(data, revision, context). No local fallback occurs on cloud errors.
export function createLibraryStore({ cloud, owner = () => null } = {}) {
  let current = null, context = null, epoch = 0;
  const listeners = new Set();
  const notify = () => { const snapshot = current && clone(current); for (const fn of listeners) fn(snapshot); };
  const assertEpoch = (e) => { if (e !== epoch) throw new LocalisedError('error.accountChanged'); };
  cloud?.watchAuth?.(({ user }) => {
    const id = user?.id ?? null;
    if (current && current.ownerId !== id) { epoch++; current = null; context = null; notify(); }
  });
  async function load() {
    const e = ++epoch, userId = owner();
    if (cloud?.enabled) {
      for (let attempt = 0; ; attempt++) {
        const row = await cloud.loadLibrary();
        assertEpoch(e);
        const loadedContext = row?.context ?? null;
        if ((loadedContext?.userId && userId && loadedContext.userId !== userId) || owner() !== userId) {
          throw new LocalisedError('error.accountChanged');
        }
        const original = row?.data ?? { ...newLibraryState(), ownerId: userId };
        const cleaned = removeRetiredRoadmap(original);
        const next = validateLibraryState(cleaned, userId);
        if (cleaned !== original) {
          try {
            if (!loadedContext?.userId || loadedContext.userId !== userId) throw new LocalisedError('error.accountChanged');
            const revision = await cloud.saveLibrary(next, loadedContext);
            assertEpoch(e);
            if (owner() !== userId) throw new LocalisedError('error.accountChanged');
            context = { ...loadedContext, revision };
          } catch (error) {
            assertEpoch(e);
            if (attempt < 2 && error.key === 'error.cloudConflict') continue;
            throw error;
          }
        } else {
          context = loadedContext;
        }
        current = next;
        break;
      }
    } else throw new LocalisedError('error.storageUnavailable');
    assertEpoch(e); notify(); return clone(current);
  }
  async function save(value) {
    const e = epoch, userId = owner() ?? current?.ownerId ?? null;
    const next = validateLibraryState(removeRetiredRoadmap({ ...value, ownerId: userId, updatedAt: Date.now() }), userId);
    if (!current) throw new LocalisedError('sync.loading');
    if (!cloud?.enabled) throw new LocalisedError('error.storageUnavailable');
    if (!context?.userId || context.userId !== userId || next.ownerId !== userId)
      throw new LocalisedError('error.accountChanged');
    if (new TextEncoder().encode(JSON.stringify(next)).byteLength > LIBRARY_CLOUD_BYTES)
      throw new LocalisedError('learn.cloudCapacity');
    const revision = await cloud.saveLibrary(next, context); assertEpoch(e);
    context = { ...context, revision };
    current = next; notify(); return clone(next);
  }
  async function importLegacy(legacyState, { activeTimerDecision } = {}) {
    const e = epoch;
    if (!current) throw new LocalisedError('sync.loading');
    const preview = previewLegacyRecovery(legacyState);
    if (preview.activeTimer && !['recovered', 'dismissed'].includes(activeTimerDecision))
      throw new LocalisedError('error.finishImport');
    const hash = await fingerprint(legacyState); assertEpoch(e);
    if (current.legacy.importFingerprint === hash) return clone(current);
    if (current.legacy.importFingerprint) throw new LocalisedError('sync.conflict');
    const next = clone(current);
    next.legacy = { importFingerprint: hash, snapshot: clone(legacyState), stageRecords: preview.stageRecords,
      tryoutIds: current.legacy.tryoutIds,
      timerDecision: preview.activeTimer ? activeTimerDecision : null,
      ...(preview.activeTimer && activeTimerDecision==='recovered' ? {finishedAt:Date.now()} : {}) };
    for (const row of next.legacy.stageRecords) {
      const match = next.topics.find(topic=>topic.sourceTopicId===row.sourceId);
      if(match && !next.mastery.some(record=>record.topicId===match.id)){
        row.oddTopicId=match.id;
        next.mastery.push({topicId:match.id,level:row.stage,updatedAt:Date.now()});
      }
    }
    return save(next);
  }
  return {
    load, save, importLegacy,
    subscribe(callback) { listeners.add(callback); if (current) callback(clone(current)); return () => listeners.delete(callback); },
    clear() { epoch++; current = null; context = null; notify(); },
  };
}
