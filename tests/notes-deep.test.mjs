import test from 'node:test'
import assert from 'node:assert/strict'
import {parseMarkdown} from '../src-tauri/notes-ui/markdown.mjs'
import {buildGraph,renamePlan} from '../src-tauri/ui/notes/links.mjs'
import {captureText,referenceState,attachContext} from '../src-tauri/notes-ui/context.mjs'
import {readingHref} from '../src/public/study/reader-model.mjs'
import {workspaceHref} from '../src/public/study/navigation.mjs'
import {documentWriter} from '../src-tauri/ui/notes/documents.mjs'
import {transitionFinishStudy} from '../src/public/core/timer-session.mjs'
import {mkdtempSync,readFileSync,writeFileSync,rmSync,renameSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
const row=text=>({text,...parseMarkdown(text,{indexOnly:true})})
test('one Reader quote survives lost acknowledgement, timer completion/cancellation and offline edits',async()=>{
 const refs=[{kind:'reader',materialId:'physics',page:87},{kind:'topic',id:'motion'},{kind:'session',id:'work'}]
 const timer={preset:'stopwatch',active:{started:1000,segments:[],id:'work',topicId:'motion',subjectId:'s'}}
 const note=captureText('Force is a vector.',refs,'op','Mechanics')
 const retry=attachContext(note,refs,'op')
 assert.equal(note,retry)
 const doc=parseMarkdown(note)
 assert.equal(doc.meta.focus_links.length,3)
 const [r,topic,session]=doc.meta.focus_links
 assert.equal(workspaceHref(readingHref(r.materialId,r.page,r.anchorId)),'/?view=materi/baca/physics&page=87')
 const finished=transitionFinishStudy(timer,[],{now:62000}).command
 assert.equal(finished.id,session.id)
 assert.equal(finished.topicId,topic.id)
 assert.ok(!JSON.stringify(finished).includes('vector'))
 assert.equal(referenceState(session,{paired:true,sessions:[finished.id]}),'saved')
 assert.equal(referenceState(session,{paired:true,sessions:[] }),'unavailable')
 const writer=documentWriter(note,'a',async()=>{throw Error('disk full')})
 writer.change(note.length,note.length,'\n$F=ma$')
 await assert.rejects(writer.flush())
 assert.equal(writer.source().split('Force is a vector.').length,2)
 assert.match(parseMarkdown(writer.source()).html,/katex/)
})
test('10,000 real files, exact search and backlink sets across rename, deletion, restore and fresh index',t=>{
 const dir=mkdtempSync(join(tmpdir(),'dd-bench-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const docs=new Map(),names=[]
 for(const n of [100,1000,10000]){
  for(let i=names.length;i<n;i++){
    const name='File '+i+'.md'
    writeFileSync(join(dir,name),'# '+i+'\n\n'+(i%7===0?'needle [[File 1]]':'other')+'\n\n`[[File 1]]`')
    names.push(name)
  }
  docs.clear()
  const start=performance.now()
  let first
  for(const name of names){
    docs.set(name,row(readFileSync(join(dir,name),'utf8')))
    first??=performance.now()-start
  }
  const g=buildGraph(docs)
  const expected=names.filter((_,i)=>i%7===0)
  assert.deepEqual(g.backlinks.get('File 1.md'),expected)
  assert.deepEqual([...docs].filter(([,d])=>d.text.includes('needle')).map(([p])=>p),expected)
  console.log('index',n,{firstMs:first,fullMs:performance.now()-start,rss:process.memoryUsage().rss})
 }
 const edits=renamePlan(docs,'File 1.md','Renamed.md')
 renameSync(join(dir,'File 1.md'),join(dir,'Renamed.md'))
 for(const e of edits)writeFileSync(join(dir,e.path),e.text)
 docs.clear()
 const reload=()=>new Map([...names.filter(n=>n!=='File 1.md'),'Renamed.md'].map(n=>[n,row(readFileSync(join(dir,n),'utf8'))]))
 const fresh=reload(),expected=names.filter((_,i)=>i%7===0)
 assert.deepEqual(buildGraph(fresh).backlinks.get('Renamed.md'),expected)
 const restored=fresh.get('Renamed.md');fresh.delete('Renamed.md')
 assert.equal(buildGraph(fresh).backlinks.has('Renamed.md'),false)
 fresh.set('Renamed.md',restored)
 assert.deepEqual(buildGraph(fresh).backlinks.get('Renamed.md'),expected)
})
