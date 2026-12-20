import { workspacePath, workspaceHref } from './navigation.mjs';
import cloud from './cloud.mjs';
import { getLocale } from './i18n.mjs';
import { esc } from './core.mjs';
import { readerText } from './reader-locales.mjs';
import {
  READING_FONTS,
  DEFAULT_READING_PREFERENCES,
  loadReadingPreferences,
  normalizeReadingPreferences,
  saveReadingPreferences,
  readingTitle,
  parseReaderRoute,
  readingHref,
  validateLibraryCatalog,
  resolveReadingPage,
  readingOutline,
  formatBibliography,
} from './reader-model.mjs';
import { createReadingResume } from './reader-resume.mjs';
import { typesetReadingMath, clearReadingMath } from './reader-math.mjs';
import DOMPurify from './lib/purify.mjs';

export function createReaderUI(api) {
  let catalog = null,
    catalogError = null,
    catalogLoading = false,
    preferences = loadReadingPreferences(),
    query = '',
    kind = 'concept',
    pendingRestore = null,
    activePage = null,
    readingReady = false,
    mountEpoch = 0,
    account = null,
    entry = null,
    copyStatus = '',
    preferencesOpen = false,
    outlineScroll = 0,
    outlineOpen = matchMedia('(min-width: 801px)').matches;
  const pages = new Map(),
    pageErrors = new Map(),
    loadingPages = new Set();
  const text = (key) => readerText(getLocale(), key);
  const button = (action, label, icon = '', extra = '') =>
    `<button type="button" class="btn quiet" data-action="reader-${action}" ${extra}>${icon ? api.icon(icon) : ''}${esc(label)}</button>`;
  const resume = createReadingResume({
    request: cloud.readingPosition,
    onStatus: () => {
      const element = document.querySelector('[data-reading-sync]');
      if (element) element.textContent = resumeLabel();
      const retry = document.querySelector(
        '[data-action="reader-retry-position"]',
      );
      if (retry) retry.hidden = !resume.status().error;
    },
  });
  function resumeLabel() {
    const value = resume.status(activePage?.material.id);
    return !value.authenticated
      ? text('signInResume')
      : value.error
        ? text('syncFailed')
        : value.saving || value.pending
          ? text('saving')
          : value.hasSavedPosition
            ? text('saved')
            : '';
  }
  function ensureCatalog() {
    if (catalog || catalogLoading || catalogError) return;
    catalogLoading = true;
    const route = parseReaderRoute(workspacePath(), location.search);
    const catalogUrl = route
      ? '/study/library/catalog.json?id=' + encodeURIComponent(route.materialId)
      : '/study/library/catalog.json';
    fetch(catalogUrl, { credentials: 'same-origin' })
      .then((r) => {
        if (r.status === 404) {
          const err = new Error(getLocale().startsWith('id') ?
            'Materi ini belum tersedia. Progres bacaan Anda tetap tersimpan.' :
            'This material is unavailable. Your reading progress is preserved.');
          err.status = 404;
          throw err;
        }
        if (r.status === 429) {
          const err = new Error((getLocale().startsWith('id') ? 'Coba lagi dalam ' : 'Try again in ') +
            Number(r.headers.get('Retry-After')) + (getLocale().startsWith('id') ? ' detik.' : ' seconds.'));
          err.status = 429;
          throw err;
        }
        if (!r.ok) throw new Error(text('loadFailed'));
        return r.json();
      })
      .then((value) => {
        catalog = validateLibraryCatalog(value);
      })
      .catch((error) => {
        catalogError = error;
      })
      .finally(() => {
        catalogLoading = false;
        api.render();
      });
  }
  function ensurePage(page) {
    if (
      pages.has(page.file) ||
      loadingPages.has(page.file) ||
      pageErrors.has(page.file)
    )
      return;
    loadingPages.add(page.file);
    fetch('/study/library/documents/' + page.file)
      .then((r) => {
        if (r.status === 404) {
          const err = new Error(getLocale().startsWith('id') ?
            'Materi ini belum tersedia. Progres bacaan Anda tetap tersimpan.' :
            'This material is unavailable. Your reading progress is preserved.');
          err.status = 404;
          throw err;
        }
        if (r.status === 429) {
          const err = new Error((getLocale().startsWith('id') ? 'Coba lagi dalam ' : 'Try again in ') +
            Number(r.headers.get('Retry-After')) + (getLocale().startsWith('id') ? ' detik.' : ' seconds.'));
          err.status = 429;
          throw err;
        }
        if (!r.ok) throw new Error(text('loadFailed'));
        return r.json();
      })
      .then((value) => {
        if (
          value.id !== page.id ||
          !value.html ||
          typeof value.html.en !== 'string'
        )
          throw new Error(text('loadFailed'));
        pages.set(page.file, value);
      })
      .catch((error) => pageErrors.set(page.file, error))
      .finally(() => {
        loadingPages.delete(page.file);
        api.render();
      });
  }
  function preferencesView({ compact = false } = {}) {
    const select = (key, values, labels = values) =>
      `<label class="field">${esc(text(key))}<select data-reading-preference="${key}">${values.map((v, i) => `<option value="${v}" ${preferences[key] === v ? 'selected' : ''}>${esc(text(labels[i]))}</option>`).join('')}</select></label>`;
    const range = (key, min, max, step) =>
      `<label class="field">
        ${key === 'fontSize' ? '' : `<span>${esc(text(key))}</span><output data-reading-output="${key}">${preferences[key]}</output>`}
        <input type="range" aria-label="${esc(text(key))}" min="${min}" max="${max}" step="${step}" value="${preferences[key]}" data-reading-preference="${key}"></label>`;
    const readerThemeLabels = ['match', 'paper', 'sepia', 'night', 'high-contrast'];
    const readerThemeSelect = `<label class="field">${esc(getLocale().startsWith('id') ? 'Tema permukaan bacaan' : 'Reader surface theme')}<select data-reading-preference="readerTheme">${readerThemeLabels.map(v => `<option value="${v}" ${preferences.readerTheme === v ? 'selected' : ''}>${esc(v === 'match' ? (getLocale().startsWith('id') ? 'Ikuti tema aplikasi' : 'Match application') : v === 'high-contrast' ? (getLocale().startsWith('id') ? 'Kontras tinggi' : 'High contrast') : v.charAt(0).toUpperCase() + v.slice(1))}</option>`).join('')}</select></label>`;
    return `<section class="reading-preferences ${compact ? 'compact' : ''}" aria-label="${esc(text('preferences'))}">${compact ? '' : `<h2>${esc(text('preferences'))}</h2>`}<div class="reading-preference-grid"><label class="field">${esc(text('language'))}<select id="reading-content-language" data-reading-preference="contentLanguage"><option value="id" ${preferences.contentLanguage === 'id' ? 'selected' : ''}>Bahasa Indonesia</option><option value="en" ${preferences.contentLanguage === 'en' ? 'selected' : ''}>English</option></select></label>${readerThemeSelect}<div class="reading-size"><span>${esc(text('fontSize'))}</span><div class="button-row">${button('font-down', 'A', 'minus', `aria-label="${esc(text('decrease'))}" ${preferences.fontSize <= 12 ? 'disabled' : ''}`)}<output data-reading-font-size>${preferences.fontSize}px</output>${button('font-up', 'A', 'plus', `aria-label="${esc(text('increase'))}" ${preferences.fontSize >= 32 ? 'disabled' : ''}`)}</div>${range('fontSize', 12, 32, 1)}</div>${select('fontFamily', Object.keys(READING_FONTS))}${range('lineHeight', 1.2, 2.5, 0.05)}${range('letterSpacing', -0.02, 0.2, 0.01)}${range('wordSpacing', 0, 0.6, 0.02)}${select('fontWeight', [400, 500, 600, 700], ['regular', '500', '600', 'bold'])}${select('width', ['narrow', 'medium', 'wide'])}${select('align', ['left', 'justify'])}</div><p class="small muted">${esc(text('languageHelp'))}</p>${button('reset-preferences', text('reset'))}<p class="small" data-reading-local-status role="status"></p></section>`;
  }
  function library() {
    ensureCatalog();
    if (catalogError)
      return `<p role="alert">${esc(catalogError.message)}</p>${catalogError.status === 404 ? '' : button('retry-catalog', text('retry'))}`;
    if (!catalog) return `<p role="status">${esc(text('loading'))}</p>`;
    const rows = catalog.materials.filter(
      (m) =>
        (kind === 'book' ? m.kind === 'book' : m.kind === 'concept') &&
        `${readingTitle(m.title, 'en')} ${readingTitle(m.title, 'id')} ${(m.subjects || []).join(' ')}`
          .toLowerCase()
          .includes(query.toLowerCase()),
    );
    return `<section class="reading-library"><h2>${esc(text('library'))}</h2><div class="button-row">${button('kind', text('concepts'), '', `data-value="concept" aria-pressed="${kind === 'concept'}"`)}${button('kind', text('books'), '', `data-value="book" aria-pressed="${kind === 'book'}"`)}</div><label class="field"><span class="sr-only">${esc(text('search'))}</span><input id="reading-search" type="search" placeholder="${esc(text('search'))}" value="${esc(query)}"></label>${catalog.status !== 'complete' ? `<p class="reading-status">${esc(text('reviewNote'))}</p>` : ''}<div class="reading-library-list">${rows.map(libraryRow).join('') || `<p>${esc(text('empty'))}</p>`}</div></section>`;
  }
  function libraryRow(material) {
    const title = esc(
      readingTitle(material.title, preferences.contentLanguage),
    );
    const href = readingHref(material.id);
    const readable = material.pages.length > 0;
    return `<article><div><h3>${readable ? `<a href="${href}">${title}</a>` : title}</h3><p class="small muted">${esc((material.subjects || []).join(' / '))}${material.subjects?.length ? ' · ' : ''}${esc(text('pages'))}: ${material.pages.length}</p></div><div class="button-row">${readable ? `<a class="btn quiet" href="${href}">${esc(text('read'))}</a>${button('preview', text('preview'), '', `data-id="${esc(material.id)}"`)}` : `<span class="small muted">${esc(text('notAvailable'))}</span>`}</div></article>`;
  }
  function pageControls(value, placement = 'top') {
    const inputId = 'reading-page-' + placement;
    return `<nav class="reading-pagination" aria-label="${esc(text('page'))}">${value.logicalPage > 1 ? `<a class="btn quiet" href="${readingHref(value.material.id, value.logicalPage - 1)}">${api.icon('chevron-left')}${esc(text('previous'))}</a>` : '<span></span>'}<form class="reading-page-form"><label class="sr-only" for="${inputId}">${esc(text('pageInput'))}</label><input id="${inputId}" name="page" type="number" min="1" max="${value.totalPages}" value="${value.logicalPage}"><span>${esc(text('of'))} ${value.totalPages}</span><button class="btn quiet" type="submit">${esc(text('toPage'))}</button></form>${value.logicalPage < value.totalPages ? `<a class="btn quiet" href="${readingHref(value.material.id, value.logicalPage + 1)}">${esc(text('next'))}${api.icon('chevron-right')}</a>` : '<span></span>'}</nav>`;
  }
  function renderReader() {
    ensureCatalog();
    const route = parseReaderRoute(workspacePath(), location.search);
    const back = `<a href="${workspaceHref('/library')}">${esc(text('back'))}</a>`;
    if (!catalog)
      return back + (catalogError
        ? `<p role="alert">${esc(catalogError.message)}</p>${catalogError.status === 404 ? '' : button('retry-catalog', text('retry'))}`
        : `<p role="status">${esc(text('loading'))}</p>`);
    const value =
      route && resolveReadingPage(catalog, route.materialId, route.page);
    if (!value)
      return `${back}<p>${esc(text('noPages'))}</p>`;
    ensurePage(value.page);
    const content = pages.get(value.page.file),
      language = content?.html[preferences.contentLanguage]
        ? preferences.contentLanguage
        : 'en';
    const source = value.document.citation || {};
    const citation = formatBibliography({
      ...source,
      notices: [
        ...(source.notices || []),
        ...(value.page.credits || []),
        ...(value.page.references || []),
      ],
    });
    const page = value.page;
    const sourceLocator = page.sourcePage
      ? text(page.sourcePageEnd > page.sourcePage ? 'sourceRange' : 'source') +
        ' ' +
        page.sourcePage +
        (page.sourcePageEnd > page.sourcePage ? '–' + page.sourcePageEnd : '') +
        (page.printedPage
          ? ' (' +
            page.printedPage +
            (page.printedPageEnd && page.printedPageEnd !== page.printedPage
              ? '–' + page.printedPageEnd
              : '') +
            ')'
          : '')
      : text('webSection');
    const sanitized = content
      ? DOMPurify.sanitize(content.html[language], {
          USE_PROFILES: { html: true, mathMl: true },
          ADD_ATTR: ['data-type'],
          FORBID_TAGS: ['form', 'input', 'button', 'iframe', 'script', 'style'],
          FORBID_ATTR: ['target', 'style'],
        })
      : '';
    const outline = readingOutline(
      catalog,
      value.material.id,
      preferences.contentLanguage,
    );
    const firstOutlineEntry = outline.find(
      (entry) => entry.page === value.logicalPage,
    );
    return `<div class="reading-view"><div class="reading-toolbar">${back}${globalThis.focusDesktop?.bridge?['Send selection','Related notes'].map((label,i)=>`<button data-dd-kind="reader" data-dd-id="${esc(value.material.id)}" data-dd-page="${value.logicalPage}" data-dd-title="${esc(readingTitle(value.material.title,preferences.contentLanguage))}" ${i?'':'data-dd-quote'}>Dot &amp; Dash · ${label}</button>`).join(''):''}<details class="reading-preferences-disclosure" ${preferencesOpen ? 'open' : ''}><summary>${esc(text('preferences'))}</summary>${preferencesView({ compact: true })}</details></div><div class="reading-layout"><aside class="reading-outline"><details ${outlineOpen ? 'open' : ''}><summary>${esc(text('outline'))}</summary><ol>${outline.map((item) => `<li class="outline-level-${Math.min(item.level, 4)}"><a href="${item.href}" ${item === firstOutlineEntry ? 'aria-current="location"' : ''}><span>${esc(item.title)}</span><span>${item.page}</span></a></li>`).join('')}</ol></details></aside><main class="reading-content"><h2 class="reading-material-title">${esc(readingTitle(value.material.title, preferences.contentLanguage))}</h2>${pageControls(value)}<p class="small muted reading-source-locator">${esc(text('page'))} ${value.logicalPage} · ${esc(sourceLocator)}</p>${value.page.status !== 'reviewed' ? `<p class="reading-status">${esc(text('draft'))}</p>` : ''}${content && language !== preferences.contentLanguage ? `<p class="reading-status" role="status">${esc(text('untranslated'))}</p>` : ''}${content?.languageStatus?.[language]?.startsWith('machine-draft') ? `<p class="reading-status" role="status">${esc(text('translationDraft'))}</p>` : ''}${pageErrors.has(value.page.file) ? `<p role="alert">${esc(text('loadFailed'))}</p>${button('retry-page', text('retry'), '', `data-file="${esc(value.page.file)}"`)}` : !content ? `<p role="status">${esc(text('loading'))}</p>` : `<article class="reading-body" lang="${esc(language)}" data-page-id="${esc(value.page.id)}">${sanitized}</article>`}<section class="reading-bibliography"><h3>${esc(text('bibliography'))}</h3><div class="reading-citation-row"><p data-reading-citation>${esc(citation)}</p>${button('copy-citation', text('copy'), 'copy')}</div><p class="small" data-reading-copy-status role="status">${esc(copyStatus)}</p></section><p class="small muted" data-reading-sync role="status">${esc(resumeLabel())}</p>${button('retry-position', text('retry'), '', resume.status().error ? '' : 'hidden')}${pageControls(value, 'bottom')}</main></div></div>`;
  }
  // The toolbar and the collapsed outline may both change height.
  function readingLine() {
    return document.querySelector('.reading-content').getBoundingClientRect().top + 16;
  }
  function captureLocation({ allowUnready = false } = {}) {
    const element = document.querySelector('.reading-body');
    if (!element || !activePage || document.documentElement.hidden || (!readingReady && !allowUnready))
      return null;
    const line = readingLine();
    const candidates = [
      ...element.querySelectorAll(
        'h1[id],h2[id],h3[id],h4[id],h5[id],h6[id],p[id],li[id],figure[id],table[id],blockquote[id]',
      ),
    ];
    const anchor =
      candidates.filter((n) => n.getBoundingClientRect().top <= line + 1).at(-1) ||
      candidates[0] ||
      element;
    const rect = anchor.getBoundingClientRect();
    return {
      materialId: activePage.material.id,
      contentVersion:
        activePage.material.contentVersion || catalog.contentVersion,
      pageId: activePage.page.id,
      anchorId: anchor === element ? '' : anchor.id,
      offset: Math.max(
        0,
        Math.min(1, (line - rect.top) / Math.max(1, rect.height)),
      ),
      clientUpdatedAt: Date.now(),
    };
  }
  function updateOutline() {
    const body = document.querySelector('.reading-body');
    if (!body || !activePage) return;
    const line = readingLine();
    const headings = activePage.page.outline
      .map((entry) => body.querySelector('#' + CSS.escape(entry.id)))
      .filter(Boolean);
    const current =
      headings
        .filter((heading) => heading.getBoundingClientRect().top <= line + 1)
        .at(-1) || headings[0];
    for (const link of document.querySelectorAll('.reading-outline a')) {
      if (
        link.getAttribute('href') ===
        workspaceHref(readingHref(
          activePage.material.id,
          activePage.logicalPage,
          current?.id || '',
        ))
      )
        link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    }
  }
  function restoreLocation(position) {
    const element = document.querySelector('.reading-body');
    if (!element) return;
    const anchor = position?.anchorId
      ? element.querySelector('#' + CSS.escape(position.anchorId))
      : element;
    if (anchor)
      element.closest('.reading-content').scrollBy({
        top:
          anchor.getBoundingClientRect().top -
          readingLine() +
          (position?.offset || 0) * anchor.getBoundingClientRect().height,
        behavior: 'instant',
      });
  }
  function beforeRender() {
    const disclosure = document.querySelector(
      '.reading-preferences-disclosure',
    );
    if (disclosure) preferencesOpen = disclosure.open;
    const outline = document.querySelector('.reading-outline > details');
    if (outline) {
      outlineOpen = outline.open;
      outlineScroll = outline.parentElement.scrollTop;
    }
    const route = parseReaderRoute(workspacePath(), location.search);
    if (
      activePage &&
      route?.materialId === activePage.material.id &&
      route.page === activePage.logicalPage &&
      !pendingRestore
    )
      pendingRestore = captureLocation();
    clearReadingMath(document.querySelector('.reading-body'));
  }
  function applyPreferences() {
    const view = document.querySelector('.reading-view');
    if (view) {
      if (preferences.readerTheme && preferences.readerTheme !== 'match') {
        view.dataset.readerTheme = preferences.readerTheme;
      } else {
        delete view.dataset.readerTheme;
      }
    }
    const element = document.querySelector('.reading-body');
    if (!element) return;
    element.style.setProperty(
      '--reading-font',
      READING_FONTS[preferences.fontFamily],
    );
    element.style.setProperty('--reading-size', preferences.fontSize + 'px');
    element.style.setProperty('--reading-leading', preferences.lineHeight);
    element.style.setProperty(
      '--reading-letter-spacing',
      preferences.letterSpacing + 'em',
    );
    element.style.setProperty(
      '--reading-word-spacing',
      preferences.wordSpacing + 'em',
    );
    element.style.setProperty('--reading-weight', preferences.fontWeight);
    element.style.setProperty(
      '--reading-width',
      { narrow: '52ch', medium: '70ch', wide: '90ch' }[preferences.width],
    );
    element.style.textAlign = preferences.align;
  }
  function syncPreferences(override = null) {
    preferences = override
      ? normalizeReadingPreferences(override)
      : loadReadingPreferences();
    applyPreferences();
  }
  function readingEntry(materialId) {
    if (entry?.materialId === materialId) return entry;
    const current = { materialId, loaded: false, resumeFailed: false, restorePending: true };
    current.loading = (account ? resume.load(materialId) : Promise.resolve())
      .then(() => { current.loaded = true; })
      .catch(() => { current.resumeFailed = true; });
    entry = current;
    return current;
  }
  function restoreEntry(current, route) {
    if (!current.restorePending) return false;
    current.restorePending = false;
    if (location.hash || new URLSearchParams(location.search).has('page'))
      return false;
    const position = resume.latestPosition(route.materialId);
    if (!position) return false;
    const version = activePage.material.contentVersion || catalog.contentVersion;
    if (position.contentVersion !== version) return false;
    const page = activePage.material.pages.findIndex(
      (p) => p.pageId === position.pageId,
    );
    if (page < 0) return false;
    pendingRestore = position;
    api.navigateHref(readingHref(route.materialId, page + 1), {
      restorePosition: true,
    });
    return true;
  }
  function restorePage(element) {
    if (pendingRestore?.pageId === activePage.page.id) {
      restoreLocation(pendingRestore);
      pendingRestore = null;
      return;
    }
    if (!location.hash) return;
    try {
      const anchor = element.querySelector(
        '#' + CSS.escape(decodeURIComponent(location.hash.slice(1))),
      );
      anchor?.scrollIntoView();
    } catch {}
  }
  async function mount() {
    const token = ++mountEpoch;
    readingReady = false;
    const route = parseReaderRoute(workspacePath(), location.search);
    activePage =
      catalog && route
        ? resolveReadingPage(catalog, route.materialId, route.page)
        : null;
    const outline = document.querySelector('.reading-outline');
    if (outline) outline.scrollTop = outlineScroll;
    applyPreferences();
    const element = document.querySelector('.reading-body');
    if (!element || !activePage) return;
    const current = readingEntry(route.materialId);
    element.setAttribute('aria-busy', 'true');
    try {
      await typesetReadingMath(element);
    } catch (error) {
      if (token === mountEpoch && element.isConnected)
        api.toast(text('mathFailed'));
    }
    if (token !== mountEpoch || !element.isConnected) return;
    await current.loading;
    if (token !== mountEpoch || !element.isConnected)
      return;
    element.setAttribute('aria-busy', 'false');
    if (current.loaded && restoreEntry(current, route)) return;
    restorePage(element);
    updateOutline();
    readingReady = true;
    if (!current.loaded) return;
    const position = captureLocation();
    if (position) resume.update(position);
  }
  async function retryPosition() {
    if (entry && !entry.loaded) {
      entry = null;
      await mount();
    }
    await resume.flush();
  }
  function updatePreference(key, value, rerender = false) {
    pendingRestore = captureLocation();
    preferences = normalizeReadingPreferences({ ...preferences, [key]: value });
    const saved = saveReadingPreferences(undefined, preferences);
    if (rerender) api.render();
    else {
      applyPreferences();
      if (pendingRestore) restoreLocation(pendingRestore);
      pendingRestore = null;
    }
    for (const control of document.querySelectorAll(
      '[data-reading-preference]',
    ))
      control.value = preferences[control.dataset.readingPreference];
    for (const output of document.querySelectorAll('[data-reading-output]'))
      output.value = preferences[output.dataset.readingOutput];
    for (const output of document.querySelectorAll('[data-reading-font-size]'))
      output.value = preferences.fontSize + 'px';
    for (const button of document.querySelectorAll(
      '[data-action="reader-font-down"]',
    ))
      button.disabled = preferences.fontSize <= 12;
    for (const button of document.querySelectorAll(
      '[data-action="reader-font-up"]',
    ))
      button.disabled = preferences.fontSize >= 32;
    const status = document.querySelector('[data-reading-local-status]');
    if (status) status.textContent = saved ? '' : text('localWarning');
  }
  async function action(element) {
    const action = element.dataset.action;
    if (action === 'reader-font-up' || action === 'reader-font-down')
      updatePreference(
        'fontSize',
        preferences.fontSize + (action.endsWith('up') ? 1 : -1),
      );
    else if (action === 'reader-kind') {
      kind = element.dataset.value;
      api.render();
    } else if (action === 'reader-reset-preferences') {
      pendingRestore = captureLocation();
      preferences = { ...DEFAULT_READING_PREFERENCES };
      saveReadingPreferences(undefined, preferences);
      api.render();
    } else if (action === 'reader-retry-catalog') {
      catalogError = null;
      ensureCatalog();
      api.render();
    } else if (action === 'reader-retry-page') {
      pageErrors.delete(element.dataset.file);
      api.render();
    } else if (action === 'reader-copy-citation') {
      const value =
        document.querySelector('[data-reading-citation]')?.textContent || '';
      try {
        await navigator.clipboard.writeText(value);
        copyStatus = text('copied');
      } catch {
        copyStatus = text('copyFailed');
      }
      const status = document.querySelector('[data-reading-copy-status]');
      if (status) status.textContent = copyStatus;
    } else if (action === 'reader-retry-position') {
      await retryPosition();
    } else if (action === 'reader-preview') {
      const value = resolveReadingPage(catalog, element.dataset.id, 1);
      if (!value) return;
      const title = readingTitle(
        value.material.title,
        preferences.contentLanguage,
      );
      const snippet =
        value.material.description?.[preferences.contentLanguage] ||
        value.material.description?.en ||
        readingTitle(value.page.title, preferences.contentLanguage);
      api.openModal?.(
        title,
        () => `<p>${esc(snippet)}</p><a class="btn primary" href="${readingHref(value.material.id)}">${esc(text('open'))}</a>`,
      );
    }
  }
  function input(event) {
    if (event.target.id === 'reading-search') {
      const start = event.target.selectionStart;
      query = event.target.value;
      api.render();
      const field = document.querySelector('#reading-search');
      field?.focus();
      field?.setSelectionRange(start, start);
      return true;
    }
    const key = event.target.dataset.readingPreference;
    if (key) {
      updatePreference(key, event.target.value, key === 'contentLanguage');
      const output = document.querySelector(`[data-reading-output="${key}"]`);
      if (output) output.value = preferences[key];
      return true;
    }
    return false;
  }
  function submit(event) {
    if (!event.target.matches('.reading-page-form') || !activePage)
      return false;
    event.preventDefault();
    api.navigateHref(
      readingHref(
        activePage.material.id,
        Number(new FormData(event.target).get('page')),
      ),
    );
    return true;
  }
  function leave({ capture = true } = {}) {
    // An explicit page choice still counts when the visitor leaves while math
    // is settling. An unpaginated entry must finish restoring before it saves.
    const position =
      capture &&
      (pendingRestore?.pageId === activePage?.page.id
        ? pendingRestore
        : captureLocation({
            allowUnready: new URLSearchParams(location.search).has('page'),
          }));
    if (position) resume.update(position);
    // A later entry without a page parameter must restore again, including
    // when the visitor returns to this same material through browser Back.
    // Automatic restoration keeps this guard so it cannot trigger a loop.
    if (capture) {
      entry = null;
      pendingRestore = null;
    }
    clearReadingMath(document.querySelector('.reading-body'));
    void resume.flush();
    clearTimeout(scrollTimer);
    mountEpoch++;
    activePage = null;
    readingReady = false;
  }
  function accountChanged(value) {
    if (
      value?.userId === account?.userId &&
      value?.project === account?.project
    )
      return;
    account = value?.userId ? value : null;
    entry = null;
    pendingRestore = null;
    readingReady = false;
    mountEpoch++;
    resume.setAccount(account);
  }
  let scrollTimer;
  window.addEventListener(
    'scroll',
    event => {
      if (!event.target.matches?.('.reading-content')) return;
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => {
        updateOutline();
        const position = captureLocation();
        if (position) resume.update(position);
      }, 180);
    },
    { passive: true, capture: true },
  );
  window.addEventListener('online', () => {
    void retryPosition();
  });
  // session.js hides the document on exit. Read geometry before its handlers run.
  function flushLocation() {
    clearTimeout(scrollTimer);
    const position = captureLocation();
    if (position) resume.update(position);
    void resume.flush({ keepalive: true });
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushLocation();
  }, { capture: true });
  window.addEventListener('pagehide', flushLocation, { capture: true });
  return {
    render: (view) => (view === 'reader' ? renderReader() : library()),
    preferencesView,
    mount,
    action,
    input,
    submit,
    leave,
    accountChanged,
    beforeRender,
    syncPreferences,
  };
}
