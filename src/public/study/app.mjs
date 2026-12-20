import {getEffectiveSettings} from '../core/preferences.mjs';
import {installCustomization} from '../core/customization.mjs';
import {fetchUserSettingsAndSubjects, saveUserSettingsDirect} from '../core/settings-controller.mjs';
import {mountSettingsModal} from '../views/settings-modal.mjs';
import { studyDuration } from "../../shared/data.mjs";
import { gradeReview, scheduleReview, todayLocal } from './reviews.mjs';
import { openRecovery } from '../core/recovery.mjs';
import { studyRequest, flushClientState } from '../core/client-state.mjs';
import { oddLocaleText } from './odd-locales.mjs';
import { collect, catalogTopics, personalRoadmap } from './collections.mjs';
import { archiveView, catalogTitle, subjectCover, libraryResults, localizedLibraryTitles, masteryView, roadmapOutline, roadmapView, translate as t } from './library-views.mjs';
import { validateState } from './core.mjs';
import cloud from './cloud.mjs';
import { captureCatalogPage, restoreCatalogPage, workspaceHref } from './navigation.mjs';
import { createLibraryStore, previewLegacyRecovery } from './library-store.mjs';
import { createLibraryCloud } from './library-cloud.mjs';
import { getLocale, setLocale, LANGUAGES, onLocaleChange } from './i18n.mjs';
import { getAppearanceTokens } from './appearance.mjs';
import { createReaderUI } from './reader-ui.mjs';
import { FOCUS_HOME, ODD_HOME, projectHome } from '../core/project-routes.mjs';
import { createUserBackup, getClientState, onClientStateChange, patchClientState } from '../core/client-state.mjs';
import { handoffToFocusAsync, focusHref, recentTopics, rememberTopic } from '../core/odd-bridge.mjs';
import { createAccountAuth } from '../core/auth.mjs';
import { withWorkspaceLock, workspaceStorage } from './repository.mjs';
import { GUEST_KEY, parseWorkspace } from './sync.mjs';
import { focusSummary } from './focus-summary.mjs';
const app = document.querySelector('#app');
const esc = (v = '') => String(v).replace(/[&<>"']/g, c => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
})[c]);
const strings = {
  'id-ID': {
    explore: 'Jelajahi',
    library: 'Pustaka Saya',
    searchLibrary: 'Cari di pustaka', continueLearning: 'Lanjutkan belajar', reviewList: 'Untuk diulang', clearSearch: 'Hapus pencarian',
    roadmaps: 'Jalur Belajar',
    legacyAttachments: 'Lampiran lama',
    mastery: 'Penguasaan',
    tagline: 'Perpustakaan untuk semua yang ingin Anda pelajari.',
    search: 'Cari bidang, topik, dan jalur belajar',
    searchHint: 'Cari materi',
    all: 'Semua',
    subjects: 'Subjek',
    topics: 'Topik',
    roadmapsKind: 'Jalur',
    roadmapSingular: 'Jalur',
    books: 'Buku',
    bookSingular: 'Buku',
    save: 'Simpan ke pustaka',
    saved: 'Tersimpan',
    open: 'Lihat detail',
    empty: 'Belum ada koleksi. Jelajahi materi terbit atau buat subjek pribadi.',
    create: 'Buat subjek pribadi',
    title: 'Nama subjek',
    add: 'Tambah',
    remove: 'Lepaskan koleksi',
    track: 'Tandai ingin dipelajari',
    study: 'Belajar di Focus',
    next: 'Halaman berikutnya',
    nextTopic: 'Topik berikutnya',
    level: 'Tahap penguasaan',
    notStarted: 'Belum dipelajari',
    learning: 'Sedang dipelajari',
    practice: 'Berlatih',
    review: 'Mengulang',
    mastered: 'Dikuasai',
    start: 'Mulai',
    addTopic: 'Tambah topik',
    roadmapTitle: 'Judul',
    url: 'Tautan',
    legacyNotes: 'Catatan',
    noResults: 'Tidak ada hasil untuk pencarian ini.',
    catalogEmpty: 'Belum ada materi yang diterbitkan. Anda tetap dapat membuat subjek dan koleksi pribadi.',
    recovery: 'Pulihkan arsip tamu lama',
    recoveryHelp: 'Pilih sendiri jika ingin menyimpan arsip lama ini ke akun. Arsip asli tetap utuh dan tidak menambah statistik Focus.',
    recoveryConfirm: 'Tinjau pemulihan',
    recoveryEmpty: 'Tidak ditemukan arsip tamu lama di perangkat ini.',
    timerPending: 'Timer lama masih aktif. Pilih cara menyelesaikannya satu kali.',
    recoverTimer: 'Pulihkan dan selesaikan timer',
    dismissTimer: 'Akhiri timer lama',
    progress: 'Progress Focus',
    signout: 'Keluar',
    account: 'Akun',
    settings: 'Pengaturan',
    loading: 'Memuat katalog…',
    minutes: 'menit dari Focus',
    roadmapEmpty: 'Simpan jalur belajar dari Jelajahi untuk melihat urutannya di sini.',
    masteryEmpty: 'Penguasaan topik akan muncul di sini setelah Anda mulai belajar.',
    private: 'Pribadi',
    detail: 'Detail',
    back: 'Kembali',
    steps: 'topik',
    language: 'Bahasa',
    theme: 'Tema',
    light: 'Terang',
    dark: 'Gelap',
    mode: 'Ganti tema',
    error: 'Katalog tidak dapat dimuat. Coba lagi.',
    retry: 'Coba lagi',
    topic: 'Topik',
    subject: 'Subjek',
    prerequisites: 'Prasyarat',
    noTopics: 'Belum ada topik.',
    focusTime: 'Waktu belajar',
    official: 'Materi terbit kurator',
    personal: 'Koleksi pribadi',
    hint: 'Buka detail sebelum menyimpan koleksi.'
  },
  'en-GB': {
    explore: 'Explore',
    library: 'My Library',
    searchLibrary: 'Search my library', continueLearning: 'Continue learning', reviewList: 'To review', clearSearch: 'Clear search',
    roadmaps: 'Roadmaps',
    legacyAttachments: 'Archived attachments',
    mastery: 'Mastery',
    tagline: 'A library for everything you want to learn.',
    search: 'Search subjects, topics, and roadmaps',
    searchHint: 'Search materials',
    all: 'All',
    subjects: 'Subjects',
    topics: 'Topics',
    roadmapsKind: 'Roadmaps',
    roadmapSingular: 'Roadmap',
    books: 'Books',
    bookSingular: 'Book',
    save: 'Save to library',
    saved: 'Saved',
    open: 'View details',
    empty: 'Your library is empty. Explore published material or create a personal subject.',
    create: 'Create personal subject',
    title: 'Subject name',
    add: 'Add',
    remove: 'Remove collection',
    track: 'Add to wishlist',
    study: 'Study in Focus',
    next: 'Next page',
    nextTopic: 'Next topic',
    level: 'Mastery stage',
    notStarted: 'Not started',
    learning: 'Learning',
    practice: 'Practising',
    review: 'Reviewing',
    mastered: 'Mastered',
    start: 'Start',
    addTopic: 'Add topic',
    roadmapTitle: 'Title',
    url: 'Link',
    legacyNotes: 'Notes',
    noResults: 'No results for this search.',
    catalogEmpty: 'There are no published materials yet. You can still create personal subjects and collections.',
    recovery: 'Recover old guest archive',
    recoveryHelp: 'Choose explicitly if you want to bring the old archive into this account. The original remains intact and does not affect Focus statistics.',
    recoveryConfirm: 'Review recovery',
    recoveryEmpty: 'No old guest archive was found on this device.',
    timerPending: 'An old timer is still active. Choose how to resolve it once.',
    recoverTimer: 'Recover and finish old timer',
    dismissTimer: 'End old timer',
    progress: 'Focus Progress',
    signout: 'Sign out',
    account: 'Account',
    settings: 'Settings',
    loading: 'Loading catalogue…',
    minutes: 'minutes from Focus',
    roadmapEmpty: 'Save a roadmap from Explore to see its sequence here.',
    masteryEmpty: 'Topic mastery appears here as you begin learning.',
    private: 'Personal',
    detail: 'Details',
    back: 'Back',
    steps: 'topics',
    language: 'Language',
    theme: 'Theme',
    light: 'Light',
    dark: 'Dark',
    mode: 'Toggle theme',
    error: 'The catalogue could not load. Try again.',
    retry: 'Try again',
    topic: 'Topic',
    subject: 'Subject',
    prerequisites: 'Prerequisites',
    noTopics: 'No topics yet.',
    focusTime: 'Study time',
    official: 'Curated publication',
    personal: 'Personal collection',
    hint: 'Open details before saving a collection.'
  }
};
const text = key => strings[getLocale()]?.[key] || oddLocaleText(getLocale(), key) || strings['en-GB'][key] || key;
function chooseInitialLocale() {
  const saved = globalThis.focusClientState?.locale || '';
  if (saved) return;
  const browser = (navigator.language || '').toLowerCase();
  setLocale(browser.startsWith('id') ? 'id-ID' : browser.startsWith('es') ? 'es-ES' : browser.startsWith('fr') ? 'fr-FR' : browser.startsWith('ru') ? 'ru-RU' : browser === 'en-us' ? 'en-US' : 'en-GB', {
    persist: false
  });
}
chooseInitialLocale();
const tabs = ['explore', 'library', 'roadmaps', 'mastery'];
const icon = name => `<svg class="icon" aria-hidden="true" width="20" height="20"><use href="/icons.svg#${esc(name)}"></use></svg>`;
const ownerId = () => globalThis.focusSession?.user?.id || globalThis.FOCUS_SESSION?.user?.id || null;
const libraryCloud = createLibraryCloud(null);
const store = createLibraryStore({
  cloud: libraryCloud,
  owner: ownerId
});
if (!globalThis.focusSession) {
  location.replace('/auth');
  throw Error('Session verification required');
}
let data;
try {
  data = await store.load();
} catch (failure) {
  app.innerHTML = '<main class="odd-standalone"><h1>Odd Subject</h1><p>' + t('Pustaka Anda belum dapat dimuat.', 'Your library could not be loaded.') + '</p><button class="btn quiet">' + text('retry') + '</button> <a href="/auth?switch=1">' + text('account') + '</a></main>';
  app.querySelector('button').onclick = () => location.reload();
  throw failure;
}
let libraryQuery = '', expandedSubject = '';
let reviewFilter = new URLSearchParams(location.search).get('level') === 'reviewing' ? 'reviewing' : '',
  generation = 0;
