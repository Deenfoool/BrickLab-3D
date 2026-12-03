// Read-only guest smoke tests against a deployed BrickLab instance.
// Run with a matching Playwright package and browser installation.
import {chromium, firefox, webkit} from 'playwright'
const base = new URL(process.env.BRICKLAB_URL || 'https://bricklab-3d.ru/')
const timeout = Number(process.env.BRICKLAB_TIMEOUT || 120000)
const selected = new Set((process.env.BRICKLAB_ENGINES || 'chromium,firefox,webkit').split(','))
const desktop = {viewport:{width:1440,height:900},deviceScaleFactor:1}
const phone = {viewport:{width:390,height:844},deviceScaleFactor:2,hasTouch:true}
const tablet = {viewport:{width:1280,height:800},deviceScaleFactor:1.5,hasTouch:true}
const profiles = [['desktop',desktop],['phone',phone],['tablet',tablet]]
const profileFilter=new Set((process.env.BRICKLAB_PROFILES||'desktop,phone,tablet').split(','))
const scenarioFilter=new Set((process.env.BRICKLAB_SCENARIOS||'empty,buggy').split(','))
const mapMode=process.env.BRICKLAB_MAP_MODE||'normal'
const repeats=Number(process.env.BRICKLAB_REPEAT||1)
if(!Number.isInteger(repeats)||repeats<1||repeats>20)throw Error('BRICKLAB_REPEAT must be 1..20')
const diagnostic=process.env.BRICKLAB_DIAGNOSTICS==='1'
const deferProbe=process.env.BRICKLAB_PROBE_AFTER_EDITOR==='1'
const results = []
const short = v => String(v).slice(0,500)
function output(row){results.push(row);console.log(JSON.stringify(row))}
async function capabilities(page,useEditorCanvas=false){
 return page.evaluate(useEditorCanvas=>{
  let webgl2=false
  try {
   const canvas=useEditorCanvas?document.querySelector('#editor [data-el="viewport"] canvas'):document.createElement('canvas')
   const context=canvas?.getContext('webgl2')
   webgl2=!!context&&!context.isContextLost()
   if(!useEditorCanvas)context?.getExtension('WEBGL_lose_context')?.loseContext()
  }catch{}
  return {webgl2,secure:isSecureContext,importMaps:typeof HTMLScriptElement.supports==='function'&&HTMLScriptElement.supports('importmap'),gzip:typeof DecompressionStream==='function',resizeObserver:typeof ResizeObserver==='function',pointer:typeof PointerEvent==='function',objectHasOwn:typeof Object.hasOwn==='function',structuredClone:typeof structuredClone==='function',webCodecs:typeof VideoEncoder==='function',mediaRecorder:typeof MediaRecorder==='function'}
 },useEditorCanvas)
}
async function ready(page){
 await page.waitForFunction(()=>{
  const root=document.querySelector('#editor')
  if(!root||root.hidden||root.inert)return false
  return !!root.querySelector('.editor-loading [role="alert"]')||!!root.querySelector('[data-el="viewport"] canvas')
 },undefined,{timeout,...(diagnostic?{polling:250}:{})})
 const problem=page.locator('#editor .editor-loading [role="alert"]')
 if(await problem.count())throw Error('Editor error: '+await problem.first().innerText())
 await page.locator('#editor [data-el="viewport"] canvas').first().waitFor({state:'visible',timeout})
}
async function scenario(browser,engine,version,profile,settings,name,hash,button,attempt){
 let context, page, caps, stage='navigation'
 const errors=[], assets=[], warnings=[], apiErrors=[], optionalErrors=[]
 let startupSeconds, contextRecovery, startupBefore
 const timings={},pending=new Map(),requests=[],snapshots=[]
 let watchdog,reading=false,readTask
 const start=Date.now()
 const push=(arr,v)=>{const entry=short(v);if(arr.length<30&&!arr.includes(entry))arr.push(entry)}
 const elapsed=()=>Math.round((Date.now()-start)/100)/10
 const routeName=()=>{try{const hash=new URL(page.url()).hash;return hash.startsWith('#project/')?'project':hash.slice(1)||'home'}catch{return 'unknown'}}
 function relevant(url){try{const u=new URL(url);if(u.origin!==base.origin)return null;return /^\/(?:src|catalog|vendor|assets|examples|api)\//.test(u.pathname)?u.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi,'[id]'):null}catch{return null}}
 function complete(request,event){
  const item=pending.get(request);if(!item)return
  pending.delete(request)
  requests.push({...item,event,seconds:Math.round((Date.now()-item.started)/100)/10,started:undefined})
  if(requests.length>30)requests.shift()
 }
 async function snapshot(label){
  if(!diagnostic||!page)return
  const record={label,stage,seconds:elapsed(),route:routeName(),pending:[...pending.values()].map(({path,started,status})=>({path,status,seconds:Math.round((Date.now()-started)/100)/10})).sort((a,b)=>b.seconds-a.seconds).slice(0,20)}
  if(reading){record.dom='previous evaluation still pending'}
  else{
   reading=true
   readTask=page.evaluate(()=>{
    const editor=document.querySelector('#editor'),shell=document.querySelector('.shell'),button=document.querySelector('#buggy-open'),status=document.querySelector('#status')
    const canvas=editor?.querySelector('[data-el="viewport"] canvas')
    return {visibility:document.visibilityState,readyState:document.readyState,shellHidden:shell?.hidden,shellInert:shell?.inert,editorHidden:editor?.hidden,editorInert:editor?.inert,editorChildren:editor?.childElementCount,canvas:canvas?{width:canvas.width,height:canvas.height}:null,alert:editor?.querySelector('.editor-loading [role="alert"]')?.textContent?.slice(0,200),statusKey:status?.dataset.key,exampleDisabled:button?.disabled,exampleState:button?.dataset.exampleState,renderedProject:!editor?.hidden&&!!canvas,loaders:[...document.querySelectorAll('.startup:not([hidden])')].map(e=>({main:e.id==='startup',phase:e.dataset.phase,status:e.querySelector('[data-startup="status"]')?.textContent?.slice(0,120)})),events:window.__bricklabAuditEvents||[]}
   }).then(value=>value,()=>null).finally(()=>{reading=false})
   let limit
   try{record.dom=await Promise.race([readTask,new Promise(resolve=>{limit=setTimeout(()=>resolve('evaluation timeout'),3000)})])}finally{clearTimeout(limit)}
  }
  snapshots.push(record);if(snapshots.length>16)snapshots.shift()
  console.log(JSON.stringify({diagnostic:record}))
 }
 try {
  context=await browser.newContext({...settings,...(engine==='firefox'?{}:{isMobile:profile!=='desktop'}),locale:'ru-RU',reducedMotion:process.env.BRICKLAB_MOTION==='normal'?'no-preference':'reduce'})
  page=await context.newPage()
  if(process.env.BRICKLAB_SUPPRESS_PROJECT_HASHCHANGE==='1')await page.addInitScript(()=>{
   window.addEventListener('hashchange',event=>{if(location.hash.startsWith('#project/'))event.stopImmediatePropagation()},true)
   window.addEventListener('popstate',event=>{if(location.hash.startsWith('#project/'))event.stopImmediatePropagation()},true)
  })
  if(diagnostic){
   await page.addInitScript(()=>{
    const events=window.__bricklabAuditEvents=[]
    const route=()=>location.hash.startsWith('#project/')?'project':location.hash.slice(1)||'home'
    const note=(event,detail)=>{events.push({event,detail,route:route(),ms:Math.round(performance.now())});if(events.length>20)events.shift()}
    document.addEventListener('click',e=>{const target=e.target?.closest?.('#create,#buggy-open');if(target)note('click',target.id+':'+e.isTrusted)},true)
    window.addEventListener('hashchange',()=>note('hashchange'))
    document.addEventListener('visibilitychange',()=>note('visibility',document.visibilityState))
    document.addEventListener('DOMContentLoaded',()=>note('DOMContentLoaded'))
   })
   page.on('request',r=>{const path=relevant(r.url());if(path)pending.set(r,{path,started:Date.now()})})
   page.on('response',r=>{const item=pending.get(r.request());if(item)item.status=r.status()})
   page.on('requestfinished',r=>complete(r,'finished'))
   page.on('requestfailed',r=>complete(r,'failed'))
   page.on('crash',()=>push(errors,'Browser page crashed'))
  }
  page.on('pageerror',e=>push(errors,e.message))
  page.on('console',m=>{
   if(m.type()!=='error'&&m.type()!=='warning')return
   const location=m.location()
   const source=location.url?location.url.split(/[?#]/)[0]+':'+location.lineNumber:''
   push(warnings,m.text()+(source?' @ '+source:''))
  })
  if(process.env.BRICKLAB_NO_GZIP_STREAM==='1')await page.addInitScript(()=>{Object.defineProperty(window,'DecompressionStream',{value:undefined,configurable:true})})
  if(process.env.BRICKLAB_LOCAL_ONLY==='1')await page.route('**/*',route=>new URL(route.request().url()).origin===base.origin?route.continue():route.abort())
  if(mapMode!=='normal')await page.route('https://raw.githubusercontent.com/swift502/Sketchbook/**/world.glb',async route=>{
   if(mapMode==='slow')await new Promise(resolve=>setTimeout(resolve,15000))
   await route.abort().catch(()=>{})
  })
  const isAsset=u=>{try{const x=new URL(u);return x.origin===base.origin&&/^\/(src|catalog|vendor|assets|examples)\//.test(x.pathname)}catch{return false}}
  page.on('response',r=>{
   if(r.status()<400)return
   if(isAsset(r.url()))push(assets,r.status()+' '+new URL(r.url()).pathname)
   else {const u=new URL(r.url());if(u.origin===base.origin&&u.pathname.startsWith('/api/'))push(apiErrors,r.status()+' '+u.pathname)}
  })
  page.on('requestfailed',r=>{
   const error=r.failure()?.errorText||''
   if(/ERR_ABORTED|NS_BINDING_ABORTED/.test(error))return
   if(isAsset(r.url()))push(assets,error+' '+new URL(r.url()).pathname)
   else if(r.url().includes('/Sketchbook/'))push(optionalErrors,error+' Sketchbook')
  })
  const url=new URL(base);url.hash=hash
  await page.goto(url.href,{waitUntil:'domcontentloaded',timeout})
  timings.navigation=elapsed()
  stage='menu'
  startupBefore=await page.evaluate(()=>({hidden:document.querySelector('#startup')?.hidden,phase:document.querySelector('#startup')?.dataset.phase,visibility:document.visibilityState,hash:location.hash}))
  if(!deferProbe&&process.env.BRICKLAB_PROBE_AFTER_MENU!=='1'){caps=await capabilities(page);timings.probe=elapsed()}
  await page.locator('#startup').waitFor({state:'hidden',timeout:mapMode==='normal'?timeout:20000})
  startupSeconds=Math.round((Date.now()-start)/1000)
  if(!caps&&!deferProbe){caps=await capabilities(page);timings.probe=elapsed()}
  await snapshot('before click')
  stage='click'
  if(diagnostic)watchdog=setInterval(()=>{if(!reading)void snapshot('watchdog')},15000)
  await page.locator(button).click({timeout})
  timings.click=elapsed()
  stage='project-route'
  if(diagnostic){
   await snapshot('after click')
   await page.waitForURL(/#project\/[^#]+$/,{timeout})
   timings.projectRoute=elapsed()
   await snapshot('project route')
  }
  stage='editor'
  await ready(page)
  timings.editor=elapsed()
  if(deferProbe)caps=await capabilities(page,true)
  await snapshot('editor ready')
  stage='kinematics'
  const mode=page.locator('#editor [data-el="kinematics"]')
  await mode.click({timeout})
  await page.waitForFunction(()=>document.querySelector('#editor [data-el="kinematics"]')?.getAttribute('aria-pressed')==='true',undefined,{timeout:15000,...(diagnostic?{polling:250}:{})})
  if(process.env.BRICKLAB_CONTEXT_TEST==='1'&&name==='empty'){
   stage='context-recovery'
   const supported=await page.evaluate(()=>{
    const canvas=document.querySelector('#editor [data-el="viewport"] canvas')
    const extension=canvas?.getContext('webgl2')?.getExtension('WEBGL_lose_context')
    if(!extension)return false
    window.__bricklabSmokeLoss=extension
    extension.loseContext();return true
   })
   if(supported){
    await page.locator('#editor [data-webgl-lost="true"]').waitFor({state:'visible',timeout:10000})
    await page.evaluate(()=>window.__bricklabSmokeLoss.restoreContext())
    await page.locator('#editor [data-webgl-lost="true"]').waitFor({state:'hidden',timeout:20000})
    contextRecovery='RESTORED'
   }else contextRecovery='UNAVAILABLE'
  }
  stage='reload'
  await page.reload({waitUntil:'domcontentloaded',timeout})
  await ready(page)
  await page.waitForTimeout(500)
  clearInterval(watchdog)
  await snapshot('reload ready')
  const evidence=diagnostic?{timings,requests,snapshots,probe:deferProbe?'editor canvas':'temporary canvas'}:undefined
  output({engine,version,profile,scenario:name,attempt,status:errors.length||assets.length||apiErrors.some(e=>/^5\d\d /.test(e))?'FAIL':warnings.length||apiErrors.length||optionalErrors.length?'PASS_WITH_WARNINGS':'PASS',seconds:Math.round((Date.now()-start)/1000),caps,errors,assets,warnings,apiErrors,optionalErrors,startupSeconds,startupBefore,contextRecovery,evidence})
 } catch(error) {
  clearInterval(watchdog)
  await snapshot('failure')
  const evidence=diagnostic?{timings,requests,snapshots,probe:deferProbe?'editor canvas':'temporary canvas'}:undefined
  let startupPhase
  try{startupPhase=await page?.locator('#startup').getAttribute('data-phase',{timeout:1000})}catch{}
  output({engine,version,profile,scenario:name,attempt,status:caps?.webgl2===false&&stage==='editor'?'BLOCKED_NO_WEBGL2':'FAIL',stage,seconds:Math.round((Date.now()-start)/1000),reason:short(error.message),caps,errors,assets,warnings,apiErrors,optionalErrors,startupSeconds,startupBefore,startupPhase,contextRecovery,evidence})
 } finally {clearInterval(watchdog);await context?.close().catch(()=>{})}
}
for(const [engine,type] of Object.entries({chromium,firefox,webkit})){
 if(!selected.has(engine))continue
 let browser
 try {
  browser=await type.launch({headless:!(engine==='firefox'&&process.env.BRICKLAB_FIREFOX_HEADED==='1'),...(engine==='chromium'?{args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']}:engine==='firefox'?{firefoxUserPrefs:{'webgl.force-enabled':true}}:{})})
  const version=browser.version()
  for(const [profile,settings] of profiles){
   if(!profileFilter.has(profile))continue
   for(let attempt=1;attempt<=repeats;attempt++){
    if(scenarioFilter.has('empty'))await scenario(browser,engine,version,profile,settings,'empty','projects','#create',attempt)
    if(scenarioFilter.has('buggy'))await scenario(browser,engine,version,profile,settings,'buggy','examples','#buggy-open',attempt)
   }
  }
 }catch(error){output({engine,status:'BLOCKED_BROWSER',reason:short(error.message)})}
 finally{await browser?.close().catch(()=>{})}
}
console.log('=== BROWSER MATRIX SUMMARY ===')
console.log(JSON.stringify(results.map(({engine,version,profile,scenario,attempt,status,stage,reason})=>({engine,version,profile,scenario,attempt,status,stage,reason})),null,2))
if(!results.length||results.some(r=>r.status!=='PASS'&&!(process.env.BRICKLAB_ALLOW_WARNINGS==='1'&&r.status==='PASS_WITH_WARNINGS')))process.exitCode=1
