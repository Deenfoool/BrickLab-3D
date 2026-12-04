import test from 'node:test'
import assert from 'node:assert/strict'
import {analyzeMobility} from '../src/mechanics/mobility.js'
const p=id=>({id,position:[0,0,0]}),j=(a,b,motion,axis=[0,0,1],point=[0,0,0],sliding=false)=>({a,b,motion,axis,point,sliding})
test('native rigid and articulated joints have expected local freedom',()=>{
 for(const [motion,sliding,n] of [['fixed',false,0],['locked',true,1],['continuous',false,1],['continuous',true,2],['slider',true,1],['ball',false,3]]){
  assert.equal(analyzeMobility([p('a'),p('b')],[j('a','b',motion,[0,0,1],[0,0,0],sliding)]).degrees,n,motion)
 }
})
test('two coaxial bearings preserve rotation while displaced parallel bearings lock it',()=>{
 const parts=[p('a'),p('b')],a=j('a','b','continuous')
 assert.equal(analyzeMobility(parts,[a,j('a','b','continuous',[0,0,1],[0,0,5])]).degrees,1)
 assert.equal(analyzeMobility(parts,[a,j('a','b','continuous',[0,0,1],[5,0,0])]).degrees,0)
})
test('closed rigid loop adds redundant rows, not negative freedom',()=>{
 const r=analyzeMobility(['a','b','c'].map(p),[j('a','b','fixed'),j('b','c','fixed'),j('c','a','fixed')])
 assert.equal(r.degrees,0);assert.equal(r.components[0].rank,12);assert.ok(r.components[0].redundantRows>0)
})
test('unknown joints and budget limits never claim a definitive mobility',()=>{
 assert.equal(analyzeMobility([p('a'),p('b')],[j('a','b','flexible')]).degrees,null)
 assert.equal(analyzeMobility([p('a'),p('b')],[j('a','b','fixed')],{maxWork:1}).degrees,null)
})
test('two fixed bodies have no remaining internal freedom',()=>{
 assert.equal(analyzeMobility([p('a'),p('b')],[j('a','b','continuous')],{fixed:new Set(['a','b'])}).degrees,0)
})
test('spur contact reduces relative freedom of two mounted gear shafts',()=>{
 const parts=['frame','a','b'].map(p),joints=[j('frame','a','continuous'),j('frame','b','continuous',[0,0,1],[20,0,0])]
 const r=analyzeMobility(parts,joints,{fixed:new Set(['frame']),extraConstraints:[j('a','b','spur-contact',[0,1,0],[10,0,0])]})
 assert.equal(r.degrees,1)
})

test('closed chain rank is independent of joint enumeration',()=>{
 const parts=['a','b','c','d'].map((id,i)=>({id,position:[i*20,0,0]}))
 const joints=[j('a','b','continuous',[0,0,1],[0,0,0]),j('b','c','continuous',[0,0,1],[20,0,0]),j('c','d','continuous',[0,0,1],[20,20,0]),j('d','a','continuous',[0,0,1],[0,20,0])]
 assert.equal(analyzeMobility(parts,joints).degrees,1)
 assert.equal(analyzeMobility([...parts].reverse(),[...joints].reverse()).degrees,1)
})
test('ideal open differential retains carrier input and independent split',()=>{
 const parts=['frame','carrier','left','right','planet'].map(p),axis=[0,0,1],sat=[1,0,0]
 const joints=[j('frame','carrier','continuous'),j('carrier','left','continuous'),j('carrier','right','continuous'),j('carrier','planet','continuous',sat)]
 const extraConstraints=[{motion:'average',terms:[{id:'left',angular:axis},{id:'right',angular:axis},{id:'carrier',angular:axis,factor:-2}]},{motion:'satellite',terms:[{id:'planet',angular:sat},{id:'carrier',angular:sat,factor:-1},{id:'left',angular:axis,factor:-1},{id:'carrier',angular:axis}]}]
 assert.equal(analyzeMobility(parts,joints,{fixed:new Set(['frame']),extraConstraints}).degrees,2)
})
