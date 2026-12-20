const fold=s=>s.normalize('NFC').toLowerCase()
const stem=s=>fold(s).replace(/\.(md|markdown)$/,'')
export function searchNote(path,doc,query,quick=false){
 const term=fold(query)
 if(fold(path).includes(term))return true
 if(quick||!doc)return false
 return (term.startsWith('#')&&doc.tags.some(tag=>fold(tag).startsWith(term.slice(1))))||
   fold(doc.text).includes(term)
}
export function localPath(source,target) {
 if(!target||/^[a-z][\w+.-]*:|^[\\/]|[\\\0]/i.test(target))return null
 const parts=source.split('/').slice(0,-1)
 for(const part of target.split('/')){
   if(part==='..'){if(!parts.length)return null;parts.pop()}
   else if(part && part!=='.')parts.push(part)
 }
 return parts.join('/')
}
export function relativePath(source,target) {
 const a=source.split('/').slice(0,-1),b=target.split('/')
 while(a.length && a[0]===b[0]){a.shift();b.shift()}
 return '../'.repeat(a.length)+b.join('/')
}
export function linkLookup(paths){
 const names=new Map(),full=new Map()
 for(const path of paths){
   for(const [map,key] of [[names,stem(path.split('/').pop())],[full,stem(path)]]){
     if(!map.has(key))map.set(key,[])
     map.get(key).push(path)
   }
 }
 return {names,full}
}
export function resolveLink(source,target,paths,wiki=true){
 const maps=paths.full?paths:linkLookup(paths)
 let name=target.split(/[|#]/)[0].trim()
 if(!wiki)try{name=decodeURIComponent(name)}catch{return {status:'missing',candidates:[]}}
 const path=name?localPath(source,name):source
 let candidates=!path?[]:wiki&&name&&!name.includes('/')?maps.names.get(stem(name))||[]:
 maps.full.get(stem(path)) || (wiki&&!name.startsWith('.')&&maps.full.get(stem(name))) || []
 if((!wiki||name.includes('/')||!name)&&candidates.includes(path))candidates=[path]
 return {status:candidates.length===1?'resolved':candidates.length?'ambiguous':'missing',candidates}
}
export function buildGraph(docs){
 const lookup=linkLookup(docs.keys()),backlinks=new Map(),ids=new Map()
 function add(map,k,v){if(!map.has(k))map.set(k,[]);if(!map.get(k).includes(v))map.get(k).push(v)}
 for(const [path,d] of docs){
  if(d.meta?.dotdash_id)add(ids,d.meta.dotdash_id,path)
  for(const l of d.links){
   const r=resolveLink(path,l.target,lookup,l.wiki)
   if(r.status==='resolved')add(backlinks,r.candidates[0],path)
  }
 }
 return {ids,backlinks,lookup}
}
export function renamePlan(docs,from,to){
 const moved=p=>p===from||p.startsWith(from+'/')?to+p.slice(from.length):p
 const lookup=linkLookup(docs.keys()),edits=[]
 for(const [path,d] of docs){
   let text=d.text
   const replaced=new Set()
   for(const l of [...d.links,...(d.imageLinks||[])].sort((a,b)=>b.from-a.from)){
     let target
     if(l.image){try{target=localPath(path,decodeURIComponent(l.target))}catch{continue}}
     else {
       const r=resolveLink(path,l.target,lookup,l.wiki)
       if(r.status!=='resolved')continue
       target=r.candidates[0]
     }
     if(replaced.has(l.from)||l.reference||!target||l.target.startsWith('#')||(moved(path)===path&&moved(target)===target))continue
     let name=relativePath(moved(path),moved(target))
     if(l.wiki&&!name.includes('/'))name='./'+name
     if(!l.wiki)name=name.split('/').map(s=>encodeURIComponent(s).replaceAll('(','%28').replaceAll(')','%29')).join('/')
     replaced.add(l.from)
     text=text.slice(0,l.from)+name+text.slice(l.to)
   }
   if(text!==d.text)edits.push({path:moved(path),before:d.text,text,revision:d.revision})
 }
 return edits
}
