// Explicit, short-lived tests. Never read or modify project storage.
export const systemCheckIds=Object.freeze(['modules','worker','wasm','webgl','local-storage','indexed-db','pdf','health','catalog'])
const unsupported=()=>new DOMException('Feature unavailable','NotSupportedError')
const failed=()=>new Error('system-check-failed')
const aborted=()=>new DOMException('Check cancelled','AbortError')
const timeout=()=>new DOMException('Check timed out','TimeoutError')
function uniqueName(win){
 const bytes=new Uint8Array(12);win.crypto.getRandomValues(bytes)
 return 'bricklab-system-check-'+Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')
}
export function makeCheckPdf(){
 const stream='0 0 0 rg\n0 0 100 100 re f\n'
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources << >> /Contents 4 0 R >>','<< /Length '+stream.length+' >>\nstream\n'+stream+'endstream']
 let pdf='%PDF-1.4\n',offsets=[0]
 objects.forEach((object,i)=>{offsets.push(pdf.length);pdf+=(i+1)+' 0 obj\n'+object+'\nendobj\n'})
 const xref=pdf.length
 pdf+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n'
 return pdf
}
function workerCheck(win,signal){
 if(typeof win.Worker!=='function')throw unsupported()
 return new Promise((resolve,reject)=>{
  const w=new win.Worker(new URL('./system-check-worker.js?v=1',import.meta.url),{type:'module'})
  let done=false
  const finish=error=>{if(done)return;done=true;signal.removeEventListener('abort',cancel);w.terminate();error?reject(error):resolve()}
  const cancel=()=>finish(signal.reason??aborted())
  signal.addEventListener('abort',cancel,{once:true})
  w.onmessage=e=>finish(e.data===42?null:failed())
  w.onerror=e=>{e.preventDefault?.();finish(failed())}
  w.onmessageerror=()=>finish(failed())
  if(signal.aborted)cancel();else try{w.postMessage(21)}catch(e){finish(e)}
 })
}
function webglCheck(win){
 const canvas=win.document.createElement('canvas');canvas.width=canvas.height=2
 let gl
 try{
  gl=canvas.getContext('webgl2',{antialias:false,preserveDrawingBuffer:true})
  if(!gl)throw unsupported()
  gl.viewport(0,0,2,2);gl.clearColor(1,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT)
  const pixel=new Uint8Array(4);gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
  if(gl.isContextLost()||gl.getError()!==gl.NO_ERROR||pixel[0]!==255||pixel[1]!==0||pixel[3]!==255)throw failed()
 }finally{try{gl?.getExtension('WEBGL_lose_context')?.loseContext()}catch{}canvas.width=canvas.height=0}
}
function localCheck(win){
 const key=uniqueName(win),storage=win.localStorage
 if(!storage)throw unsupported()
 try{storage.setItem(key,'bricklab-check');if(storage.getItem(key)!=='bricklab-check')throw failed()}
 finally{storage.removeItem(key)}
}
function idbCheck(win,signal){
 const factory=win.indexedDB
 if(!factory)throw unsupported()
 const name=uniqueName(win)
 return new Promise((resolve,reject)=>{
  let db,done=false,tx
  const cleanup=()=>{try{db?.close()}catch{}try{factory.deleteDatabase(name)}catch{}}
  const finish=error=>{if(done)return;done=true;signal.removeEventListener('abort',cancel);cleanup();error?reject(error):resolve()}
  const cancel=()=>{try{tx?.abort()}catch{}finish(signal.reason??aborted())}
  const request=factory.open(name,1)
  signal.addEventListener('abort',cancel,{once:true})
  request.onupgradeneeded=()=>{if(done){try{request.transaction.abort()}catch{}return}request.result.createObjectStore('check')}
  request.onerror=()=>{if(done)cleanup();else finish(request.error??failed())}
  request.onblocked=()=>finish(failed())
  request.onsuccess=()=>{
   db=request.result;if(done){cleanup();return}
   try{
    tx=db.transaction('check','readwrite');const store=tx.objectStore('check')
    let valid=false;store.put('bricklab-check','probe')
    const get=store.get('probe');get.onsuccess=()=>{valid=get.result==='bricklab-check'}
    tx.oncomplete=()=>finish(valid?null:failed());tx.onabort=()=>finish(tx.error??failed());tx.onerror=()=>finish(tx.error??failed())
   }catch(error){finish(error)}
  }
  if(signal.aborted)cancel()
 })
}
async function pdfCheck(win,signal){
 const {createInstructionPdfReader}=await import('../sets/instruction-pdf.js?v=diagnostics-6')
 if(signal.aborted)throw signal.reason??aborted()
 const reader=createInstructionPdfReader(),canvas=win.document.createElement('canvas')
 const cancel=()=>reader.close()
 signal.addEventListener('abort',cancel,{once:true})
 try{
  const result=await reader.render(new win.Blob([makeCheckPdf()],{type:'application/pdf'}),1,canvas,signal)
  const ctx=canvas.getContext('2d')
  if(!ctx||result.pages!==1||result.pageNumber!==1||canvas.width<1||canvas.height<1)throw failed()
  const pixel=ctx.getImageData(Math.floor(canvas.width/2),Math.floor(canvas.height/2),1,1).data
  if(pixel[0]>20||pixel[1]>20||pixel[2]>20||pixel[3]<250)throw failed()
 }finally{signal.removeEventListener('abort',cancel);reader.close();canvas.width=canvas.height=0}
}
async function apiCheck(win,signal,path,validate){
 const response=await win.fetch(path,{signal,credentials:'omit',cache:'no-store',redirect:'error',headers:{Accept:'application/json'}})
 if(!response.ok){const error=new Error('api-'+response.status);error.http=response.status;throw error}
 const body=await response.json()
 return validate(body)
}
export function createSystemChecks(win){
 return [
  ['modules',async()=>{const module=await import('./system-check-module.js?v=1');if(module.checkValue!==42)throw failed()},5000],
  ['worker',s=>workerCheck(win,s),5000],
  ['wasm',async()=>{if(!win.WebAssembly)throw unsupported();await win.WebAssembly.instantiate(new Uint8Array([0,97,115,109,1,0,0,0]))},3000],
  ['webgl',()=>webglCheck(win),3000],
  ['local-storage',()=>localCheck(win),3000],
  ['indexed-db',s=>idbCheck(win,s),5000],
  ['pdf',s=>pdfCheck(win,s),18000],
  ['health',s=>apiCheck(win,s,'/api/health',d=>{if(d?.status!=='ok'||d?.service!=='bricklab-3d')throw failed();return {}}),5000],
  ['catalog',s=>apiCheck(win,s,'/api/rebrickable/config',d=>{if(typeof d?.enabled!=='boolean')throw failed();return {skipped:!d.enabled}}),5000]
 ]
}
export async function runSystemCheck({win=globalThis,signal,onResult=()=>{},checks=createSystemChecks(win),clock=Date.now}={}){
 const results=[]
 for(const [id,check,limit] of checks){
  if(signal?.aborted)break
  if(!systemCheckIds.includes(id))continue
  const controller=new AbortController(),start=clock()
  let timer,outerAbort
  const gate=new Promise((_,reject)=>{
   outerAbort=()=>{const reason=signal?.reason??aborted();controller.abort(reason);reject(reason)}
   signal?.addEventListener('abort',outerAbort,{once:true})
   timer=setTimeout(()=>{const reason=timeout();controller.abort(reason);reject(reason)},limit)
   if(signal?.aborted)outerAbort()
  })
  let result
  try{
   const value=await Promise.race([gate,Promise.resolve().then(()=>{if(controller.signal.aborted)throw controller.signal.reason;return check(controller.signal)})])
   result={id,state:value?.skipped?'info':'ok',ms:Math.max(0,clock()-start)}
  }catch(error){
   const reason=controller.signal.aborted?controller.signal.reason:error
   result={id,state:signal?.aborted?'abort':'error',ms:Math.max(0,clock()-start),error:reason??error,http:error?.http}
  }finally{clearTimeout(timer);signal?.removeEventListener('abort',outerAbort)}
  if(signal?.aborted)break
  results.push(result)
  try{onResult(result)}catch{/* Reporting must not break probes. */}
 }
 return results
}
