import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs'
import {resolve} from 'node:path'
import {execFileSync} from 'node:child_process'
import {parseMarkdown} from '../src-tauri/notes-ui/markdown.mjs'
import {createHash} from 'node:crypto'
test('WebKitGTK PDF has pages, local math fonts, images, table and footnotes without source mutation',{skip:!process.env.NOTES_PRINT_PROBE},()=>{
 const run=(name,args)=>execFileSync(name,args,{encoding:'utf8',timeout:40000})
 const dir=mkdtempSync(resolve(process.env.NOTES_PRINT_PROBE,'pdf-test-'))
 const path=dir+'/test.pdf',file=dir+'/doc.html'
 const fixture=new URL('./fixtures/dot-dash.md',import.meta.url)
 const digest=()=>createHash('sha256').update(readFileSync(fixture)).digest('hex')
 const before=digest()
 const source=readFileSync(fixture,'utf8')
 const image=readFileSync('src-tauri/icons/icon.png').toString('base64')
 const doc=parseMarkdown(source).html.replace('>Photo</span>','><img width="88" src="data:image/png;base64,'+image+'"></span>')
 const css=readFileSync('src-tauri/notes-ui/node_modules/katex/dist/katex.min.css','utf8').replace(/url\((?:['"])?fonts\/([\w.-]+)['"]?\)/g,(_,f)=>'url(data:font/'+f.split('.').at(-1)+';base64,'+readFileSync('src-tauri/notes-ui/node_modules/katex/dist/fonts/'+f).toString('base64')+')')
 writeFileSync(file,'<meta charset="utf-8"><style>'+css+readFileSync('src-tauri/notes-ui/print.css','utf8')+'</style><article class="md-body md-print">'+doc+'<section style="break-before:page">Page break verified</section></article>')
 run(resolve(process.env.NOTES_PRINT_PROBE,'print'),[file,path])
 console.log('PDF',path)
 assert.match(run("/usr/bin/pdfinfo",[path]),/Page size:.*A4/)
 const pages=Number(run('/usr/bin/pdfinfo',[path]).match(/Pages:\s+(\d+)/)[1])
 assert.ok(pages>=2)
 const text=run('pdftotext',[path,'-']).normalize('NFKC')
 for(const word of ['Footnote evidence','Quantity','Force','Newton','Page break verified'])assert.ok(text.includes(word),word)
 assert.match(run('pdffonts',[path]),/KaTeX/)
 assert.match(run('pdfimages',['-list',path]),/image\s+\d+/)
 assert.equal(digest(),before)
 run('pdftoppm',['-scale-to','840','-png',path,dir+'/page'])
})
