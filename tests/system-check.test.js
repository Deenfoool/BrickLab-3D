import test from 'node:test'
import assert from 'node:assert/strict'
import { makeCheckPdf,runSystemCheck,createSystemChecks } from '../src/feedback/system-check.js'
import { createSupportCollector,validSupportReport } from '../src/feedback/support-diagnostics.js'
import { analyzeSupportReport } from '../src/feedback/diagnostic-analysis.js'
test('generated PDF has valid xref and stream lengths',()=>{
 const pdf=makeCheckPdf(),offset=Number(pdf.match(/startxref\n(\d+)/)[1])
 assert.equal(pdf.slice(offset,offset+4),'xref')
 const rows=pdf.slice(offset).split('\n').slice(3,7)
 rows.forEach((r,i)=>assert.equal(pdf.slice(Number(r.slice(0,10)),Number(r.slice(0,10))+7),(i+1)+' 0 obj'))
 const stream=pdf.match(/\/Length (\d+) >>\nstream\n([\s\S]*?)endstream/)
 assert.equal(Number(stream[1]),stream[2].length)
})
test('system check continues after failure and distinguishes skip and timeout',async()=>{
 const results=await runSystemCheck({checks:[['modules',()=>{},100],['worker',()=>{throw new Error('test')},100],['wasm',()=>new Promise(()=>{}),5],['catalog',()=>({skipped:true}),100]]})
 assert.deepEqual(results.map(r=>r.state),['ok','error','error','info'])
 assert.equal(results[2].error.name,'TimeoutError')
})
test('cancel aborts active probe and prevents later probes and reporting',async()=>{
 const controller=new AbortController(),seen=[]
 const results=await runSystemCheck({signal:controller.signal,checks:[['modules',s=>{controller.abort();assert.equal(s.aborted,true)},100],['worker',()=>{throw Error('must not start')},100]],onResult:r=>seen.push(r)})
 assert.deepEqual(results,[]);assert.deepEqual(seen,[])
})
test('local probe uses a temporary key and deletes it, never reading project data',async()=>{
 const storage=new Map([['projects','private']]),keys=[]
 const win={crypto:{getRandomValues:b=>{b.fill(1);return b}},localStorage:{setItem:(k,v)=>{keys.push(k);storage.set(k,v)},getItem:k=>storage.get(k),removeItem:k=>storage.delete(k)}}
 const results=await runSystemCheck({checks:createSystemChecks(win).filter(x=>x[0]==='local-storage')})
 assert.equal(results[0].state,'ok');assert.equal(keys.length,1);assert.match(keys[0],/^bricklab-system-check-/)
 assert.deepEqual([...storage],[['projects','private']])
})
test('system-check results enter existing validated reports and analysis',()=>{
 const c=createSupportCollector({clock:()=>1234})
 c.record('system.webgl','error',{error:new Error('system-check-failed'),ms:5})
 c.record('system.catalog','info',{ms:2})
 const r=c.snapshot({},'diagnostics-4','home')
 assert.equal(validSupportReport(r),true);assert.equal(r.events.length,2)
 assert.equal(analyzeSupportReport(r)[0].kind,'system-check-failure')
})

test('catalog explicitly disabled is a skip; invalid payload and HTTP failure are errors',async()=>{
 for(const [body,status,expected] of [[{enabled:false},200,'info'],[{enabled:true},200,'ok'],[{},200,'error'],[null,503,'error']]){
  const win={fetch:async()=>({ok:status===200,status,json:async()=>body})}
  const [result]=await runSystemCheck({checks:createSystemChecks(win).filter(x=>x[0]==='catalog')})
  assert.equal(result.state,expected)
  if(status===503)assert.equal(result.http,503)
 }
})
