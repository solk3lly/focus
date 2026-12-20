import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {cpSync, existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {parseMarkdown,withPrintPreview} from '../src-tauri/notes-ui/markdown.mjs'
import * as context from '../src-tauri/notes-ui/context.mjs'
import {documentWriter} from '../src-tauri/ui/notes/documents.mjs'
import * as links from '../src-tauri/ui/notes/links.mjs'
const {buildGraph,renamePlan,resolveLink}=links
import {encodeProfile,decodeProfile} from '../src-tauri/ui/profile.mjs'
import {planMigration,stageMigration,verifyMigration} from '../scripts/migrate-dot-dash.mjs'
import {projectHost} from '../src-tauri/ui/project-host.mjs'
import {desktopFetch} from '../src-tauri/ui/transport.mjs'
import * as integration from '../src-tauri/ui/integration.mjs'

function sandbox(t) {
  const dir=mkdtempSync(join(tmpdir(),'pondasi-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return dir
}
const hash=s=>createHash('sha256').update(s).digest('hex')
const reader={kind:'reader',materialId:'sets',page:3}
const session={kind:'session',id:'s1'}
const row=text=>({text,...parseMarkdown(text,{indexOnly:true})})

test('Reader selection is scoped to its article and account, consumed once and never sent in a study request',async()=>{
  const events={},captures=[],alerts=[]
  const article={isConnected:true,contains:()=>true}
  const element={closest:s=>s==='.reading-body'?article:{id:'force'}}
  const selection={anchorNode:{parentElement:element},focusNode:{},toString:()=>'Only this paragraph'}
  const view={addEventListener:(name,fn)=>{events[name]=fn},getSelection:()=>selection}
  let owner='one'
  const desktop={owner:()=>owner,capture:async data=>captures.push(data),bridge:()=>assert.fail('unexpected IPC')}
  const button={dataset:{ddKind:'reader',ddTitle:'Mechanics',ddPage:'87',ddId:'physics'},
    hasAttribute:()=>true,closest:()=>({querySelector:()=>article})}
  const click=()=>events.click({target:{closest:()=>button},preventDefault(){}})
  integration.connectReader(desktop,view,message=>alerts.push(message))
  events.selectionchange()
  await Promise.all([click(),click()])
  await click()
  assert.deepEqual(captures,[{body:'Only this paragraph',title:'Mechanics',refs:[{kind:'reader',materialId:'physics',page:87,anchorId:'force'}]}])
  events.selectionchange()
  owner='two'
  await click()
  assert.equal(captures.length,1)
  assert.equal(alerts.length,2)
})

test('Quick Capture keeps its key across a lost acknowledgement, single-flights duplicate saves and restores a hidden window',async()=>{
  let owner='one',stored=null,attempts=0,closed=0,hidden=0
  const files=new Map(),draft={key:'op',refs:[session,reader],title:'Physics',body:'Only once'}
  const desktop={owner:()=>owner,returnToTray:()=>{hidden++},bridge:async(op,data)=>{
    assert.equal(data.owner,'one')
    if(op==='capture-draft'){stored=data.data;return}
    if(op==='capture'){
      attempts++
      if(files.has(data.key))assert.equal(data.text,files.get(data.key))
      files.set(data.key,data.text)
      if(attempts===1)throw Error('Lost acknowledgement')
      return 'Inbox/op.md'
    }
    assert.fail(op)
  }}
  const save=context.captureSession(desktop,'one',true,()=>closed++)
  const folder={id:'w',paired:true}
  await assert.rejects(save.commit(draft,null),/folder/i)
  assert.equal(stored.key,'op')
  await assert.rejects(save.commit(draft,folder),/Lost acknowledgement/)
  assert.deepEqual(stored,draft)
  assert.equal(closed,0)
  await Promise.all([save.commit(stored,folder),save.commit(stored,folder)])
  assert.equal(stored,null)
  assert.equal(attempts,2)
  assert.equal(files.size,1)
  assert.equal(hidden,1)
  assert.equal(closed,1)
  const next=context.captureSession(desktop,'one',false,()=>closed++)
  owner='two'
  await assert.rejects(next.commit(draft,folder),/Account/)
  assert.equal(attempts,2)
})
test('search includes YAML tags and Unicode equivalents; Quick Open is limited to paths',()=>{
  const d=row('---\ntags: [Résumé, 数]\n---\nMomentum')
  assert.equal(links.searchNote('Topic.md',d,'#re\u0301sume\u0301'),true)
  assert.equal(links.searchNote('Topic.md',d,'#数'),true)
  assert.equal(links.searchNote('Topic.md',d,'MOMENTUM'),true)
  assert.equal(links.searchNote('Topic.md',d,'momentum',true),false)
  assert.equal(links.searchNote('Topic.md',undefined,'topic',true),true)
})
test('sign-in during capture permits closing without touching a different account’s draft',async()=>{
  let owner='',closed=0
  const writes=[]
  const desktop={owner:()=>owner,bridge:async(op,payload)=>writes.push([op,payload.owner,payload.data])}
  const draft={body:'offline draft'}
  const dialog=context.captureSession(desktop,owner,false,()=>closed++)
  await dialog.remember(draft)
  owner='signed-in'
  await dialog.leave(draft)
  assert.equal(closed,1)
  assert.deepEqual(writes,[['capture-draft','',draft]])
})
test('civil Monday includes pre-05:00 sessions from Sunday’s study week, counting overlapping rows once',async()=>{
  const {connectStudy}=await import('../src-tauri/ui/notes/context.mjs')
  const profile={values:{timeZone:'Asia/Jakarta',dayStartHour:5,dailyCalendar:true}}
  const start=Date.parse('2026-03-09T04:30:00+07:00')
  const early={id:'early',segments:[[start,start+60000]]}
  const across={id:'across',segments:[[start+1740000,start+1860000]]}
  const desktop={owner:()=>'one',profile,bridge:async()=>({id:'w',paired:true}),
    loadStudyDay:async day=>({snapshot:{studyDays:[],sessions:day==='2026-03-08'?[early,across]:[across]}})}
  connectStudy(desktop)
  const day=context.openDailyNote(start,profile.values).slice(-13,-3)
  assert.equal(day,'2026-03-09')
  const summary=await desktop.studySummary(day,[])
  assert.equal(summary.seconds,180)
  assert.deepEqual(summary.daySessions.sort(),['across','early'])
  assert.equal(summary.count,2)
})
test('an intact 17 MiB multipart document blocks cutover before staging a preview-only note',t=>{
  const part='x'.repeat(1024*1024),key=hash(part)
  const data={workspaces:[{id:'w',owner:'one',parts:{[key]:part},
    notes:[{id:'big',title:'Large',parts:{chunks:Array(17).fill(key),bytes:17*part.length}}]}]}
  const root=join(sandbox(t),'stage')
  assert.match(planMigration(data).failures.join(' '),/16 MiB/)
  assert.throws(()=>stageMigration(data,root))
  assert.equal(existsSync(root),false)
})
test('stale index replies cannot replace a more recent local save or repopulate a closed folder',async()=>{
  const {indexEntries}=await import('../src-tauri/notes-ui/index.mjs')
  const job={workspaceId:'w',phase:'index',failed:[],refresh:true}
  const s={job,docs:new Map([['a.md',row('old')]])}
  await indexEntries(s,job,['a.md'],()=>{},async(op,args)=>{
    assert.equal(args.refresh,true)
    s.docs.set('a.md',row('user edit'))
    return [{path:'a.md',text:'disk snapshot'}]
  })
  assert.equal(s.docs.get('a.md').text,'user edit')
  await indexEntries(s,job,['b.md'],()=>{},async()=>{
    s.job=null
    s.docs.clear()
    return [{path:'b.md',text:'wrong folder'}]
  })
  assert.equal(s.docs.size,0)
})

test('desktop links select the correct study day, timer, topic and Reader page via the shared switcher',async()=>{
  const {connectStudy}=await import('../src-tauri/ui/notes/context.mjs')
  const destinations=[],requests=[]
  const host=projectHost(async()=>({user:'a'}),async()=>true,path=>destinations.push(path))
  await host.retry()
  let owner='a',paired=true,change=false,active
  const started=Date.parse('2026-03-11T04:59:00+07:00')
  const desktop={owner:()=>owner,profile:{values:{timeZone:'Asia/Jakarta',dayStartHour:5}},
    bridge:async()=>({id:'folder',paired}),switchProject:host.switchProject,sharedActive:()=>active}
  const transport=desktopFetch(async(_, {request})=>{
    requests.push(request)
    if(change)owner='b'
    return {status:200,body:[{id:'s1',started}]}
  },()=>assert.fail('web request'),new URL('tauri://localhost/dot-dash/'),()=>null)
  connectStudy(desktop,transport)
  await desktop.followReference(session)
  assert.equal(requests[0].path,'/api/data/study_sessions?id=eq.s1')
  assert.equal(destinations.pop(),'/focus/?day=2026-03-10&linkedSession=s1#calendar')
  active={id:'s1',topicId:'motion'}
  await desktop.followReference(session)
  assert.equal(destinations.pop(),'/focus/#timer')
  await desktop.followReference({kind:'topic',id:'motion'})
  assert.equal(destinations.pop(),'/?view=pustaka&topic=motion')
  await desktop.followReference({...reader,anchorId:'force'})
  assert.equal(destinations.pop(),'/?view=materi/baca/sets&page=3#force')
  await desktop.followReference({...reader,anchorId:'bad anchor'})
  assert.equal(destinations.pop(),'/?view=materi/baca/sets&page=3')
  paired=false
  assert.equal(await desktop.followReference(reader),false)
  paired=true;active=null;change=true
  assert.equal(await desktop.followReference(session),false)
  assert.deepEqual(destinations,[])
})
test('daily summary excludes adjacent days, deleted topics, stale responses and pending projections',async()=>{
  const {connectStudy}=await import('../src-tauri/ui/notes/context.mjs')
  const start=Date.parse('2026-03-11T05:00:00+07:00')
  const desktop={owner:()=>'a',bridge:async()=>({id:'w',paired:true}),profile:{values:{timeZone:'Asia/Jakarta',dayStartHour:5}},
    loadStudyDay:async()=>({snapshot:{studyDays:[],sessions:[
      {id:'s1',segments:[[start-60000,start+120000]]},{id:'prev',segments:[[start-120000,start-60000]]}
    ]}})}
  connectStudy(desktop,async path=>{
    assert.equal(path,'/api/data/odd_library_workspaces')
    return Response.json([{data:{topics:[{id:'gone',archived:true},{id:'motion'}]}}])
  })
  const summary=await desktop.studySummary('2026-03-11',[{kind:'topic',id:'gone'}])
  assert.deepEqual(summary.daySessions,['s1'])
  assert.equal(summary.seconds,120)
  assert.equal(summary.count,1)
  assert.deepEqual(summary.topics,['motion'])
  desktop.profile.pendingStudy=true
  await assert.rejects(desktop.studySummary('2026-03-11',[]))
  desktop.profile.pendingStudy=false
  desktop.loadStudyDay=async()=>{throw Error('offline')}
  await assert.rejects(desktop.studySummary('2026-03-11',[]),/offline/)
})

test('adding context preserves BOM, mixed body endings, YAML comments and distinct anchors on one page',()=>{
  const body='Body  \r\nNext\n'
  const source='\ufeff---\r\n# keep\r\ntitle: Demo\r\n---\r\n'+body
  const refs=['first','second','first'].map(anchorId=>({...reader,anchorId}))
  const next=context.attachContext(source,refs,'one')
  assert.ok(next.startsWith('\ufeff---\r\n# keep\r\n'))
  assert.ok(next.endsWith('---\r\n'+body))
  assert.deepEqual(row(next).meta.focus_links,refs.slice(0,2))
  assert.equal(context.attachContext(next,refs,'two'),next)
  assert.equal(context.matches(refs[1],reader),true)
})
test('unsafe YAML, invalid IDs and malformed reference arrays require a new linked note',()=>{
  for(const yaml of ['dotdash_id: []','focus_links: [null]','focus_links: [{kind: session}]','focus_links: [{kind: reader, materialId: sets, page: -1}]']){
    assert.throws(()=>context.attachContext(`---\n${yaml}\n---\nKeep`,[session],'id'))
  }
  assert.equal(row(context.attachContext('---\n---\nBody',[session],'id')).meta.dotdash_id,'id')
})
test('active references, day-specific backlinks and offline edits use the same session identity',async()=>{
  const quote=context.captureText('Momentum',[reader,session],'aa','Mechanics')
  const docs=new Map([['a.md',row(quote)],['copy.md',row(quote)],['b.md',row(context.captureText('Other',[{...session,id:'s2'}],'bb'))]])
  assert.deepEqual(context.dailyRelated(docs,{daySessions:['s1'],paired:true}),['a.md','copy.md'])
  assert.deepEqual(context.dailyRelated(docs,{daySessions:['s1'],paired:false}),[])
  assert.deepEqual(context.dailyRelated(docs,{daySessions:[],paired:true}),[])
  const writer=documentWriter(quote,'original',async text=>hash(text))
  writer.change(quote.length,quote.length,'Offline')
  await writer.flush()
  assert.equal(writer.revision,hash(quote+'Offline'))
  assert.equal(context.referenceState(session,{paired:true,active:'s1'}),'active')
  assert.equal(context.referenceState(session,{paired:true}),'unavailable')
})
test('a link enclosing a local image keeps both targets when its source moves',()=>{
  const source='[![photo](img.png)](Next.md#Heading)\n\n`[![photo](img.png)](Next.md)`'
  const docs=new Map([['A.md',row(source)],['Next.md',row('# Heading')]])
  const [edit]=renamePlan(docs,'A.md','deep/B.md')
  assert.equal(edit.text,'[![photo](../img.png)](../Next.md#Heading)\n\n`[![photo](img.png)](Next.md)`')
  assert.deepEqual(row(edit.text).images,['../img.png'])
})
test('relative Markdown links prefer the exact file when two extensions or cases coexist',()=>{
  const paths=['A.md','a.markdown','a.md']
  assert.deepEqual(resolveLink('src.md','A.md#Heading',paths,false),{status:'resolved',candidates:['A.md']})
  assert.equal(resolveLink('src.md','a',paths).status,'ambiguous')
  assert.deepEqual(buildGraph(new Map([['src.md',row('[A](A.md)')],...paths.map(p=>[p,row('')])])).backlinks.get('A.md'),['src.md'])
})
test('the combined fixture survives live, reading and cancelled PDF preparation unchanged',async()=>{
  const raw=readFileSync(new URL('./fixtures/dot-dash.md',import.meta.url),'utf8')
  const writer=documentWriter(raw,'rev',()=>assert.fail('printing must not write'))
  const parsed=parseMarkdown(writer.text)
  assert.equal(parsed.outline.length,6)
  assert.equal(parsed.tasks.length,2)
  assert.match(parsed.html,/Footnote evidence/)
  assert.ok(parsed.blocks.some(b=>b.html.includes('katex-display')))
  const calls=[]
  await withPrintPreview(writer.text,{
    mount:html=>{assert.equal(html,parsed.html);calls.push('mount');return {remove(){calls.push('remove')}}},
    ready:async()=>calls.push('ready'),print:async()=>{calls.push('cancel');return null},
  })
  assert.deepEqual(calls,['mount','ready','cancel','remove'])
  await assert.rejects(withPrintPreview(writer.text,{
    mount:()=>({remove(){calls.push('cleanup')}}),ready:async()=>{throw Error('font load')},print:()=>assert.fail()
  }),/font load/)
  assert.equal(calls.at(-1),'cleanup')
  assert.equal(hash(writer.source()),hash(raw))
})
function snapshot(){
  const part='[Next](note://b#Proof)\n`[literal](note://b)`\n'
  return {workspaces:['one','two'].map(owner=>({owner,id:'w',folders:['Empty'],parts:{[hash(part)]:part},notes:[
    {id:'a',title:'Text',parts:{bytes:Buffer.byteLength(part)*2,chunks:[hash(part),hash(part)]}},
    {id:'b',title:'Proof 1',html:'<h1>Proof</h1><a href="note://a">Cycle</a>',pin:true},
    {id:'c',title:'Trash',folder:'Former/Folder',trash:true,html:'old'}
  ],versions:[{id:'v1',noteId:'b',html:'previous'}]}))}
}
test('migration resolves repeated multipart links without changing code, retains versions and restores the original Trash directory',t=>{
  const data=snapshot(),root=join(sandbox(t),'stage')
  const plan=planMigration(data)
  assert.deepEqual(plan.failures,[])
  assert.equal(plan.relations.length,6)
  assert.equal(stageMigration(data,root).ok,true)
  for(const ws of data.workspaces){
    const base=join(root,ws.owner,'w')
    const text=readFileSync(join(base,'Text.md'),'utf8')
    assert.equal(text,'[Next](Proof%201.md#Proof)\n`[literal](note://b)`\n'.repeat(2))
    assert.equal(readFileSync(join(base,'.archive/a.txt'),'utf8'),Object.values(ws.parts)[0].repeat(2))
    assert.equal(readFileSync(join(base,'.archive/b-v1.html'),'utf8'),'previous')
    assert.ok(existsSync(join(base,'Empty')))
    const trash=join(base,'.dotdash-trash/c')
    renameSync(join(trash,'item'),join(base,readFileSync(join(trash,'original'),'utf8')))
    assert.match(readFileSync(join(base,'Former/Folder/Trash.md'),'utf8'),/old/)
  }
})
test('partial exports, cross-owner rows and wrong counts cannot enter staging',t=>{
  const root=join(sandbox(t),'stage')
  for(const change of [w=>w.hasMore=true,w=>w.notes[0].owner='two',w=>w.notes[1].partial=true,
    w=>w.counts={all:9,trash:1},w=>w.notes[1].htmlSha='',w=>w.notes[1].workspace_id='other',
    w=>w.versions=[{noteId:'b',owner:'two',html:'secret'}],w=>w.folders=['../lost']]){
    const data=snapshot()
    const w=data.workspaces[0]
    for(const s of data.workspaces)s.versions=[]
    change(w)
    assert.ok(planMigration(data).failures.length,change.toString())
    assert.throws(()=>stageMigration(data,root))
    assert.equal(existsSync(root),false)
  }
})
test('multipart HTML previews remain archived and a mismatched preview digest blocks migration',t=>{
  const data=snapshot(),root=join(sandbox(t),'stage')
  const note=data.workspaces[0].notes[0]
  note.html='<p>preview</p>'
  note.htmlSha=hash(note.html)
  stageMigration(data,root)
  assert.equal(readFileSync(join(root,'one/w/.archive/a.preview.html'),'utf8'),note.html)
  note.html+='!'
  assert.ok(planMigration(data).failures.length)
})
test('restore is byte-checked against the manifest, rejects surplus files and retains a portable offline profile',t=>{
  const dir=sandbox(t),root=join(dir,'staging'),restored=join(dir,'restored')
  const data=snapshot()
  for(const ws of data.workspaces)ws.versions=[]
  stageMigration(data,root)
  const prefs={notesWrap:false,dailyCalendar:true,dayStartHour:4,timeZone:'Asia/Jakarta',defaultProduct:'dot-dash'}
  writeFileSync(join(dir,'profile.json'),JSON.stringify(encodeProfile(prefs)))
  cpSync(root,restored,{recursive:true})
  assert.deepEqual(decodeProfile(readFileSync(join(dir,'profile.json'),'utf8')).preferences,prefs)
  assert.equal(verifyMigration(data,restored).ok,true)
  writeFileSync(join(restored,'one/w/foreign.md'),'other owner')
  assert.equal(verifyMigration(data,restored).ok,false)
  rmSync(join(restored,'one/w/foreign.md'))
  writeFileSync(join(restored,'.migration.json'),'{}')
  assert.equal(verifyMigration(data,restored).ok,false)
})
