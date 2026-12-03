import test from 'node:test'
import assert from 'node:assert/strict'
import {createPageCache,detailSizes} from '../src/editor/instruction-page-cache.js'
import {instructionPdf,instructionPaper} from '../src/editor/instruction-export.js'
test('preview and export share page renders, including concurrent requests',async()=>{
 const calls=[];const cache=createPageCache(3,async i=>{calls.push(i);return {i}})
 const a=cache.get(0);assert.equal(a,cache.get(0));assert.deepEqual(await a,{i:0})
 assert.deepEqual(await Promise.all([cache.get(0),cache.get(1),cache.get(2)]),[{i:0},{i:1},{i:2}]);assert.deepEqual(calls,[0,1,2]);assert.equal(cache.size,3)
})
test('failed renders can retry and stale revisions cannot publish',async()=>{
 let attempts=0;const cache=createPageCache(1,async()=>{if(++attempts===1)throw Error('failed');return 'ok'})
 await assert.rejects(cache.get(0),/failed/);assert.equal(await cache.get(0),'ok')
 let finish,start;const started=new Promise(r=>start=r),stale=createPageCache(1,async()=>{start();return new Promise(r=>finish=r)})
 const pending=stale.get(0);await started;stale.dispose();finish('old');await assert.rejects(pending);assert.equal(stale.size,0)
 await assert.rejects(stale.get(0));assert.deepEqual(detailSizes,{detailed:2,standard:4,compact:8})
})
test('paper sizes and landscape orientation use correct MediaBox and fit without stretching',async()=>{
 const page={jpeg:Uint8Array.of(255,216,255,217),width:1754,height:1240}
 assert.deepEqual(instructionPaper({paper:'A5',orientation:'landscape'}),[595.28,419.53])
 const pdf=await instructionPdf([page],{paper:'A3',orientation:'landscape'}).text()
 assert.match(pdf,/\/MediaBox \[0 0 1190.55 841.89\]/);assert.match(pdf,/\/Count 1/)
 assert.throws(()=>instructionPaper({paper:'B4'}),/invalid_paper/)
})
