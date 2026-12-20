import { Reading, exportPDF } from './preview.jsx'
import { follow, markdownImage, related } from './library.jsx'
import { Sidebar } from './sidebar.jsx'
import { Inspector } from './inspector.jsx'
import { FolderScanModal } from './folder-scan.jsx'
import { HomePage } from './home.jsx'
import { TabBar } from './tab-bar.jsx'
import {
  applyStartup,
  openHomeTab,
  openFileTab,
  switchTab,
  activeTabOf,
  closeTab,
  renameFileTab,
  tabShortcutAction,
} from './tabs.mjs'
import { extractAutoTitle, sanitizeFileStem } from './auto-title.mjs'
import { CommandPalette, LinkDialog } from './command-palette.jsx'
import { COMMAND_DEFS } from './commands.mjs'
import { QuickOpen } from './quick-open.jsx'
import { ZoomControls } from './zoom.jsx'
import { rememberPosition } from './viewers/books.mjs'
import { clampZoom } from './zoom.mjs'
import { indexEntries, record } from './index.mjs'
import { renamePlan } from '../ui/notes/links.mjs'
import { parseMarkdown } from './markdown.mjs'
import { attachContext, openDailyNote } from './context.mjs'
import { lazy, Suspense, useState, useRef, useEffect, useReducer } from 'react'
import { createRoot } from 'react-dom/client'
import {
  FolderOpen,
  FileText,
  PanelLeft,
  Columns2,
  Maximize2,
  Minimize2,
  Save,
  MoreHorizontal,
  X,
  Command,
  TriangleAlert,
  PanelRight,
  Zap,
} from 'lucide-react'
import { Toolbar, Editor, editorAction, insert, insertWiki } from './editor.jsx'
import { defaults } from './progress.jsx'
import { documentWriter } from '../ui/notes/documents.mjs'
import { command, chooseFolder, chooseFile, readNote, saveNote } from '../ui/notes/files.mjs'
import { folderJob } from '../ui/notes/folder-job.mjs'

