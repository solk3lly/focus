import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {parseMarkdown} from '../src-tauri/notes-ui/markdown.mjs'
const src=readFileSync(new URL('./fixtures/dot-dash.md',import.meta.url),'utf8')
test('one source covers live, reading, print, outline, task and safe rendering',()=>{
 const a=parseMarkdown(src)
 assert.equal(a.outline.length,6)
 assert.deepEqual(a.meta.tags,['science','gaya'])
 for(const s of ['<table','katex-display','math-error','callout','footnote','language-js','data-task','Velocity','data-image','&#x3C;script>']) assert.ok(a.html.includes(s),s)
 assert.doesNotMatch(a.html,/<script|src=|href="(?:https?:|javascript:)|onerror=/i)
 assert.equal(src[a.tasks[1]],'x')
 assert.equal(a.links.length,2)
 for(const block of a.blocks) assert.ok(src.slice(block.from,block.to).length)
 assert.ok(a.html.includes('$3$ [[Ignore]]'))
 assert.deepEqual(a.images,['img.png','absent.png'])
 assert.doesNotMatch(parseMarkdown('$\\includegraphics{https://example.org/a}$').html,/<img/)
})
