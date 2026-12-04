import test from 'node:test'
import assert from 'node:assert/strict'
import {selectRecoveryCandidates} from '../src/editor/recovery-candidates.js'
const c=(key,lo,hi,solid=true,resource='axis')=>({key,solid,resources:[{key:resource,interval:[lo,hi]}]})
const keys=r=>r.selected.map(x=>x.key)
test('two compatible seats beat an overlapping first candidate in every order',()=>{
 const a=c('a',0,20),b=c('b',0,10),d=c('d',10,20)
 for(const input of [[a,b,d],[d,a,b],[b,d,a]]){
  const r=selectRecoveryCandidates(input);assert.deepEqual(keys(r),['b','d']);assert.equal(r.ambiguous,0)
 }
})
test('equally supported conflicting seats are not guessed; independent seats survive',()=>{
 const r=selectRecoveryCandidates([c('a',0,10),c('b',0,10),c('c',10,20)])
 assert.deepEqual(keys(r),['c']);assert.equal(r.ambiguous,2)
})
test('solid seating takes priority over overlapping flexible guides',()=>{
 const r=selectRecoveryCandidates([c('solid',0,20),c('flex-a',0,10,false),c('flex-b',10,20,false)])
 assert.deepEqual(keys(r),['solid'])
})
test('same axis permits disjoint intervals; shared alternate slot conflicts',()=>{
 const a=c('a',0,10),b=c('b',10,20)
 a.resources.push({key:'slot',interval:[0,5]});b.resources.push({key:'slot',interval:[0,5]})
 assert.equal(selectRecoveryCandidates([a,b]).ambiguous,2)
 assert.deepEqual(keys(selectRecoveryCandidates([c('a',0,10),c('b',9.995,20)])),['a','b'])
})
test('oversized conflict groups are left unresolved, never greedily connected',()=>{
 const r=selectRecoveryCandidates([c('a',0,10),c('b',0,10),c('c',0,10),c('d',20,30)],{maxGroup:2})
 assert.deepEqual(keys(r),['d']);assert.equal(r.limited,3)
})

test('global work budget is conservative and still accepts independent candidates',()=>{
 const r=selectRecoveryCandidates([c('a',0,10),c('b',0,10),c('c',20,30)],{maxSearchNodes:1})
 assert.deepEqual(keys(r),['c']);assert.equal(r.limited,2)
 assert.deepEqual(r.unresolved.map(x=>x.key).sort(),['a','b'])
})
test('overlapping candidates on different resource namespaces remain independent',()=>{
 assert.deepEqual(keys(selectRecoveryCandidates([c('a',0,10,true,'shaft'),c('b',0,10,true,'socket')])),['a','b'])
})

test('conflicting seats on one rigid axle prefer substantially greater engagement',()=>{
 const a={...c('short',10,20),axleSeat:'axle',engagement:10}
 const b={...c('long',0,20),axleSeat:'axle',engagement:20}
 assert.deepEqual(keys(selectRecoveryCandidates([a,b])),['long'])
 assert.deepEqual(keys(selectRecoveryCandidates([b,a])),['long'])
 assert.equal(selectRecoveryCandidates([{...a,engagement:20},b]).ambiguous,2)
 assert.equal(selectRecoveryCandidates([{...a,axleSeat:'other'},b]).ambiguous,2)
})
test('uncontested clutch engagement distinguishes a redundant overlapping gear bore',()=>{
 const a={...c('gear',5,25),axleSeat:'axle',engagement:20,alternateSupports:['face']}
 const b={...c('support',0,20),axleSeat:'axle',engagement:20}
 const clutch={...c('clutch',0,5,true,'clutch-face'),supportTarget:'face'}
 assert.deepEqual(keys(selectRecoveryCandidates([a,b,clutch])),['clutch','support'])
 assert.equal(selectRecoveryCandidates([a,b]).ambiguous,2)
 assert.equal(selectRecoveryCandidates([a,b,clutch,c('rival',0,5,true,'clutch-face')]).ambiguous,4)
 assert.deepEqual(keys(selectRecoveryCandidates([a,clutch])),['clutch','gear'])
})
