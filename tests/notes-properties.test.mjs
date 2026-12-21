import test from 'node:test'
import a from 'node:assert/strict'
import * as T from '../src-tauri/notes-ui/tabs.mjs'
import {
  normalizeHome,
  moveVisibleWidget,
  WIDGET_IDS,
  DEFAULT_HOME,
} from '../src-tauri/notes-ui/home-model.mjs'
import { splitSearch, matchesNote, fuzzyScore } from '../src-tauri/notes-ui/search.mjs'
import { extractAutoTitle as title, sanitizeFileStem as stem } from '../src-tauri/notes-ui/auto-title.mjs'
import { scanUiState } from '../src-tauri/notes-ui/scan-state.mjs'
import { sortTreeEntries as sort } from '../src-tauri/notes-ui/sidebar-tree.mjs'
import { validateSettingValue, registerNotesPreferences } from '../src/shared/settings-registry.mjs'
import { inlineTrigger } from '../src-tauri/notes-ui/commands.mjs'
import { parseTabular } from '../src-tauri/notes-ui/viewers/tabular.mjs'
registerNotesPreferences()
function rng(n) {
  return (max) => (n = (Math.imul(1664525, n) + 1013904223) >>> 0) % max
}
const pick = (r, x) => x[r(x.length)]
const freeze = (x) => {
  if (x && typeof x === 'object') {
    Object.freeze(x)
    Object.values(x).forEach(freeze)
  }
  return x
}
function seeds(label, n, fn) {
  test(label + ' invariants across ' + n + ' deterministic seeds', () => {
    for (let seed = 1; seed <= n; seed++) {
      try {
        fn(rng(seed), seed)
      } catch (cause) {
        throw new Error(label + ' failed with seed ' + seed, { cause })
      }
    }
  })
}
const vocab = [
  '# ',
  '.',
  '---\n',
  'https://%gg',
  '[',
  '!',
  ']',
  '(',
  '\n',
  '\r',
  '> ',
  '- [ ] ',
  '**',
  'e\u0301',
  '中',
  '👩‍🔬',
  '\u200b',
  'A',
  'C#',
  '##',
  'é',
  '\u0000',
  'http://[::',
  '/',
  '_',
  ' ',
  '\\',
]
const soup = (r) => Array.from({ length: 1 + r(45) }, () => pick(r, vocab)).join('')
seeds('title', 2500, (r) => {
  const s = soup(r),
    u = title(s),
    v = stem(u)
  a.equal(title(s), u)
  a.ok(u.isWellFormed() && v.isWellFormed())
  a.ok([...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(u)].length <= 80)
  a.doesNotMatch(v, /^[.]|[. ]$|[\/\\:*?"<>|\x00-\x1f]/, JSON.stringify([s, v]))
})
seeds('search', 2500, (r) => {
  const word =
    pick(r, [
      'é',
      'c++',
      'c#',
      'f#',
      '#tag',
      '#c++',
      'prototype',
      'constructor',
      '__proto__',
      '한국',
      '漢字',
    ]) +
    ' ' +
    soup(r)
  const n = word.normalize('NFD'),
    m = word.normalize('NFC')
  a.deepEqual(splitSearch(n), splitSearch(m))
  a.equal(fuzzyScore(n, m), fuzzyScore(m, n))
  a.equal(matchesNote('x', { text: n }, m), matchesNote('x', { text: m }, n))
  const name = 'test' + r(200)
  a.ok(fuzzyScore(name + '.md', name) > fuzzyScore(name + '/x.md', name))
})
seeds('tabs', 100, (r) => {
  let s = T.openHomeTab(T.initialTabState())
  for (let i = 0; i < 225; i++) {
    freeze(s)
    const old = JSON.stringify(s),
      target = pick(r, s.tabs),
      path = r(37) + '.md',
      op = r(9)
    const next =
      op < 4
        ? T.openFileTab(s, path)
        : op === 4
          ? T.closeTab(s, target.id)
          : op === 5
            ? T.switchTab(s, target.id)
            : op === 6
              ? T.openHomeTab(s, true)
              : op === 7 && target.path
                ? T.renameFileTab(s, target.path, 'new' + i)
                : T.openHomeTab(s)
    a.equal(JSON.stringify(s), old)
    s = next
    a.ok(s.tabs.length > 0 && s.tabs.length <= 24 && T.activeTabOf(s))
    for (const k of ['id', 'path']) {
      const vals = s.tabs.map((t) => t[k]).filter(Boolean)
      a.equal(vals.length, new Set(vals).size)
    }
    if (op === 4 && JSON.parse(old).tabs.length === 1) a.equal(T.activeTabOf(s).type, 'home')
  }
})
seeds('home', 2500, (r) => {
  const x = pick(r, [
    {},
    null,
    0,
    [],
    {
      widgets: Array.from({ length: r(23) }, () =>
        pick(r, [null, '', {}, false, { id: pick(r, [...WIDGET_IDS, '???']), enabled: r(3) > 0 }]),
      ),
    },
  ])
  const v = normalizeHome(x)
  a.deepEqual(v, normalizeHome(v))
  a.equal(v.widgets.length, 9)
  a.deepEqual(new Set(v.widgets.map((w) => w.id)), new Set(WIDGET_IDS))
  const enabled = v.widgets.filter((w) => w.enabled)
  if (enabled.length >= 2) {
    const next = moveVisibleWidget(v, enabled[0].id, 1)
    a.equal(next.widgets.filter((w) => w.enabled)[0].id, enabled[1].id)
    v.widgets.forEach((w, i) => {
      if (!w.enabled) a.deepEqual(next.widgets[i], w)
    })
  }
})
seeds('settings', 2500, (r) => {
  const n = r(500) - 100
  a.equal(validateSettingValue('notesZoom', n).valid, n >= 50 && n <= 200)
  const len = r(26)
  a.equal(
    validateSettingValue('notesStartup', { mode: 'specific', pages: Array(len).fill('a.md') }).valid,
    len <= 24,
  )
  a.equal(
    validateSettingValue('notesHome', { ...DEFAULT_HOME, subtitle: 'a'.repeat(n + 100) }).valid,
    n + 100 <= 160,
  )
  const q = pick(r, [true, false, null, 1, 0, NaN, Infinity, 'false'])
  a.equal(validateSettingValue('notesQuickCapture', q).valid, typeof q === 'boolean')
})
seeds('tabular+inline', 2500, (r, i) => {
  const delim = i % 2 ? ',' : '\t',
    vals = [soup(r).replace(/\r/g, '') + '"', soup(r) + 'x']
  const raw = vals.map((x) => '"' + x.replaceAll('"', '""') + '"').join(delim)
  a.deepEqual(parseTabular(i % 2 ? 'csv' : 'tsv', 'a' + delim + 'b\n' + raw).rows, [vals])
  const len = r(110)
  a.equal(!!inlineTrigger('[[' + '語'.repeat(len)), len <= 100)
  a.equal(!!inlineTrigger(' /' + 'a'.repeat(len)), len <= 40)
  for (const ext of ['jsonl', 'ndjson'])
    a.equal(parseTabular(ext, JSON.stringify({ v: vals[0] })).rows[0][0], vals[0])
})
test('scan display states at delay and completion boundaries', () => {
  let grid = 0
  const bits = [false, true]
  for (const phase of ['starting', 'discover', 'index', 'partial', 'done', 'cancelled'])
    for (const paused of bits)
      for (const silent of bits)
        for (const dismissed of bits)
          for (const modalOpen of bits)
            for (const n of [0, 1, 5])
              for (const elapsedMs of [0, 100, 299, 300, 301, 1000, 5000])
                for (const completionElapsedMs of [0, 100, 749, 750, 751, 1199, 1200, 1201, 5000]) {
                  const job = { phase, paused, silent, dismissed, failed: Array(n) },
                    opts = { modalOpen, elapsedMs, completionElapsedMs }
                  const active = ['starting', 'discover', 'index'].includes(phase),
                    cancel = phase === 'cancelled',
                    finished = !active && !cancel,
                    success = finished && !n,
                    slow = elapsedMs >= 300
                  const phaseLabel = paused
                    ? 'Paused'
                    : cancel
                      ? 'Scan cancelled'
                      : phase === 'index'
                        ? 'Reading files'
                        : active
                          ? 'Scanning folder'
                          : n || phase === 'partial'
                            ? 'Completed with issues'
                            : 'Ready'
                  const showModal =
                    !silent &&
                    modalOpen &&
                    (cancel ||
                      (active && slow) ||
                      (finished && (n > 0 || (slow && completionElapsedMs < 750))))
                  const showMiniPill =
                    !silent &&
                    !modalOpen &&
                    !dismissed &&
                    !cancel &&
                    (active || n > 0 || (slow && completionElapsedMs < 1200))
                  a.deepEqual(
                    scanUiState(job, opts),
                    {
                      active,
                      done: !active,
                      phaseLabel,
                      showModal,
                      showMiniPill,
                      autoClose: !silent && success,
                      showSuccess: !silent && success && slow,
                      showErrorReport: !silent && finished && n > 0,
                    },
                    JSON.stringify([job, opts]),
                  )
                  grid++
                }
  a.equal(grid, 18144)
})
seeds('tree', 200, (r) => {
  const dirs = ['Inbox', 'A', 'A/z', 'B', 'B/C'],
    nodes = [
      ...dirs.map((path) => ({ path, dir: true })),
      ...Array.from({ length: 12 }, (_, i) => ({
        path: pick(r, [...dirs.map((d) => d + '/'), '']) + r(33) + '-' + i + '.md',
      })),
    ]
  const ordered = sort(nodes)
  a.equal(ordered[0].path, 'Inbox')
  for (const d of dirs) {
    const idx = ordered.findIndex((x) => x.path === d)
    const kids = ordered.filter((x) => x.path.startsWith(d + '/'))
    a.deepEqual(ordered.slice(idx + 1, idx + 1 + kids.length), kids)
  }
  for (let t = 0; t < 10; t++) {
    const x = [...nodes]
    for (let i = x.length - 1; i > 0; i--) {
      const j = r(i + 1)
      ;[x[i], x[j]] = [x[j], x[i]]
    }
    a.deepEqual(sort(x), ordered)
  }
  // Keep the directory set intact while testing every pair in reverse input order.
  for (let i = 0; i < ordered.length; i++) {
    for (let j = i + 1; j < ordered.length; j++) {
      const pair = [ordered[j], ordered[i]]
      const subset = sort([...pair, ...nodes.filter((node) => node.dir && !pair.includes(node))])
      a.ok(subset.indexOf(ordered[i]) < subset.indexOf(ordered[j]))
    }
  }
})
