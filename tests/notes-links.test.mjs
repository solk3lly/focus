import test from 'node:test'
import assert from 'node:assert/strict'
import {parseMarkdown} from '../src-tauri/notes-ui/markdown.mjs'
import {resolveLink,renamePlan,buildGraph,relativePath} from '../src-tauri/ui/notes/links.mjs'
const paths=['a/日本.md','b/日本.md','a/Doc.md','Résumé.md']
test('resolve Unicode, aliases, ambiguous basenames, headings and confinement',()=>{
 const r=(s)=>resolveLink('a/Doc.md',s,paths)
 assert.equal(r('日本#見出し|Alias').status,'ambiguous')
 assert.deepEqual(r('../b/日本.md').candidates,['b/日本.md'])
 assert.deepEqual(r('Re\u0301sume\u0301').candidates,['Résumé.md'])
 assert.equal(r('../../a/Doc.md').status,'missing')
 assert.equal(relativePath('a/Doc.md','b/日本.md'),'../b/日本.md')
})
test('graph, duplicate IDs and safe rename update incoming and outgoing links with intact source',()=>{
 const from='a/Doc.md',to='b/New name.md'
 const docs=new Map([[from,'---\ndotdash_id: d\n---\n[ref](./日本.md)'],['a/日本.md','---\ndotdash_id: d\n---\n[[Doc#H|title]] \u0060[[Doc]]\u0060']].map(([p,text])=>[p,{...parseMarkdown(text),text}]))
 const g=buildGraph(docs)
 assert.deepEqual(g.ids.get('d'),[from,'a/日本.md'])
 assert.deepEqual(g.backlinks.get(from),['a/日本.md'])
 const edits=renamePlan(docs,from,to)
 assert.match(edits.find(e=>e.path===to).text,/\.\.\/a\//)
 assert.match(edits.find(e=>e.path!==to).text,/New name.md#H\|title\]\] \x60\[\[Doc\]\]\x60/)
})

test('rename edits one definition once, preserving BOM, labels, CRLF and fragments',()=>{
 const text='\ufeff[[Old#H|Alias]]\r\n\r\n[Old.md][def] [also][def]\r\n\r\n[def]: <Old.md#H> "Keep title"\r\n'
 const docs=new Map([['Source.md',{text,...parseMarkdown(text)}],['Old.md',{text:'',links:[]}]])
 assert.equal(renamePlan(docs,'Old.md','New.md')[0].text,text.replace('[[Old','[[./New.md').replace('<Old.md','<New.md'))
})
