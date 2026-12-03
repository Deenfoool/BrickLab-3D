import test from 'node:test'
import assert from 'node:assert/strict'
import {createSupportCollector, validSupportReport, diagnosticFilename, diagnosticFetch} from '../src/feedback/support-diagnostics.js'
import {validateSupportAttachment} from '../server/control-center.js'
test('support report is bounded, classifies errors and excludes arbitrary text and URLs',()=>{
 let now=10000000
 const c=createSupportCollector({clock:()=>now,limit:2})
 c.record('catalog.open','ok',{set:'42218-1'})
 c.record('pdf.render','error',{set:'42218-1',page:2,error:{name:'TypeError',message:'AbortSignal.any is not a function; token=SECRET',stack:'at https://bricklab-3d.ru/src/sets/instructions.js?v=SECRET:331:4'}})
 c.record('pdf.access','error',{http:429,ms:123,secret:'SECRET'})
 const report=c.snapshot({navigator:{userAgent:'Mozilla Android 12; HarmonyOS; TXZ-W09; Chrome/114.0 HuaweiBrowser/16.0'}},'diagnostics-1','sets',{set:'42218-1',page:2,parts:117,connections:8,name:'SECRET'})
 assert.equal(report.context.parts,117)
 assert.equal(report.context.set,'42218-1')
 assert.equal(report.environment.browser,'HuaweiBrowser 16.0')
 assert.equal(report.environment.model,'TXZ-W09')
 assert.equal(report.events.length,2)
 assert.equal(report.events[0].code,'abort-any-missing')
 assert.deepEqual(report.events[0].frames,['src/sets/instructions.js:331:4'])
 assert.ok(!JSON.stringify(report).includes('SECRET'))
 assert.equal(validSupportReport(report),true)
 assert.equal(validSupportReport({...report,token:'SECRET'}),false)
 assert.equal(validSupportReport({...report,context:{...report.context,name:'SECRET'}}),false)
 const attachment={name:diagnosticFilename,mime:'application/json',data:Buffer.from(JSON.stringify(report)).toString('base64')}
 assert.equal(validateSupportAttachment(attachment),false)
 assert.equal(validateSupportAttachment({...attachment,consent:true}),true)
 assert.equal(validateSupportAttachment({...attachment,consent:true,data:Buffer.from(JSON.stringify({...report,token:'SECRET'})).toString('base64')}),false)
 now+=1800001;assert.equal(c.snapshot({},'diagnostics-1','sets').events.length,0)
 c.record('app','info');c.clear();assert.equal(c.snapshot({},'diagnostics-1','sets').events.length,0)
})
test('diagnostic fetch preserves result and rejection',async()=>{
 const response={ok:false,status:429}
 assert.equal(await diagnosticFetch('catalog.list','/private?token=x',{}, {},async()=>response),response)
 const e=new Error('network')
 await assert.rejects(diagnosticFetch('catalog.list','/private',{}, {},async()=>{throw e}),x=>x===e)
})

test('request IDs are optional, strictly validated and preserve legacy reports',()=>{
 const c=createSupportCollector({clock:()=>1000}),id='ab'.repeat(16)
 c.record('catalog.list','error',{http:429,requestId:id})
 c.record('catalog.parts','ok',{http:200,requestId:'private-token'})
 const report=c.snapshot({},'diagnostics-1','sets')
 assert.equal(report.events[0].requestId,id)
 assert.equal(Object.hasOwn(report.events[1],'requestId'),false)
 assert.equal(validSupportReport(report),true)
 const legacy={...report,events:report.events.map(({requestId,...e})=>e)}
 assert.equal(validSupportReport(legacy),true)
 assert.equal(validSupportReport({...report,events:[{...report.events[0],requestId:'invalid'}]}),false)
})
