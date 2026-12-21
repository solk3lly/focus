import test, { after } from 'node:test'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import a from 'node:assert/strict'
const ui = resolve('src-tauri/notes-ui'),
  rq = createRequire(ui + '/package.json')
const { JSDOM } = rq('jsdom'),
  { build } = rq('esbuild')
const win = new JSDOM('<!doctype html>', { pretendToBeVisual: true, url: 'https://localhost/' }).window
for (const key of [
  'window',
  'document',
  'customElements',
  'HTMLElement',
  'Node',
  'NodeFilter',
  'DOMParser',
  'XMLSerializer',
  'Event',
  'CustomEvent',
  'DOMException',
  'HTMLCanvasElement',
  'CSSStyleSheet',
  'MutationObserver',
  'location',
  'getComputedStyle',
  'Image',
  'Element',
  'SVGElement',
])
  globalThis[key] = win[key]
const { DOMMatrix, ImageData, Path2D } = rq('@napi-rs/canvas')
Object.assign(globalThis, { DOMMatrix, ImageData, Path2D })
const views = {
  TabBar: 'tab-bar',
  HomePage: 'home',
  Inspector: 'inspector',
  Sidebar: 'sidebar',
  FolderScanModal: 'folder-scan',
  QuickOpen: 'quick-open',
  CommandPalette: 'command-palette',
}
const viewers = [
  'image-viewer',
  'media-player',
  'pdf-viewer',
  'epub-viewer',
  'office-viewer',
  'data-grid',
  'code-editor',
]
const imports = Object.entries(views)
  .map(([name, file]) => 'import {' + name + '} from "./' + file + '.jsx"')
  .concat(viewers.map((f, i) => 'import viewer' + i + ' from "./viewers/' + f + '.jsx"'))
const code =
  imports.join('\n') +
  '\nimport React from "react";import {renderToStaticMarkup} from "react-dom/server";import {COMMAND_DEFS} from "./commands.mjs";module.exports={render:(c,p)=>renderToStaticMarkup(React.createElement(c,p)),COMMAND_DEFS,' +
  Object.keys(views).join(',') +
  ',' +
  viewers.map((v, i) => JSON.stringify(v) + ':viewer' + i).join(',') +
  '}'
const bundle = await build({
  stdin: { contents: code, resolveDir: ui },
  bundle: true,
  format: 'cjs',
  jsx: 'automatic',
  platform: 'node',
  target: 'node22',
  write: false,
  external: ['react', 'react-dom', 'pdfjs-dist', '@napi-rs/canvas'],
  logLevel: 'silent',
  define: { 'process.env.NODE_ENV': '"production"' },
})
const mod = { exports: {} }
new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(mod, mod.exports, rq)
const c = mod.exports
after(() => win.close())
for (const n of [0, 5000]) {
  const path = 'file<qa-marker>"&.md'
  const files = new Map(
      Array.from({ length: n }, (_, i) => {
        const p = i ? 'file' + i + '.md' : path
        return [p, { path: p, kind: 'markdown' }]
      }),
    ),
    docs = new Map(),
    library = { pins: [], favorites: [] }
  const tabs = [...files.keys()]
    .slice(0, 24)
    .map((path, i) => ({ type: 'file', id: 'id' + i, path, kind: 'markdown' }))
  const props = {
    workspaceId: 'abc',
    path,
    files,
    docs,
    library,
    workspace: n ? { name: path, id: 'abc' } : null,
    dirtyPaths: new Set(files.keys()),
    tabs,
    activeTabId: 'id0',
    commands: c.COMMAND_DEFS,
    doc: { path, kind: 'markdown', writer: { text: '# ' + path } },
    state: { files, docs, library },
    job: { phase: 'partial', failed: [path], processed: 1, total: 2 },
    elapsedMs: 500,
    zoom: 100,
    font: 16,
  }
  for (const name of [...Object.keys(views), ...viewers]) {
    test(name + ' renders accessible markup with ' + n + ' files', () => {
      const opt = { ...props }
      if (name === 'QuickOpen') opt.files = [...files.values()]
      if (name === 'media-player') opt.kind = 'video'
      if (name === 'office-viewer') opt.kind = 'docx'
      if (name === 'data-grid') opt.doc = { path, kind: n ? 'tabular' : 'spreadsheet' }
      if (name === 'code-editor') opt.doc = { path, kind: 'code', writer: { text: '' } }
      const s = c.render(c[name], opt)
      a.doesNotMatch(s, /<qa-marker>|\d[\d,]* notes indexed/i)
      const root = JSDOM.fragment(s)
      const ids = [...root.querySelectorAll('[id]')].map((node) => node.id)
      a.equal(new Set(ids).size, ids.length)
      for (const attr of [
        'aria-labelledby',
        'aria-controls',
        'aria-describedby',
        'aria-activedescendant',
      ]) {
        for (const node of root.querySelectorAll('[' + attr + ']')) {
          for (const id of node.getAttribute(attr).split(/\s+/))
            a.ok(ids.includes(id), name + ' ' + attr + '=' + id)
        }
      }
      if (n === 0 && ['HomePage', 'Sidebar', 'QuickOpen'].includes(name)) {
        const withoutDocs = c.render(c[name], { ...opt, docs: undefined })
        a.doesNotMatch(withoutDocs, /notes indexed/i)
      }
      a.equal(
        root.querySelectorAll('[aria-selected]:not([aria-selected="true"]):not([aria-selected="false"])')
          .length,
        0,
      )
      const unnamed = [...root.querySelectorAll('dialog,[role=listbox],[role=tablist]')]
        .filter((x) => !x.getAttribute('aria-label') && !x.getAttribute('aria-labelledby'))
        .map((x) => x.getAttribute('role') || x.localName)
      if (name === 'TabBar' && n) {
        a.equal(root.querySelectorAll('[role=tab][aria-selected=true]').length, 1)
        a.equal(root.querySelectorAll('[role=tab]').length, 24)
      }
      a.deepEqual(unnamed, [])
    })
  }
}
