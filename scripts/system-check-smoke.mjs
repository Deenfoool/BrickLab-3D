// Read-only browser acceptance for the real probes; never submits a support ticket.
import {chromium,firefox,webkit} from 'playwright'
const url=new URL(process.env.BRICKLAB_URL||'http://127.0.0.1:8080/')
const engines={chromium,firefox,webkit},selected=(process.env.BRICKLAB_ENGINES||'chromium,firefox,webkit').split(',')
let failures=0
for(const name of selected){
 let browser
 try{
  if(!engines[name])throw Error('Unknown browser engine')
  browser=await engines[name].launch({headless:process.env.BRICKLAB_HEADED!=='1'})
  const context=await browser.newContext()
  // Keep the PDF fixture and all test traffic on the selected BrickLab origin.
  await context.route('**/*',r=>new URL(r.request().url()).origin===url.origin?r.continue():r.abort())
  const page=await context.newPage()
  await page.goto(new URL('/api/health',url).href,{waitUntil:'domcontentloaded'})
  const result=await page.evaluate(async()=>{
   const {runSystemCheck}=await import('/src/feedback/system-check.js?v=1')
   const rows=await runSystemCheck({win:window})
   return rows.map(({id,state,ms,error,http})=>({id,state,ms,error:error?.name,http}))
  })
  const fail=result.length!==9||result.some(r=>r.state!=='ok'&&!(r.id==='catalog'&&r.state==='info'))
  if(fail)failures++
  console.log(JSON.stringify({engine:name,version:browser.version(),status:fail?'FAIL':'PASS',checks:result}))
 }catch(e){failures++;console.error(JSON.stringify({engine:name,status:'FAIL',reason:String(e.message).slice(0,300)}))}
 finally{await browser?.close()}
}
if(failures)process.exitCode=1
