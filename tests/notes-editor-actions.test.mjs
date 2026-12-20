import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'

const ui = new URL('../src-tauri/notes-ui/', import.meta.url)
const require = createRequire(new URL('package.json', ui))
const { JSDOM } = require('jsdom')
const { build } = require('esbuild')
const bundle = await build({
  entryPoints: [fileURLToPath(new URL('app.jsx', ui))],
  bundle: true,
  write: false,
  jsx: 'automatic',
  format: 'iife',
  globalName: 'notes',
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [
    {
      name: 'editor-only',
      setup(b) {
        b.onResolve({ filter: /.*/ }, (args) =>
          args.kind === 'dynamic-import' ? { path: args.path, external: true } : null,
        )
      },
    },
  ],
})

async function editor(t) {
  const { window: w } = new JSDOM('<!doctype html><div id="notes-root"></div>', {
    pretendToBeVisual: true,
    runScripts: 'outside-only',
  })
  t.after(() => w.close())
  w.HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  w.HTMLElement.prototype.scrollIntoView = () => {}
  w.Range.prototype.getClientRects = () => []
  w.Range.prototype.getBoundingClientRect = () => new w.DOMRect()
  w.TextEncoder = TextEncoder
  w.TextDecoder = TextDecoder
  let created = 0
  w.__TAURI__ = {
    core: {
      invoke: async (_, { arg: { id, jobId, op } }) => {
        if (op === 'scan') return { workspaceId: id, jobId, phase: 'done', entries: [] }
        if (op === 'create-untitled') {
          await wait(10)
          return { path: 'Inbox/Untitled ' + ++created + '.md' }
        }
        if (op === 'read') return { text: 'Keep this line', revision: '1' }
        return {}
      },
    },
  }
  w.eval(bundle.outputFiles[0].text)
  w.notes.mount({
    service: {},
    profile: { values: {} },
    owner: () => null,
    bridge: async () => ({ id: 'ws', name: 'Workspace' }),
  })
  const get = (q) => w.document.querySelector(q)
  async function until(q) {
    for (let i = 0; i < 200; i++) {
      if (get(q)) return get(q)
      await wait(10)
    }
    assert.fail('Missing ' + q)
  }
  const create = await until('.dd-new-note-btn:enabled')
  return { w, create, until, get }
}

test('two rapid New Note actions create and open two notes in order', async (t) => {
  const { create, until, w } = await editor(t)
  create.click()
  create.click()
  await until('.cm-content[aria-label="Inbox/Untitled 2.md"]')
  assert.match(w.document.querySelector('.dd-tab-strip').textContent, /Untitled 1.*Untitled 2/)
})

for (const [key, modifiers, selector] of [
  ['K', { ctrlKey: true, shiftKey: true }, 'dialog input[type=search]'],
  ['l', { altKey: true }, 'dialog input[type=url]'],
  ['i', { ctrlKey: true }, null],
]) {
  test('focused Markdown editor honors ' + key + ' shortcut before CodeMirror defaults', async (t) => {
    const { create, until, w } = await editor(t)
    create.click()
    const content = await until('.cm-content')
    await until('.notes:not(:has(dialog[open]))')
    await wait(30)
    content.focus()
    content.dispatchEvent(
      new w.KeyboardEvent('keydown', {
        key,
        keyCode: key.toUpperCase().charCodeAt(0),
        code: 'Key' + key.toUpperCase(),
        ...modifiers,
        bubbles: true,
        cancelable: true,
      }),
    )
    assert.equal(content.textContent, selector ? 'Keep this line' : '**Keep this line')
    if (selector) await until(selector)
  })
}
