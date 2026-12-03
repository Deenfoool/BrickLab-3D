import {blackBox,normalizeBlackBox} from './black-box.js?v=1'
import {clearVersionCheck,versionSnapshot,normalizeVersionCheck} from './version-inspector.js?v=1'
import { crashRecovery, normalizeRecovery } from './crash-recovery.js?v=1'
import { performanceInspector, normalizePerformance } from './performance-inspector.js?v=1'
// Support reports are opt-in, bounded and contain only a fixed diagnostic schema.
export const diagnosticFilename = 'bricklab-diagnostics.json'
export const diagnosticLimit = 64 * 1024
const stages = new Set(['app','route','js.error','js.rejection','resource','webgl.lost','catalog.config','catalog.list','catalog.set','catalog.parts','catalog.error','catalog.open','build.start','editor.mount','books.lookup','pdf.library','pdf.document','pdf.prepare','pdf.render','pdf.preview','pdf.access','pdf.regions','pdf.recognition','system.modules','system.worker','system.wasm','system.webgl','system.local-storage','system.indexed-db','system.pdf','system.health','system.catalog'])
const states = new Set(['start','ok','error','abort','info'])
const areas = new Set(['home','editor','sets','kinematics','other','library','projects','examples'])
const names = new Set(['Error','TypeError','RangeError','SyntaxError','ReferenceError','SecurityError','AbortError','TimeoutError','NetworkError','NotSupportedError','QuotaExceededError','InvalidStateError','InvalidPDFException','MissingPDFException','UnexpectedResponseException','RenderingCancelledException','UnknownErrorException'])
const caps = ['abortAny','abortTimeout','abortThrow','promiseWithResolvers','structuredClone','workers','wasm','webgl2Api','offscreenCanvas','indexedDB','localStorage','serviceWorker','webCodecs','webGPU','resizeObserver','importMaps','secure','decompressionStream']
const int = (v,min,max) => Number.isSafeInteger(v)&&v>=min&&v<=max?v:null
const num = (v,min,max) => typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max?Math.round(v*100)/100:null
const token = (v,re) => typeof v==='string'&&re.test(v)?v:null
const safeSet = v => token(v,/^[0-9]{3,8}-[0-9]{1,2}$/)
const safeVersion = v => token(v,/^[a-zA-Z0-9.-]{1,60}$/)
const safeRequestId = v => token(v,/^(?!0{32}$)[a-f0-9]{32}$/)
const framePattern = /^(?:src\/[a-zA-Z0-9_./-]{1,120}\.m?js|vendor\/pdfjs\/[a-zA-Z0-9_.-]{1,60}\.mjs):\d{1,7}:\d{1,7}$/
const knownCodes = new Set(['abort-any-missing','promise-with-resolvers-missing','abort-timeout-missing','fetch-failed','module-load-failed','catalog-disabled','invalid-inventory','invalid-page','webgl-init','palette-load','timeout','quota','unknown'])
function codeFor(error) {
 const m=String(error?.message??'').slice(0,600)
 if(/AbortSignal\.any.*(?:not a function|undefined)/i.test(m))return 'abort-any-missing'
 if(/AbortSignal\.timeout.*(?:not a function|undefined)/i.test(m))return 'abort-timeout-missing'
 if(/Promise\.withResolvers.*(?:not a function|undefined)/i.test(m))return 'promise-with-resolvers-missing'
 if(/failed to fetch|networkerror|load failed/i.test(m))return 'fetch-failed'
 if(/dynamically imported module|module script/i.test(m))return 'module-load-failed'
 if(/^api-[1-5]\d\d$/.test(m))return m
 if(knownCodes.has(m))return m
 if(knownCodes.has(error?.code))return error.code
 if(error?.name==='TimeoutError'||/timed out/i.test(m))return 'timeout'
 if(error?.name==='QuotaExceededError')return 'quota'
 return 'unknown'
}
function framesFor(error) {
 const stack=typeof error?.stack==='string'?error.stack.slice(0,16000):''
 return [...stack.matchAll(/\/((?:src\/[a-zA-Z0-9_./-]{1,120}\.m?js|vendor\/pdfjs\/[a-zA-Z0-9_.-]{1,60}\.mjs))(?:\?[^:\s)]*)?:(\d{1,7}):(\d{1,7})/g)].slice(0,6).map(m=>m[1]+':'+m[2]+':'+m[3])
}
function safeEvent(e) {
 if(!e||!stages.has(e.stage)||!states.has(e.state)||int(e.at,0,9e15)===null)return null
 return {at:e.at,stage:e.stage,state:e.state,area:areas.has(e.area)?e.area:null,set:safeSet(e.set),page:int(e.page,1,5000),http:int(e.http,100,599),ms:int(e.ms,0,600000),error:names.has(e.error)?e.error:null,code:knownCodes.has(e.code)||token(e.code,/^api-[1-5]\d\d$/)?e.code:null,frames:Array.isArray(e.frames)?e.frames.filter(f=>token(f,framePattern)) .slice(0,6):[],...(safeRequestId(e.requestId)?{requestId:e.requestId}:{})}
}
function safeContext(e={}) {
 return {set:safeSet(e.set),page:int(e.page,1,5000),parts:int(e.parts,0,1000000),connections:int(e.connections,0,2000000)}
}
function safeEnvironment(e={}) {
 const c=e.capabilities??{}
 return {browser:token(e.browser,/^(?:HuaweiBrowser|Chrome|Chromium|Firefox|Edg|Safari|Other)(?: [0-9.]{1,24})?$/),engine:token(e.engine,/^(?:Chromium|WebKit|Gecko) [0-9.]{1,24}$/),os:token(e.os,/^(?:Android|HarmonyOS|Windows|iOS|macOS|Linux|Other)(?: [0-9._]{1,16})?$/),model:token(e.model,/^[A-Z0-9]{2,12}-[A-Z0-9]{2,12}$/),viewportWidth:int(e.viewportWidth,0,30000),viewportHeight:int(e.viewportHeight,0,30000),screenWidth:int(e.screenWidth,0,30000),screenHeight:int(e.screenHeight,0,30000),pixelRatio:num(e.pixelRatio,0,20),cores:int(e.cores,1,256),memoryGB:num(e.memoryGB,0,256),touchPoints:int(e.touchPoints,0,100),online:typeof e.online==='boolean'?e.online:null,connection:token(e.connection,/^(?:slow-2g|2g|3g|4g)$/),rtt:int(e.rtt,0,60000),capabilities:Object.fromEntries(caps.map(k=>[k,typeof c[k]==='boolean'?c[k]:null]))}
}
export function normalizeSupportReport(value) {
 if(!value||value.format!=='bricklab-support-diagnostics'||value.version!==1||!Array.isArray(value.events))return null
 const capturedAt=int(value.capturedAt,0,9e15)
 if(capturedAt===null)return null
 return {format:'bricklab-support-diagnostics',version:1,capturedAt,appVersion:safeVersion(value.appVersion),area:areas.has(value.area)?value.area:'other',environment:safeEnvironment(value.environment??{}),context:safeContext(value.context??{}),events:value.events.slice(-80).map(safeEvent).filter(e=>e&&e.at<=capturedAt&&capturedAt-e.at<=1800000),...(normalizePerformance(value.performance)?{performance:normalizePerformance(value.performance)}:{}),...(normalizeRecovery(value.recovery,capturedAt)?{recovery:normalizeRecovery(value.recovery,capturedAt)}:{}),...(normalizeVersionCheck(value.versionCheck)?{versionCheck:normalizeVersionCheck(value.versionCheck)}:{}),...(normalizeBlackBox(value.blackBox,capturedAt)?{blackBox:normalizeBlackBox(value.blackBox,capturedAt)}:{})}
}
export function validSupportReport(value) {
 try { const clean=normalizeSupportReport(value);return !!clean&&JSON.stringify(clean)===JSON.stringify(value) } catch { return false }
}
function environment(win) {
 const nav=win.navigator??{},ua=String(nav.userAgent??''),match=re=>ua.match(re)?.[1],chrome=match(/(?:Chrome|Chromium)\/([\d.]+)/),huawei=match(/HuaweiBrowser\/([\d.]+)/),edge=match(/Edg(?:A|iOS)?\/([\d.]+)/),firefox=match(/(?:Firefox|FxiOS)\/([\d.]+)/),safari=match(/Version\/([\d.]+).*Safari/),android=match(/Android ([\d.]+)/),ios=match(/(?:iPhone OS|CPU OS) ([\d_]+)/),mac=match(/Mac OS X ([\d_]+)/),windows=match(/Windows NT ([\d.]+)/)
 const browser=huawei?'HuaweiBrowser '+huawei:edge?'Edg '+edge:chrome?'Chrome '+chrome:firefox?'Firefox '+firefox:safari?'Safari '+safari:'Other'
 const os=ua.includes('HarmonyOS')?'HarmonyOS':android?'Android '+android:ios?'iOS '+ios:windows?'Windows '+windows:mac?'macOS '+mac:ua.includes('Linux')?'Linux':'Other'
 const has=k=>typeof win[k]==='function',probe=fn=>{try{return !!fn()}catch{return false}}
 const capabilities={abortAny:typeof win.AbortSignal?.any==='function',abortTimeout:typeof win.AbortSignal?.timeout==='function',abortThrow:typeof win.AbortSignal?.prototype?.throwIfAborted==='function',promiseWithResolvers:typeof win.Promise?.withResolvers==='function',structuredClone:has('structuredClone'),workers:has('Worker'),wasm:typeof win.WebAssembly==='object',webgl2Api:has('WebGL2RenderingContext'),offscreenCanvas:has('OffscreenCanvas'),indexedDB:probe(()=>win.indexedDB),localStorage:probe(()=>win.localStorage),serviceWorker:probe(()=>nav.serviceWorker),webCodecs:has('VideoEncoder')&&has('VideoFrame'),webGPU:probe(()=>nav.gpu),resizeObserver:has('ResizeObserver'),importMaps:probe(()=>win.HTMLScriptElement?.supports?.('importmap')),secure:!!win.isSecureContext,decompressionStream:has('DecompressionStream')}
 return safeEnvironment({browser,engine:chrome?'Chromium '+chrome:firefox?'Gecko '+firefox:match(/AppleWebKit\/([\d.]+)/)?'WebKit '+match(/AppleWebKit\/([\d.]+)/):null,os,model:match(/;\s*([A-Z0-9]{2,12}-[A-Z0-9]{2,12})(?:;|\))/),viewportWidth:win.innerWidth,viewportHeight:win.innerHeight,screenWidth:win.screen?.width,screenHeight:win.screen?.height,pixelRatio:win.devicePixelRatio,cores:nav.hardwareConcurrency,memoryGB:nav.deviceMemory,touchPoints:nav.maxTouchPoints,online:nav.onLine,connection:nav.connection?.effectiveType,rtt:nav.connection?.rtt,capabilities})
}
export function createSupportCollector({clock=Date.now,limit=80}={}) {
 const entries=[]
 return {
  clear(){entries.length=0},
  record(stage,state='info',data={}) {
   try {
    const error=data.error
    const event=safeEvent({at:clock(),stage,state,area:data.area,set:data.set,page:data.page,http:data.http,ms:data.ms,requestId:data.requestId,error:error?(names.has(error.name)?error.name:'Error'):null,code:error?codeFor(error):null,frames:error?framesFor(error):[]})
    if(!event)return
    entries.push(event)
    while(entries.length>Math.min(80,Math.max(1,limit)))entries.shift()
   }catch{/* Diagnostics must not interrupt BrickLab. */}
  },
  snapshot(win,appVersion,area,context) {
   return normalizeSupportReport({format:'bricklab-support-diagnostics',version:1,capturedAt:clock(),appVersion,area,environment:environment(win),context,events:entries})
  }
 }
}
const collector=createSupportCollector()
export const recordDiagnostic=(stage,state,data)=>collector.record(stage,state,data)
export const clearSupportDiagnostics=()=>{collector.clear();performanceInspector.clear();crashRecovery.clear();clearVersionCheck();blackBox.clear()}
export const supportReport=(win,version,area,context,includeFixture=false)=>{const report=collector.snapshot(win,version,area,context),performance=performanceInspector.snapshot(),recovery=crashRecovery.snapshot(),versionCheck=versionSnapshot(),history=blackBox.snapshot(includeFixture);return normalizeSupportReport({...report,...(performance?{performance}:{}),...(recovery?{recovery}:{}),...(versionCheck?{versionCheck}:{}),...(history?.events.length||history?.fixture?{blackBox:history}:{})})}
export async function diagnosticFetch(stage,input,options,meta={},fetcher=globalThis.fetch) {
 const start=Date.now();recordDiagnostic(stage,'start',meta)
 try {const response=await fetcher(input,options);let requestId;try{requestId=response.headers?.get?.('X-BrickLab-Request-Id')}catch{}recordDiagnostic(stage,response.ok?'ok':'error',{...meta,http:response.status,ms:Date.now()-start,requestId});return response}
 catch(error){const reason=options?.signal?.reason,timeout=reason?.name==='TimeoutError'||error?.name==='TimeoutError';recordDiagnostic(stage,options?.signal?.aborted&&!timeout?'abort':'error',{...meta,error:timeout&&reason?.name==='TimeoutError'?reason:error,ms:Date.now()-start});throw error}
}
if(typeof window!=='undefined'){
 recordDiagnostic('app','start')
 window.addEventListener('error',e=>recordDiagnostic(e.error||e.message?'js.error':'resource','error',{error:e.error??(e.message?{name:'Error',message:e.message,stack:typeof e.filename==='string'?e.filename+':'+e.lineno+':'+e.colno:''}:undefined)}),true)
 window.addEventListener('unhandledrejection',e=>recordDiagnostic('js.rejection','error',{error:e.reason}))
 window.addEventListener('webglcontextlost',()=>recordDiagnostic('webgl.lost','error'),true)
}
