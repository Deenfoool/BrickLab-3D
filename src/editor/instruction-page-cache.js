// A revision owns its page promises. Failures are retryable, and callers share
// in-flight work instead of rendering a preview again during PDF export.
export function createPageCache(count,render){
 if(!Number.isInteger(count)||count<1||count>4096)throw Error('invalid_pages')
 const pages=new Map(),ready=new Set()
 const controller=new AbortController()
 return {
  get(index){
   if(!Number.isInteger(index)||index<0||index>=count)return Promise.reject(Error('invalid_page'))
   if(controller.signal.aborted)return Promise.reject(controller.signal.reason)
   if(!pages.has(index)){
    const promise=Promise.resolve().then(()=>{controller.signal.throwIfAborted();return render(index,controller.signal)}).then(value=>{controller.signal.throwIfAborted();ready.add(index);return value})
    pages.set(index,promise)
    promise.catch(()=>{if(pages.get(index)===promise)pages.delete(index)})
   }
   return pages.get(index)
  },
  has:index=>ready.has(index),
  get size(){return ready.size},
  dispose(){controller.abort();pages.clear();ready.clear()}
 }
}
export const detailSizes=Object.freeze({detailed:2,standard:4,compact:8})

export function instructionInventory(parts,catalog,language,includeIds=true){
 const rows=new Map()
 for(const p of parts){
  const item=catalog[p.design],color=p.color??item?.color??'',key=JSON.stringify([p.design,color]),name=item?.[language]??p.design
  if(!rows.has(key))rows.set(key,{name,design:p.design,color,count:0})
  rows.get(key).count++
 }
 return [...rows.values()].map(r=>({...r,label:r.name+(includeIds&&r.name!==r.design?' · '+r.design:'')+(r.color!==''?' · '+r.color:'')}))
}
export function instructionBook(steps,inventory,{cover=true,partsList=true,orientation='portrait',descriptors=null,guides=[]}={}){
 const book=descriptors?[...descriptors]:steps.map((s,step)=>({kind:'step',step,parts:s.ids.length}))
 if(cover)book.unshift({kind:'cover'})
 if(guides.length)book.push({kind:'guides',rows:guides})
 if(partsList){
  const limit=orientation==='landscape'?22:32
  for(let i=0;i<inventory.length;i+=limit)book.push({kind:'inventory',rows:inventory.slice(i,i+limit)})
 }
 return book
}
