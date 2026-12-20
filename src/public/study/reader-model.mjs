import { getClientState, patchClientState } from '../core/client-state.mjs';
export const READING_PREFERENCES_KEY = 'odd-subject.reading-preferences.v1';
export const DEFAULT_READING_PREFERENCES = Object.freeze({
  contentLanguage: 'id',
  fontSize: 18,
  fontFamily: 'sans',
  lineHeight: 1.7,
  letterSpacing: 0,
  wordSpacing: 0,
  fontWeight: 400,
  width: 'medium',
  align: 'left',
  readerTheme: 'match',
  highlightColor: '#fde68a',
  highlightStyle: 'background',
  readingRuler: 'off',
  readingRulerOpacity: 0.25,
  autoScrollWpm: 0,
  renderMath: true,
  ttsVoice: '',
  ttsRate: 1,
  ttsPitch: 1,
});
export const DYSLEXIA_READING_PRESET = Object.freeze({
  fontFamily: 'dyslexic',
  lineHeight: 1.9,
  letterSpacing: 0.04,
  wordSpacing: 0.16,
  fontWeight: 400,
});
export const READING_FONTS = Object.freeze({
  sans: 'var(--ui-font, system-ui), sans-serif',
  serif: 'Georgia, Cambria, serif',
  mono: 'ui-monospace, Consolas, monospace',
  dyslexic: 'OpenDyslexic, sans-serif',
  book: 'ReaderLiterata, Georgia, serif',
  vintage: 'ReaderOldStandard, Georgia, serif',
});
const identifier = (value) =>
  typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/.test(value);
const clamp = (value, min, max, fallback) => {
  if (value === null || value === undefined || (typeof value === 'string' && !value.trim())) return fallback;
  const num = Number(value);
  return Number.isFinite(num) ? Math.min(max, Math.max(min, num)) : fallback;
};
const choice = (value, values, fallback) =>
  values.includes(value) ? value : fallback;
export const readingTitle = (value, language = 'en') =>
  typeof value === 'string'
    ? value
    : value?.[language] || value?.en || value?.id || '';

