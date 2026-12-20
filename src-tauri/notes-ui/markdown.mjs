import {unified} from 'unified'
import parse from 'remark-parse'
import gfm from 'remark-gfm'
import math from 'remark-math'
import frontmatter from 'remark-frontmatter'
import rehype from 'remark-rehype'
import stringify from 'rehype-stringify'
import {visit,SKIP} from 'unist-util-visit'
import {toString} from 'mdast-util-to-string'
import {parseDocument} from 'yaml'
import katex from 'katex'

const parser=unified().use(parse).use(gfm).use(math).use(frontmatter,['yaml'])
const el=(tagName,properties,children=[])=>({type:'element',tagName,properties,children})
const txt=value=>({type:'text',value})
const local=url=>url&&!/^[a-z][\w+.-]*:|^[\\/]|[\\\0]/i.test(url)
const handlers={
 html:(_,n)=>txt(n.value),
 yaml:()=>null,
 wiki:(_,n)=>el('a',{href:'#',dataWiki:n.target},[txt(n.label)]),
 image:(_,n)=>el('span',local(n.url)?{dataImage:n.url}:{className:['remote-image']},[txt(n.alt||n.url)]),
 link:(state,n)=>el('a',local(n.url)?{href:'#',dataLink:n.url}:/^https?:\/\//i.test(n.url)?{href:'#',dataExternal:n.url}:{},state.all(n)),
 math:(_,n)=>formula(n,true),inlineMath:(_,n)=>formula(n,false)
}
function formula(node,displayMode){
 try{
   const value=katex.renderToString(node.value,{displayMode,trust:false,maxSize:20,maxExpand:500,throwOnError:true,strict:'error',output:'html'})
   return {type:'raw',value,position:node.position}
 }catch{return el('code',{className:['math-error']},[txt(node.value)])}
}
// Only the KaTeX handler emits raw HTML. User HTML is converted to text above.
const renderer=unified().use(rehype,{handlers,clobberPrefix:'dd-'})
const writer=unified().use(stringify,{allowDangerousHtml:true})
export function yamlDocument(raw){
 if(raw.length>65536)throw Error('Frontmatter too large')
 const doc=parseDocument(raw,{schema:'core',uniqueKeys:true})
 if(doc.errors.length||doc.warnings.length)throw Error('Invalid frontmatter')
 const data=doc.toJS({maxAliasCount:0})
 if(data!==null && (typeof data!=='object'||Array.isArray(data)))throw Error('Expected YAML mapping')
 return {doc,data:data||{}}
}
export async function withPrintPreview(source,{mount,ready,print}){
 const root=mount(parseMarkdown(source).html)
 try{
   await ready(root)
   return await print()
 }finally{root.remove()}
}
export function parseMarkdown(source,{indexOnly=false,legacyLinks=false}={}){
 const bom=source.startsWith("\ufeff")?1:0
 const ast=parser.parse(source.slice(bom)),outline=[],links=[],images=[],imageLinks=[],tasks=[],openTasks=[],tags=new Set(),blocks=[]
 let meta={},yamlError=''
 const span=n=>[n.position.start.offset+bom,n.position.end.offset+bom]
 const definitions=new Map()
 visit(ast,'definition',n=>{if(!definitions.has(n.identifier))definitions.set(n.identifier,n)})
 visit(ast,(n,i,parent)=>{
   if(!n.position)return
   const [from,to]=span(n),raw=source.slice(from,to)
   if(n.type==='yaml'){
     try{meta=yamlDocument(n.value).data}catch(e){yamlError=e.message}
   }else if(n.type==='heading'){
     outline.push({level:n.depth,title:toString(n),from,to})
   }else if(n.type==='blockquote'&&/^>\s*\[![\w-]+\]/.test(raw)){
     n.data={hProperties:{className:['callout']}}
   }else if(n.type==='listItem'&&typeof n.checked==='boolean'){
     const pos=from+raw.search(/\[[ xX]\]/)+1
     tasks.push(pos);n.data={hProperties:{dataTask:pos}}
     if(n.checked===false&&openTasks.length<6){
       const label=toString(n).replace(/^\[[\sxX]\]\s*/,'').replace(/\s+/g,' ').trim()
       if(label)openTasks.push(label)
     }
   }else if(['linkReference','imageReference'].includes(n.type)){
     const def=definitions.get(n.identifier)
     if(def){n.type=n.type==='linkReference'?'link':'image';n.url=def.url}
   }
   if(n.type==='link'||n.type==='image'){
     if(local(n.url)||(legacyLinks&&n.type==='link'&&n.url.startsWith('note://'))){
       const image=n.type==='image'
       if(image)images.push(n.url)
       const def=n.identifier&&definitions.get(n.identifier)
       const [start,end]=def?span(def):[from,to]
       const original=source.slice(start,end)
       const prefix=def?/^\[(?:\\.|[^\]])*\]:\s*<?/.exec(original)?.[0].length:
         original.indexOf('](',Math.max(0,(n.children?.at(-1)?.position?.end.offset??0)+bom-from))
       const pos=def?prefix:prefix<0?undefined:prefix+2+original.slice(prefix+2).match(/^\s*<?/)[0].length
       if(pos!=null&&original.startsWith(n.url,pos))(image?imageLinks:links).push({target:n.url,from:start+pos,to:start+pos+n.url.split('#')[0].length,wiki:false,image})
       else if(!image) links.push({target:n.url,reference:true,wiki:false})
     }
     // A linked image has a separate destination and source range.
     if(n.type==='image')return SKIP
     return
   }
   if(n.type==='text'&&parent.type!=='link'){
     for(const m of raw.matchAll(/(?:^|\s)#([\p{L}\p{N}_/-]+)/gu))tags.add(m[1])
     const parts=[];let start=0
     for(const m of raw.matchAll(/(?<!\\)\[\[([^\]\n|]+)(?:\|([^\]\n]+))?\]\]/g)){
       const pos=from+m.index+2
       links.push({wiki:true,target:m[1],from:pos,to:pos+m[1].split('#')[0].length})
       parts.push(txt(raw.slice(start,m.index)),{type:'wiki',target:m[1],label:m[2]||m[1]})
       start=m.index+m[0].length
     }
     if(parts.length){parts.push(txt(raw.slice(start)));parent.children.splice(i,1,...parts);return [SKIP,i+parts.length]}
   }
 })
 for(const tag of [].concat(meta.tags||[]))if(typeof tag==='string')tags.add(tag)
 const data={outline,links,images,imageLinks,tasks,openTasks,meta,yamlError,tags:[...tags],blocks}
 if(indexOnly)return data
 const tree=renderer.runSync(ast)
 let h=0
 visit(tree,'element',n=>{
   if(n.tagName==='input'&&n.properties.type==='checkbox')delete n.properties.disabled
   if(/^h[1-6]$/.test(n.tagName)&&outline[h])n.properties.dataHeading=outline[h++].from
 })
 for(const child of tree.children){
    if(child.position&&['element','raw'].includes(child.type)){
      const [from,to]=span(child)
      blocks.push({from,to,html:writer.stringify(child)})
    }
 }
 return {...data,html:writer.stringify(tree)}
}
