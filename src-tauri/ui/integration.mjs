import {connectStudy} from './notes/context.mjs'

export async function installNotesBridge(desktop,invoke){
 const {mountCapture}=await import('/dot-dash/capture.js')
 desktop.owner=()=>window.focusMemberId||''
 desktop.bridge=(op,args={})=>invoke('note_command',{arg:{owner:desktop.owner(),op,...args}})
 desktop.openExternal=url=>invoke('open_resource',{url})
 desktop.returnToTray=()=>invoke('capture_done')
 connectStudy(desktop)
 mountCapture(desktop)
 connectReader(desktop,document,message=>window.alert(message))
}
export function connectReader(desktop,view,notify){
 let selection
 view.addEventListener('selectionchange',()=>{
  const sel=view.getSelection()
  const el=sel?.anchorNode?.parentElement
  const article=el?.closest('.reading-body')
  if(article&&article.contains(sel.focusNode)&&sel.toString().trim()){
    const anchor=el.closest('[id]')
    selection={article,owner:desktop.owner(),body:sel.toString(),anchorId:anchor&&article.contains(anchor)?anchor.id:''}
  }
 })
 let sending=false
 view.addEventListener('click',async event=>{
  const b=event.target.closest?.('[data-dd-kind]')
  if(!b||sending)return
  event.preventDefault()
  sending=true
  try{
    const {ddKind:kind,ddId:id,ddTitle:title,ddPage}=b.dataset
    const ref=kind==='reader'?{kind,materialId:id,page:Number(ddPage)}:{kind,id}
    if(b.hasAttribute('data-dd-quote')){
      const quote=selection
      selection=null
      if(!quote?.article.isConnected||quote.owner!==desktop.owner()||
         quote.article!==b.closest('.reading-view')?.querySelector('.reading-body'))throw Error('Select a paragraph in Reader first')
      if(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/.test(quote.anchorId))ref.anchorId=quote.anchorId
      await desktop.capture({body:quote.body,title,refs:[ref]})
    }else{
      await desktop.bridge('intent',{data:{refs:[ref],title}})
      if(!await desktop.switchProject('dot-dash')){await desktop.bridge('intent',{data:null});throw Error('Finish pending saves first')}
    }
  }catch(e){notify(String(e))}finally{sending=false}
 },true)
}