export function normalizeReadingPreferences(value = {}) {
  const d = DEFAULT_READING_PREFERENCES;
  if (!value || typeof value !== 'object') value = {};
  return {
    contentLanguage: choice(
      value.contentLanguage,
      ['id', 'en'],
      d.contentLanguage,
    ),
    fontSize: clamp(value.fontSize ?? d.fontSize, 12, 32, d.fontSize),
    fontFamily: choice(
      value.fontFamily,
      Object.keys(READING_FONTS),
      d.fontFamily,
    ),
    lineHeight: clamp(value.lineHeight ?? d.lineHeight, 1.2, 2.5, d.lineHeight),
    letterSpacing: clamp(
      value.letterSpacing ?? d.letterSpacing,
      -0.02,
      0.2,
      d.letterSpacing,
    ),
    wordSpacing: clamp(
      value.wordSpacing ?? d.wordSpacing,
      0,
      0.6,
      d.wordSpacing,
    ),
    fontWeight: choice(
      Number(value.fontWeight),
      [400, 500, 600, 700],
      d.fontWeight,
    ),
    width: choice(value.width, ['narrow', 'medium', 'wide'], d.width),
    align: choice(value.align, ['left', 'justify'], d.align),
    readerTheme: choice(value.readerTheme, ['match', 'paper', 'sepia', 'night', 'high-contrast'], d.readerTheme),
    highlightColor: typeof value.highlightColor === 'string' && /^#[0-9a-f]{6}$/i.test(value.highlightColor) ? value.highlightColor.toLowerCase() : d.highlightColor,
    highlightStyle: choice(value.highlightStyle, ['background', 'underline', 'border'], d.highlightStyle),
    readingRuler: choice(value.readingRuler, ['off', 'line', 'band'], d.readingRuler),
    readingRulerOpacity: clamp(value.readingRulerOpacity ?? d.readingRulerOpacity, 0.05, 1, d.readingRulerOpacity),
    autoScrollWpm: clamp(value.autoScrollWpm ?? d.autoScrollWpm, 0, 600, d.autoScrollWpm),
    renderMath: typeof value.renderMath === 'boolean' ? value.renderMath : d.renderMath,
    ttsVoice: typeof value.ttsVoice === 'string' ? value.ttsVoice.slice(0, 120) : d.ttsVoice,
    ttsRate: clamp(value.ttsRate ?? d.ttsRate, 0.5, 2.0, d.ttsRate),
    ttsPitch: clamp(value.ttsPitch ?? d.ttsPitch, 0.5, 2.0, d.ttsPitch),
  };
}
export function loadReadingPreferences(storage = null) {
  try {
    if (!storage) {
      return normalizeReadingPreferences(getClientState().reading_preferences);
    }
    return normalizeReadingPreferences(
      JSON.parse(storage.getItem(READING_PREFERENCES_KEY)),
    );
  } catch {
    return { ...DEFAULT_READING_PREFERENCES };
  }
}
export function saveReadingPreferences(storage, value) {
  const normalized = normalizeReadingPreferences(value);
  try {
    if (!storage) {
      void patchClientState({ reading_preferences: normalized });
      return true;
    }
    storage.setItem(READING_PREFERENCES_KEY, JSON.stringify(normalized));
    return true;
  } catch {
    return false;
  }
}
export function parseReaderRoute(pathname, search = '') {
  const match = /^\/materi\/baca\/([^/]+)\/?$/.exec(pathname);
  if (!match) return null;
  let materialId;
  try {
    materialId = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  if (!identifier(materialId)) return null;
  const page = Number(new URLSearchParams(search).get('page') || 1);
  return {
    materialId,
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
  };
}
export function readingHref(materialId, page, anchorId = '') {
  if (!identifier(materialId) || (anchorId && !identifier(anchorId)))
    throw new Error('Invalid reading identifier');
  return (
    '/materi/baca/' +
    encodeURIComponent(materialId) +
    (page === undefined && !anchorId
      ? ''
      : '?page=' + (Number.isFinite(Number(page)) ? Math.max(1, Math.trunc(Number(page)) || 1) : 1)) +
    (anchorId ? '#' + encodeURIComponent(anchorId) : '')
  );
}
export function validateLibraryCatalog(catalog) {
  if (
    catalog?.version !== 1 ||
    !Array.isArray(catalog.documents) ||
    !Array.isArray(catalog.materials)
  )
    throw new Error('Invalid reading catalog');
  const documents = new Map();
  for (const document of catalog.documents) {
    if (
      !identifier(document.id) ||
      documents.has(document.id) ||
      !Array.isArray(document.pages)
    )
      throw new Error('Invalid document identifier');
    const pages = new Map();
    for (const page of document.pages) {
      if (!identifier(page.id) || pages.has(page.id))
        throw new Error('Invalid page identifier');
      if (
        typeof page.file !== 'string' ||
        !/^[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+\.json$/.test(page.file)
      )
        throw new Error('Invalid content path');
      if (
        !Array.isArray(page.outline) ||
        page.outline.some(
          (entry) =>
            !identifier(entry.id) ||
            !Number.isInteger(entry.level) ||
            entry.level < 1 ||
            entry.level > 6,
        )
      )
        throw new Error('Invalid page outline');
      if (new Set(page.outline.map((x) => x.id)).size !== page.outline.length)
        throw new Error('Duplicate outline identifier');
      pages.set(page.id, page);
    }
    documents.set(document.id, pages);
  }
  const materialIds = new Set();
  for (const material of catalog.materials) {
    if (
      !identifier(material.id) ||
      materialIds.has(material.id) ||
      !Array.isArray(material.pages)
    )
      throw new Error('Invalid material identifier');
    materialIds.add(material.id);
    for (const reference of material.pages)
      if (!documents.get(reference.documentId)?.has(reference.pageId))
        throw new Error('Invalid page reference: ' + material.id);
  }
  return catalog;
}
export function resolveReadingPage(catalog, materialId, requestedPage = 1) {
  const material = catalog.materials.find((x) => x.id === materialId);
  if (!material?.pages.length) return null;
  const logicalPage = Math.min(
    material.pages.length,
    Math.max(1, Math.trunc(requestedPage) || 1),
  );
  const reference = material.pages[logicalPage - 1];
  const document = catalog.documents.find((x) => x.id === reference.documentId);
  const page = document?.pages.find((x) => x.id === reference.pageId);
  return page
    ? {
        material,
        document,
        page,
        logicalPage,
        totalPages: material.pages.length,
        reference,
      }
    : null;
}
export function readingOutline(catalog, materialId, language = 'en') {
  const material = catalog.materials.find((x) => x.id === materialId);
  return (material?.pages || []).flatMap((reference, index) => {
    const document = catalog.documents.find(
      (x) => x.id === reference.documentId,
    );
    const page = document?.pages.find((x) => x.id === reference.pageId);
    return (page?.outline || []).map((entry) => ({
      page: index + 1,
      pageId: page.id,
      anchorId: entry.id,
      level: entry.level,
      title: readingTitle(entry.title, language),
      href: readingHref(materialId, index + 1, entry.id),
    }));
  });
}
export function formatBibliography(source) {
  const dot = (value) => String(value).trim().replace(/\.+$/, '') + '.';
  const author = Array.isArray(source.authors)
    ? source.authors.filter(Boolean).join('; ')
    : source.authors || '';
  return [
    author && dot(author),
    source.year && '(' + source.year + ').',
    source.title &&
      dot(source.title + (source.edition ? ' (' + source.edition + ')' : '')),
    source.publisher && dot(source.publisher),
    source.copyright && dot(source.copyright),
    source.license && dot('License: ' + source.license),
    source.licenseAddress && dot('License address: ' + source.licenseAddress),
    source.sourceAddress && 'Source: ' + source.sourceAddress,
    source.attribution && source.attribution,
    source.adaptation && 'Adaptation: ' + source.adaptation,
    ...(Array.isArray(source.notices) ? source.notices : []),
  ]
    .filter(Boolean)
    .join(' ');
}
export function validateReadingPosition(value) {
  const fields = [
    'materialId',
    'contentVersion',
    'pageId',
    'anchorId',
    'offset',
    'clientUpdatedAt',
  ];
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !fields.includes(key))
  )
    throw new Error('Invalid position fields');
  for (const key of ['materialId', 'contentVersion', 'pageId'])
    if (!identifier(value[key])) throw new Error('Invalid position identifier');
  if (
    typeof value.anchorId !== 'string' ||
    (value.anchorId && !identifier(value.anchorId))
  )
    throw new Error('Invalid anchor identifier');
  if (!Number.isFinite(value.offset) || value.offset < 0 || value.offset > 1)
    throw new Error('Invalid offset');
  if (!Number.isSafeInteger(value.clientUpdatedAt) || value.clientUpdatedAt < 0)
    throw new Error('Invalid position timestamp');
  return Object.fromEntries(fields.map((key) => [key, value[key]]));
}
export function sameReadingLocation(a, b) {
  return (
    !!a &&
    !!b &&
    ['materialId', 'contentVersion', 'pageId', 'anchorId', 'offset'].every(
      (key) => a[key] === b[key],
    )
  );
}
