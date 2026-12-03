import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { attachDiagnosticRequest, diagnosticRoute } from '../server/diagnostic-requests.js'
import { analyzeSupportReport } from '../src/feedback/diagnostic-analysis.js'
test('fixed route labels and exactly one correlated response log',()=>{
 const res=new EventEmitter(),headers={},logs=[]
 res.setHeader=(k,v)=>{headers[k]=v};res.statusCode=200;res.headersSent=true;res.writableFinished=true
 let now=100;const id='ab'.repeat(16)
 const actual=attachDiagnosticRequest({method:'GET',url:'/api/rebrickable/lego/sets/42218-1/?token=SECRET'},res,'/api/rebrickable/lego/sets/42218-1/',{info:v=>logs.push(v)},{clock:()=>now,makeId:()=>id})
 assert.equal(actual,id);assert.equal(headers['X-BrickLab-Request-Id'],id)
 now+=12;res.emit('finish');res.emit('close')
 assert.equal(logs.length,1);assert.ok(!logs[0].includes('SECRET'));assert.ok(!logs[0].includes('42218-1'))
 assert.deepEqual(JSON.parse(logs[0].slice('[BrickLab request] '.length)),{requestId:id,route:'catalog.set',outcome:'finished',status:200,ms:12})
 assert.equal(diagnosticRoute('/api/auth/session'),null)
 assert.equal(diagnosticRoute('/api/commerce/instruction-regions'),'pdf.regions')
 assert.equal(diagnosticRoute('/api/rebrickable/lego/sets/42218-1/parts/'),'catalog.parts')
})
test('closed request is logged without inventing an HTTP status',()=>{
 const res=new EventEmitter(),logs=[];res.setHeader=()=>{};res.headersSent=false;res.statusCode=200
 attachDiagnosticRequest({method:'GET'},res,'/api/instructions/pdf',{info:v=>logs.push(v)},{clock:()=>0,makeId:()=> '12'.repeat(16)})
 res.emit('close');assert.equal(JSON.parse(logs[0].slice('[BrickLab request] '.length)).status,null)
})
test('analysis groups repeated errors, ignores cancellations and does not infer failures from absent APIs alone',()=>{
 const a={stage:'pdf.render',state:'error',at:10,code:'abort-any-missing',error:'TypeError',frames:['src/sets/instructions.js:331:4']}
 const report={environment:{capabilities:{abortAny:false}},events:[a,{...a,at:11,frames:['src/sets/instructions.js:400:5']},{stage:'catalog.list',state:'error',http:429,requestId:'ab'.repeat(16),at:12},{stage:'pdf.render',state:'abort',at:13,code:'unknown'},{stage:'catalog.parts',state:'ok',http:200,at:14}]}
 const result=analyzeSupportReport(report)
 assert.equal(result.length,2)
 assert.equal(result[0].kind,'rate-limit');assert.deepEqual(result[0].requestIds,['ab'.repeat(16)])
 assert.equal(result[1].kind,'missing-browser-api');assert.equal(result[1].count,2)
 assert.deepEqual(analyzeSupportReport({environment:report.environment,events:[]}),[])
})
