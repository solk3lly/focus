import {Reading,exportPDF} from './preview.jsx'
import {Home,Details,follow,markdownImage,related} from './library.jsx'
import {indexEntries,record} from './index.mjs'
import {renamePlan,searchNote} from '../ui/notes/links.mjs'
import {parseMarkdown} from './markdown.mjs'
import {attachContext,openDailyNote} from './context.mjs'
import { useState, useRef, useEffect, useReducer } from 'react'
import { createRoot } from 'react-dom/client'
import {
  FolderOpen,
  FileText,
  FolderPlus,
  Plus,
  PanelLeft,
  Columns2,
  Maximize2,
  Minimize2,
  Settings,
  Trash2,
  Save,
  History,
  RefreshCw,
  MoreHorizontal,
  Folder,
  ChevronRight,
  ChevronDown,
  X,
  ArrowUpRight,
  Command,
  Pause,
  Play,
  Square,
  TriangleAlert,
  Check,
  Copy,
} from 'lucide-react'
import { Toolbar, Editor } from './editor.jsx'
import { Progress, defaults } from './progress.jsx'
import { documentWriter } from '../ui/notes/documents.mjs'
import { command, chooseFolder, chooseFile, readNote, saveNote } from '../ui/notes/files.mjs'
import { folderJob, percent } from '../ui/notes/folder-job.mjs'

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
function ScanReport({ job, prefs, refresh, retry, close }) {
  const [filter, set] = useState('all')
  const done = ['partial', 'done', 'cancelled'].includes(job.phase)
  const p = { ...defaults, ...prefs }
  const rate = job.processed / Math.max(0.01, (performance.now() - job.started - job.waited) / 1000)
  const rows = [
    ...job.failed.map((path) => ['Failed', path]),
    ...job.skipped.map((path) => ['Skipped', path]),
  ].filter(([kind]) => filter === 'all' || kind === filter)
  return (
    <Modal title="Open Folder" close={close}>
      <p role="status">
        {job.paused
          ? 'Paused'
          : job.phase === 'discover'
            ? 'Discovering files'
            : job.phase === 'index'
              ? 'Reading file list'
              : job.phase}{' '}
        · {job.found} found{p.percent && job.total != null ? ' · ' + percent(job) + '%' : ''}
      </p>
      <Progress prefs={p} value={percent(job)} paused={job.paused || done} />
      <p>
        {job.processed} checked · {job.failed.length} failed · {job.skipped.length} skipped
      </p>
      {!done && (
        <small>
          {p.file && job.current} {p.rate && rate > 0 && Math.round(rate) + ' files/s'}{' '}
          {p.eta &&
            job.processed >= 64 &&
            rate > 0 &&
            Math.ceil((job.total - job.processed) / rate) + ' s left'}
        </small>
      )}
      <div className="tools">
        {!done && (
          <>
            <Button
              label={job.paused ? 'Resume' : 'Pause'}
              show
              icon={job.paused ? Play : Pause}
              action={() => {
                job.paused = !job.paused
                refresh()
              }}
            />
            <Button
              icon={Square}
              label="Cancel scan"
              show
              action={() => {
                job.cancel()
                job.paused = false
                refresh()
              }}
            />
          </>
        )}
        {job.failed.length > 0 && done && <button onClick={() => retry(job.failed)}>Retry failed</button>}
        {job.phase === 'cancelled' && <button onClick={() => retry()}>Rescan</button>}
        <button onClick={close}>{done ? 'Done' : 'Minimize'}</button>
      </div>
      {!!(job.skipped.length + job.failed.length) && (
        <>
          <select aria-label="Filter report" value={filter} onChange={(e) => set(e.target.value)}>
            {['all', 'Skipped', 'Failed'].map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
          <button
            onClick={() =>
              navigator.clipboard
                .writeText(rows.map((r) => r.join(' · ')).join('\n'))
                .catch(() => window.alert('Clipboard unavailable'))
            }
          >
            <Copy />
            Copy report
          </button>
          <div className="report">
            {rows.map(([kind, path], i) => (
              <div key={i}>
                {kind} · {path || '.'} ·{' '}
                {kind === 'Failed' ? 'Unable to read' : 'Hidden, unsupported or link'}
              </div>
            ))}
          </div>
        </>
      )}
    </Modal>
  )
}
function App({ desktop }) {
  const [, refresh] = useReducer((n) => n + 1, 0)
  const s = useRef({
    docs:new Map(),library:{},tabs: [],
    files: new Map(),
    hidden: new Set(),
    busy: false,
    job: null,
    workspace: null,
  }).current
  const [mode,setMode]=useState('Source')
  const [details,setDetails]=useState(false)
  const [modal, show] = useState(null)
  const [sidebar, setSidebar] = useState(window.innerWidth > 760)
  const [split, setSplit] = useState(false)
  const [focus, setFocus] = useState(false)
  const [error, setError] = useState('')
  const [recent, setRecent] = useState([])
  const [limit,setLimit]=useState(200)
  const [query, search] = useState('')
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
  function ask(title, value, fn) {
    show({ title, value, fn })
  }
  async function scan(retry, quiet = false) {
    const space = s.workspace
    if (!space || space.single) return
    s.job?.cancel()
    const j = folderJob(space.id, String((s.serial = (s.serial || 0) + 1)))
    // Periodically re-read content even when the filesystem preserved its timestamp and size.
    j.refresh=!quiet||!!retry||s.serial%5===0
    Object.assign(j, { started: performance.now(), waited: 0 })
    s.job = j
    if (!retry) s.files = new Map()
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
        for (const entry of page.entries) s.files.set(entry.path, entry)
        refresh()
        const paths=page.entries.filter(e=>!e.dir).map(e=>e.path)
        if(paths.length){
          j.phase='index'
          await indexEntries(s,j,paths,refresh)
          if(j!==s.job||j.phase==='cancelled')return
        }
        if (page.phase === 'done') {
          if(!retry)for(const p of s.docs.keys())if(!s.files.has(p))s.docs.delete(p)
          s.graph=null
          j.phase=j.failed.length?'partial':'done'
          refresh()
          if(s.intent)await incoming()
          break
        }
        start = false
        await sleep(10)
      }
    } catch (e) {
      if (j === s.job) {
        j.phase = 'partial'
        fail(e)
      }
    }
  }
  async function flush(d) {
    clearTimeout(d.autosave)
    if (d.conflict) {
      activate(d)
      throw Error('Resolve the change in ' + d.path + ' first.')
    }
    try {
      await d.drafts?.catch(() => {})
      await d.writer.flush()
      d.error = ''
      if(d.images)for(const path of d.images)if(d.writer.text.includes(markdownImage(d,path))){
         await command('image-linked',{id:d.handle.id,path})
         d.images.delete(path)
      }
    } catch (e) {
      d.error = message(e)
      if (d.error.includes('conflict')) d.conflict = true
      s.active = d
      throw e
    } finally {
      refresh()
    }
  }
  async function flushAll() {
    try {
      for (const d of s.tabs) await flush(d)
      return !s.tabs.some((d) => d.writer.dirty)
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
      .then(() => {
        if (seq === d.seq && d.writer.dirty)
          return command('draft', { ...d.handle, text: d.writer.source(), revision: d.writer.revision })
      })
    d.drafts.catch(fail)
    d.autosave = setTimeout(() => flush(d).catch(fail), 800)
    refresh()
  }
  function activate(d) {
    s.active = d
    if (window.innerWidth <= 760) setSidebar(false)
    refresh()
  }
  function remove(d) {
    clearTimeout(d.autosave)
    s.tabs = s.tabs.filter((t) => t !== d)
    if (s.active === d) s.active = s.tabs.at(-1)
    refresh()
  }
  async function open(path, replace = null, recovery = false) {
    const found = s.tabs.find((t) => t.path === path)
    if (found && !replace) return activate(found)
    const handle = { id: s.workspace.id, path }
    let data
    try {
      data = await readNote(handle)
    } catch (error) {
      if (recovery) {
        data = { text: '', revision: null, draft: await command('recover', handle) }
      } else {
        const text = await command('preview', handle)
        show({ title: 'Read-only preview · first 64 KiB', text: message(error) + '\n\n' + text, items: [] })
        return
      }
    }
    if (s.workspace.id !== handle.id) return
    const d = { handle, path, states: [], compartments: [], scroll: [], views: new Set(), stamp: null }
    d.writer = documentWriter(
      data.text,
      data.revision,
      async (text, revision) => {
        const result = await saveNote(handle, text, revision)
        d.stamp = null
        record(s,path,text,result.revision)
        return result.revision
      },
      data.draft?.text,
    )
    if(data.revision)record(s,path,data.text,data.revision)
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
      activate(d)
    }
    if (data.draft && (data.draft.text !== data.text || data.revision === null)) {
      d.conflict = data.revision === null || data.draft.revision !== data.revision
      d.error = 'Recovered draft · Compare or save to keep your changes.'
    }
  }
  async function choose(mode, index) {
    if (!(await flushAll())) return
    const next = await (mode === 'folder'
      ? index == null
        ? chooseFolder()
        : command('folder', { recent: index })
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
    setLimit(200)
    s.docs.clear()
    s.graph=null
    setDetails(false)
    s.library=next.single?{}:await op('library')
    next.paired=!!(await desktop.bridge('current'))?.paired
    s.files = new Map()
    s.hidden.clear()
    command('recent').then(setRecent).catch(fail)
    search('')
    close()
    setSidebar(true)
    setFocus(false)
    if (next.single) {
      s.files.set(next.single, { path: next.single })
      await open(next.single)
    } else void scan(null,!!s.intent)
  }
  function create(dir = false) {
    ask(dir ? 'New folder' : 'New note', dir ? '' : 'Note '+new Date().toISOString().slice(0,19).replace(/[T:]/g,'-')+'.md', async (path) => {
      if (!dir && !/\.md$|\.markdown$/i.test(path)) path += '.md'
      await op(dir ? 'mkdir' : 'create', path)
      s.files.set(path, { path, dir })
      if (!dir) await open(path)
    })
  }
  async function mutate(path, to) {
    if (!(await flushAll())) return
    if(to){
      if(s.job?.phase!=='done')throw Error('Complete the folder scan before renaming.')
      const edits=renamePlan(s.docs,path,to).map(({before,...e})=>e)
      return show({title:'Move to '+to,text:edits.map(e=>e.path).join('\n')||'No links to update',items:[
        ['Move and update '+edits.length+' linked files',()=>finishRename(()=>op('rename',path,{to,edits}))]
      ]})
    }
    if(s.library.resume)throw Error('Resume the pending rename first.')
    await op('trash',path)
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
    edit(d,0,d.writer.text.length,text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n'))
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
            ask('Save draft as', 'Copy.md', async (path) => {
              await op('create', path, { text: doc.writer.source() })
              await op('discard', doc.path)
              remove(doc)
              s.files.set(path, { path })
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
        if (d.conflict || d.writer.dirty) continue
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
  const library=!!ws&&!ws.single
  const quick=()=>{search('');show({quick:true,title:'Quick Open'})}
  async function bookmark(key){
    const list=s.library[key]||[]
    const data={...s.library,[key]:list.includes(doc.path)?list.filter(p=>p!==doc.path):[...list,doc.path]}
    s.library=await op('library','',{data})
  }
  async function pair(){
    if(!desktop.owner())throw Error('Sign in to pair a folder')
    if(!confirm('Link this folder to the signed-in study account on this device?'))return false
    await desktop.bridge('pair',{id:s.workspace.id})
    s.workspace.paired=true
    refresh()
    return true
  }
  async function daily(){
    const path=openDailyNote(Date.now(),desktop.profile.values)
    await op('ensure',path,{text:'# '+fileName(path).slice(0,-3)+'\n\n'})
    s.files.set(path,{path});await open(path);setDetails(true);setSidebar(true)
  }
  async function jump(pos){
    if(mode==='Reading')setMode('Source')
    await sleep(32)
    const v=s.active?.view
    if(v){v.dispatch({selection:{anchor:Math.min(pos,v.state.doc.length)},scrollIntoView:true});v.focus()}
  }
  async function go(path,heading){
    await open(path)
    if(heading&&s.active?.path===path){
      const h=parseMarkdown(s.active.writer.text,{indexOnly:true}).outline.find(h=>h.title.toLowerCase().replaceAll(' ','-')===heading.toLowerCase().replaceAll(' ','-'))
      if(h)await jump(h.from)
      else throw Error('Heading not found')
    }
  }
  function edit(d,from,to,insert){
    if(d.view)d.view.dispatch({changes:{from,to,insert}})
    else{d.writer.change(from,to,insert);changed(d)}
  }
  function clickNote(event){
    const target=event.target
    if(target.matches('input[type=checkbox]')&&target.closest('[data-task]')){
      const pos=Number(target.closest('[data-task]').dataset.task)
      if(/[ xX]/.test(doc.writer.text[pos]))edit(doc,pos,pos+1,target.checked?'x':' ')
      return
    }
    const anchor=target.closest('a')
    if(!anchor)return
    event.preventDefault()
    const {wiki,link,external}=anchor.dataset
    if(external){if(confirm('Open this external link?\n'+external))desktop.openExternal(external).catch(fail);return}
    if(!wiki&&!link){
      const id=anchor.getAttribute('href')?.slice(1)
      if(id)anchor.closest('.md-body')?.querySelector('#'+CSS.escape(id))?.scrollIntoView()
      return
    }
    run(async()=>{
      const target=wiki||link
      const heading=decodeURIComponent(target.split('#')[1]||'')
      const r=follow(s,target,!!wiki)
      if(r.status==='resolved')return go(r.candidates[0],heading)
      if(r.status==='ambiguous')return show({title:'Choose a matching note',items:r.candidates.map(p=>[p,()=>go(p,heading)])})
      throw Error('Link not found · '+target)
    })()
  }
  function insertImage(d,path,v){
    if(!v||!d.views.has(v))throw Error('Recover the attachment from Commands')
    const {from,to}=v.state.selection.main
    v.dispatch({changes:{from,to,insert:markdownImage(d,path)}})
    d.images??=new Set()
    d.images.add(path)
  }
  const paste=(file,v)=>run(async()=>{
    if(!library)throw Error('Open a folder to paste images')
    if(file.size>16*1024*1024)throw Error('Image exceeds 16 MiB')
    const data=await new Promise((resolve,reject)=>{
      const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=reject;reader.readAsDataURL(file)
    })
    const path=await op('paste','',{data})
    insertImage(doc,path,v)
  })()
  async function addLink(refs,d){
    if(!s.workspace.paired&&!await pair())return
    try{
      const source=attachContext(d.writer.text,refs,crypto.randomUUID())
      show({title:'Review metadata · '+d.path,text:source,other:d.writer.text,items:[['Apply links',async()=>{
        if(!s.tabs.includes(d))throw Error('Reopen this note')
        const next=attachContext(d.writer.text,refs,parseMarkdown(source,{indexOnly:true}).meta.dotdash_id)
        if(next!==source)throw Error('Note changed. Review links again.')
        edit(d,0,d.writer.text.length,source);await flush(d);setDetails(true)
      }]]})
    }catch(e){show({title:message(e),items:[['Create linked note',()=>desktop.capture({refs})]]})}
  }
  async function incoming(){
    const intent=s.intent
    if(!intent||!s.workspace||s.workspace.single)return
    if(intent.path){s.intent=null;close();return open(intent.path)}
    if(!s.workspace.paired){if(!await pair()){s.intent=null;return}}
    s.intent=null
    const refs=intent.refs
    show({title:'Related notes',items:[
      ...related(s,refs[0]).map(p=>[p,()=>open(p)]),
      ['New linked note',()=>desktop.capture({refs,title:intent.title})],
      ['Link existing note',()=>show({title:'Choose a note',items:[...s.docs.keys()].map(p=>[p,async()=>{await open(p);if(s.active?.path===p)await addLink(refs,s.active)}])})]
    ]})
  }
  function templates(){
    const list=[...s.docs].filter(([p])=>p.startsWith('Templates/'))
    show({title:'Templates',items:[
      ['Save current note as template',()=>ask('Template name','Template.md',async name=>{
        if(!doc)return
        if(!await op('ensure','Templates/'+name,{text:doc.writer.source()}))throw Error('Template already exists')
        void scan(null,true)
      })],
      ...list.map(([p,d])=>[fileName(p),()=>ask('New note',fileName(p),async path=>{
        await op('create',path,{text:d.text.replaceAll('{{date}}',openDailyNote(Date.now(),prefs).slice(-13,-3)).replaceAll('{{title}}',fileName(path).replace(/\.md$/i,''))})
        s.files.set(path,{path});await open(path)
      })])
    ]})
  }
  async function finishRename(action){
    if(!await flushAll())return
    try{
      const dest=await action()
      for(const d of [...s.tabs])remove(d)
      if(/\.(md|markdown)$/i.test(dest))await open(dest)
    }finally{
      s.library=await op('library')
      if(s.library.resume)for(const d of [...s.tabs])if(!d.writer.dirty)remove(d)
      void scan(null,true)
    }
  }

  function palette() {
    const actions = [
      ['Open Folder', () => choose('folder')],
      ['Open File', () => choose('file')],
      ['Settings', desktop.openSettings],
      ['Quick Capture',()=>desktop.capture()],
    ]
    if (ws && !ws.single)
      actions.push(
        ['Quick Open',quick],['Daily Note',daily],['Templates',templates],['Pair account',pair],
        ['New note', () => create()],
        ['New folder', () => create(true)],
        ['Recover drafts', drafts],
        ['Trash', trash],
      )
    if (doc)
      actions.push(
        ['Save', () => flush(doc)],['Export PDF',()=>exportPDF(doc)],['Outline and backlinks',()=>setDetails(!details)],
        ...(library?[
          ['Recover pasted image',async()=>show({title:'Pending attachments',items:(await op('pending-images')).map(p=>[p,()=>insertImage(doc,p,doc.view)])})],
          ['Link active Focus session',()=>{const refs=desktop.activeRefs();if(!refs.length)throw Error('No active session');return addLink(refs,doc)}]
        ]:[]),
        ['Version history', versions],
        ['Split view', () => setSplit(!split)],
      )
    show({ title: 'Commands', items: actions })
  }
  useEffect(() => {
    document.title = 'Dot & Dash · Open Folder'
    command('recent').then(setRecent).catch(fail)
    desktop.flushNotes = () => !s.busy && flushAll()
    desktop.folderForCapture=async()=>{
       if(s.busy)return null
       const previous=s.workspace
       await choose('folder')
       return s.workspace===previous||s.workspace?.single?null:s.workspace
    }
    desktop.didCapture=async path=>{
      const current=await desktop.bridge('current')
      if(!s.workspace||current?.id!==s.workspace.id)return
      s.workspace.paired=current.paired
      s.files.set(path,{path})
      if(!s.active)await open(path)
      else void scan(null,true)
      refresh()
    }
    const connectNotes=async()=>{
      const current=await desktop.bridge('current')
      if(s.workspace&&current?.id===s.workspace.id)s.workspace.paired=current.paired
      if(desktop.owner()&&!s.intent)s.intent=await desktop.bridge('intent')
      if(s.intent){
        if(!s.workspace||s.workspace.single)setError('Open a folder to view related notes')
        else if(['partial','done'].includes(s.job?.phase))await incoming()
      }
      refresh()
    }
    const init=async()=>{
      const current=await desktop.bridge('current')
      if(current)await enter(current)
      await connectNotes()
    }
    run(init)()
    const study=()=>connectNotes().catch(fail)
    const timer = setInterval(watch, 1800)
    const reconcile=setInterval(()=>{if(!s.busy&&!s.checking&&s.job?.phase==='done'&&!document.querySelector('dialog[open]'))void scan(null,true)},45000)
    const drop = () => run(() => choose('drop'))()
    addEventListener('notes-drop', drop)
    addEventListener('notes-preferences', refresh)
    addEventListener('study-state', study)
    return () => {
      clearInterval(timer);clearInterval(reconcile)
      removeEventListener('notes-drop', drop)
      removeEventListener('notes-preferences', refresh)
      removeEventListener('study-state', study)
    }
  }, [])
  useEffect(() => {
    function key(e) {
      if (modal || document.querySelector('dialog[open]')) return
      if (e.key === 'Escape') {
        setFocus(false)
        return
      }
      if (!(e.ctrlKey || e.metaKey)) return
      const k = e.key.toLowerCase()
      const fn =
        k === 's' && doc
          ? () => flush(doc)
          : k==='k'&&library?quick:k === 'o'
            ? () => choose(e.shiftKey ? 'folder' : 'file')
            : k === 'n' && ws && !ws.single
              ? () => create()
              : k === 'p'
                ? palette
                : null
      if (fn) {
        e.preventDefault()
        run(fn)()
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
  const list = [...s.files.values()].sort((a, b) => a.path.localeCompare(b.path))
  const visible = list.filter((e) =>
    query
      ? !e.dir&&searchNote(e.path,s.docs.get(e.path),query,modal?.quick)
      : !e.path
          .split('/')
          .slice(0, -1)
          .some((_, i) =>
            s.hidden.has(
              e.path
                .split('/')
                .slice(0, i + 1)
                .join('/'),
            ),
          ),
  )
  return (
    <main className={'notes' + (focus ? ' focused' : '')} aria-busy={s.busy}>
      {sidebar && !focus && (
        <aside className="notes-side">
          <header>
            <project-switcher project="dot-dash" />
            <Button icon={PanelLeft} label="Hide sidebar" action={() => setSidebar(false)} />
          </header>
          <div className="launch">
            {actions}
            {library&&<div className="tools"><button onClick={()=>{s.active=null;refresh()}}>Home</button><button onClick={run(daily)}>Daily</button><button onClick={quick}>Quick Open</button></div>}
            {recent.length > 0 && (
              <button
                onClick={() =>
                  show({
                    title: 'Recent folders',
                    items: recent.map((name, i) => [name, () => choose('folder', i)]),
                  })
                }
              >
                <History />
                Recent folders
              </button>
            )}
          </div>
          {ws && (
            <>
              <header>
                <strong>{ws.name}</strong>
                {!ws.single && (
                  <>
                    <Button icon={Plus} label="New note" action={() => create()} />
                    <Button icon={FolderPlus} label="New folder" action={() => create(true)} />
                    <Button icon={RefreshCw} label="Rescan" action={() => scan()} />
                  </>
                )}
              </header>
              <input
                type="search"
                placeholder="Search notes and tags"
                value={query}
                onChange={(e) => {setDetails(false);search(e.target.value)}}
              />
              {query&&job?.phase!=='done'&&<small role="status">Partial search results · {s.docs.size} indexed</small>}
            </>
          )}
          {details&&doc&&library?<Details key={doc.path} doc={doc} desktop={desktop} s={s} jump={jump} pair={run(pair)} bookmark={k=>run(()=>bookmark(k))()} open={p=>run(()=>open(p))()}/>:<div className="tree">
            {visible.slice(0,limit).map(({ path, dir }) => (
              <div
                className={doc?.path === path ? 'selected' : ''}
                key={path}
                style={{ paddingLeft: Math.min(60, (path.split('/').length - 1) * 13) }}
              >
                <button
                  title={path}
                  onClick={run(() => {
                    if (!dir) return open(path)
                    if (s.hidden.has(path)) s.hidden.delete(path)
                    else s.hidden.add(path)
                    refresh()
                  })}
                >
                  {dir ? s.hidden.has(path) ? <ChevronRight /> : <ChevronDown /> : <FileText />}
                  <span>{query ? path : fileName(path)}</span>
                </button>
                {!ws.single && (
                  <Button icon={MoreHorizontal} label={'Options · ' + path} action={() => menu(path)} />
                )}
              </div>
            ))}
            {visible.length>limit&&<button onClick={()=>setLimit(limit+200)}>Show more · {visible.length-limit}</button>}
          </div>}
          {job && (
            <button className="mini" onClick={() => show({ scan: true })}>
              <span>
                {job.paused ? 'Paused' : job.phase === 'done' ? 'Folder report' : job.phase} · {job.found}{' '}
                files {progress.percent && job.total != null && percent(job) + '%'}
              </span>
              <Progress
                prefs={progress}
                value={percent(job)}
                paused={job.paused || (job.phase !== 'index' && job.phase !== 'discover')}
              />
            </button>
          )}
          {ws && !ws.single && <Button icon={History} label="Recover drafts" show action={run(drafts)} />}
          {ws && !ws.single && <Button icon={Trash2} label="Trash" show action={run(trash)} />}
          <Button icon={Settings} label="Settings" show action={desktop.openSettings} />
        </aside>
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
          <div className="tabs">
            {s.tabs.map((t) => (
              <div key={t.path} className={doc === t ? 'selected' : ''}>
                <button onClick={() => activate(t)}>
                  {t.writer.dirty ? '● ' : ''}
                  {fileName(t.path)}
                </button>
                <Button
                  icon={X}
                  label={'Close ' + t.path}
                  action={run(async () => {
                    await flush(t)
                    remove(t)
                  })}
                />
              </div>
            ))}
          </div>
          <odd-timer />
          <Button icon={Command} label="Commands" action={palette} />
          <Button icon={focus ? Minimize2 : Maximize2} label="Focus mode" action={() => setFocus(!focus)} />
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
        {s.library.resume&&<div className="notice">Rename interrupted<button onClick={run(()=>finishRename(()=>op('resume-rename')))}>Resume rename</button></div>}
        {error && (
          <div className="notice" role="alert">
            {error}
            <button onClick={() => setError('')}>Dismiss</button>
          </div>
        )}
        {doc ? (
          <>
            <header className="edit-tools">
              <div className="tools"><select aria-label="Editor mode" value={mode} onChange={e=>setMode(e.target.value)}>{['Source','Live Preview','Reading'].map(m=><option key={m}>{m}</option>)}</select>
              {mode!=='Reading'&&<Toolbar active={doc} />}</div>
              <div className="tools"><button onClick={run(()=>exportPDF(doc))}>PDF</button>
              {library&&<button onClick={()=>{setSidebar(true);setDetails(!details)}}>Links</button>}</div>
              <div className="tools">
                <Button icon={History} label="Version history" action={run(versions)} />
                <Button
                  icon={Columns2}
                  label="Split View"
                  selected={split}
                  action={() => setSplit(!split)}
                />
                <Button icon={Save} label="Save" action={run(() => flush(doc))} />
              </div>
            </header>
            {(doc.conflict || doc.error) && (
              <div className="notice" role="alert">
                <TriangleAlert />
                {doc.error || 'File changed externally'} <button onClick={run(compare)}>Compare</button>
              </div>
            )}
            <div className="panes" onClick={clickNote}>
              {[0, ...(split ? [1] : [])].map((slot) => (
                mode==='Reading'?<Reading key={slot} doc={doc}/>:<Editor
                  paste={paste} live={mode==='Live Preview'}
                  key={slot}
                  doc={doc}
                  slot={slot}
                  changed={changed}
                  wrap={prefs.notesWrap ?? true}
                  font={prefs.notesFontSize || 16}
                />
              ))}
            </div>
            <footer>
              <span>{doc.path}</span>
              <small>Markdown · {mode}</small>
              <small>{doc.conflict ? 'Conflict' : doc.writer.dirty ? 'Unsaved' : 'Saved'}</small>
            </footer>
          </>
        ) : (
          library?<Home s={s} open={p=>run(()=>open(p))()} daily={run(daily)} quick={quick} inbox={()=>desktop.capture()}/>:<div className="welcome">
            <div className="symbol">
              <FolderOpen />
            </div>
            <h1>{ws ? ws.name : 'Open your notes'}</h1>
            <p>
              {ws
                ? 'Select a Markdown file from the sidebar or create a new one.'
                : 'Choose a folder or drop it here. Your Markdown files stay where they are.'}
            </p>
            <div>
              {ws && !ws.single ? (
                <Button icon={Plus} label="New note" show action={() => create()} />
              ) : (
                actions
              )}
            </div>
            <small>Ctrl + Shift + O &nbsp; Open Folder</small>
          </div>
        )}
      </section>
      {modal?.scan && job ? (
        <ScanReport job={job} refresh={refresh} prefs={progress} retry={(r) => scan(r)} close={close} />
      ) : (
        modal && (
          <Modal title={modal.title} close={close}>
            {modal.quick?<><input autoFocus placeholder="Find a note" value={query} onChange={e=>search(e.target.value)}/>{visible.filter(e=>!e.dir).slice(0,80).map(e=><button key={e.path} onClick={()=>{close();search('');run(()=>open(e.path))()}}>{e.path}</button>)}</>:modal.value !== undefined ? (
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
