import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { profileStore } from '../src-tauri/ui/profile.mjs'
import { validateSettingValue } from '../src/shared/settings-registry.mjs'
import { applyStartup } from '../src-tauri/notes-ui/tabs.mjs'
import { normalizeHome, WIDGET_IDS } from '../src-tauri/notes-ui/home-model.mjs'
import { sortTreeEntries } from '../src-tauri/notes-ui/sidebar-tree.mjs'
import { rankQuickOpen } from '../src-tauri/notes-ui/commands.mjs'
import { extractAutoTitle, sanitizeFileStem } from '../src-tauri/notes-ui/auto-title.mjs'
import { subtitleFiles, workspaceFileUrl } from '../src-tauri/notes-ui/viewers/media.mjs'
import { computePdfScale } from '../src-tauri/notes-ui/viewers/books.mjs'
import { clampZoom } from '../src-tauri/notes-ui/zoom.mjs'

const require = createRequire(new URL('../src-tauri/notes-ui/package.json', import.meta.url))

for (const [reason, replacement] of [['missing', null], ['damaged', '{']]) {
  test('a ' + reason + ' profile clears the previous owner before retry or bind', async () => {
    let text = JSON.stringify({
      version: 2,
      device: { owner: 'A', seeded: true, pending: true },
      preferences: { dotDash: { notesZoom: 170 } },
    })
    const store = profileStore(async (op, args) => {
      if (op === 'write') text = args.text
      return { text, revision: 'r' }
    })
    await store.load()
    assert.equal(store.values.notesZoom, 170)
    text = replacement
    await store.load()
    assert.equal(store.owner, undefined)
    assert.equal(store.pendingStudy, false)
    assert.equal(store.damaged, reason === 'damaged')
    assert.deepEqual(store.values, {})
    await store.bind('B', {}, {})
    assert.equal(store.owner, reason === 'damaged' ? undefined : 'B')
    if (reason === 'damaged') assert.equal(text, replacement)
  })
}

test('startup restores only distinct files with unique ids and a valid active tab', () => {
  const file = (path) => ({ id: 'dup', type: 'file', path })
  const tabs = [file('constructor'), file('x.md'), file('x.md'), file('y.md'), { type: 'home', id: 'dup' }]
  const restored = applyStartup({ mode: 'continue' }, { tabs, activeTab: 'dup' }, { 'x.md': {}, 'y.md': {} })
  assert.deepEqual(restored.tabs.map((t) => t.path), ['x.md', 'y.md', undefined])
  assert.equal(new Set(restored.tabs.map((t) => t.id)).size, 3)
  assert.equal(restored.activeTab, restored.tabs[0].id)
  const widgets = normalizeHome({ widgets: [{ id: 'constructor' }, { id: '__proto__' }] }).widgets
  assert.deepEqual(widgets.map((w) => w.id), WIDGET_IDS)
})

test('settings, Quick Open and media URLs share workspace path rules', () => {
  const allowed = (path) =>
    validateSettingValue('notesStartup', { mode: 'specific', pages: [path] }).valid
  const paths = ['a/.env', 'a\\b', '/root', 'a//b', 'a/', 'x\0', 'a\nb', 'x\r', 'node_modules/x', 'a/Desktop.INI', 'Thumbs.db']
  for (const path of paths) {
    assert.equal(allowed(path), false, path)
    assert.throws(() => workspaceFileUrl('w', path), /Invalid workspace path/)
  }
  const good = 'a/foo..bar.md'
  assert.equal(allowed(good), true)
  assert.equal(workspaceFileUrl('w', good), 'ddfile://localhost/w/' + good)
  const results = rankQuickOpen([...paths, good].map((path) => ({ path })), new Map())
  assert.deepEqual(results.map((file) => file.path), [good])
})

test('tree collation breaks Unicode ties independently of scan order', () => {
  const entries = ['é.md', 'e\u0301.md', 'Inbox', 'é/x', 'e\u0301/x'].map((path) => ({ path }))
  assert.deepEqual(sortTreeEntries(entries), sortTreeEntries([...entries].reverse()))
})

