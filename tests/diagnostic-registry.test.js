import test from 'node:test'
import assert from 'node:assert/strict'
import {createSupportCollector} from '../src/feedback/support-diagnostics.js'
import {buildDiagnosticRegistry} from '../server/diagnostic-registry.js'
const id=n=>'aaaaaaaa-bbbb-cccc-dddd-'+String(n).padStart(12,'0')
function row(caseNo,attachmentNo,at,report){
 return {caseId:id(caseNo),caseNumber:String(caseNo),attachmentId:id(attachmentNo),createdAt:new Date(at).toISOString(),data:Buffer.from(JSON.stringify(report)).toString('base64')}
}
function report(at,version='diagnostics-3',line=331){
 const c=createSupportCollector({clock:()=>at})
 c.record('pdf.render','error',{set:'42218-1',page:2,error:{name:'TypeError',message:'AbortSignal.any is not a function',stack:'at https://bricklab-3d.ru/src/sets/instructions.js:'+line+':4'}})
 return c.snapshot({navigator:{userAgent:'Mozilla Chrome/114.0 HuaweiBrowser/16.0'}},version,'sets')
}
test('registry groups across cases and versions, deduplicates overlapping snapshots and does not expose raw reports',()=>{
 const a=report(1000),b=report(2000,'diagnostics-4',400)
 const result=buildDiagnosticRegistry([row(1,11,4000,a),row(1,12,3000,a),row(2,13,2000,b)],30)
 assert.equal(result.groupCount,1)
 assert.equal(result.reports,3)
 assert.equal(result.occurrences,2)
 const g=result.items[0]
 assert.equal(g.caseCount,2);assert.equal(g.reportCount,3);assert.equal(g.count,2);assert.equal(g.kind,'missing-browser-api')
 assert.equal(g.versions.length,2);assert.equal(g.examples.length,2);assert.equal(g.browsers[0].count,3)
 assert.equal(g.frame,'src/sets/instructions.js')
 assert.equal(JSON.stringify(result).includes('"data"'),false)
 assert.equal(g.firstAt,2000);assert.equal(g.lastAt,4000)
})
test('registry rejects unknown periods, malformed reports and bounds scanning',()=>{
 const a=row(1,11,1000,report(1000))
 const result=buildDiagnosticRegistry(Array.from({length:251},()=>a),7)
 assert.equal(result.truncated,true);assert.equal(result.reports,250);assert.equal(result.occurrences,1)
 const invalid=buildDiagnosticRegistry([{...a,data:'not-json'}],1)
 assert.equal(invalid.invalid,1);assert.equal(invalid.groupCount,0)
 assert.throws(()=>buildDiagnosticRegistry([],999),/invalid_period/)
})