const CodeEditor = lazy(() => import('./viewers/code-editor.jsx'))
const MediaPlayer = lazy(() => import('./viewers/media-player.jsx'))
const OfficeViewer = lazy(() => import('./viewers/office-viewer.jsx'))
const DataGrid = lazy(() => import('./viewers/data-grid.jsx'))
const viewers = {
  spreadsheet: DataGrid,
  tabular: DataGrid,
  docx: OfficeViewer,
  odt: OfficeViewer,
  rtf: OfficeViewer,
  pptx: OfficeViewer,
  binary: OfficeViewer,
  pdf: lazy(() => import('./viewers/pdf-viewer.jsx')),
  epub: lazy(() => import('./viewers/epub-viewer.jsx')),
  code: CodeEditor,
  image: lazy(() => import('./viewers/image-viewer.jsx')),
  audio: MediaPlayer,
  video: MediaPlayer,
}
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const fileName = (path) => path.split('/').pop()
const message = (e) => String(e?.message || e)
function Button({ icon: Icon, label, action, show = false, selected = false, disabled = false }) {
  return (
    <button
      aria-label={label}
      title={label}
      disabled={disabled}
      className={selected ? 'selected' : ''}
      onClick={action}
    >
      <Icon />
      {show && label}
    </button>
  )
}
function Modal({ title, close, children }) {
  const ref = useRef()
  useEffect(() => {
    ref.current.showModal()
  }, [])
  return (
    <dialog
      className="notes-dialog"
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
    >
      <header>
        <h2>{title}</h2>
        <Button icon={X} label="Close" action={close} />
      </header>
      {children}
    </dialog>
  )
}
function App({ desktop }) {
  const [, refresh] = useReducer((n) => n + 1, 0)
  const s = useRef({
    docs: new Map(),
    library: {},
    tabs: [],
    files: new Map(),
    nav: applyStartup(),
    recent: [],
    busy: false,
    job: null,
    workspace: null,
  }).current
  const [mode, setMode] = useState('Source')
  const [details, setDetails] = useState(false)
  const [modal, show] = useState(null)
  const [sidebar, setSidebar] = useState(window.innerWidth > 760)
  const [split, setSplit] = useState(false)
  const [focus, setFocus] = useState(false)
  const [error, setError] = useState('')
  const [zoom, setZoom] = useState(desktop.profile.values.notesZoom || 100)
  const [autoFit, setFit] = useState(true)
  const [minimal, setMinimal] = useState(!!desktop.profile.values.notesQuickCapture)
  const [exporting, setExporting] = useState(false)
  const [home, setHome] = useState(desktop.profile.values.notesHome)
  const ws = s.workspace,
    doc = s.active,
    job = s.job
  const prefs = desktop.profile.values
  const progress = { ...defaults, ...prefs.folderProgress }
  const close = () => show(null)
  const fail = (e) => {
    setError(message(e))
    refresh()
  }
  const run = (fn) => async () => {
    if (s.busy) return
    s.busy = true
    setError('')
    refresh()
    const editors = document.querySelector('.panes')
    if (editors) editors.inert = true
    try {
      await fn()
    } catch (e) {
      fail(e)
    } finally {
      if (editors) editors.inert = false
      s.busy = false
      refresh()
    }
  }
  const op = (name, path = '', extra = {}) => command(name, { id: s.workspace.id, path, ...extra })
  function changeZoom(value, fit = false) {
    setFit(fit)
    setZoom(clampZoom(value))
    desktop.profile.saveDirect({ notesZoom: clampZoom(value) }).catch(fail)
  }
  function saveSession() {
    if (!s.workspace || s.startup || (s.workspace.single && s.workspace.kind !== 'epub')) return
    const data = { ...s.session, ...s.nav, recentPaths: s.recent }
    s.session = data
    const { id, single } = s.workspace
    s.saving = (s.saving || Promise.resolve())
      .then(() => command('session', { id, path: single || '', data }))
      .catch(fail)
  }
  function select(nav) {
    s.nav = nav
    const path = activeTabOf(nav)?.path
    s.active = s.tabs.find((t) => t.path === path)
    if (path) s.recent = [path, ...s.recent.filter((p) => p !== path)].slice(0, 40)
    saveSession()
    refresh()
  }
  const homeTab = (makeNew = false) => select(openHomeTab(s.nav, makeNew))
  async function closeId(id) {
    const path = s.nav.tabs.find((t) => t.id === id)?.path
    const d = s.tabs.find((t) => t.path === path)
    if (d) {
      await flush(d)
      remove(d)
    } else select(closeTab(s.nav, id))
  }
  function ask(title, value, fn) {
    show({ title, value, fn })
  }
  async function scan(retry, quiet = false) {
    const space = s.workspace
    if (!space || space.single) return
    s.job?.cancel()
    const j = folderJob(space.id, String((s.serial = (s.serial || 0) + 1)))
    // Periodically re-read content even when the filesystem preserved its timestamp and size.
    j.refresh = !quiet || !!retry || s.serial % 5 === 0
    Object.assign(j, { started: performance.now(), waited: 0 })
    s.job = j
    j.silent = quiet
    const scanned = retry ? s.files : new Map()
    if (!quiet) s.files = scanned
    if (!quiet) show({ scan: true })
    let start = true
    try {
      while (j === s.job && j.phase !== 'cancelled') {
        if (j.paused) {
          await sleep(100)
          j.waited += 100
          continue
        }
        const page = await command('scan', { id: space.id, jobId: j.jobId, start, retry })
        if (j !== s.job || !j.accept(page)) return
        for (const entry of page.entries) scanned.set(entry.path, entry)
        if (!quiet) s.files = new Map(scanned)
        refresh()
        const paths = page.entries
          .filter((e) => !e.dir && (!e.kind || e.kind === 'markdown'))
          .map((e) => e.path)
        if (paths.length) {
          j.phase = 'index'
          await indexEntries(s, j, paths, refresh)
          if (j !== s.job || j.phase === 'cancelled') return
        }
        if (page.phase === 'done') {
          s.files = new Map(scanned)
          j.completed = performance.now()
          if (!retry) for (const p of s.docs.keys()) if (!s.files.has(p)) s.docs.delete(p)
          s.graph = null
          j.phase = j.failed.length ? 'partial' : 'done'
          refresh()
          if (s.startup) {
            const nav = applyStartup(desktop.profile.values.notesStartup, s.session, s.files)
            const initial = s.nav
            for (const tab of nav.tabs) {
              if (s.workspace !== space || s.nav !== initial) break
              if (tab.path) await open(tab.path, null, false, true).catch(fail)
            }
            if (s.workspace !== space) return
            if (initial === s.nav) {
              nav.tabs = nav.tabs.filter((t) => !t.path || s.tabs.some((d) => d.path === t.path))
              if (!activeTabOf(nav)) nav.activeTab = nav.tabs[0]?.id
              select(nav.tabs.length ? nav : applyStartup())
            }
            s.startup = false
            saveSession()
          }
          if (s.intent) await incoming()
          break
        }
        start = false
        await sleep(10)
      }
    } catch (e) {
      if (j === s.job) {
        j.phase = 'partial'
        j.completed = performance.now()
        j.failed.push(message(e))
        fail(e)
      }
    }
  }
  async function renameTitle(d, title, automatic = false) {
    const stem = sanitizeFileStem(title)
    if (!stem || !s.tabs.includes(d)) return
    const from = d.path
    const target = from.slice(0, from.lastIndexOf('/') + 1) + stem + '.md'
    if (from === target) return
    if (!automatic && !/^Inbox\/Untitled \d+\.md$/.test(from)) return mutate(from, target)
    if (d.renaming) return d.renaming
    d.renaming = (async () => {
      const { path } = await op('auto-rename', from, { title: stem })
      d.path = d.handle.path = path
      d.autoBadge = automatic
      d.untitled = false
      s.files.set(path, { ...s.files.get(from), path, kind: 'markdown' })
      if (from !== path) {
        s.files.delete(from)
        s.docs.delete(from)
      }
      record(s, path, d.writer.source(), d.writer.revision)
      s.recent = s.recent.map((p) => (p === from ? path : p))
      for (const key of ['pins', 'favorites'])
        if (s.library[key]) s.library[key] = s.library[key].map((p) => (p === from ? path : p))
      s.nav = renameFileTab(s.nav, from, path)
      saveSession()
      refresh()
    })().finally(() => {
      d.renaming = null
    })
    return d.renaming
  }
  async function flush(d, auto = true) {
    if (!d.writer) return
    await d.renaming
    clearTimeout(d.autosave)
    if (d.conflict) {
      activate(d)
      throw Error('Resolve the change in ' + d.path + ' first.')
    }
    try {
      await d.drafts?.catch(() => {})
      await d.writer.flush()
      if (auto && d.untitled && !d.writer?.dirty)
        await renameTitle(d, extractAutoTitle(d.writer.text), true)
      d.error = ''
      if (d.images)
        for (const path of d.images)
          if (d.writer.text.includes(markdownImage(d, path))) {
            await command('image-linked', { id: d.handle.id, path })
            d.images.delete(path)
          }
    } catch (e) {
      d.error = message(e)
      if (d.error.includes('conflict')) d.conflict = true
      activate(d)
      throw e
    } finally {
      refresh()
    }
  }
  async function flushAll() {
    try {
      for (const d of s.tabs) await flush(d)
      return !s.tabs.some((d) => d.writer?.dirty)
    } catch (e) {
      fail(e)
      return false
    }
  }
  function changed(d) {
    clearTimeout(d.autosave)
    const seq = (d.seq = (d.seq || 0) + 1)
    d.drafts = (d.drafts || Promise.resolve())
      .catch(() => {})
      .then(async () => {
        await d.renaming
        if (seq === d.seq && d.writer?.dirty)
          return command('draft', { ...d.handle, text: d.writer.source(), revision: d.writer.revision })
      })
    d.drafts.catch(fail)
    d.autosave = setTimeout(() => flush(d).catch(fail), 800)
    refresh()
  }
  function activate(d) {
    select(openFileTab(s.nav, d.path, d.kind))
    if (window.innerWidth <= 760) setSidebar(false)
    refresh()
  }
  function remove(d) {
    clearTimeout(d.autosave)
    s.tabs = s.tabs.filter((t) => t !== d)
    const tab = s.nav.tabs.find((t) => t.path === d.path)
    if (tab) select(closeTab(s.nav, tab.id))
    refresh()
  }
  async function open(path, replace = null, recovery = false, restoring = false) {
    const found = s.tabs.find((t) => t.path === path)
    if (found && !replace) return restoring ? undefined : activate(found)
    if (!replace && !restoring && s.nav.tabs.length >= 24) throw Error('Close a tab first (24 open).')
    const entry = s.files.get(path)
    const kind = entry?.kind || 'markdown'
    const handle = { id: s.workspace.id, path }
    const editableGrid =
      kind === 'tabular' && !/\.parquet$/i.test(path) && (entry?.size ?? 0) <= 16777216
    if (kind !== 'markdown' && kind !== 'code' && !editableGrid) {
      const d = { handle, path, kind }
      s.tabs.push(d)
      if (!restoring) activate(d)
      return
    }
    let data
    try {
      data = await readNote(handle)
    } catch (error) {
      if (recovery) {
        data = { text: '', revision: null, draft: await command('recover', handle) }
      } else {
        const text = await command('preview', handle)
        show({
          title: 'Read-only preview · first 64 KiB',
          text: message(error) + '\n\n' + text,
          items: [],
        })
        return
      }
    }
    if (s.workspace.id !== handle.id) return
    const d = {
      handle,
      path,
      kind,
      untitled: !s.workspace.single && /^Inbox\/Untitled \d+\.md$/.test(path) && !data.text,
      states: [],
      compartments: [],
      scroll: [],
      views: new Set(),
      stamp: null,
    }
    d.writer = documentWriter(
      data.text,
      data.revision,
      async (text, revision) => {
        const result = await saveNote(handle, text, revision)
        d.stamp = null
        if (kind === 'markdown') record(s, d.path, text, result.revision)
        return result.revision
      },
      data.draft?.text,
    )
    if (kind === 'markdown' && data.revision) record(s, path, data.text, data.revision)
    if (replace) {
      if (!s.tabs.includes(replace)) return
      if (!replace.reloading && (replace.writer.dirty || replace.conflict || s.busy)) {
        replace.stamp = null
        return
      }
      s.tabs[s.tabs.indexOf(replace)] = d
      if (s.active === replace) s.active = d
      refresh()
    } else {
      s.tabs.push(d)
      if (!restoring) activate(d)
    }
    if (data.draft && (data.draft.text !== data.text || data.revision === null)) {
      d.conflict = data.revision === null || data.draft.revision !== data.revision
      d.error = 'Recovered draft · Compare or save to keep your changes.'
    }
  }
  async function choose(mode) {
    if (!(await flushAll())) return
    const next = await (mode === 'folder'
      ? chooseFolder()
      : mode === 'file'
        ? chooseFile()
        : command(mode))
    if (next) await enter(next)
  }
  async function enter(next) {
    s.job?.cancel()
    s.job = null
    s.tabs = []
    s.active = null
    s.workspace = next
    s.docs.clear()
    s.graph = null
    setDetails(false)
    s.library = next.single ? {} : await op('library')
    next.paired = !!(await desktop.bridge('current'))?.paired
    s.files = new Map()
    s.nav = applyStartup()
    s.startup = !next.single
    s.session = next.single && next.kind !== 'epub' ? {} : (await op('session', next.single || '')) || {}
    s.recent = s.session.recentPaths || []
    close()
    setSidebar(true)
    setFocus(false)
    if (next.single) {
      s.files.set(next.single, { path: next.single, kind: next.kind, size: next.size })
      await open(next.single)
    } else void scan(null, !!s.intent)
  }
  async function create(dir = false) {
    if (dir)
      return ask('New folder', '', async (path) => {
        await op('mkdir', path)
        s.files.set(path, { path, dir: true })
      })
    if (s.nav.tabs.length >= 24) throw Error('Close a tab first (24 open).')
    const { path } = await op('create-untitled')
    s.files.set('Inbox', { path: 'Inbox', dir: true })
    s.files.set(path, { path, kind: 'markdown' })
    setMode('Source')
    await open(path)
    if (s.active?.path === path) {
      s.active.focusNext = true
      requestAnimationFrame(() => s.active?.view?.focus())
    }
  }
  async function mutate(path, to) {
    if (!(await flushAll())) return
    if (to) {
      if (s.job?.phase !== 'done') throw Error('Complete the folder scan before renaming.')
      const edits = renamePlan(s.docs, path, to).map(({ before, ...e }) => e)
      return show({
        title: 'Move to ' + to,
        text: edits.map((e) => e.path).join('\n') || 'No links to update',
        items: [
          [
            'Move and update ' + edits.length + ' linked files',
            () => finishRename(() => op('rename', path, { to, edits })),
          ],
        ],
      })
    }
    if (s.library.resume) throw Error('Resume the pending rename first.')
    await op('trash', path)
    for (const d of [...s.tabs]) if (d.path === path || d.path.startsWith(path + '/')) remove(d)
    void scan(null, true)
  }
  function menu(path) {
    show({
      title: path,
      items: [
        ['Rename or move', () => ask('New relative path', path, (to) => mutate(path, to))],
        [
          'Move to Trash',
          () => show({ title: 'Move ' + path + ' to Trash?', items: [['Confirm', () => mutate(path)]] }),
        ],
      ],
    })
  }
  function replaceBody(d, text) {
    edit(d, 0, d.writer.text.length, text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n'))
  }
  async function versions() {
    const items = await op('history', doc.path)
    show({
      title: 'Version history',
      items: items.map((key) => [
        new Date(Number(key.split('-')[0])).toLocaleString(),
        async () => {
          const text = await op('version', doc.path, { key })
          show({
            title: 'Previous version',
            text,
            items: [['Restore this version', () => replaceBody(doc, text)]],
          })
        },
      ]),
    })
  }
  async function drafts() {
    const paths = await op('drafts')
    show({ title: 'Recover drafts', items: paths.map((path) => [path, () => open(path, null, true)]) })
  }
  async function trash() {
    const entries = await op('trashed')
    show({
      title: 'Trash',
      items: entries.map(({ key, path }) => [
        'Restore · ' + path,
        async () => {
          await op('restore', key)
          void scan(null, true)
        },
      ]),
    })
  }
  async function reload(d) {
    clearTimeout(d.autosave)
    await d.drafts
    await readNote(d.handle)
    await op('discard', d.path)
    d.reloading = true
    try {
      await open(d.path, d)
    } finally {
      d.reloading = false
    }
  }
  async function compare() {
    let text
    try {
      text = (await readNote(doc.handle)).text
    } catch {
      text = 'File missing or unreadable'
    }
    show({
      title: 'Local draft / On disk',
      text: doc.writer.source(),
      other: text,
      items: [
        ['Reload from disk', () => reload(doc)],
        [
          'Save a copy',
          async () => {
            clearTimeout(doc.autosave)
            await doc.drafts?.catch(() => {})
            if (ws.single) {
              const next = await op('copy', doc.path, { text: doc.writer.source() })
              if (next) await enter(next)
              return
            }
            ask('Save draft as', 'Copy ' + fileName(doc.path), async (path) => {
              await op('create', path, { text: doc.writer.source() })
              await op('discard', doc.path)
              remove(doc)
              s.files.set(path, { path, kind: doc.kind })
              await open(path)
            })
          },
        ],
        ['Keep editing', () => {}],
      ],
    })
  }
  async function watch() {
    if (s.busy || s.checking) return
    s.checking = true
    try {
      for (const d of [...s.tabs]) {
        if (!d.writer || d.renaming || d.conflict || d.writer?.dirty) continue
        try {
          const stamp = JSON.stringify(await command('stat', d.handle))
          if (stamp === d.stamp) continue
          d.stamp = stamp
          const disk = await readNote(d.handle)
          if (disk.revision !== d.writer.revision && s.tabs.includes(d)) {
            if (d.writer.dirty || s.busy) d.stamp = null
            else await open(d.path, d)
            refresh()
          }
        } catch {
          if (s.tabs.includes(d)) {
            d.conflict = true
            refresh()
          }
        }
      }
    } finally {
      s.checking = false
    }
  }
  const library = !!ws && !ws.single
  const quick = () => show({ quick: true })
  async function bookmark(key) {
    const list = s.library[key] || []
    const data = {
      ...s.library,
      [key]: list.includes(doc.path) ? list.filter((p) => p !== doc.path) : [...list, doc.path],
    }
    s.library = await op('library', '', { data })
  }
  async function pair() {
    if (!desktop.owner()) throw Error('Sign in to pair a folder')
    if (!confirm('Link this folder to the signed-in study account on this device?')) return false
    await desktop.bridge('pair', { id: s.workspace.id })
    s.workspace.paired = true
    refresh()
    return true
  }
  async function daily() {
    const path = openDailyNote(Date.now(), desktop.profile.values)
    await op('ensure', path, { text: '# ' + fileName(path).slice(0, -3) + '\n\n' })
    s.files.set(path, { path })
    await open(path)
    setDetails(true)
    setSidebar(true)
  }
  async function jump(pos) {
    if (mode === 'Reading') setMode('Source')
    await sleep(32)
    const v = s.active?.view
    if (v) {
      v.dispatch({ selection: { anchor: Math.min(pos, v.state.doc.length) }, scrollIntoView: true })
      v.focus()
    }
  }
  async function go(path, heading) {
    await open(path)
    if (heading && s.active?.path === path) {
      const h = parseMarkdown(s.active.writer.text, { indexOnly: true }).outline.find(
        (h) => h.title.toLowerCase().replaceAll(' ', '-') === heading.toLowerCase().replaceAll(' ', '-'),
      )
      if (h) await jump(h.from)
      else throw Error('Heading not found')
    }
  }
  function edit(d, from, to, insert) {
    if (d.view) d.view.dispatch({ changes: { from, to, insert } })
    else {
      d.writer.change(from, to, insert)
      changed(d)
    }
  }
  function clickNote(event) {
    const target = event.target
    if (target.matches('input[type=checkbox]') && target.closest('[data-task]')) {
      const pos = Number(target.closest('[data-task]').dataset.task)
      if (/[ xX]/.test(doc.writer.text[pos])) edit(doc, pos, pos + 1, target.checked ? 'x' : ' ')
      return
    }
    const anchor = target.closest('a')
    if (!anchor) return
    event.preventDefault()
    const { wiki, link, external } = anchor.dataset
    if (external) {
      if (confirm('Open this external link?\n' + external)) desktop.openExternal(external).catch(fail)
      return
    }
    if (!wiki && !link) {
      const id = anchor.getAttribute('href')?.slice(1)
      if (id)
        anchor
          .closest('.md-body')
          ?.querySelector('#' + CSS.escape(id))
          ?.scrollIntoView()
      return
    }
    run(async () => {
      const target = wiki || link
      const heading = decodeURIComponent(target.split('#')[1] || '')
      const r = follow(s, target, !!wiki)
      if (r.status === 'resolved') return go(r.candidates[0], heading)
      if (r.status === 'ambiguous')
        return show({
          title: 'Choose a matching note',
          items: r.candidates.map((p) => [p, () => go(p, heading)]),
        })
      throw Error('Link not found · ' + target)
    })()
  }
  function insertImage(d, path, v) {
    if (!v || !d.views.has(v)) throw Error('Recover the attachment from Commands')
    const { from, to } = v.state.selection.main
    v.dispatch({ changes: { from, to, insert: markdownImage(d, path) } })
    d.images ??= new Set()
    d.images.add(path)
  }
  const paste = (file, v) =>
    run(async () => {
      if (!library) throw Error('Open a folder to paste images')
      if (file.size > 16 * 1024 * 1024) throw Error('Image exceeds 16 MiB')
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result.split(',')[1])
        reader.onerror = reject
        reader.readAsDataURL(file)
      })
      const path = await op('paste', '', { data })
      insertImage(doc, path, v)
    })()
  async function addLink(refs, d) {
    if (!s.workspace.paired && !(await pair())) return
    try {
      const source = attachContext(d.writer.text, refs, crypto.randomUUID())
      show({
        title: 'Review metadata · ' + d.path,
        text: source,
        other: d.writer.text,
        items: [
          [
            'Apply links',
            async () => {
              if (!s.tabs.includes(d)) throw Error('Reopen this note')
              const next = attachContext(
                d.writer.text,
                refs,
                parseMarkdown(source, { indexOnly: true }).meta.dotdash_id,
              )
              if (next !== source) throw Error('Note changed. Review links again.')
              edit(d, 0, d.writer.text.length, source)
              await flush(d)
              setDetails(true)
            },
          ],
        ],
      })
    } catch (e) {
      show({ title: message(e), items: [['Create linked note', () => desktop.capture({ refs })]] })
    }
  }
  async function incoming() {
    const intent = s.intent
    if (!intent || !s.workspace || s.workspace.single) return
    if (intent.path) {
      s.intent = null
      close()
      return open(intent.path)
    }
    if (!s.workspace.paired) {
      if (!(await pair())) {
        s.intent = null
        return
      }
    }
    s.intent = null
    const refs = intent.refs
    show({
      title: 'Related notes',
      items: [
        ...related(s, refs[0]).map((p) => [p, () => open(p)]),
        ['New linked note', () => desktop.capture({ refs, title: intent.title })],
        [
          'Link existing note',
          () =>
            show({
              title: 'Choose a note',
              items: [...s.docs.keys()].map((p) => [
                p,
                async () => {
                  await open(p)
                  if (s.active?.path === p) await addLink(refs, s.active)
                },
              ]),
            }),
        ],
      ],
    })
  }
  function templates() {
    const list = [...s.docs].filter(([p]) => p.startsWith('Templates/'))
    show({
      title: 'Templates',
      items: [
        [
          'Save current note as template',
          () =>
            ask('Template name', 'Template.md', async (name) => {
              if (!doc?.writer) return
              if (!(await op('ensure', 'Templates/' + name, { text: doc.writer.source() })))
                throw Error('Template already exists')
              void scan(null, true)
            }),
        ],
        ...list.map(([p, d]) => [
          fileName(p),
          () =>
            ask('New note', fileName(p), async (path) => {
              await op('create', path, {
                text: d.text
                  .replaceAll('{{date}}', openDailyNote(Date.now(), prefs).slice(-13, -3))
                  .replaceAll('{{title}}', fileName(path).replace(/\.md$/i, '')),
              })
              s.files.set(path, { path })
              await open(path)
            }),
        ]),
      ],
    })
  }
  async function finishRename(action) {
    if (!(await flushAll())) return
    try {
      const dest = await action()
      for (const d of [...s.tabs]) remove(d)
      if (/\.(md|markdown)$/i.test(dest)) await open(dest)
    } finally {
      s.library = await op('library')
      if (s.library.resume) for (const d of [...s.tabs]) if (!d.writer?.dirty) remove(d)
      void scan(null, true)
    }
  }

  const markdown = doc?.kind === 'markdown'
  const editing = markdown && mode !== 'Reading'
  const link = (id) => show({ link: id === 'wiki' ? 'internal' : 'web' })
  async function print() {
    setExporting(true)
    try {
      await exportPDF(doc)
    } finally {
      setExporting(false)
    }
  }
  const handlers = {
    folder: () => choose('folder'),
    file: () => choose('file'),
    settings: desktop.openSettings,
    capture: () => desktop.capture(),
    ...(library && {
      quick,
      daily,
      templates,
      pair,
      new: newNote,
      mkdir: () => create(true),
      drafts,
      trash,
    }),
    ...(doc?.writer && { save: () => flush(doc), history: versions }),
    ...(markdown && { pdf: print, split: () => setSplit(!split), minimal: () => setMinimal(!minimal) }),
    ...(markdown &&
      library && {
        details: () => setDetails(!details),
        image: async () =>
          show({
            title: 'Pending attachments',
            items: (await op('pending-images')).map((p) => [p, () => insertImage(doc, p, doc.view)]),
          }),
        study: () => {
          const refs = desktop.activeRefs()
          if (!refs.length) throw Error('No active session')
          return addLink(refs, doc)
        },
      }),
  }
  const commands = COMMAND_DEFS.filter(
    (c) =>
      handlers[c.id] || (editing && (c.left || c.group === 'Insert' || ['undo', 'redo'].includes(c.id))),
  )
  function invoke(id) {
    close()
    const cmd = commands.find((c) => c.id === id)
    if (cmd && id === 'new') return newNote()
    if (cmd) run(handlers[id] || (() => editorAction(doc, cmd, link)))()
  }
  function more() {
    show({
      title: 'More options',
      items: [
        ['Export PDF', print],
        ['Version history', versions],
        ...(library
          ? [
              [
                'Duplicate',
                () =>
                  ask(
                    'Duplicate note',
                    doc.path.replace(/\.(markdown|md)$/i, ' copy.md'),
                    async (path) => {
                      await op('create', path, { text: doc.writer.source() })
                      s.files.set(path, { path, kind: 'markdown' })
                      await open(path)
                    },
                  ),
              ],
              ['Rename or move', () => menu(doc.path)],
              [
                'Move to Trash',
                () => show({ title: 'Move to Trash?', items: [['Confirm', () => mutate(doc.path)]] }),
              ],
            ]
          : []),
      ],
    })
  }
  const palette = () => show({ palette: true })
  const openFile = (path) => run(() => open(path))()
  function newNote() {
    if (!ws || ws.single || ws !== s.workspace) return
    if (s.creating === ws) {
      s.pendingNotes++
      return
    }
    return run(async () => {
      s.creating = ws
      s.pendingNotes = 1
      try {
        while (s.pendingNotes > 0 && s.workspace === ws) {
          s.pendingNotes--
          await create()
        }
      } finally {
        s.creating = null
        s.pendingNotes = 0
      }
    })()
  }
  const scanReport = () => {
    if (job) {
      job.silent = false
      show({ scan: true })
    }
  }
  const noteFiles = () =>
    [...s.files.values()].filter((f) => !f.dir && (!f.kind || f.kind === 'markdown'))
  const browse = (title, test) =>
    show({
      title,
      items: noteFiles()
        .filter((f) => test(f.path))
        .map((f) => [f.path, () => open(f.path)]),
    })
  const tagView = (tag) => browse('#' + tag, (p) => s.docs.get(p)?.tags.includes(tag))
  const elapsed = job ? (job.completed || performance.now()) - job.started : 0
  const completed = job?.completed ? performance.now() - job.completed : 0
  useEffect(() => {
    if (!job || job.silent || job.phase === 'cancelled' || completed >= 1300) return
    const timer = setTimeout(refresh, 100)
    return () => clearTimeout(timer)
  })
  useEffect(() => {
    document.title = 'Dot & Dash · Open Folder'
    desktop.flushNotes = async () => {
      if (s.busy || !(await flushAll())) return false
      await s.saving
      return true
    }
    desktop.folderForCapture = async () => {
      if (s.busy) return null
      const previous = s.workspace
      await choose('folder')
      return s.workspace === previous || s.workspace?.single ? null : s.workspace
    }
    desktop.didCapture = async (path) => {
      const current = await desktop.bridge('current')
      if (!s.workspace || current?.id !== s.workspace.id) return
      s.workspace.paired = current.paired
      s.files.set(path, { path })
      if (!s.active) await open(path)
      else void scan(null, true)
      refresh()
    }
    const connectNotes = async () => {
      const current = await desktop.bridge('current')
      if (s.workspace && current?.id === s.workspace.id) s.workspace.paired = current.paired
      if (desktop.owner() && !s.intent) s.intent = await desktop.bridge('intent')
      if (s.intent) {
        if (!s.workspace || s.workspace.single) setError('Open a folder to view related notes')
        else if (['partial', 'done'].includes(s.job?.phase)) await incoming()
      }
      refresh()
    }
    const init = async () => {
      const current = await desktop.bridge('current')
      if (current) await enter(current)
      await connectNotes()
    }
    run(init)()
    const study = () => connectNotes().catch(fail)
    const timer = setInterval(watch, 1800)
    const reconcile = setInterval(() => {
      if (!s.busy && !s.checking && s.job?.phase === 'done' && !document.querySelector('dialog[open]'))
        void scan(null, true)
    }, 45000)
    const drop = () => run(() => choose('drop'))()
    addEventListener('notes-drop', drop)
    addEventListener('notes-preferences', refresh)
    addEventListener('study-state', study)
    return () => {
      clearInterval(timer)
      clearInterval(reconcile)
      removeEventListener('notes-drop', drop)
      removeEventListener('notes-preferences', refresh)
      removeEventListener('study-state', study)
    }
  }, [])
  useEffect(() => {
    function key(e) {
      if (modal || document.querySelector('dialog[open]')) return
      const k = e.key.toLowerCase()
      const tab = tabShortcutAction(s.nav, e)
      if (tab) {
        e.preventDefault()
        if (tab.type === 'close') run(() => closeId(tab.tabId))()
        else if (tab.type === 'switch') select(switchTab(s.nav, tab.tabId))
        else homeTab(true)
        return
      }
      if (k === 'escape') {
        setFocus(false)
        setMinimal(false)
        return
      }
      const ctrl = e.ctrlKey || e.metaKey
      if (ctrl && ['+', '=', '-', '0'].includes(k) && doc) {
        e.preventDefault()
        changeZoom(k === '0' ? 100 : zoom + (k === '-' ? -10 : 10), k === '0')
        return
      }
      if (ctrl && k === '/') {
        e.preventDefault()
        show({
          title: 'Keyboard shortcuts',
          text:
            commands
              .filter((c) => c.shortcut)
              .map((c) => c.shortcut + '   ' + c.label)
              .join('\n') +
            '\nCtrl Shift P   Commands\nAlt ↑ / ↓   Move lines\nAlt T / W   New / close tab\nCtrl +/-/0   Zoom',
        })
        return
      }
      if (ctrl && k === 'p' && (e.shiftKey || !markdown)) {
        e.preventDefault()
        palette()
        return
      }
      const shortcut = [
        ctrl ? 'Ctrl' : '',
        e.altKey ? 'Alt' : '',
        e.shiftKey ? 'Shift' : '',
        e.code === 'Digit9' ? '9' : k,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      const cmd = commands.find(
        (c) => c.shortcut?.toLowerCase() === shortcut || (c.id === 'new' && shortcut === 'alt n'),
      )
      if (cmd && !e.defaultPrevented) {
        e.preventDefault()
        invoke(cmd.id)
      }
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  })
  const actions = (
    <>
      <Button icon={FolderOpen} label="Open Folder" action={run(() => choose('folder'))} show />
      <Button icon={FileText} label="Open File" action={run(() => choose('file'))} show />
    </>
  )
  const Viewer = viewers[doc?.kind]
  const external = (app = 'system') =>
    run(async () => {
      await flush(doc)
      await op('open-external', doc.path, { app })
    })()
  const font = prefs.notesFontSize || 16
  return (
    <main className={'notes' + (focus ? ' focused' : '')} aria-busy={s.busy}>
      {sidebar && !focus && (
        <Sidebar
          key={ws?.id}
          workspace={ws}
          files={s.files}
          docs={s.docs}
          library={s.library}
          activeView={doc ? 'file' : 'home'}
          activePath={doc?.path}
          scanJob={modal?.scan ? null : job}
          scanPrefs={progress}
          scanElapsedMs={elapsed}
          scanCompletionMs={completed}
          onCollapse={() => setSidebar(false)}
          onNewNote={newNote}
          onNewFolder={run(() => create(true))}
          onRescan={() => scan()}
          onSelectHome={() => homeTab()}
          onSelectView={(v) =>
            browse(
              v === 'all' ? 'All notes' : 'Favorites',
              (p) => v === 'all' || s.library.favorites?.includes(p),
            )
          }
          onSelectTag={tagView}
          onOpenFile={openFile}
          onMenu={library ? menu : null}
          onOpenFolderDialog={run(handlers.folder)}
          onOpenFileDialog={run(handlers.file)}
          onOpenDrafts={library ? run(drafts) : null}
          onOpenTrash={library ? run(trash) : null}
          onOpenSettings={desktop.openSettings}
          onOpenScanModal={scanReport}
          onDismissScan={() => {
            job.dismissed = true
            refresh()
          }}
        />
      )}
      <section className="notes-main">
        <header>
          {(!sidebar || focus) && (
            <>
              <Button
                icon={PanelLeft}
                label="Show sidebar"
                action={() => {
                  setSidebar(true)
                  setFocus(false)
                }}
              />
              <project-switcher project="dot-dash" />
            </>
          )}
          <TabBar
            tabs={s.nav.tabs}
            activeTabId={s.nav.activeTab}
            dirtyPaths={new Set(s.tabs.filter((t) => t.writer?.dirty).map((t) => t.path))}
            onSelect={(id) => select(switchTab(s.nav, id))}
            onClose={(id) => run(() => closeId(id))()}
            onNewHome={() => homeTab(true)}
          />
          <odd-timer />
          <Button icon={Command} label="Commands" action={palette} />
          <Button
            icon={focus ? Minimize2 : Maximize2}
            label="Focus mode"
            action={() => setFocus(!focus)}
          />
        </header>
        {desktop.service.status === 'failed' && (
          <div className="notice">
            Focus &amp; Odd Subject · {desktop.service.error}
            <button onClick={run(desktop.retryStudy)}>Retry</button>
          </div>
        )}
        {desktop.profile.damaged && (
          <div className="notice">Settings file damaged. Open Settings to restore a backup.</div>
        )}
        {desktop.profile.pendingStudy && <div className="notice">Study settings pending</div>}
        {s.library.resume && (
          <div className="notice">
            Rename interrupted
            <button onClick={run(() => finishRename(() => op('resume-rename')))}>Resume rename</button>
          </div>
        )}
        {error && (
          <div className="notice" role="alert">
            {error}
            <button onClick={() => setError('')}>Dismiss</button>
          </div>
        )}
        {exporting && (
          <div className="notice" role="status">
            Exporting PDF…
          </div>
        )}
        {doc && (doc.conflict || doc.error) && (
          <div className="notice" role="alert">
            <TriangleAlert />
            {doc.error || 'File changed externally'}
            <button onClick={run(compare)}>Compare</button>
          </div>
        )}
        {Viewer ? (
          <Suspense fallback={<p role="status">Opening file…</p>}>
            <Viewer
              key={doc.path}
              doc={doc}
              workspaceId={ws.id}
              path={doc.path}
              kind={doc.kind}
              size={s.files.get(doc.path)?.size}
              files={s.files}
              notePaths={
                doc.kind === 'image'
                  ? s.recent.filter((path) => s.files.get(path)?.kind === 'markdown')
                  : undefined
              }
              zoom={zoom}
              autoFit={autoFit}
              onZoom={changeZoom}
              font={font}
              wrap={prefs.notesWrap ?? true}
              changed={changed}
              onSave={run(() => flush(doc))}
              position={s.session?.positions?.[doc.path]}
              onPosition={(cfi) => {
                if (s.workspace !== ws) return
                s.session.positions = rememberPosition(s.session.positions, doc.path, cfi)
                saveSession()
              }}
              onOpenVSCode={() => external('vscode')}
              onOpenExternal={() => external()}
              onReveal={() => external('reveal')}
            />
          </Suspense>
        ) : markdown ? (
          <>
            {!minimal && (
              <header className="edit-tools">
                <input
                  className="dd-title"
                  key={doc.path}
                  aria-label="Note title"
                  readOnly={!library}
                  defaultValue={fileName(doc.path).replace(/\.(md|markdown)$/i, '')}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') e.target.value = e.target.defaultValue
                    if (['Escape', 'Enter'].includes(e.key)) e.target.blur()
                  }}
                  onBlur={(e) => {
                    const input = e.target,
                      title = input.value
                    input.value = input.defaultValue
                    if (title !== input.defaultValue)
                      run(async () => {
                        await flush(doc, false)
                        await renameTitle(doc, title)
                      })()
                  }}
                />
                {doc.autoBadge && <small>Auto</small>}
                <select aria-label="Editor mode" value={mode} onChange={(e) => setMode(e.target.value)}>
                  {['Source', 'Live Preview', 'Reading'].map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
                {editing && <Toolbar active={doc} onLink={() => link('link')} />}
                <div className="tools">
                  <Button icon={Zap} label="Quick Capture mode" action={handlers.minimal} />
                  {library && (
                    <Button
                      icon={PanelRight}
                      label="Outline and backlinks"
                      selected={details}
                      action={handlers.details}
                    />
                  )}
                  <Button icon={Columns2} label="Split View" selected={split} action={handlers.split} />
                  <Button icon={Save} label="Save" action={run(handlers.save)} />
                  <Button icon={MoreHorizontal} label="More options" action={more} />
                </div>
              </header>
            )}
            <div className="panes" onClick={clickNote}>
              {[0, ...(split ? [1] : [])].map((slot) =>
                mode === 'Reading' ? (
                  <Reading key={slot} doc={doc} font={font} zoom={zoom} />
                ) : (
                  <Editor
                    key={slot}
                    paste={paste}
                    live={mode === 'Live Preview'}
                    doc={doc}
                    slot={slot}
                    changed={changed}
                    files={noteFiles}
                    docs={s.docs}
                    onLink={link}
                    wrap={mode === 'Live Preview' || autoFit || prefs.notesWrap !== false}
                    font={(font * zoom) / 100}
                  />
                ),
              )}
            </div>
            <footer>
              {minimal && (
                <Button icon={Zap} label="Exit Quick Capture" action={handlers.minimal} selected />
              )}
              <span>{doc.path}</span>
              <small>
                {doc.writer.text.match(/\S+/g)?.length || 0} words · {doc.writer.text.length} chars
              </small>
              <small>{doc.conflict ? 'Conflict' : doc.writer.dirty ? 'Unsaved' : 'Saved'}</small>
              <ZoomControls zoom={zoom} autoFit={autoFit} onChange={changeZoom} />
            </footer>
          </>
        ) : library ? (
          <HomePage
            workspaceName={ws.name}
            files={s.files}
            docs={s.docs}
            library={s.library}
            recentPaths={s.recent}
            homeConfig={home}
            scanFailedCount={job?.failed.length}
            onOpenScanReport={scanReport}
            onNewNote={newNote}
            onOpenFile={openFile}
            onOpenFolderView={(folder) => browse(folder, (p) => p.startsWith(folder + '/'))}
            onOpenTagView={tagView}
            onToggleQuickCapture={() => desktop.capture()}
            onOpenFolderDialog={run(handlers.folder)}
            onUpdateHome={(notesHome) => {
              setHome(notesHome)
              desktop.profile.saveDirect({ notesHome }).catch(fail)
            }}
            onOpenStartupSettings={() => show({ startup: true, title: 'Startup settings' })}
          />
        ) : (
          <div className="welcome">
            <FolderOpen />
            <h1>{ws?.name || 'Open your notes'}</h1>
            {ws?.single && <button onClick={() => openFile(ws.single)}>Reopen file</button>}
            <div>{actions}</div>
          </div>
        )}
      </section>
      {details && markdown && library && !focus && !minimal && (
        <Inspector
          doc={doc}
          state={s}
          desktop={desktop}
          onJumpHeading={jump}
          onOpenFile={openFile}
          onBookmark={(key) => run(() => bookmark(key))()}
          onPairFolder={run(pair)}
          onClose={() => setDetails(false)}
        />
      )}
      {modal?.scan && job ? (
        <FolderScanModal
          job={job}
          prefs={progress}
          elapsedMs={elapsed}
          completionElapsedMs={completed}
          onPauseToggle={() => {
            job.paused = !job.paused
            refresh()
          }}
          onCancel={() => {
            job.cancel()
            refresh()
          }}
          onBackground={close}
          onFinish={close}
          onRetryFailed={() => scan(job.failed)}
        />
      ) : modal?.palette ? (
        <CommandPalette commands={commands} onRun={invoke} onClose={close} quickCapture={minimal} />
      ) : modal?.quick ? (
        <QuickOpen
          files={[...s.files.values()]}
          docs={s.docs}
          recentPaths={s.recent}
          openPaths={s.tabs.map((t) => t.path)}
          pins={s.library.pins}
          onOpen={(p) => {
            close()
            openFile(p)
          }}
          onClose={close}
        />
      ) : modal?.link ? (
        <LinkDialog
          initialTab={modal.link}
          files={noteFiles()}
          docs={s.docs}
          onClose={close}
          onInsertWeb={(url) => {
            close()
            insert(doc.view, '[', '](<' + url + '>)')
          }}
          onInsertInternal={(path) => {
            close()
            insertWiki(doc, path)
          }}
        />
      ) : (
        modal && (
          <Modal title={modal.title} close={close}>
            {modal.startup ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  const form = e.currentTarget.elements
                  const notesStartup = {
                    mode: form.mode.value,
                    pages: form.pages.value
                      .split('\n')
                      .map((p) => p.trim())
                      .filter(Boolean),
                  }
                  desktop.profile.saveDirect({ notesStartup }).then(close).catch(fail)
                }}
              >
                <select name="mode" defaultValue={prefs.notesStartup?.mode}>
                  <option value="home">Open Home</option>
                  <option value="continue">Continue where you left off</option>
                  <option value="specific">Open specific pages</option>
                </select>
                <textarea
                  name="pages"
                  aria-label="Relative paths, one per line"
                  placeholder="One path per line"
                  defaultValue={prefs.notesStartup?.pages?.join('\n')}
                />
                <button>Save</button>
              </form>
            ) : modal.value !== undefined ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  const path = e.target.elements.path.value
                  close()
                  run(() => modal.fn(path))()
                }}
              >
                <input
                  name="path"
                  defaultValue={modal.value}
                  required
                  autoFocus
                  placeholder="Relative path"
                />
                <button type="submit">Confirm</button>
              </form>
            ) : (
              <>
                {modal.text != null && (
                  <div className="comparison">
                    <pre>{modal.text}</pre>
                    {modal.other != null && <pre>{modal.other}</pre>}
                  </div>
                )}
                {modal.text == null && modal.items?.length === 0 && <p>No entries yet.</p>}
                {modal.items?.map(([label, fn], i) => (
                  <button
                    key={i}
                    onClick={() => {
                      close()
                      run(fn)()
                    }}
                  >
                    {label}
                  </button>
                ))}
              </>
            )}
          </Modal>
        )
      )}
    </main>
  )
}
export function mount(desktop) {
  createRoot(document.getElementById('notes-root')).render(<App desktop={desktop} />)
}
