import {studyDay} from '../../src/shared/model.mjs'
import {yamlDocument} from './markdown.mjs'

export function openDailyNote(now,profile={}){
 const day=studyDay(now,profile.timeZone||'Asia/Singapore',profile.dailyCalendar?0:profile.dayStartHour??5)
 return 'Daily Notes/'+day+'.md'
}
export function referenceState(ref,{paired,active,sessions=[],topics}={}){
 if(!paired)return 'unpaired'
 if(ref.kind==='session')return active===ref.id?'active':sessions.includes(ref.id)?'saved':'unavailable'
 if(ref.kind==='topic'&&topics&&!topics.includes(ref.id))return 'unavailable'
 return 'linked'
}
export const matches=(a,b)=>a?.kind===b.kind&&(a.kind==='reader'?a.materialId===b.materialId&&a.page===b.page:a.id===b.id)
const identifier=s=>typeof s==='string'&&s.trim().length>0&&s.length<=256&&!/[\x00-\x1f]/.test(s)
export function validRef(r){
 if(r?.kind==='reader')return identifier(r.materialId)&&Number.isSafeInteger(r.page)&&r.page>0&&
   (r.anchorId===undefined||identifier(r.anchorId))
 return ['session','topic'].includes(r?.kind)&&identifier(r.id)
}
export function dailyRelated(docs,{paired,daySessions=[]}){
 if(!paired||!daySessions.length)return []
 const ids=new Set(daySessions)
 const paths=[]
 for(const [path,d] of docs){
   const refs=d.meta?.focus_links
   if(Array.isArray(refs)&&refs.some(r=>r?.kind==='session'&&ids.has(r.id)))paths.push(path)
 }
 return paths
}
export function attachContext(source,refs,operationId){
 const bom=source.startsWith('\ufeff')?'\ufeff':''
 const text=source.slice(bom.length)
 const block=text.match(/^---[ \t]*(\r?\n)([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m)
 if(text.startsWith('---')&&block?.index!==0)throw Error('Check frontmatter or create a linked note')
 const has=block?.index===0
 const eol=has?block[1]:text.match(/\r?\n/)?.[0]||'\n'
 const {doc,data}=yamlDocument(has?block[2]:'')
 if(!doc.contents)doc.contents=doc.createNode({})
 if(!identifier(operationId)||data.dotdash_id!==undefined&&!identifier(data.dotdash_id))throw Error('Unsafe dotdash_id')
 if(!refs.every(validRef)||data.focus_links!==undefined&&(!Array.isArray(data.focus_links)||!data.focus_links.every(validRef)))throw Error('Unsafe focus_links')
 if(!data.dotdash_id)doc.set('dotdash_id',operationId)
 if(!data.focus_links)doc.set('focus_links',doc.createNode([]))
 const current=[...(data.focus_links||[])]
 let changed=!data.dotdash_id||!data.focus_links
 for(const ref of refs){
   if(current.some(item=>matches(item,ref)&&item.anchorId===ref.anchorId))continue
   doc.addIn(['focus_links'],doc.createNode(ref));current.push(ref);changed=true
 }
 if(!changed)return source
 const yaml=doc.toString({flowCollectionPadding:false,lineWidth:0}).replace(/\n/g,eol)
 return bom+'---'+eol+yaml+'---'+eol+(has?text.slice(block[0].length):text)
}
export function captureText(body,refs,operationId,title=''){
 const reader=refs.find(r=>r.kind==='reader')
 const content=reader?'# '+title.replace(/[\r\n]/g,' ')+' · p. '+reader.page+'\n\n'+body.split(/\r?\n/).map(line=>'> '+line).join('\n'):body
 return attachContext('',refs,operationId)+'\n'+content+'\n'
}

// Persist the exact operation before IPC. A missing acknowledgement replays the same Inbox name.
export function captureSession(desktop,owner,hidden,unmount){
 let queue=Promise.resolve(),saving,closed=false
 function bridge(op,args){
   if(owner!==desktop.owner())throw Error('Account changed. Reopen Quick Capture.')
   return desktop.bridge(op,{...args,owner})
 }
 function remember(data){
   queue=queue.catch(()=>{}).then(()=>bridge('capture-draft',{data}))
   return queue
 }
 async function close(){
   if(closed)return
   closed=true
   unmount()
   if(hidden)await desktop.returnToTray()
 }
 async function leave(data){
   // When login completes, preserve the previous owner's last confirmed draft.
   if(owner===desktop.owner()){
     try{await remember(data)}
     catch(error){if(owner===desktop.owner())throw error}
   }
   await close()
 }
 async function save(draft,folder,pair){
   await remember(draft)
   if(!folder||folder.single)throw Error('Open a folder first')
   if(owner&&pair)await bridge('pair',{id:folder.id})
   const text=captureText(draft.body,draft.refs,draft.key,draft.title)
   const path=await bridge('capture',{id:folder.id,key:draft.key,text})
   await remember(null)
   await close()
   await desktop.didCapture?.(path)
 }
 return {remember,close,leave,bridge,commit(draft,folder,pair=false){
   if(closed)return Promise.resolve()
   saving??=save(draft,folder,pair).finally(()=>{saving=null})
   return saving
 }}
}
