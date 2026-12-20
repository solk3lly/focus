import {useEffect,useState} from 'react'
import {parseMarkdown} from './markdown.mjs'
import {buildGraph,resolveLink,relativePath} from '../ui/notes/links.mjs'
import {matches,referenceState,validRef,dailyRelated} from './context.mjs'

export function graph(s){return s.graph??=buildGraph(s.docs)}
export function refList(meta){
 return Array.isArray(meta?.focus_links)?meta.focus_links.filter(validRef):[]
}
export function related(s,ref){
 return [...s.docs].filter(([p,d])=>refList(d.meta).some(r=>matches(r,ref))).map(([path])=>path)
}
export function markdownImage(doc,path){
 return '![]('+relativePath(doc.path,path)+')'
}
export function follow(s,target,wiki){
 return resolveLink(s.active.path,target,graph(s).lookup,wiki)
}
export function Home({s,open,daily,inbox,quick}){
 const group=(label,paths)=><section><strong>{label}</strong>{paths.length?paths.slice(0,8).map(p=><button key={p} onClick={()=>open(p)}>{p}</button>):<small>Nothing here yet</small>}</section>
 return <div className="library-home">
 <h1>{s.workspace.name}</h1><p>{s.docs.size} notes indexed</p>
 <div className="tools"><button onClick={daily}>Daily Note</button><button onClick={inbox}>Inbox</button><button onClick={quick}>Quick Open</button></div>
 <div className="library-widgets">{group('Pinned',s.library.pins||[])}{group('Favorites',s.library.favorites||[])}{group('Inbox',[...s.docs.keys()].filter(p=>p.startsWith('Inbox/')))}</div></div>
}
export function Details({doc,s,jump,open,desktop,pair,bookmark}){
 const data=parseMarkdown(doc.writer.text,{indexOnly:true})
 const g=graph(s),refs=refList(data.meta)
 const [result,set]=useState(null)
 const owner=desktop.owner(),folder=s.workspace.id
 const study=s.workspace.paired&&result?.owner===owner&&result?.folder===folder&&!desktop.profile.pendingStudy?result.study:null
 const day=doc.path.match(/^Daily Notes\/(\d{4}-\d\d-\d\d)\.md$/)?.[1]
 useEffect(()=>{
 let live=true,busy=false
 set(null)
 async function read(){
   if(busy||(!day&&!refs.length)||!s.workspace.paired||!desktop.studySummary)return
   busy=true
   try{const next=await desktop.studySummary(day,refs,folder);if(live)set({owner,folder,study:next})}
   catch{if(live)set(null)}finally{busy=false}
 }
 read()
 const t=setInterval(read,30000)
 return ()=>{live=false;clearInterval(t)}
 },[doc,day,owner,folder,s.workspace.paired,JSON.stringify(refs),desktop.service.status,desktop.profile.pendingStudy,desktop.profile.values.timeZone,desktop.profile.values.dayStartHour,desktop.profile.values.dailyCalendar])
 const choices=(title,paths)=>paths?.length?<><strong>{title}</strong>{paths.map(p=><button key={p} onClick={()=>open(p)}>{p}</button>)}</>:null
 const duplicates=g.ids.get(data.meta.dotdash_id)
 return <section className="library-details">
 <div className="tools">{['pins','favorites'].map((k,i)=><button key={k} onClick={()=>bookmark(k)}>{s.library[k]?.includes(doc.path)?'✓ ':''}{i?'Favorite':'Pin'}</button>)}</div>
 {data.yamlError&&<p role="alert">{data.yamlError}</p>}
 {data.tags.length>0&&<small>{data.tags.map(t=>'#'+t).join(' ')}</small>}
 {duplicates?.length>1&&choices('Duplicate ID · choose a file',duplicates)}
 {data.outline.length>0&&<strong>Outline</strong>}
 {data.outline.map(h=><button key={h.from} style={{paddingLeft:h.level*8}} onClick={()=>jump(h.from)}>{h.title}</button>)}
 {choices(s.job?.phase==='done'?'Backlinks':'Backlinks · partial',g.backlinks.get(doc.path))}
 {(day||refs.length>0)&&!s.workspace.paired&&<button onClick={pair}>Pair this folder with the signed-in account</button>}
 {day&&<strong>Focus · {study?Math.floor(study.seconds/60)+' min · '+study.count+' sessions':'Unavailable'}</strong>}
 {day&&study&&choices('Notes from these sessions',dailyRelated(s.docs,{paired:s.workspace.paired,daySessions:study.daySessions}).filter(p=>p!==doc.path))}
 {refs.map((r,i)=>{
 const status=referenceState(r,{paired:s.workspace.paired,...study})
 return <button key={i} disabled={status==='unpaired'||status==='unavailable'} onClick={async()=>{
   if(!await desktop.followReference(r,folder).catch(()=>false))alert('Source unavailable. Check your account and pending saves.')
 }}>{r.kind} · {r.id||r.materialId} {r.page&&'p. '+r.page} · {status}</button>
 })}
 </section>
}
