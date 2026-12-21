import test from 'node:test'
import a from 'node:assert/strict'
import * as tabs from '../src-tauri/notes-ui/tabs.mjs'
import { parseMarkdown } from '../src-tauri/notes-ui/markdown.mjs'
import { profileStore, decodeProfile } from '../src-tauri/ui/profile.mjs'
import { projectHost } from '../src-tauri/ui/project-host.mjs'
import {
  normalizeHome,
  moveVisibleWidget,
  WIDGET_IDS,
  DEFAULT_HOME,
} from '../src-tauri/notes-ui/home-model.mjs'
import { splitSearch, matchesNote, fuzzyScore } from '../src-tauri/notes-ui/search.mjs'
import { extractAutoTitle, sanitizeFileStem } from '../src-tauri/notes-ui/auto-title.mjs'
import { scanUiState } from '../src-tauri/notes-ui/scan-state.mjs'
import { sortTreeEntries } from '../src-tauri/notes-ui/sidebar-tree.mjs'
import { validateSettingValue } from '../src/shared/settings-registry.mjs'
import {
  COMMAND_DEFS,
  filterCommands,
  inlineTrigger,
  rankQuickOpen,
} from '../src-tauri/notes-ui/commands.mjs'
import { clampZoom } from '../src-tauri/notes-ui/zoom.mjs'
import { readFileSync } from 'node:fs'
const valid = (k, v) => validateSettingValue(k, v).valid
test('profile bytes, reserved properties and invalid JSON', () => {
  for (const ch of ['a', '文'])
    for (const n of [262143, 262144, 262145]) {
      const base = '{"version":2,"preferences":{},"pad":""}',
        bytes = n - base.length
      const s =
        base.slice(0, -2) +
        ch.repeat(Math.floor(bytes / Buffer.byteLength(ch))) +
        ' '.repeat(bytes % Buffer.byteLength(ch)) +
        '"}'
      a.equal(Buffer.byteLength(s), n)
      if (n > 262144) a.throws(() => decodeProfile(s), /256/)
      else a.deepEqual(decodeProfile(s).preferences, {})
    }
  for (const k of ['__proto__', 'constructor', 'prototype']) {
    const raw = '{"version":2,"preferences":{"dotDash":{"' + k + '":{"poison":true}}}}'
    let v
    try {
      v = decodeProfile(raw)
    } catch (e) {
      continue
    }
    a.equal(Object.hasOwn(v.preferences, k), false)
    a.equal({}.poison, undefined)
  }
  a.throws(() => decodeProfile('{'))
})
test('missing profile clears pending study, owner, preferences, seed and damage', async () => {
  let text = JSON.stringify({
    version: 2,
    preferences: { dotDash: { notesZoom: 150 } },
    device: { owner: 'A', pending: true, seeded: true },
  })
  const s = profileStore(async (op, args) => {
    if (op === 'write') text = args.text
    return { text, revision: 'r' }
  })
  await s.load()
  a.equal(s.owner, 'A')
  a.equal(s.pendingStudy, true)
  text = '{'
  await s.load()
  a.ok(s.damaged)
  text = null
  await s.load()
  a.equal(s.damaged, false)
  a.equal(s.owner, undefined)
  a.deepEqual(s.values, {})
  a.equal(s.pendingStudy, false)
  await s.bind('B', {}, {})
  a.equal(s.owner, 'B')
  a.equal(JSON.parse(text).device.owner, 'B')
})
test('anonymous to A B A with queued retry and separate owner files', async () => {
  let current = '',
    log = []
  const files = new Map()
  const s = profileStore(async (op, args) => {
    if (op === 'write') files.set(current, args.text)
    return { text: files.get(current), revision: 'r' }
  })
  await s.load()
  for (const owner of ['A', 'B', 'A']) {
    current = owner
    await s.bind(owner, {}, {}, (_, who) => {
      log.push(who)
      return false
    })
    a.equal(s.owner, owner)
    if (files.get('B') && owner === 'A') a.equal(s.values.notesZoom, 110)
    await s.saveDirect({ notesZoom: owner === 'A' ? 110 : 180 })
  }
  a.equal(JSON.parse(files.get('B')).device.owner, 'B')
})
test('double retry coalesces while signed-out switch preserves encoded destination', async () => {
  let calls = 0,
    out = []
  const h = projectHost(
    async () => {
      calls++
      return null
    },
    async () => true,
    (v) => out.push(v),
  )
  await Promise.all([h.retry(), h.retry(), h.switchProject('focus', { search: '?q=ä', hash: '#x' })])
  await h.switchProject('dot-dash')
  a.equal(calls, 1)
  a.deepEqual(out, ['/auth?next=' + encodeURIComponent('/focus/?q=ä#x'), '/dot-dash/'])
})
test('all desktop settings registered and constrained', () => {
  for (const [name, val] of Object.entries({
    notesZoom: 100,
    notesHome: DEFAULT_HOME,
    notesStartup: { mode: 'home', pages: [] },
    notesQuickCapture: true,
    notesWrap: true,
    notesFontSize: 16,
    dailyCalendar: false,
    folderProgress: {},
  }))
    a.ok(valid(name, val), name)
  for (const v of [NaN, Infinity, -0, 0, 49, 201, 50.2, 1e9, {}, null, '100'])
    a.equal(valid('notesZoom', v), false, String(v))
  for (const n of [50, 100, 200]) a.ok(valid('notesZoom', n))
  for (const v of [0, 1, null, 'true', [], {}, NaN, Infinity])
    a.equal(valid('notesQuickCapture', v), false)
  for (const v of [
    null,
    {},
    [],
    { ...DEFAULT_HOME, widgets: Array(2).fill(DEFAULT_HOME.widgets[0]) },
    { ...DEFAULT_HOME, subtitle: 'a'.repeat(161) },
  ])
    a.ok(!valid('notesHome', v))
  for (const v of [
    { mode: 'other', pages: [] },
    { mode: 'specific', pages: Array(25).fill('a') },
    { mode: 'continue', pages: ['x'.repeat(513)] },
  ])
    a.ok(!valid('notesStartup', v))
})
test('titles, graphemes, tags, body fallback and basename priority', () => {
  a.equal(sanitizeFileStem('...秘密.md'), '秘密')
  a.equal(extractAutoTitle('---\ntitle: skip\n---\n# Go'), 'Go')
  a.equal(extractAutoTitle('🚀'.repeat(100)), '🚀'.repeat(80))
  a.match(extractAutoTitle('Today I spoke with Dr. Smith about ' + 'a'.repeat(90)), /Dr\. Smith/)
  a.deepEqual(splitSearch('c++ c# f# #tag #c++ e\u0301'), {
    literals: ['c++', 'c#', 'f#'],
    words: ['tag', 'c++', 'é'],
    symbols: [],
  })
  a.ok(matchesNote('a', { text: 'rocket', body: 'old' }, 'rocket'))
  a.ok(fuzzyScore('X/idea.md', 'idea') > fuzzyScore('idea/Z.md', 'idea'))
})
test('tab reuse, close, traversal and preservation at cap', () => {
  let s = tabs.openHomeTab(tabs.initialTabState())
  a.equal(tabs.openHomeTab(s).tabs.length, 1)
  a.equal(tabs.closeTab(s, s.activeTab).tabs[0].type, 'home')
  for (let i = 1; i < 24; i++) s = tabs.openFileTab(s, i + '.md')
  a.equal(tabs.openFileTab(s, '1.md').activeTab, s.tabs[1].id)
  a.deepEqual(tabs.openFileTab(s, 'extra.md'), s)
  for (const [key, i] of [
    ['[', 22],
    [']', 0],
  ])
    a.equal(tabs.tabShortcutAction(s, { altKey: true, key }).tabId, s.tabs[i].id)
  const r = tabs.applyStartup({ mode: 'continue' }, s, new Map([['1.md', {}]]))
  a.equal(r.tabs.length, 2)
})
test('widget movement, task cap and nested task search', () => {
  const h = normalizeHome({
    widgets: [
      { id: 'missing' },
      { id: 'tasks' },
      { id: 'tasks' },
      { id: 'tags', enabled: false },
      { id: 'stats' },
    ],
  })
  a.equal(h.widgets.length, 9)
  a.deepEqual(
    moveVisibleWidget(h, 'tasks', 1)
      .widgets.slice(0, 3)
      .map((x) => x.id),
    ['stats', 'tags', 'tasks'],
  )
  const text = '- [x] skip\n' + Array.from({ length: 9 }, (_, i) => '- [ ] item' + i).join('\n')
  a.deepEqual(
    parseMarkdown(text).openTasks,
    Array.from({ length: 6 }, (_, i) => 'item' + i),
  )
  const nested = '- [x] done\n  - [ ] 子供'
  a.deepEqual(parseMarkdown(nested).openTasks, ['子供'])
  a.ok(matchesNote('x', { text: nested }, '子供'))
})
test('scan transitions and hierarchical order', () => {
  for (const [phase, modalOpen, elapsedMs, completionElapsedMs, show] of [
    ['index', true, 299, 0, false],
    ['done', true, 400, 750, false],
    ['done', false, 400, 1200, false],
    ['done', false, 400, 1199, true],
  ]) {
    const s = scanUiState({ phase }, { modalOpen, elapsedMs, completionElapsedMs })
    a.equal(modalOpen ? s.showModal : s.showMiniPill, show)
    a.notEqual(s.phaseLabel, phase)
  }
  const paths = ['Inbox', 'Inbox/child', 'A', 'A/B', 'A/B/a', 'a.md']
  a.deepEqual(
    sortTreeEntries(paths.map((path, i) => ({ path, dir: [0, 2, 3].includes(i) })).reverse()).map(
      (e) => e.path,
    ),
    paths,
  )
})
test('commands, slash boundaries and Quick Open priorities', () => {
  const defs = COMMAND_DEFS
  a.equal(new Set(defs.map((c) => c.id)).size, defs.length)
  for (const c of defs)
    a.ok(c.label.trim() && c.icon && (typeof c.icon === 'function' || c.icon.$$typeof))
  for (const q of ['', '  ']) a.deepEqual(filterCommands(defs, q), defs)
  for (const q of ['Ctrl Shift O', 'inbox create', 'find', 'quick impossible'])
    a.deepEqual(
      filterCommands(defs, q),
      defs.filter((c) =>
        q
          .toLowerCase()
          .split(' ')
          .every((w) => [c.label, c.keywords, c.group, c.shortcut].join(' ').toLowerCase().includes(w)),
      ),
    )
  for (const x of ['[[note]]', '[[a\nb', 'http://a/b', '/' + 'x'.repeat(41), '[[' + 'a'.repeat(101)])
    a.equal(inlineTrigger(x), null, x)
  for (const x of ['[[', '[[note', '[[目录/α', ' /h1', '/', '/my-cmd']) a.ok(inlineTrigger(x), x)
  const paths = ['z.md', 'y.md', 'x.md', 'q/a.md'],
    files = [...paths, '.env', 'a/.git/config'].map((path) => ({ path })).concat({ path: 'd', dir: true })
  const docs = new Map([
    ['x.md', { outline: [{ level: 1, title: 'q' }] }],
    ['y.md', { tags: ['q'] }],
  ])
  a.deepEqual(
    rankQuickOpen(files, docs, {
      openPaths: ['x.md'],
      recentPaths: ['y.md', 'x.md'],
      pins: ['z.md', 'y.md'],
    }).map((e) => e.path),
    ['x.md', 'y.md', 'z.md', 'q/a.md'],
  )
  a.deepEqual(
    rankQuickOpen([...files, { path: 'q.md' }], docs, { query: 'q' }).map((e) => e.path),
    ['q.md', 'x.md', 'y.md', 'q/a.md'],
  )
  a.deepEqual(
    rankQuickOpen(files, docs, { query: 'q y' }).map((e) => e.path),
    ['y.md'],
  )
})
test('zoom rounding, limits and paper inset', () => {
  a.deepEqual(
    [0, 49, 50, 104, 105, 200, 250].map((n) => clampZoom(n)),
    [50, 50, 50, 100, 110, 200, 200],
  )
  a.equal(clampZoom(333, 300), 300)
  a.match(readFileSync('src-tauri/ui/notes/style.css', 'utf8'), /\.cm-content\s*\{[^}]*min-width:\s*0/)
  a.doesNotMatch(
    readFileSync('src-tauri/notes-ui/print.css', 'utf8'),
    /\.md-block\s*\{[^}]*padding:[^;}]*%/,
  )
})
