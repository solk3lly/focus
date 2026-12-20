// This program only consumes explicit offline exports. Never bundled in Focus.
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {lstatSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {posix,resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {parseMarkdown} from '../src-tauri/notes-ui/markdown.mjs'
const requireUI=createRequire(new URL('../src-tauri/notes-ui/package.json',import.meta.url))
const Turndown=requireUI('turndown')
const digest=s=>createHash('sha256').update(s).digest('hex')
const editorLimit=16*1024*1024 // src-tauri/src/notes/files.rs::LIMIT
const validId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,96}$/.test(v)
function safe(s){
 const name=s.normalize('NFC').replace(/[\u0000-\u001f\\/:*?"<>|()[\]#%]/g,'-').trim().replace(/^\.+/,'').trim()
 let short=''
 for(const char of name){
   if(Buffer.byteLength(short+char)>220)break
   short+=char
 }
 return short||'Untitled'
}
function reconstruct(row,parts){
 const {chunks,bytes}=row.parts
 if(!Array.isArray(chunks)||!chunks.length||chunks.length>512||bytes<1||bytes>209715200)throw Error('Invalid part manifest')
 let size=0
 const text=chunks.map(key=>{
   const part=parts?.[key]
   if(typeof part!=='string'||!part||Buffer.byteLength(part)>1048576||digest(part)!==key||!part.isWellFormed()||part.includes('\0'))throw Error('Missing or corrupt part')
   size+=Buffer.byteLength(part)
   if(size>bytes)throw Error('Size mismatch')
   return part
 }).join('')
 if(size!==bytes||row.sha256!==undefined&&row.sha256!==digest(text))throw Error('Size or hash mismatch')
 return text
}
function prepare(snapshot){
 const paths=[],failures=[],warnings=[],files=new Map(),relations=[]
 const directories=new Set(),workspaces=new Set()
 function directory(path){
   for(let dir=path;dir!=='.'&&!directories.has(dir);dir=posix.dirname(dir)){
     if(files.has(dir))throw Error('Folder collides with a note: '+dir)
     directories.add(dir)
   }
 }
 const put=(path,text)=>{
   if(files.has(path)||directories.has(path))throw Error('Path collision: '+path)
   directory(posix.dirname(path))
   files.set(path,text)
 }
 const list=Array.isArray(snapshot?.workspaces)?snapshot.workspaces:[]
 if(!list.length||snapshot.hasMore||snapshot.partial)failures.push('Missing or incomplete workspaces')
 for(const ws of list){
   if(!validId(ws?.owner)||!validId(ws.id)||!Array.isArray(ws.notes)||!Array.isArray(ws.versions??[])||
      !Array.isArray(ws.folders??[])||ws.hasMore||ws.nextCursor||ws.partial){
     failures.push('Invalid or partial workspace');continue
   }
   const owner=ws.owner,base=owner+'/'+ws.id
   if(workspaces.has(base)){failures.push(base+' duplicate workspace');continue}
   workspaces.add(base)
   const invalidRow=r=>!r||r.partial||['owner','ownerId','owner_id'].some(k=>k in r&&r[k]!==owner)||
      ['workspace','workspaceId','workspace_id'].some(k=>k in r&&r[k]!==ws.id)
   if([...ws.notes,...ws.versions??[]].some(r=>typeof r!=='object'||invalidRow(r))){
     failures.push(base+' partial or mismatched row');continue
   }
   const active=ws.notes.filter(n=>!n.trash)
   for(const [key,n] of Object.entries({all:active.length,trash:ws.notes.length-active.length,fav:active.filter(n=>n.fav).length})){
     if(ws.counts?.[key]!==undefined&&ws.counts[key]!==n)failures.push(base+' inconsistent count: '+key)
   }
   const ids=new Map(),used=new Set(),folders=new Map()
   function prepareFolder(raw){
     if(raw==='')return ''
     if(typeof raw!=='string')throw Error('Invalid folder')
     let path='',original=''
     for(const part of raw.split('/')){
       const name=safe(part)
       if(!part||part.trim().startsWith('.')||part.includes('\\')||name==='node_modules')throw Error('Invalid folder')
       original+=part+'/'
       path+=name+'/'
       if(folders.has(path)&&folders.get(path)!==original)throw Error('Folder name collision')
       folders.set(path,original)
       directory(base+'/'+path.slice(0,-1))
     }
     return path
   }
   for(const folder of ws.folders??[])try{prepareFolder(typeof folder==='string'?folder:folder?.path)}catch(e){failures.push(base+' · '+e.message)}
   for(const note of ws.notes){
    if(!validId(note.id)||ids.has(note.id)||typeof (note.title??'')!=='string'){failures.push(base+' duplicate or invalid note');continue}
    let folder
    try{folder=prepareFolder(note.folder??'')}catch(e){failures.push(base+' · '+e.message);continue}
    const title=safe((note.title||'Untitled').replace(/\.(md|markdown)$/i,''))
    let path,n=1
    do{path=folder+title+(n===1?'':' '+n)+'.md';n++}while(used.has(path.toLowerCase()))
    used.add(path.toLowerCase())
    ids.set(note.id,base+'/'+path)
   }
   function build(row,version){
    const id=version?(row.noteId??row.note_id??row.id):row.id, original=ids.get(id)
    if(!original)throw Error('Unknown note')
    const path=version?base+'/.archive/versions/'+id+'-'+version+'.md':row.trash?base+'/.dotdash-trash/'+id+'/item':original
    const archive=base+'/.archive/'+id+(version?'-v'+version:'')+(row.parts?'.txt':'.html')
    function destination(dest){
      const link=ids.get(dest)
      if(!link)throw Error('Unresolved note reference '+dest)
      relations.push({path,id:dest,link})
      return posix.relative(posix.dirname(original),link).split('/').map(encodeURIComponent).join('/')
    }
    let source,markdown
    if(row.parts){
      if(row.parts.bytes>editorLimit)throw Error('Exceeds the 16 MiB desktop editing limit')
      source=markdown=reconstruct(row,ws.parts)
      if(row.html!=null||row.htmlSha!==undefined||row.html_sha!==undefined){
        if(typeof row.html!=='string'||!row.html.isWellFormed()||
           ['htmlSha','html_sha'].some(k=>k in row&&digest(row.html)!==row[k]))throw Error('Missing or corrupt preview')
        put(archive.slice(0,-4)+'.preview.html',row.html)
      }
      if(source.includes('note://')){
        const {links}=parseMarkdown(source,{indexOnly:true,legacyLinks:true})
        const seen=new Set()
        for(const l of links.filter(l=>!l.wiki&&l.target.startsWith('note://')).sort((a,b)=>b.from-a.from)){
          if(l.reference)throw Error('Cannot safely rewrite note link')
          if(seen.has(l.from))continue
          seen.add(l.from)
          markdown=markdown.slice(0,l.from)+destination(l.target.slice(7).split('#')[0])+markdown.slice(l.to)
        }
        if(markdown.includes('note://'))warnings.push(path+' · review literal multipart references')
      }
      if(row.tags?.length)warnings.push(path+' · multipart tags retained in metadata.json')
    }else{
      source=row.html
      if(typeof source!=='string'||!source.isWellFormed()||source.includes('\0')||
        ['htmlSha','html_sha','sha256'].some(k=>k in row&&digest(source)!==row[k]))throw Error('Missing HTML or hash mismatch')
      const md=new Turndown({headingStyle:'atx',codeBlockStyle:'fenced'})
      md.addRule('internal',{filter:n=>n.nodeName==='A'&&(n.hasAttribute('data-note-id')||n.getAttribute('href')?.startsWith('note://')),replacement:(label,n)=>{
        const [dest,fragment]=(n.getAttribute('data-note-id')||n.getAttribute('href').slice(7)).split('#')
        return '['+(label||dest)+']('+destination(dest)+(fragment?'#'+encodeURIComponent(decodeURIComponent(fragment)):'')+')'
      }})
      md.addRule('tasks',{filter:'input',replacement:(_,node)=>'- ['+(node.hasAttribute('checked')?'x':' ')+'] '})
      if(/style=|<(?:u|table|img|video)\b/i.test(source))warnings.push(path+' · review formatting in HTML archive')
      markdown='---\ndotdash_id: '+JSON.stringify(id)+'\ntags: '+JSON.stringify(row.tags||[])+'\n---\n'+md.turndown(source)+'\n'
    }
    if(Buffer.byteLength(markdown)>editorLimit)throw Error('Exceeds the 16 MiB desktop editing limit')
    put(archive,source);put(path,markdown)
    if(!version){
       if(row.trash)put(posix.dirname(path)+'/original',original.slice(base.length+1))
       paths.push({owner,workspace:ws.id,id,path,archive,sourceBytes:Buffer.byteLength(source),sourceHash:digest(source),outputHash:digest(markdown)})
    }
   }
   for(const note of ws.notes)try{build(note)}catch(e){failures.push(base+'/'+note.id+' · '+e.message)}
   for(const [i,v] of (ws.versions||[]).entries())try{build(v,i+1)}catch(e){failures.push(base+' version '+(i+1)+' · '+e.message)}
   const {parts,notes,versions=[],...metadata}=ws
   const omitBody=({html,...rest})=>rest
   try{
    put(base+'/.archive/metadata.json',JSON.stringify({...metadata,notes:notes.map(omitBody),versions:versions.map(omitBody),paths:Object.fromEntries(ids)}))
    put(base+'/.dotdash-library.json',JSON.stringify(Object.fromEntries([['pins','pin'],['favorites','fav']].map(([k,key])=>[k,notes.filter(n=>n[key]&&!n.trash&&ids.has(n.id)).map(n=>ids.get(n.id).slice(base.length+1))]))))
   }catch(e){failures.push(base+' · '+e.message)}
 }
 const report={paths,warnings,failures,relations,directories:[...directories].sort(),files:[...files].map(([path,v])=>({path,bytes:Buffer.byteLength(v),sha256:digest(v)}))}
 return {report,files}
}
export const planMigration=snapshot=>prepare(snapshot).report
function at(root,path,create){
 let dir=root
 const parts=path.split('/'),name=parts.pop()
 for(const p of parts){
   dir=join(dir,p)
   if(create&&!lstatSync(dir,{throwIfNoEntry:false}))mkdirSync(dir,{mode:0o700})
   if(!lstatSync(dir).isDirectory())throw Error('Unsafe staging path')
 }
 return join(dir,name)
}
export function verifyMigration(snapshot,root){
 const plan=planMigration(snapshot),failures=[...plan.failures]
 if(!lstatSync(root).isDirectory())throw Error('Invalid staging root')
 const expected=new Set([...plan.directories,...plan.files.map(f=>f.path),'.migration.json'])
 try{
   const manifest=join(root,'.migration.json')
   if(!lstatSync(manifest).isFile()||readFileSync(manifest,'utf8')!==JSON.stringify(plan,null,2))throw Error()
 }catch{failures.push('Missing or changed manifest')}
 for(const path of ['',...plan.directories])try{
   const directory=path?at(root,path+'/.',false):root
   for(const name of readdirSync(directory)){
     const item=posix.join(path,name)
     if(!expected.has(item))failures.push('Unexpected entry: '+item)
   }
 }catch{failures.push('Missing or unsafe directory: '+path)}
 for(const item of plan.files)try{
    const target=at(root,item.path,false)
    if(!lstatSync(target).isFile()||lstatSync(target).size!==item.bytes||digest(readFileSync(target))!==item.sha256)throw Error('Mismatch')
 }catch{failures.push(item.path)}
 return {ok:!failures.length,failures,count:plan.files.length,notes:plan.paths.length,relations:plan.relations.length}
}
export function stageMigration(snapshot,root,{resume=false}={}){
 const {report,files}=prepare(snapshot)
 if(report.failures.length)throw Error('Reconciliation blocked')
 const manifest=join(root,'.migration.json'),data=JSON.stringify(report,null,2)
 if(!resume){mkdirSync(root,{mode:0o700});writeFileSync(manifest,data,{mode:0o600,flag:'wx',flush:true})}
 if(!lstatSync(root).isDirectory()||!lstatSync(manifest).isFile()||readFileSync(manifest,'utf8')!==data)throw Error('Different manifest')
 for(const folder of report.directories)at(root,folder+'/.',true)
 for(const [path,bytes] of files){
   const target=at(root,path,true)
   const old=lstatSync(target,{throwIfNoEntry:false})
   if(!old)writeFileSync(target,bytes,{mode:0o600,flag:'wx',flush:true})
   else if(!old.isFile()||digest(readFileSync(target))!==digest(bytes))throw Error('Refusing to overwrite '+path)
 }
 return verifyMigration(snapshot,root)
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [, ,file,action,root]=process.argv
 const data=JSON.parse(readFileSync(file,'utf8'))
 if(action&&!['--verify','--stage','--resume'].includes(action))throw Error('Use --stage, --resume or --verify')
 const result=!action?planMigration(data):action==='--verify'?verifyMigration(data,resolve(root)):stageMigration(data,resolve(root),{resume:action==='--resume'})
 console.log(JSON.stringify(result,null,2))
 if(result.failures.length)process.exitCode=1
}
