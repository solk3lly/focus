import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtempSync,existsSync,readFileSync,writeFileSync,cpSync,rmSync,symlinkSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {planMigration,stageMigration,verifyMigration} from '../scripts/migrate-dot-dash.mjs'
const hash=b=>createHash('sha256').update(b).digest('hex')
const body='\ufeff# 数\r\n',key=hash(body)
function sample(){
 return {workspaces:['one','two'].map(owner=>({owner,id:'w',parts:{[key]:body},notes:[
 {id:'a',title:'Demo',folder:'Physics',html:'<p>'+owner+' <a href="note://b">next</a></p>',pin:true,tags:['test']},
 {id:'b',title:'Demo',folder:'Physics',html:'<a data-note-id="a">back</a>',fav:true},
 {id:'c',title:'Text',parts:{chunks:[key,key],bytes:Buffer.byteLength(body)*2}},
 {id:'z',title:'Trashed',html:'<h1>Old</h1>',trash:true}],versions:[{id:'a',title:'Version',html:'<p>Previous</p>'}]}))}
}
test('read-only plan rejects missing chunks, corruption, traversal, cross-account fallback and missing relations',()=>{
 for(const change of [w=>delete w.parts[key],w=>w.parts[key]='bad',w=>w.notes[2].parts.bytes++,w=>w.notes[0].folder='../lost',w=>w.notes[1].html='<a href="note://absent">gone</a>',w=>w.notes[0].htmlSha='wrong']){
 const data=sample();change(data.workspaces[0])
 assert.ok(planMigration(data).failures.length)
 }
})
test('repeatable staging, archive, cyclic references, Trash, versions and byte-identical restore',t=>{
 const tmp=mkdtempSync(join(tmpdir(),'dd-migrate-'));t.after(()=>rmSync(tmp,{recursive:true,force:true}))
 const data=sample(),target=join(tmp,'new'), backup=join(tmp,'backup')
 const plan=planMigration(data)
 assert.deepEqual(plan.failures,[])
 assert.equal(plan.paths.length,8)
 assert.equal(new Set(plan.paths.map(n=>n.path)).size,8)
 assert.equal(existsSync(target),false)
 stageMigration(data,target)
 assert.throws(()=>stageMigration(data,target))
 assert.ok(verifyMigration(data,target).ok)
 for(const owner of ['one','two']){
 const rows=plan.paths.filter(p=>p.owner===owner)
 const [a,b,c,z]=rows
 assert.ok(readFileSync(join(target,a.path),'utf8').includes(owner))
 assert.match(readFileSync(join(target,b.path),'utf8'),/Demo.md/)
 assert.equal(readFileSync(join(target,c.path),'utf8'),body.repeat(2))
 assert.match(z.path,/trash/)
 assert.equal(readFileSync(join(target,a.archive),'utf8'),data.workspaces[0+(owner==='two')].notes[0].html)
 }
 cpSync(target,backup,{recursive:true})
 assert.equal(verifyMigration(data,backup).ok,true)
 const p=join(target,plan.paths[0].path)
 rmSync(p)
 stageMigration(data,target,{resume:true})
 assert.equal(verifyMigration(data,target).ok,true)
 writeFileSync(p,'local edit')
 assert.throws(()=>stageMigration(data,target,{resume:true}))
 assert.equal(readFileSync(p,'utf8'),'local edit')
 assert.equal(verifyMigration(data,target).ok,false)
 rmSync(p);symlinkSync(join(backup,plan.paths[0].path),p)
 assert.throws(()=>stageMigration(data,target,{resume:true}))
})
