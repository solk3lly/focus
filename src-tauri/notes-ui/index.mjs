import {parseMarkdown} from './markdown.mjs'
import {command} from '../ui/notes/files.mjs'

export function record(s,path,text,revision){
 const data=parseMarkdown(text,{indexOnly:true})
 s.docs.set(path,{...data,text,revision})
 s.graph=null
}
export async function indexEntries(s,j,paths,refresh,invoke=command){
 while(paths.length&&s.job===j&&j.phase!=='cancelled'){
  const batch=paths.slice(0,64)
  const before=new Map(batch.map(path=>[path,s.docs.get(path)]))
  const rows=await invoke('index',{id:j.workspaceId,paths:batch,refresh:!!j.refresh||batch.some(path=>!s.docs.has(path))})
  if(s.job!==j||j.phase==='cancelled')return
  if(!rows.length)throw Error('Index stopped')
  for(const row of rows){
    if(s.docs.get(row.path)!==before.get(row.path))continue
    if(row.failed){s.docs.delete(row.path);s.graph=null;j.failed.push(row.path)}
    else if(!row.unchanged&&(!row.revision||row.revision!==before.get(row.path)?.revision))record(s,row.path,row.text,row.revision)
  }
  paths.splice(0,rows.length)
  refresh()
 }
}
