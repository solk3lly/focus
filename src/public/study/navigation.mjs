import { ODD_HOME } from '../core/project-routes.mjs';

export const routes = {
  agenda: '/',
  today: '/hari-ini',
  schedule: '/jadwal',
  planner: '/rencana',
  notes: '/catatan',
  records: '/catatan-waktu',
  dasbor: '/dasbor',
  materi: '/materi',
  library: '/pustaka',
  tracker: '/tracker',
  study: '/belajar',
  stats: '/statistik',
  calendar: '/kalender',
  subjects: '/mata-pelajaran',
  settings: '/pengaturan',
  account: '/akun',
};

export const primaryNavigation = [
  ['today', 'house', 'nav.home'],
  ['schedule', 'calendar', 'nav.schedule'],
  ['tracker', 'library-big', 'nav.materials'],
  ['stats', 'chart', 'nav.stats'],
];
export const utilityNavigation = [
  ['settings', 'settings', 'nav.settings'],
];
export function sectionFor(view) {
  if (['today', 'study'].includes(view)) return 'today';
  if (['agenda', 'schedule', 'calendar', 'planner'].includes(view))
    return 'schedule';
  if (['tracker', 'materi', 'notes', 'library', 'reader'].includes(view))
    return 'tracker';
  if (['stats', 'records'].includes(view)) return 'stats';
  if (['settings', 'dasbor', 'subjects', 'account'].includes(view))
    return 'settings';
  return view;
}
export function settingsSection(view, search = '') {
  if (view === 'subjects') return 'subjects';
  if (view === 'account') return 'account';
  if (view === 'dasbor') return 'profile';
  const tab = new URLSearchParams(search).get('tab');
  return ['appearance', 'data', 'reading'].includes(tab) ? tab : 'profile';
}

// Keep deep links on the same HTML entry point, including on static hosts.
export function workspaceHref(path) {
  if (path === routes.today) return ODD_HOME;
  return ODD_HOME + '?view=' + path.slice(1).replace('?', '&');
}

export function workspacePath(url = location) {
  const view = new URLSearchParams(url.search).get('view');
  return view === null ? routes.today : '/' + view;
}

// Reopen disclosures before restoring scroll so the browser does not clamp it to a shorter list.
export function captureCatalogPage(main) {
  if (!main) return null;
  return {
    top: main.scrollTop,
    index: main.querySelector('.roadmap-index')?.scrollTop,
    preview: main.querySelector('.roadmap-preview')?.scrollTop,
    expanded: new Set(Array.from(main.querySelectorAll('.library-subject[open]'), el => el.dataset.subjectId)),
    stages: new Map(Array.from(main.querySelectorAll('.roadmap-stage'), el => [el.dataset.stage, el.open])),
  };
}
export function restoreCatalogPage(main, page, { expandedSubject = '', searching = false } = {}) {
  if (!main || !page) return;
  for (const subject of main.querySelectorAll('.library-subject')) {
    if (!searching) subject.open = page.expanded.has(subject.dataset.subjectId) || subject.dataset.subjectId === expandedSubject;
  }
  for (const stage of main.querySelectorAll('.roadmap-stage')) {
    if (page.stages.has(stage.dataset.stage)) stage.open = page.stages.get(stage.dataset.stage);
  }
  const index = main.querySelector('.roadmap-index');
  const preview = main.querySelector('.roadmap-preview');
  if (index) index.scrollTop = page.index || 0;
  if (preview) preview.scrollTop = page.preview || 0;
  main.scrollTop = page.top;
}
