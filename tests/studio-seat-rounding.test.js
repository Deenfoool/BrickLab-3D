import test from 'node:test'
import assert from 'node:assert/strict'
import {portsFor} from '../src/mechanics/catalog.js'
import {evaluateInsertion} from '../src/mechanics/axial.js'
const port=(id,key)=>portsFor(id).find(p=>p.id===key)
const pin=port('2780','shaft'),frame=port('64179','shadow-f421eeef52d6')
test('Supra friction pin collar accepts a numerically rounded seated pose only',()=>{
 const nominal={offset:-20,direction:1,side:'start',roll:0}
 const exact=evaluateInsertion(pin,frame,nominal,{seated:true})
 assert.ok(exact.ok)
 const rounded={...nominal,offset:-19.99998}
 const fit=evaluateInsertion(pin,frame,rounded,{seated:true})
 assert.ok(fit.ok)
 assert.equal(fit.placement.offset,rounded.offset)
 assert.deepEqual(fit.occupancy,exact.occupancy)
 assert.equal(evaluateInsertion(pin,frame,rounded).ok,false)
 assert.equal(evaluateInsertion(pin,frame,{...nominal,offset:-19.98},{seated:true}).ok,false)
})
test('Supra collar on axle 24316 preserves keyed seat and travel bounds',()=>{
 const shaft=port('24316','shadow-bfee7451fea4'),gear=port('6589','shadow-b28bf12453e1')
 const nominal={offset:-48,direction:1,side:'start',roll:-Math.PI/2}
 const exact=evaluateInsertion(shaft,gear,nominal,{seated:true})
 assert.ok(exact.ok)
 const rounded=evaluateInsertion(shaft,gear,{...nominal,offset:-48.0001},{seated:true})
 assert.ok(rounded.ok)
 assert.deepEqual(rounded.occupancy,exact.occupancy)
 assert.deepEqual(rounded.motion.travel,exact.motion.travel)
 assert.equal(evaluateInsertion(shaft,gear,{...nominal,offset:-48.02},{seated:true}).ok,false)
})
test('blind-key seating tolerates numerical boundary noise but never a protruding axle',()=>{
 const male={gender:'M',role:'axle',openings:['start','end'],sections:[{shape:'A',radius:6,length:20}]}
 const female={gender:'F',role:'blind-key',openings:['start'],sections:[{shape:'A',radius:6,length:20}]}
 assert.ok(evaluateInsertion(male,female,{offset:.0001},{seated:true}).ok)
 assert.equal(evaluateInsertion(male,female,{offset:.02},{seated:true}).ok,false)
 assert.equal(evaluateInsertion(male,female,{offset:.0001}).ok,false)
})
