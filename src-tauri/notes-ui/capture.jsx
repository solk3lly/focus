import {useState,useRef,useEffect} from 'react'
import {createRoot} from 'react-dom/client'
import {captureSession,matches} from './context.mjs'

function Capture({desktop,initial,folder,session,owner}){
 const dialog=useRef(),saving=useRef(false)
 const [workspace,setFolder]=useState(folder)
 const [draft,setDraft]=useState(initial)
 const [error,setError]=useState('')
 const [busy,setBusy]=useState(false)
 const [pair,setPair]=useState(false)
 const {bridge}=session
 function remember(data){
   const pending=session.remember(data)
   pending.catch(()=>setError('Draft not saved. Retry before closing.'))
   return pending
 }
 useEffect(()=>{dialog.current.showModal();remember(initial)},[])
 const update=body=>{const next={...draft,body};setDraft(next);remember(next)}
 async function perform(fn){
   if(saving.current)return
   saving.current=true;setBusy(true);setError('')
   try{await fn()}catch(e){setError(String(e))}finally{saving.current=false;setBusy(false)}
 }
 function choose(){
   perform(async()=>{
     const next=desktop.folderForCapture?await desktop.folderForCapture():await bridge('capture-folder')
     if(next){setFolder(await bridge('current'));setPair(false)}
   })
 }
 function save(){
   perform(()=>session.commit(draft,workspace,pair))
 }
 const leave=data=>perform(()=>session.leave(data))
 return <dialog ref={dialog} className="dd-capture" aria-label="Quick Capture" onCancel={e=>{e.preventDefault();leave(draft)}}>
 <h2>Quick Capture</h2>
 <small>{draft.title} {draft.refs.map(r=>r.kind==='reader'?'p. '+r.page:r.kind+' · '+r.id).join(' · ')}</small>
 <textarea placeholder="Write a note…" autoFocus disabled={busy} value={draft.body} onChange={e=>update(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey))dialog.current.querySelector('[data-save]').click()}}/>
 {workspace&&!workspace.single&&<small>{workspace.name} / Inbox / {draft.key}.md</small>}
 <button disabled={busy} onClick={choose}>Open Folder</button>
 {owner&&workspace&&!workspace.single&&!workspace.paired&&<label><input type="checkbox" checked={pair} onChange={e=>setPair(e.target.checked)}/> Pair folder with this account</label>}
 {error&&<p role="alert">{error}</p>}
 <footer><button disabled={busy} onClick={()=>leave(null)}>Discard</button><button disabled={busy} onClick={()=>leave(draft)}>Keep draft</button>
 <button data-save disabled={busy||!draft.body.trim()||!workspace||!!workspace.single||!!owner&&!workspace.paired&&!pair} onClick={save}>Save to Inbox</button></footer>
 </dialog>
}
export function mountCapture(desktop){
 let active=false
 desktop.captureBusy=()=>active
 desktop.capture=async({refs=[],title='',body='',hidden=false}={})=>{
   if(active)return
   active=true
   const previous=document.activeElement
   const owner=desktop.owner()
   const host=document.body.appendChild(document.createElement('div'))
   const root=createRoot(host)
   const session=captureSession(desktop,owner,hidden,()=>{root.unmount();host.remove();active=false;previous?.focus()})
   try{
     const saved=await session.bridge('capture-draft')
     if(saved&&(body||refs.length)) {window.alert('Finish the existing capture first, then send this selection again.')}
     const all=[...refs]
     if(owner)for(const ref of desktop.activeRefs())if(!all.some(a=>matches(a,ref)))all.push(ref)
     const initial=saved||{key:crypto.randomUUID(),title,body,refs:all}
     const folder=await session.bridge('current')
     if(owner!==desktop.owner())throw Error('Account changed. Reopen Quick Capture.')
     root.render(<Capture {...{desktop,owner,initial,folder,session}}/>)
   }catch(e){await session.close();window.alert(String(e))}
 }
}
