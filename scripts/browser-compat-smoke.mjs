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
const results = []
const short = v => String(v).slice(0,500)
function output(row){results.push(row);console.log(JSON.stringify(row))}
async function capabilities(page){
 return page.evaluate(()=>{
  let webgl2=false
  try {const context=document.createElement('canvas').getContext('webgl2');webgl2=!!context;context?.getExtension('WEBGL_lose_context')?.loseContext()}catch{}
  return {webgl2,secure:isSecureContext,importMaps:typeof HTMLScriptElement.supports==='function'&&HTMLScriptElement.supports('importmap'),gzip:typeof DecompressionStream==='function',resizeObserver:typeof ResizeObserver==='function',pointer:typeof PointerEvent==='function',objectHasOwn:typeof Object.hasOwn==='function',structuredClone:typeof structuredClone==='function',webCodecs:typeof VideoEncoder==='function',mediaRecorder:typeof MediaRecorder==='function'}
 })
}
async function ready(page){
 await page.waitForFunction(()=>{
  const root=document.querySelector('#editor')
  if(!root||root.hidden||root.inert)return false
  return !!root.querySelector('.editor-loading [role="alert"]')||!!root.querySelector('[data-el="viewport"] canvas')
 },undefined,{timeout})
 const problem=page.locator('#editor .editor-loading [role="alert"]')
 if(await problem.count())throw Error('Editor error: '+await problem.first().innerText())
 await page.locator('#editor [data-el="viewport"] canvas').first().waitFor({state:'visible',timeout})
}
async function scenario(browser,engine,version,profile,settings,name,hash,button){
 let context, page, caps, stage='navigation'
 const errors=[], assets=[], warnings=[]
 const start=Date.now()
 const push=(arr,v)=>{if(arr.length<30)arr.push(short(v))}
 try {
  context=await browser.newContext({...settings,...(engine==='firefox'?{}:{isMobile:profile!=='desktop'}),locale:'ru-RU',reducedMotion:'reduce'})
  page=await context.newPage()
  page.on('pageerror',e=>push(errors,e.message))
  page.on('console',m=>{if(m.type()==='error')push(warnings,m.text())})
  const isAsset=u=>{try{const x=new URL(u);return x.origin===base.origin&&/^\/(src|catalog|vendor|assets|examples)\//.test(x.pathname)}catch{return false}}
  page.on('response',r=>{if(r.status()>=400&&isAsset(r.url()))push(assets,r.status()+' '+r.url())})
  page.on('requestfailed',r=>{if(isAsset(r.url())&&!/ERR_ABORTED|NS_BINDING_ABORTED/.test(r.failure()?.errorText||''))push(assets,r.failure()?.errorText+' '+r.url())})
  const url=new URL(base);url.hash=hash
  await page.goto(url.href,{waitUntil:'domcontentloaded',timeout})
  caps=await capabilities(page)
  stage='menu'
  await page.locator('#startup').waitFor({state:'hidden',timeout})
  await page.locator(button).click({timeout})
  stage='editor'
  await ready(page)
  stage='kinematics'
  const mode=page.locator('#editor [data-el="kinematics"]')
  await mode.click({timeout})
  await page.waitForFunction(()=>document.querySelector('#editor [data-el="kinematics"]')?.getAttribute('aria-pressed')==='true',undefined,{timeout:15000})
  stage='reload'
  await page.reload({waitUntil:'domcontentloaded',timeout})
  await ready(page)
  await page.waitForTimeout(500)
  output({engine,version,profile,scenario:name,status:errors.length||assets.length?'FAIL':warnings.length?'PASS_WITH_WARNINGS':'PASS',seconds:Math.round((Date.now()-start)/1000),caps,errors,assets,warnings})
 } catch(error) {
  output({engine,version,profile,scenario:name,status:caps?.webgl2===false&&stage==='editor'?'BLOCKED_NO_WEBGL2':'FAIL',stage,seconds:Math.round((Date.now()-start)/1000),reason:short(error.message),caps,errors,assets,warnings})
 } finally {await context?.close().catch(()=>{})}
}
for(const [engine,type] of Object.entries({chromium,firefox,webkit})){
 if(!selected.has(engine))continue
 let browser
 try {
  browser=await type.launch({headless:true,...(engine==='chromium'?{args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']}:engine==='firefox'?{firefoxUserPrefs:{'webgl.force-enabled':true}}:{})})
  const version=browser.version()
  for(const [profile,settings] of profiles){
   await scenario(browser,engine,version,profile,settings,'empty','projects','#create')
   await scenario(browser,engine,version,profile,settings,'buggy','examples','#buggy-open')
  }
 }catch(error){output({engine,status:'BLOCKED_BROWSER',reason:short(error.message)})}
 finally{await browser?.close().catch(()=>{})}
}
console.log('=== BROWSER MATRIX SUMMARY ===')
console.log(JSON.stringify(results.map(({engine,version,profile,scenario,status,stage,reason})=>({engine,version,profile,scenario,status,stage,reason})),null,2))
if(!results.length||results.some(r=>r.status!=='PASS'))process.exitCode=1