let items = [],
  total = 0,
  query = '',
  kind = 'all',
  offset = 0,
  busy = false,
  detail = null,
  error = '',
  tab = getTab(),
  legacySource = null;
const catalogById = new Map();
let officialRoadmaps = null;
let roadmapsBusy = false;
let roadmapsError = '';
const wideRoadmaps = matchMedia('(min-width: 1020px)');
let selectedRoadmap = null;
// Only an opaque key goes into browser history. A reload starts a fresh trail.
const trail = [{ detail: null }];
let depth = 0;
let detailGeneration = 0;
let catalogSearchTimer = null;
let noticeTimer = null;
let renderedState;
function openModal(title, renderBody) {
  const modal = document.createElement('dialog');
  modal.className = 'odd-recovery-dialog';
  modal.innerHTML = `<form method="dialog"><h2>${esc(title)}</h2>${renderBody()}<div class="dialog-actions"><button class="btn quiet">OK</button></div></form>`;
  document.body.append(modal);
  modal.addEventListener('close', () => modal.remove());
  modal.showModal();
}
const reader = createReaderUI({
  render,
  toast: notice,
  icon,
  openModal,
  navigateHref(href, { restorePosition = false } = {}) {
    if (!restorePosition) {
      location.href = workspaceHref(href);
      return;
    }
    // Keep the loaded anchor in memory while switching to the saved page.
    history.replaceState(history.state, '', workspaceHref(href));
    render();
  }
});
if (cloud.enabled) {
  await cloud.refreshAuth();
  reader.accountChanged({
    userId: ownerId(),
    project: globalThis.focusDesktop?.origin ?? location.origin
  });
}
globalThis.focusSession?.signal.addEventListener('abort', () => {
  store.clear();
  reader.accountChanged(null);
  app.replaceChildren();
});
function notice(value) {
  const el = document.querySelector('#toast');
  if (el) {
    el.textContent = String(value?.message || value || '');
    el.classList.add('show');
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { el.classList.remove('show'); noticeTimer = null; }, 3500);
  }
}
async function reviewLegacyRecovery(source) {
  if (source === undefined) {
    const raw = await withWorkspaceLock(() => workspaceStorage.getItem(GUEST_KEY), [GUEST_KEY]);
    if (raw) source = parseWorkspace(raw)?.doc;
  }
  if (!source) {
    notice(text('recoveryEmpty'));
    return;
  }
  legacySource = validateState(source);
  const preview = previewLegacyRecovery(legacySource);
  const labels = {
    subjects: text('subjects'),
    topics: text('topics'),
    sessions: t('Sesi', 'Sessions'),
    tasks: t('Tugas', 'Tasks'),
    notes: text('legacyNotes'),
    resources: text('legacyAttachments')
  };
  const counts = Object.entries(preview.counts).map(([k, v]) => `<li>${esc(labels[k])} · ${v}</li>`).join('');
  const dialog = document.createElement('dialog');
  dialog.className = 'odd-recovery-dialog';
  dialog.innerHTML = `<form method="dialog"><h2>${text('recoveryConfirm')}</h2><p>${text('recoveryHelp')}</p><ul>${counts}</ul>${preview.activeTimer ? `<p>${esc(text('timerPending') || 'An old timer is still active. Choose how to resolve it once.')}</p><div class="odd-card-actions"><button class="btn strong" type="button" data-action="legacy-import" data-decision="recovered">${esc(text('recoverTimer') || 'Recover and finish old timer')}</button><button class="btn quiet" type="button" data-action="legacy-import" data-decision="dismissed">${esc(text('dismissTimer') || 'Dismiss old timer')}</button></div>` : `<button class="btn strong" type="button" data-action="legacy-import" data-decision="dismissed">${text('recoveryConfirm')}</button>`}<button class="btn quiet" value="cancel">${text('back')}</button></form>`;
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove());
  dialog.showModal();
}
function getTab() {
  const url = new URL(location.href);
  const view = url.searchParams.get('view');
  const retired = {resources:'library', materi:'library', catatan:'library', tryout:'roadmaps', panduan:'library'};
  if (Object.hasOwn(retired, view)) {
    url.searchParams.set('view', retired[view]);
    history.replaceState(history.state, '', url);
    return retired[view];
  }
  const old = {
    tracker: 'mastery',
    pustaka: 'library',
    'mata-pelajaran': 'library',
    jadwal: 'roadmaps',
    rencana: 'roadmaps',
    utbk: 'roadmaps',
    pengaturan: 'library',
    akun: 'library',
    'catatan-waktu': 'library',
    dasbor: 'library'
  };
  const focus = {
    statistik: 'stats',
    belajar: 'timer',
    kalender: 'calendar'
  };
  if (projectHome(url) === FOCUS_HOME) location.replace(FOCUS_HOME + url.search + url.hash);
  else if (Object.hasOwn(focus, view)) location.replace(FOCUS_HOME + '#' + focus[view]);
  if (!view) {
    const defaultOddTab = getEffectiveSettings().values.defaultOddTab;
    if (tabs.includes(defaultOddTab)) return defaultOddTab;
    if (data.subjects.length || data.collections.length) return 'library';
  }
  return tabs.includes(view) ? view : Object.hasOwn(old, view) ? old[view] : 'explore';
}
function path(tabName) {
  return workspaceHref('/' + encodeURIComponent(tabName));
}
let hasBooks = false;
function apiUrl() {
  return '/api/catalog?q=' + encodeURIComponent(query) + '&kind=' + encodeURIComponent(kind) + '&offset=' + offset;
}
async function loadCatalog() {
  const version = ++generation;
  busy = true;
  error = '';
  const repaint = () => {
    if (tab !== 'explore' || detail) return;
    const input = document.activeElement,
      focused = input?.id === 'catalog-search',
      cursor = input?.selectionStart;
    render();
    if (focused) {
      const next = document.querySelector('#catalog-search');
      next?.focus();
      next?.setSelectionRange(cursor, cursor);
    }
  };
  repaint();
  try {
    const response = await fetch(apiUrl(),{signal:globalThis.focusSession?.signal});
    if (!response.ok) throw Error(response.status === 429 ? t('Coba lagi dalam ', 'Retry in ') + Number(response.headers.get('Retry-After')) + t(' detik.', ' seconds.') : text('error'));
    const result = await response.json();
    if (version !== generation) return;
    items = result.items;
    hasBooks = result.hasBooks || items.some(item=>item.kind==='book');
    total = result.total;
    for (const item of items) catalogById.set(item.id, item);
  } catch (e) {
    if (version === generation) error = esc(e.message);
  } finally {
    if (version === generation) {
      busy = false;
      repaint();
    }
  }
}
function collections() {
  return data.collections;
}
function saved(item) {
  return collections().some(c => c.catalogId === item.id && !c.id.startsWith('wish_'));
}
async function loadRoadmaps() {
  if (officialRoadmaps || roadmapsBusy) return;
  roadmapsBusy = true;
  roadmapsError = '';
  render();
  try {
    const entries = [];
    let total;
    do {
      const response = await fetch('/api/catalog?kind=roadmap&offset=' + entries.length, {
        signal: globalThis.focusSession?.signal,
      });
      if (!response.ok) throw Error(response.status);
      const page = await response.json();
      total = page.total;
      entries.push(...page.items);
      if (!page.items.length) break;
    } while (entries.length < total);
    if (globalThis.focusSession?.signal.aborted) return;
    officialRoadmaps = entries;
    for (const entry of entries) catalogById.set(entry.id, entry);
  } catch {
    roadmapsError = t('Jalur belajar belum dapat dimuat.', 'Roadmaps could not be loaded.');
  } finally {
    roadmapsBusy = false;
    if (tab === 'roadmaps' && !detail && !globalThis.focusSession?.signal.aborted) render();
  }
}
let writing = false;
if (globalThis.focusDesktop) globalThis.focusDesktop.librarySaving = () => writing;
window.addEventListener('beforeunload',event=>{
  if (!writing) return;
  event.preventDefault();
  event.returnValue='';
});
async function update(mutator) {
  if (writing) throw Error(t('Tunggu hingga penyimpanan selesai.', 'Wait for the current save to finish.'));
  const next = structuredClone(data);
  mutator(next);
  writing = true;
  try {
    data = await store.save(next);
    render();
  } catch (failure) {
    if (failure.key === 'error.cloudConflict') {
      data = await store.load();
      render();
      throw Error(t('Ada perubahan di perangkat lain. Periksa versi terbaru lalu coba lagi.', 'Another device made changes. Review the latest version and try again.'));
    }
    throw failure;
  } finally {
    writing = false;
  }
}
function saveCollection(item) {
  return update(s => collect(s, item));
}
function removeCollection(id) {
  return update(s => {
    s.collections = s.collections.filter(c => c.id !== id);
  });
}
function addSubject(title) {
  title = title.trim();
  if (!title) return;
  return update(s => s.subjects.push({
    id: crypto.randomUUID(),
    title,
    createdAt: Date.now(),
    archived: false
  }));
}
function addTopic(subjectId, title) {
  title = title.trim();
  if (!title) return;
  return update(s => s.topics.push({
    id: crypto.randomUUID(),
    subjectId,
    title,
    createdAt: Date.now(),
    archived: false
  }));
}
function nav() {
  return `<nav class="odd-tabs" aria-label="${text('explore')}">${tabs.map(t => `<a href="${path(t)}" data-tab="${t}" class="${tab === t ? 'active' : ''}" ${tab === t ? 'aria-current="page"' : ''}>${icon({
    explore: 'compass',
    library: 'library-big',
    roadmaps: 'flag',
    mastery: 'target'
  }[t])}<span>${text(t)}</span></a>`).join('')}</nav>`;
}
function topicCountLabel(count) {
  return count === 1 && getLocale().startsWith('en') ? 'topic' : text('steps');
}
function itemCard(x) {
  const topicCount = x.topics?.length || 0;
  const title = esc(catalogTitle(x));
  const subjectLabel = x.kind==='topic' ? catalogTitle({title:x.subject,titleEn:x.subjectEn}) : '';
  const kindLabel = {topic:'topic', roadmap:'roadmapSingular', book:'bookSingular', resource:'url'}[x.kind] || 'subject';
  return `<article class="shelf-item">
    ${subjectCover(x)}
    <div class="shelf-caption">
      <h2><button data-action="detail" data-id="${esc(x.id)}" aria-label="${text('open')} ${title}">${title}</button></h2>
      ${icon('arrow-right')}
      <div class="odd-card-meta">
        ${text(kindLabel)}${subjectLabel ? `<span>${esc(subjectLabel)}</span>` : ""}${topicCount ? `<span>${topicCount} ${topicCountLabel(topicCount)}</span>` : ''}
        ${saved(x) ? `<span class="saved-mark">${icon('check')} ${text('saved')}</span>` : ''}
      </div>
      ${x.description ? `<p>${esc(x.description)}</p>` : ''}
    </div>
  </article>`;
}
function searchResults() {
  const needle = query.trim().toLowerCase();
  const personal = needle && !offset && ['all','topic','subject'].includes(kind) ?
    data.topics.filter(topic=>{
      const sub = data.subjects.find(s=>s.id===topic.subjectId);
      return !topic.archived && !topic.sourceTopicId && [kind!=='subject' && topic.title,sub?.title].some(v=>v && v.toLowerCase().includes(needle));
    }) : [];
  const group = (label,rows) => rows.length ? `<h2 class="result-heading">${label}</h2>${rows.join('')}` : '';
  return group(text('library'),personal.map(row=>`<button class="library-row" data-action="topic-detail" data-topic="${esc(row.id)}">${esc(row.title)}</button>`))+
    [['subject','subjects'],['topic','topics'],['roadmap','roadmaps'],['book','books'],['resource','url']].map(([key,label])=>
      group(text(label),items.filter(row=>row.kind===key).map(itemCard))).join('');
}
function explore() {
  return `<section class="catalog-heading"><h1>${text('explore')}</h1>
    <div class="odd-search">${icon('search')}<label class="sr-only" for="catalog-search">${text('search')}</label><input id="catalog-search" type="search" placeholder="${text('searchHint')}" value="${esc(query)}"><label class="kind-filter">${icon('sliders')}<span>${kind === 'all' ? '' : text(({subject:'subjects',topic:'topics',roadmap:'roadmapsKind',book:'books'})[kind])}</span><select id="catalog-kind" aria-label="${t('Jenis materi','Material type')}">${[['all', text('all')], ['subject', text('subjects')], ['topic', text('topics')], ['roadmap', text('roadmapsKind')], ['book', text('books')]].filter(([key])=>key!=='book'||hasBooks).map(([v, l]) => `<option value="${v}" ${kind === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div></section>${error ? `<div class="odd-empty" role="alert">${error}<button class="btn quiet" data-action="retry">${text('retry')}</button></div>` : busy ? `<p role="status">${text('loading')}</p>` : `<div class="shelf">${searchResults() || `<div class="empty-shelf">
 <svg viewBox="0 0 144 90" aria-hidden="true">
   <g stroke="currentColor" stroke-width="2" stroke-linejoin="round" fill="var(--surface-selected)">
    <rect x="14" y="23" width="15" height="58" rx="3"/><rect x="30" y="12" width="23" height="69" rx="3"/>
    <rect x="54" y="28" width="15" height="53" rx="3"/><rect x="69" y="17" width="17" height="63" rx="3" transform="rotate(-17 69 17)"/>
   </g>
   <g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
    <path d="M6 82h129M19 33h5M36 22h11M36 27h11M36 69h11M60 37h3M81 26l11-3M113 16v16M105 24h16M125 42v8M121 46h8"/>
    <circle cx="42" cy="49" r="5"/>
   </g>
 </svg>
 <p>${query || kind !== 'all' ? text('noResults') : text('catalogEmpty')}</p>
 ${query || kind !== 'all' ? `<button class="btn quiet" data-action="clear-catalog">${text('clearSearch')}</button>` :
    `<a class="btn strong" href="${path('library')}#new-subject">${text('create')}</a>`}
</div>`}</div>${total > 20 ? `<div class="odd-pagination"><button class="btn quiet" data-action="earlier" ${offset ? '' : 'disabled'}>${t('Sebelumnya', 'Previous')}</button><span>${offset + items.length} / ${total}</span><button class="btn quiet" data-action="more" ${offset + 20 >= total ? 'disabled' : ''}>${t('Berikutnya', 'Next')}</button></div>` : ''}`}`;
}
function personalRows() {
  return libraryResults(data, text, {
    history: recentTopics(ownerId()), catalog: catalogById,
    query: libraryQuery, expanded: expandedSubject,
  });
}
function library() {
  return `<section class="odd-page-intro"><h1>${text('library')}</h1>
    <div class="odd-search">${icon('search')}<input type="search" id="library-search" value="${esc(libraryQuery)}"
      placeholder="${text('searchLibrary')}" aria-label="${text('searchLibrary')}" aria-controls="library-results"></div>
    </section>
    <div id="library-results">${personalRows()}</div>
    <details class="new-subject"${location.hash === '#new-subject' ? ' open' : ''}>
      <summary>${icon('plus')} ${text('create')}</summary>
      <form class="create-subject" data-form="subject"><div>
        <input id="new-subject" name="title" maxlength="160" required aria-label="${text('title')}" placeholder="${text('title')}">
        <button class="btn strong">${text('add')}</button>
      </div></form>
    </details>
    <details class="odd-recovery"><summary>${text('recovery')}</summary><p>${text('recoveryHelp')}</p>${archiveView(data)}
      ${cloud.enabled && !data.legacy.snapshot ? `<button class="btn quiet" data-action="legacy-cloud">${t('Tinjau data akun lama','Review previous account data')}</button>` : ''}
      ${data.legacy.snapshot ? '' : `<button class="btn quiet" data-action="legacy-recovery">${text('recoveryConfirm')}</button>`}
    </details>`;
}
function roadmaps() {
  return roadmapView(data, text, officialRoadmaps || [], { saved, busy: roadmapsBusy, error: roadmapsError, catalog: catalogById });
}
function mastery() {
  return masteryView(data, text, reviewFilter, catalogById);
}
function personalTopicDetail(topic, roadmap = null) {
  const titles = localizedLibraryTitles(catalogById);
  const roadmapTopic = roadmap?.topics?.find(row => row.id === topic.id);
  const titleEn = topic.titleEn || roadmapTopic?.titleEn || titles.topicMeta(topic.sourceTopicId)?.titleEn;
  const subjectRow = data.subjects.find(s => s.id === topic.subjectId);
  const subjectTitleDisplay = subjectRow ? titles.resolveSubject(subjectRow) : text('private');
  return {...topic, titleEn, subjectTitleDisplay, personalTopic: true};
}
function roadmapDetail(x, inline = false) {
  const isSaved = saved(x);
  const heading = inline ? 'h3' : 'h1';
  return `<section class="odd-detail odd-roadmap-detail">
      ${inline ? '' : `<button type="button" class="btn quiet" data-action="close-detail">${icon('chevron-left')} ${text('back')}</button>`}
      ${subjectCover(x)}
      <${heading}>${esc(catalogTitle(x))}</${heading}>
      <div class="odd-card-actions">${isSaved
        ? `<span class="saved-mark">${text('saved')}</span>`
        : `<button type="button" class="btn strong" data-action="save-item" data-id="${esc(x.id)}">${text('save')}</button>
           <button type="button" class="btn quiet" data-action="wishlist" data-id="${esc(x.id)}">${text('track')}</button>`}
      </div>
      ${roadmapOutline(x,data,text)}
    </section>`;
}
function showRoadmap(entry = selectedRoadmap || officialRoadmaps?.[0]) {
  const panel = app.querySelector('.roadmap-preview');
  if (!panel || !entry) return;
  selectedRoadmap = entry;
  panel.hidden = !wideRoadmaps.matches;
  for (const button of app.querySelectorAll('.roadmap-index [data-action="detail"]')) {
    if (panel.hidden) {
      button.removeAttribute('aria-pressed');
      button.removeAttribute('aria-controls');
    } else {
      button.setAttribute('aria-pressed', String(button.dataset.id === entry.id));
      button.setAttribute('aria-controls', panel.id);
    }
  }
  panel.innerHTML = panel.hidden ? '' : roadmapDetail(entry, true);
  panel.scrollTop = 0;
}
wideRoadmaps.addEventListener('change', () => showRoadmap());

customElements.define('topic-history',class extends HTMLElement {
  async connectedCallback() {
    this.textContent = text('loading');
    try {
      const result = await studyRequest('topic_history',{p_topic_id:this.dataset.id});
      this.innerHTML = `<h2>${t('Sesi terakhir','Recent sessions')}</h2>
        <p>${Number(result.count)} ${t('sesi',result.count===1 ? 'session' : 'sessions')} · ${studyDuration(result.totalSeconds)}</p>
        ${result.sessions.map(s=>`<p class="history-entry">${esc(new Date(s.endedAt).toLocaleDateString())} · ${studyDuration(s.seconds)}</p>`).join('')}`;
    } catch { this.textContent = t('Riwayat tidak tersedia.','Session history unavailable.'); }
  }
});

function topicWorkspace(topic) {
  const level = data.mastery.find(m=>m.topicId===topic.id)?.level || 'unlearned';
  const review = data.reviews?.find(r=>r.topicId===topic.id);
  const route = [...catalogById.values()].find(e=>e.topics?.some(row=>row.id===topic.id));
  const meta = route?.topics.find(row=>row.id===topic.id) || catalogById.get(topic.id);
  const link = id => {
    const row = data.topics.find(r=>r.id===id) || route?.topics.find(r=>r.id===id)
      || meta?.requiredTopics?.find(r=>r.id===id) || (next?.id===id ? next : null);
    return `<button class="text-button" data-action="${data.topics.some(r=>r.id===id)?'topic-detail':'detail'}" data-id="${esc(id)}" data-topic="${esc(id)}">${esc(row ? catalogTitle(row):id)}</button>`;
  };
  const next = route?.topics.find(r=>r.prerequisites?.includes(topic.id)) || route?.topics[route.topics.indexOf(meta)+1] || meta?.nextTopic;
  const related = data.topics.filter(r=>r.subjectId===topic.subjectId && !r.archived && r.id!==topic.id && r.id!==next?.id).slice(0,4);
  return `<p>${text('level')} · ${text(({unlearned:'notStarted',reviewing:'review',practicing:'practice'})[level] || level)}</p>
    <a href="/?view=mastery#review-${encodeURIComponent(topic.id)}">${review ? t('Ulasan berikutnya','Next review')+' · '+esc(review.due) : t('Jadwalkan ulasan','Schedule a review')} ${icon('chevron-right')}</a>
    ${meta?.prerequisites?.length ? `<p>${text('prerequisites')} ${meta.prerequisites.map(link).join('')}</p>` : ''}
    ${next ? `<p>${t('Berikutnya','Up next')} ${link(next.id)}</p>`:''}
    ${related.length ? `<p>${t('Topik terkait','Related topics')} ${related.map(r=>link(r.id)).join('')}</p>`:''}
    ${globalThis.focusDesktop?.bridge?`<button data-dd-kind="topic" data-dd-id="${esc(topic.id)}" data-dd-title="${esc(topic.title)}">Dot &amp; Dash · Related notes</button>`:''}
    <topic-history data-id="${esc(topic.id)}"></topic-history>`;
}
function detailView() {
  const x = detail;
  if (!x) return '';
  if (x.personalTopic) {
    return `<section class="odd-detail personal-topic">
      <button class="text-button" data-action="close-detail">${icon('chevron-left')} ${text('back')}</button>
      <p class="subject-context">${esc(x.subjectTitleDisplay || data.subjects.find(s => s.id === x.subjectId)?.title || text('private'))}</p>
      <h1>${esc(catalogTitle(x))}</h1>
      <button class="btn strong study-cta" data-action="study" data-topic="${esc(x.id)}">${text('study')} ${icon('arrow-up')}</button>
      <div class="row-list">
        ${topicWorkspace(x)}
        <a href="${FOCUS_HOME}#progress">${text('progress')} ${icon('chevron-right')}</a>
      </div>
    </section>`;
  }
  if (x.kind === 'roadmap') return roadmapDetail(x);
  if (x.kind === 'topic') {
    const owned = data.topics.find(row=>row.sourceTopicId===x.id);
    if (owned) { detail = personalTopicDetail(owned); return detailView(); }
    return `<section class="odd-detail personal-topic">
      <button class="text-button" data-action="close-detail">${icon('chevron-left')} ${text('back')}</button>
      <p class="subject-context">${esc(catalogTitle({title:x.subject,titleEn:x.subjectEn}))}</p>
      <h1>${esc(catalogTitle(x))}</h1>
      <div class="odd-card-actions"><button class="btn strong" data-action="study-catalog-topic" data-topic="${esc(x.id)}" data-title="${esc(catalogTitle(x))}" data-subject-title="${esc(catalogTitle({title:x.subject,titleEn:x.subjectEn}))}">${t('Simpan dan belajar di Focus','Save and study in Focus')}</button>
        <button class="btn quiet" data-action="save-item" data-id="${esc(x.id)}">${text('save')}</button>
        <button class="btn quiet" data-action="wishlist" data-id="${esc(x.id)}">${text('track')}</button></div>
      ${x.roadmapId ? `<button class="text-button" data-action="detail" data-id="${esc(x.roadmapId)}">${text('roadmaps')} ${icon('chevron-right')}</button>`:''}
    </section>`;
  }
  const topics = catalogTopics(x);
  const isSaved = saved(x);
  return `<section class="odd-detail"><button class="btn quiet" data-action="close-detail">${icon('chevron-left')} ${text('back')}</button><p class="subject-context">${esc(x.subject || (x.kind === 'resource' ? text('url') : x.kind) || text('detail'))}</p><h1>${esc(catalogTitle(x))}</h1><p>${esc(x.description || '')}</p>${topics.length ? `<h2>${text('topics')}</h2><ol>${topics.map(topic => `<li><strong>${topic.week ? esc(topic.week) + ' · ' : ''}${esc(catalogTitle(topic))}</strong>${topic.prerequisites?.length ? `<small>${text('prerequisites')}: ${esc(topic.prerequisites.join(', '))}</small>` : ''}<div>${focusSummary(topic.id)}</div><button class="btn quiet study-cta" data-action="study-catalog-topic" data-topic="${esc(topic.id)}" data-title="${esc(catalogTitle(topic))}" data-subject-title="${esc(x.kind==='topic' ? catalogTitle({title:x.subject,titleEn:x.subjectEn}) : catalogTitle(x))}">${isSaved ? text('study') : t('Simpan dan belajar di Focus','Save and study in Focus')} ${icon('arrow-up')}</button></li>`).join('')}</ol>` : ''}${x.url ? `<a class="btn quiet" href="${esc(x.url)}" rel="noreferrer">${text('url')}</a>` : ''}${x.kind === 'book' ? `<a class="btn strong" href="${ODD_HOME}?view=materi/baca/${encodeURIComponent(x.materialId || x.id)}">${t('Baca buku', 'Read book')}</a>` : ''}<div class="odd-card-actions">${isSaved ? `<span class="saved-mark">${text('saved')}</span>` : `<button class="btn strong" data-action="save-item" data-id="${esc(x.id)}">${text('save')}</button>`}<button class="btn quiet" data-action="wishlist" data-id="${esc(x.id)}">${text('track')}</button></div></section>`;
}
function openDetail(item, trigger) {
  const key = trigger.dataset.topic ? 'topic' : 'id';
  const scope = trigger.closest('.library-subject') ? '.library-subject '
    : trigger.closest('.roadmap-preview') ? '.roadmap-preview ' : '';
  const selector = `${scope}[data-action="${trigger.dataset.action}"][data-${key}="${CSS.escape(item.id)}"]`;
  const triggers = Array.from(app.querySelectorAll(selector));
  trail[depth].trigger = { selector, index: triggers.indexOf(trigger) };
  const oddEntry = crypto.randomUUID();
  history.pushState({ ...history.state, oddEntry }, '');
  trail.splice(depth + 1, Infinity, { oddEntry, detail: item });
  visitDetail(depth + 1);
}
function visitDetail(next) {
  trail[depth].page = captureCatalogPage(app.querySelector('#catalog-main'));
  depth = next;
  const entry = trail[depth];
  detail = entry.detail;
  render(entry.page || null);
  const { trigger } = entry;
  const origin = trigger && app.querySelectorAll(trigger.selector)[trigger.index];
  (origin || app.querySelector('#catalog-main')).focus({ preventScroll: true });
}
let oddUserSettings = {};
let oddFocusSubjects = [];
let oddLastProductTracked = false;
let oddColorWarning = '';
let oddSurfaceMode = null;
let oddSettingsModal = null;
const oddCustomization = installCustomization({
  root: document.documentElement,
  product: 'odd-subject',
  getSettings: () => getEffectiveSettings({userSettings: oddUserSettings}).values,
  onWarning: message => {
    oddColorWarning = message;
    oddSettingsModal?.setColorWarning?.(message);
  },
});

function applyOddSurfaceMode(appearanceVal, accentVal) {
  const mode = appearanceVal === 'auto'
    ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : appearanceVal;
  // Clear cached pre-switch inline tokens before writing the new mode palette so clear() never reverts to the previous mode.
  if (oddSurfaceMode !== mode) {
    oddCustomization.dispose();
    oddSurfaceMode = mode;
  }
  document.documentElement.dataset.appearance = appearanceVal;
  document.documentElement.dataset.accent = accentVal;
  document.documentElement.dataset.resolvedMode = mode;
  document.body.dataset.resolvedMode = mode;
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) themeMeta.setAttribute('content', mode === 'dark' ? '#131715' : '#f5f4ee');
  const tokens = getAppearanceTokens(mode);
  for (const [k, v] of Object.entries(tokens)) {
    document.documentElement.style.setProperty('--' + k.replace(/[A-Z]/g, m => '-' + m.toLowerCase()), v);
  }
  return mode;
}

const oddSettingsDialog = document.querySelector('#settings-dialog');
oddSettingsModal = oddSettingsDialog
  ? mountSettingsModal({
      dialog: oddSettingsDialog,
      getClient: () => getClientState(),
      getUserSettings: () => oddUserSettings,
      getColorWarning: () => oddColorWarning,
      getContext: () => ({
        subjects: oddFocusSubjects,
        userEmail: cloud.enabled ? createAccountAuth().getUserEmail() : '',
        canSignOut: Boolean(cloud.enabled),
      }),
      saveUserSettings: async values => {
        await saveUserSettingsDirect(values);
        oddUserSettings = {
          daily_goal_minutes: values.dailyGoalMinutes,
          streak_min_minutes: values.streakMinMinutes,
          time_zone: values.timeZone,
          day_start_hour: values.dayStartHour,
          dailyGoalMinutes: values.dailyGoalMinutes,
          streakMinMinutes: values.streakMinMinutes,
          timeZone: values.timeZone,
          dayStartHour: values.dayStartHour,
        };
      },
      isDesktop: () => Boolean(globalThis.focusDesktop),
      onPreview: values => {
        applyOddSurfaceMode(values.appearance, values.accent);
        oddCustomization.preview(values);
        reader.syncPreferences({
          contentLanguage: values['reading.contentLanguage'],
          readerTheme: values['reading.readerTheme'],
          fontFamily: values['reading.fontFamily'],
          fontSize: values['reading.fontSize'],
          lineHeight: values['reading.lineHeight'],
          letterSpacing: values['reading.letterSpacing'],
          wordSpacing: values['reading.wordSpacing'],
          fontWeight: values['reading.fontWeight'],
          width: values['reading.width'],
          align: values['reading.align'],
        });
      },
      onRevert: () => {
        oddCustomization.clearPreview();
        reader.syncPreferences();
        render();
      },
      onSaved: values => {
        if (values.locale) setLocale(values.locale, {persist: false});
        oddCustomization.clearPreview();
        reader.syncPreferences();
        render();
      },
      onCreateBackup: async () => {
        const result = await createUserBackup('full', 'Odd Subject manual backup');
        notice(t(`Cadangan database tersimpan (${String(result.checksum || '').slice(0, 10)}).`, `Database backup saved (${String(result.checksum || '').slice(0, 10)}).`));
      },
      onRestoreBackup: () => openRecovery(() => writing),
      onSignOut: async () => {
        if (writing || !await flushClientState()) throw Error(t('Simpan perubahan terlebih dahulu.', 'Save pending changes before signing out.'));
        await cloud.signOut();
      },
      onNotify: msg => notice(msg),
    })
  : null;

function render(previous = captureCatalogPage(app.querySelector('#catalog-main'))) {
  if (!oddLastProductTracked && globalThis.focusSession) {
    oddLastProductTracked = true;
    if (getClientState().study_options?.lastProduct !== 'odd-subject') {
      void patchClientState({study_options: {lastProduct: 'odd-subject'}});
    }
  }
  const routeView = new URLSearchParams(location.search).get('view') || '';
  const readerRoute = routeView.startsWith('materi/baca/');
  if (tab !== 'explore' && catalogSearchTimer !== null) {
    clearTimeout(catalogSearchTimer);
    catalogSearchTimer = null;
  }
  document.documentElement.lang = getLocale();
  document.title = (detail ? catalogTitle(detail) : text(tab)) + ' — Odd Subject';
  const clientState = getClientState();
  renderedState = clientState;
  const {appearance,accent} = getEffectiveSettings({clientState, userSettings: oddUserSettings}).values;
  const mode = applyOddSurfaceMode(appearance, accent);
  oddCustomization.refresh();
  if (readerRoute) {
    reader.beforeRender();
    app.innerHTML = `<div class="odd-reader-shell"><div class="view-content">${reader.render('reader')}</div></div>`;
    for (const a of app.querySelectorAll('a[href^="/materi/baca/"]')) {
      const u = new URL(a.href, location.href);
      a.href = workspaceHref(u.pathname + u.search + u.hash);
    }
    void reader.mount();
    return;
  }
  const page = detail ? detailView() : ({
    explore,
    library,
    roadmaps,
    mastery
  }[tab] || explore)();
  app.innerHTML = `<div class="odd-shell">
    <a href="#catalog-main" class="skip" data-action="skip">${t('Lewati navigasi','Skip navigation')}</a>
    <header class="odd-header">
      <project-switcher class="odd-brand" project="odd-subject"></project-switcher>
      ${nav()}
      <div class="odd-controls">
        <div class="language-picker">
          <span aria-hidden="true">${esc(getLocale().slice(0,2).toUpperCase())}</span>
          <select id="locale" aria-label="${text('language')}">
          ${LANGUAGES.map(l => `<option value="${l.code}" ${getLocale() === l.code ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}
          </select>
        </div>
        <button class="btn quiet" data-action="theme" aria-label="${text('mode')}" title="${text('mode')}">${icon(mode === 'dark' ? 'sun' : 'moon')}</button>
        <button class="btn quiet" data-action="settings" aria-label="${text('settings')}" title="${text('settings')}" aria-haspopup="dialog">${icon('settings')}</button>
      </div>
    </header>
    ${globalThis.focusDesktop ? '<odd-timer></odd-timer>' : ''}
    <main id="catalog-main" tabindex="-1" class="odd-content">${page}</main>
  </div>`;
  if (tab === 'roadmaps' && !detail) showRoadmap();
  restoreCatalogPage(app.querySelector('#catalog-main'), previous, { expandedSubject, searching: Boolean(libraryQuery.trim()) });
}
async function fetchItem(id) {
  const r = await fetch('/api/catalog?id=' + encodeURIComponent(id), {
    credentials: 'same-origin',
    headers: {
      Accept: 'application/json'
    }
  });
  if (!r.ok) throw Error('catalog');
  const v = await r.json();
  const item = Array.isArray(v.items) ? v.items[0] : v.item || v;
  if (item) catalogById.set(id, item);
  return item;
}
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const a = el.dataset.action;
  try {
    if (a === 'skip') {
      e.preventDefault();
      app.querySelector('#catalog-main').focus();
      return;
    }
    if (a.startsWith('reader-')) {
      await reader.action(el);
      return;
    }
    if (a==='save-topic') {
      const roadmap = el.closest('.roadmap-preview') ? selectedRoadmap : detail;
      const topic = roadmap?.topics?.find(row=>row.id===el.dataset.topic);
      if (!topic) return;
      const entry = {...topic,kind:'topic',subjectEn:roadmap.titleEn};
      catalogById.set(entry.id,entry);
      await saveCollection(entry);
      notice(text('saved'));
    } else if (a === 'grade') {
      const reviewOpts = getEffectiveSettings().values;
      await update(s => gradeReview(s, el.dataset.topic, el.dataset.grade, todayLocal(), reviewOpts));
      notice(text('review') + ' · ' + data.reviews.find(r => r.topicId === el.dataset.topic).due);
    } else if (a === 'schedule-now') {
      await update(s=>scheduleReview(s,el.dataset.topic,todayLocal()));
      document.querySelector('#reviews')?.scrollIntoView();
    } else if (a === 'duplicate-plan' || a === 'move-up') {
      await update(s=>{
        const plan = s.roadmaps.find(r=>r.id===el.dataset.id);
        if (a==='duplicate-plan') {
          s.roadmaps.push({...structuredClone(plan),id:crypto.randomUUID(),title:plan.title.slice(0,150)+' (2)'});
          return;
        }
        const i = plan.topicIds.indexOf(el.dataset.topic);
        if (i<1) return;
        const chained = plan.prerequisites.length===plan.topicIds.length-1 && plan.topicIds.slice(1).every((topicId,j)=>
          plan.prerequisites.some(p=>p.topicId===topicId && p.requiresTopicId===plan.topicIds[j]));
        plan.topicIds.splice(i-1,0,...plan.topicIds.splice(i,1));
        if (chained) plan.prerequisites = personalRoadmap(plan.title,plan.topicIds,true).prerequisites;
      });
    } else if (a==='restore-backup') {
      await openRecovery(()=>writing);
    } else if (a === 'clear-library') {
      libraryQuery = '';
      const input = document.querySelector('#library-search');
      input.value = '';
      document.querySelector('#library-results').innerHTML = personalRows();
      input.focus();
    } else if (a === 'clear-catalog') {
      query = '';
      kind = 'all';
      offset = 0;
      void loadCatalog();
      document.querySelector('#catalog-search')?.focus();
    } else if (a === 'retry-roadmaps') {
      await loadRoadmaps();
    } else if (a === 'detail') {
      const id = el.dataset.id;
      const reqId = ++detailGeneration;
      const loaded = catalogById.get(id) ?? await fetchItem(id);
      if (reqId !== detailGeneration) return;
      if (!loaded) return notice(t('Materi tidak tersedia', 'Material unavailable'));
      if (wideRoadmaps.matches && el.closest('.roadmap-index')) showRoadmap(loaded);
      else openDetail(loaded, el);
    } else if (a === 'legacy-cloud') {
      const row = await cloud.load();
      if (row.data) await reviewLegacyRecovery(row.data);else notice(text('recoveryEmpty'));
    } else if (a === 'earlier') {
      offset = Math.max(0, offset - 20);
      void loadCatalog();
    } else if (a === 'topic-detail') {
      const topic = data.topics.find(t => t.id === el.dataset.topic);
      if (topic) {
        rememberTopic(topic.id, null, ownerId());
        const roadmap = el.closest('.roadmap-preview') ? selectedRoadmap : detail;
        openDetail(personalTopicDetail(topic, roadmap), el);
      }
    } else if (a === 'legacy-recovery') await reviewLegacyRecovery();else if (a === 'legacy-import') {
      const decision = el.dataset.decision;
      data = await store.importLegacy(legacySource, {
        activeTimerDecision: decision
      });
      el.closest('dialog')?.close();
      notice(text('saved'));
      render();
    } else if (a === 'close-detail') {
      if (depth) return history.back();
      // A direct topic URL has no in-app predecessor.
      const url = new URL(location.href);
      url.searchParams.delete('topic');
      history.replaceState(history.state, '', url);
      detail = null;
      render(null);
      app.querySelector(`[data-subject-id="${CSS.escape(expandedSubject)}"] summary`)?.focus();
      expandedSubject = '';
    } else if (a === 'retry') void loadCatalog();else if (a === 'more') {
      offset += 20;
      void loadCatalog();
    } else if (a === 'save-item' || a === 'wishlist') {
      const item = el.closest('.roadmap-preview') ? selectedRoadmap : detail;
      if (!item || item.id !== el.dataset.id) return;
      if (a === 'save-item') await saveCollection(item);
      else await update(s => collect(s, item, { wish: true }));
      notice(text('saved'));
    } else if (a === 'remove') await removeCollection(el.dataset.id);
    else if (a === 'study') {
      const topic = data.topics.find(t => t.id === el.dataset.topic);
      if (topic) {
        rememberTopic(topic.id, null, ownerId());
        const nonce = await handoffToFocusAsync({
          topicId: topic.id,
          topicTitle: catalogTitle(topic),
          subjectTitle: catalogTitle(data.subjects.find(s => s.id === topic.subjectId) || {}) || ''
        });
        if (!await flushClientState()) throw Error(t('Coba simpan lagi.','Retry saving first.'));
        location.href = focusHref(nonce);
      }
    } else if (a === 'study-catalog-topic') {
      if (!data.topics.some(row=>row.id===el.dataset.topic)) {
        const topic = catalogTopics(detail).find(row=>row.id===el.dataset.topic);
        if (!topic) throw Error(text('error'));
        const entry = {...topic,kind:'topic',subjectEn:detail.kind==='topic' ? detail.subjectEn : detail.titleEn};
        catalogById.set(topic.id,entry);
        await saveCollection(entry);
      }
      const nonce = await handoffToFocusAsync({
        topicId: el.dataset.topic,
        topicTitle: el.dataset.title,
        subjectTitle: el.dataset.subjectTitle
      });
      if (!await flushClientState()) throw Error(t('Coba simpan lagi.','Retry saving first.'));
        location.href = focusHref(nonce);
    } else if (a === 'theme') {
      const next = document.body.dataset.resolvedMode === 'dark' ? 'light' : 'dark';
      await patchClientState({ appearance: next }, { immediate: true });
      render();
    } else if (a === 'backup-db') {
      const result = await createUserBackup('full', 'Odd Subject manual backup');
      notice(t(`Cadangan database tersimpan (${String(result.checksum || '').slice(0, 10)}).`, `Database backup saved (${String(result.checksum || '').slice(0, 10)}).`));
    } else if (a === 'settings') {
      const loaded = await fetchUserSettingsAndSubjects().catch(() => ({userSettings: oddUserSettings, subjects: oddFocusSubjects}));
      oddUserSettings = loaded.userSettings;
      oddFocusSubjects = loaded.subjects;
      oddSettingsModal?.open({userSettings: oddUserSettings});
    } else if (a === 'signout') {
      if (writing || !await flushClientState()) throw Error(t("Simpan perubahan terlebih dahulu.","Save pending changes before signing out."));
      await cloud.signOut();
    }
  } catch (err) {
    notice(err?.message || text('error'));
  }
});
document.addEventListener('change', async e => {
  const el = e.target;
  try {
    if (el.id === 'review-filter') {
      reviewFilter = el.value;
      const url = new URL(location.href);
      if (reviewFilter === 'reviewing') url.searchParams.set('level',reviewFilter);
      else url.searchParams.delete('level');
      history.replaceState(history.state,'',url);
      render();
      return;
    }
    if (el.id === 'locale') {
      setLocale(el.value, { immediate: true });
      return;
    }
    if (el.id === 'catalog-kind') {
      kind = el.value;
      offset = 0;
      void loadCatalog();
      return;
    }
    if (el.dataset.action === 'schedule') await update(s=>scheduleReview(s,el.dataset.topic,el.value));
    if (el.dataset.action === 'mastery') {
      const levelMap = {
        notStarted: 'unlearned',
        learning: 'learning',
        practice: 'practicing',
        review: 'reviewing',
        mastered: 'mastered',
        unlearned: 'unlearned',
        practicing: 'practicing',
        reviewing: 'reviewing'
      };
      await update(s => {
        let m = s.mastery.find(x => x.topicId === el.dataset.topic);
        if (!m) s.mastery.push(m = {
          topicId: el.dataset.topic
        });
        m.level = levelMap[el.value] || 'unlearned';
        m.updatedAt = Date.now();
      });
    }
    if (el.matches('[data-reading-preference]')) reader.input({
      target: el
    });
  } catch (err) {
    notice(err?.message);
  }
});
document.addEventListener('input', e => {
  if (e.target.id === 'library-search') {
    libraryQuery = e.target.value;
    document.querySelector('#library-results').innerHTML = personalRows();
  } else if (e.target.id === 'catalog-search') {
    generation++;
    query = e.target.value;
    offset = 0;
    clearTimeout(catalogSearchTimer);
    catalogSearchTimer = setTimeout(() => { catalogSearchTimer = null; void loadCatalog(); }, 250);
  } else if (e.target.matches('[data-reading-preference]')) reader.input(e);
});
document.addEventListener('submit', async e => {
  if (e.target.matches('.reading-page-form')) {
    reader.submit(e);
    return;
  }
  const f = e.target;
  if (!f.matches('[data-form]')) return;
  e.preventDefault();
  const fd = new FormData(f);
  try {
    if (f.dataset.form === 'subject') {
      if (!fd.get('title').trim()) return;
      await addSubject(fd.get('title'));
      expandedSubject = data.subjects.at(-1).id;
      libraryQuery = '';
      if (location.hash === '#new-subject') history.replaceState(history.state,'',location.pathname + location.search);
      render();
      app.querySelector(`[data-subject="${CSS.escape(expandedSubject)}"] input`)?.focus();
      expandedSubject = '';
    }
    if (f.dataset.form === 'topic') {
      expandedSubject = f.dataset.subject;
      libraryQuery = '';
      await addTopic(expandedSubject, fd.get('title'));
      app.querySelector(`[data-subject="${CSS.escape(expandedSubject)}"] input`)?.focus();
      expandedSubject = '';
    }
    if (f.dataset.form === 'edit-plan') {
      await update(s=>Object.assign(s.roadmaps.find(r=>r.id===f.dataset.id),{title:fd.get('title'),target:fd.get('target')}));
    }
    if (f.dataset.form === 'roadmap') {
      const ids = Array.from(f.querySelectorAll('input[name=topicIds]:checked')).sort((a, b) => Number(a.dataset.order) - Number(b.dataset.order)).map(row => row.value);
      if (!ids.length) throw Error(t('Pilih minimal satu topik.', 'Select at least one topic.'));
      await update(s => s.roadmaps.push({...personalRoadmap(fd.get('title'), ids, fd.has('requires')),target:fd.get('target')}));
    }
    f.reset();
  } catch (err) {
    notice(err?.message);
  }
});
window.addEventListener('popstate', event => {
  ++detailGeneration;
  const next = Math.max(0, trail.findIndex(entry => entry.oddEntry === event.state?.oddEntry));
  if (next !== depth) visitDetail(next);
});
onLocaleChange(() => render());
onClientStateChange((state, source) => {
  if (!renderedState || (source !== 'broadcast' && source !== 'remote')) return;
  // Acknowledging a local change must not rebuild the page and drop keyboard focus.
  const previous = renderedState.recent_topics;
  const changedRecents = tab === 'library' && !detail && (previous.length !== state.recent_topics.length ||
    state.recent_topics.some(({ id, at }, i) => id !== previous[i].id || at !== previous[i].at));
  const changedVisuals = state.appearance !== renderedState.appearance
    || state.accent !== renderedState.accent
    || JSON.stringify(state.ui_preferences) !== JSON.stringify(renderedState.ui_preferences);
  reader.syncPreferences();
  oddCustomization.refresh();
  oddSettingsModal?.refreshExternal(oddUserSettings);
  if (changedRecents || changedVisuals) render();
});
let selectedOrder = 0;
app.addEventListener('change', event => {
  if (event.target.name === 'topicIds') event.target.dataset.order = String(++selectedOrder);
});
const view = new URLSearchParams(location.search).get('view') || '';
if (!view.startsWith('materi/baca/') && tab !== 'explore' && tab !== 'roadmaps') {
  const toLoad = collections().filter(c => c.catalogId);
  for (let i = 0; i < toLoad.length; i += 20) {
    const response = await fetch('/api/catalog?ids=' + encodeURIComponent(toLoad.slice(i, i + 20).map(c => c.catalogId).join(','))).catch(() => null);
    if (!response?.ok) {
      notice(text('error'));
      break;
    }
    for (const item of (await response.json()).items) catalogById.set(item.id, item);
  }
  const topic = data.topics.find(row => row.id === new URLSearchParams(location.search).get('topic'));
  if (topic && !topic.archived && tab!=='mastery') {
    expandedSubject = topic.subjectId;
    rememberTopic(topic.id, null, ownerId());
    detail = personalTopicDetail(topic);
  }
}
render();
if (tab === 'explore' && !view.startsWith('materi/baca/')) void loadCatalog();
if (tab === 'roadmaps') void loadRoadmaps();
if (tab==='mastery' && !location.hash) document.getElementById('review-'+new URLSearchParams(location.search).get('topic'))?.scrollIntoView();
if (location.hash.startsWith('#review')) document.getElementById(location.hash.slice(1))?.scrollIntoView();
if (location.hash === '#new-subject') app.querySelector('#new-subject')?.focus();
if (['pengaturan', 'akun'].includes(view)) app.querySelector('[data-action=settings]')?.click();
