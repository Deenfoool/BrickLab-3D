// Feature detection rather than browser-name/version gates.
export function graphicsProfile(preference,win=globalThis) {
 const nav=win.navigator||{}
 const mobile=!!win.matchMedia?.('(pointer: coarse)').matches
 const constrained=(Number(nav.deviceMemory)>0&&Number(nav.deviceMemory)<=4)||(Number(nav.hardwareConcurrency)>0&&Number(nav.hardwareConcurrency)<=4)
 const quality=['low','balanced','high'].includes(preference)?preference:constrained?'low':mobile?'balanced':'high'
 return {quality,antialias:quality!=='low',pixelRatio:Math.min(Number(win.devicePixelRatio)||1,{low:.75,balanced:1.25,high:1.75}[quality])}
}
export function browserCapabilities(win=globalThis) {
 const has=name=>typeof win[name]==='function'
 const result={secure:!!win.isSecureContext,importMaps:!!win.HTMLScriptElement?.supports?.('importmap'),gzip:has('DecompressionStream'),resizeObserver:has('ResizeObserver'),pointerEvents:has('PointerEvent'),structuredClone:has('structuredClone'),webCodecs:has('VideoEncoder')&&has('VideoFrame'),mediaRecorder:has('MediaRecorder'),webgl2:null}
 try {
  const existing=win.document?.querySelector('#editor [data-el="viewport"] canvas')
  const canvas=existing||win.document?.createElement('canvas')
  if(canvas){
   const context=canvas.getContext('webgl2')
   result.webgl2=!!context&&!context.isContextLost?.()
   if(!existing)context?.getExtension('WEBGL_lose_context')?.loseContext()
  }
 }catch{result.webgl2=false}
 return result
}
export function observeSize(host,callback,win=globalThis) {
 if(typeof win.ResizeObserver==='function'){
  const observer=new win.ResizeObserver(callback);observer.observe(host);return observer
 }
 let active=true
 const update=()=>{if(active)callback()}
 win.addEventListener('resize',update)
 Promise.resolve().then(update)
 return {disconnect(){active=false;win.removeEventListener('resize',update)}}
}
