import test from 'node:test'
import assert from 'node:assert/strict'
import {createPageCache,detailSizes,instructionInventory,instructionBook} from '../src/editor/instruction-page-cache.js'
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

test('optional cover and complete inventory preserve every quantity, even for 2000 unique parts',()=>{
 const parts=Array.from({length:2000},(_,i)=>({id:String(i),design:'part-'+i,color:'red'}))
 const rows=instructionInventory(parts,{},'en'),steps=Array.from({length:100},(_,i)=>({ids:parts.slice(i*20,i*20+20).map(p=>p.id)}))
 const book=instructionBook(steps,rows,{orientation:'landscape'})
 assert.equal(book[0].kind,'cover');assert.equal(book.filter(p=>p.kind==='step').length,100)
 assert.deepEqual(book.filter(p=>p.kind==='inventory').flatMap(p=>p.rows),rows);assert.ok(book.length<=200)
 assert.equal(instructionBook(steps,rows,{cover:false,partsList:false}).length,100)
 const grouped=instructionInventory([{design:'a',color:'red'},{design:'a',color:'red'},{design:'a',color:'blue'}],{a:{en:'Beam'}},'en',false)
 assert.deepEqual(grouped.map(x=>[x.count,x.label]),[[2,'Beam · red'],[1,'Beam · blue']])
})
