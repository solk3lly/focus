import test from 'node:test'
import assert from 'node:assert/strict'
import {openDailyNote,attachContext,referenceState,captureText} from '../src-tauri/notes-ui/context.mjs'
import {parseMarkdown} from '../src-tauri/notes-ui/markdown.mjs'
import {transitionFinishStudy} from '../src/public/core/timer-session.mjs'
test('civil and study days, zone and custom cutoff',()=>{
 const p={timeZone:'Asia/Jakarta'}
 const t=Date.parse('2026-03-11T04:59:00+07:00')
 assert.equal(openDailyNote(t,p),'Daily Notes/2026-03-10.md')
 for(const [now,profile] of [[t+60000,p],[t,{...p,dailyCalendar:true}],[t,{...p,dayStartHour:4}],[t,{timeZone:'Asia/Tokyo'}]])assert.equal(openDailyNote(now,profile),'Daily Notes/2026-03-11.md')
})
test('attachment is repeatable, preserves original body and rejects unsafe YAML',()=>{
 const source='---\n# keep\ntitle: Hi\n---\nBody  \n'
 const refs=[{kind:'reader',materialId:'mat',page:3}]
 const a=attachContext(source,refs,'op')
 assert.equal(attachContext(a,refs,'op'),a)
 assert.match(a,/# keep/)
 assert.ok(a.endsWith('Body  \n'))
 assert.equal(parseMarkdown(a).meta.focus_links.length,1)
 assert.throws(()=>attachContext('---\nx: [\n---\n',refs,'op'))
 assert.match(captureText('hi\nthere',refs,'op'),/> hi\n> there/)
})
test('real timer command keeps identity, cancellation and account switch leave the note intact',()=>{
 const timer={preset:'stopwatch',active:{id:'S',subjectId:'M',started:1000,segments:[]}}
 const ref={kind:'session',id:'S'}
 const done=transitionFinishStudy(timer,[],{now:8000})
 assert.equal(done.command.id,ref.id)
 assert.equal(referenceState(ref,{paired:true,active:'S'}),'active')
 assert.equal(referenceState(ref,{paired:true,sessions:[done.command.id]}),'saved')
 assert.equal(transitionFinishStudy(timer,[],{now:1200}).command,null)
 assert.equal(referenceState(ref,{paired:true,sessions:[]}),'unavailable')
 assert.equal(referenceState(ref,{paired:false,active:'S'}),'unpaired')
 assert.equal(referenceState({kind:'topic',id:'gone'},{paired:true,topics:[]}),'unavailable')
})
