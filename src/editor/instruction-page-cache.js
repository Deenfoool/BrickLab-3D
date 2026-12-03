// A revision owns its page promises. Failures are retryable, and callers share
// in-flight work instead of rendering a preview again during PDF export.
export function createPageCache(count,render){
 if(!Number.isInteger(count)||count<1||count>100)throw Error('invalid_pages')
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