test('auto-title handles unfinished links, frontmatter at EOF and UTF-8 filename limits', () => {
  assert.equal(extractAutoTitle('---\r\ntitle: private\r\n---'), '')
  assert.equal(extractAutoTitle('---\n---\n# Notes'), 'Notes')
  assert.equal(extractAutoTitle('![ a ](x) [b](y) [c]('), 'a b [c](')
  assert.equal(extractAutoTitle('!['.repeat(25000)), '!['.repeat(40))
  assert.equal(extractAutoTitle('[a]('.repeat(12500)), '[a]('.repeat(20))
  assert.equal(sanitizeFileStem('. .private.md'), 'private')
  assert.equal(sanitizeFileStem('😀'.repeat(120)), '😀'.repeat(62))
  const family = '👨‍👩‍👧‍👦'
  assert.equal(sanitizeFileStem(family.repeat(20)), family.repeat(9))
})

test('extensionless media pairs only with same-name captions in its directory', () => {
  const files = ['other.srt', 'v.1/movie.en.srt', 'v.1/movie.vtt', 'v.1/movie2.srt', 'v.1/other.srt']
  assert.deepEqual(subtitleFiles('v.1/movie', files), files.slice(1, 3))
  assert.deepEqual(subtitleFiles('movie', ['other.srt', 'movie.vtt']), ['movie.vtt'])
})

test('invalid zoom and empty PDF viewports have a usable default', () => {
  assert.equal(clampZoom(NaN), 100)
  assert.equal(computePdfScale(0, 1, 50, 50, 'fit-width'), 1)
  assert.equal(computePdfScale(10, 0, 20, 30, 'fit-page'), 1)
  assert.equal(computePdfScale(10, 10, 0, 0, 'fit-width'), 1)
  assert.equal(computePdfScale(1, 1, 1, 1, NaN), 1)
})

test('ODT rejects excessive nesting with a document error', async (t) => {
  const { JSDOM } = require('jsdom')
  const { window } = new JSDOM('')
  globalThis.window = window
  globalThis.DOMParser = window.DOMParser
  t.after(() => {
    delete globalThis.window
    delete globalThis.DOMParser
    window.close()
  })
  const { convertOdt } = await import('../src-tauri/notes-ui/viewers/odt.mjs')
  const document = (n) => '<list>'.repeat(n) + '<p>marker</p>' + '</list>'.repeat(n)
  assert.match(convertOdt(document(200)), /marker/)
  assert.throws(() => convertOdt(document(600)), /ODT nesting/)
})

test('Parquet worker rejects truncated or oversized partial responses', async () => {
  const { build } = require('esbuild')
  const { outputFiles } = await build({
    entryPoints: ['src-tauri/notes-ui/viewers/grid-worker.mjs'],
    bundle: true, write: false, format: 'iife',
    plugins: [{
      name: 'read-one-range',
      setup(builder) {
        builder.onResolve({ filter: /^hyparquet$/ }, () => ({ path: 'parser', namespace: 'fixture' }))
        builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({
          contents: 'export const parquetReadObjects = async ({file}) => [{size:(await file.slice(7)).byteLength}]',
        }))
      },
    }],
  })
  for (const size of [92, 93, 94]) {
    let result
    const self = { postMessage: (message) => { result = message } }
    const fetch = async (_, options) => {
      if (options.method === 'HEAD') return new Response(null, { headers: { 'Content-Length': '100' } })
      assert.equal(options.headers.Range, 'bytes=7-99')
      return new Response(new Uint8Array(size), { status: 206 })
    }
    new Function('self', 'fetch', outputFiles[0].text)(self, fetch)
    await self.onmessage({ data: { id: 1, ext: 'parquet', offset: 0, limit: 1, options: {} } })
    if (size === 93) assert.deepEqual(result.rows, [[93]])
    else assert.match(result.error, /Parquet range length/)
  }
})
