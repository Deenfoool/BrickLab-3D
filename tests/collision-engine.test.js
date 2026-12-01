import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {test} from 'node:test'
const three=new URL('../vendor/three/build/three.module.min.js',import.meta.url).href
registerHooks({resolve(specifier,context,next){return next(specifier==='three'?three:specifier,context)}})
const {Box3,BoxGeometry,Quaternion,Vector3}=await import('three')
const {createCollisionScene,limitMotion,estimateContactLoad}=await import('../src/editor/collision-engine.js')

const piece=(id,design,position=[0,0,0])=>({id,design,position,rotation:[0,0,0,1]})
function box(x,y,z,at=[0,0,0]){
  const g=new BoxGeometry(x,y,z).translate(...at)
  g.computeBoundingBox()
  return g
}
function model(...meshes){
  return {meshes,bounds:meshes.reduce((bounds,g)=>bounds.union(g.boundingBox),new Box3())}
}
const moved=(p,x,y=0,z=0)=>({...p,position:[x,y,z]})
const options={timeBudgetMs:10000}
const fixture=()=>new Map([['collision-box',model(box(10,10,10))]])
test('collision: face contact is legal, crossing is blocked and reverse motion releases',()=>{
  const a=piece('a','collision-box'),b=piece('b','collision-box',[20,0,0])
  const s=createCollisionScene([a,b],[],fixture())
  const solve=x=>[moved(a,x)]
  assert.equal(s.check(solve(10)),null)
  assert.equal(s.check(solve(10.02)).kind,'contact')
  const result=limitMotion(s,solve,0,35,options)
  assert.equal(result.blocked,true)
  assert.equal(result.contact.kind,'contact')
  assert.deepEqual(result.contact.ids.sort(),['a','b'])
  assert.ok(Math.abs(result.value-10)<.01)
  assert.equal(s.check(result.poses),null)
  assert.equal(limitMotion(s,solve,result.value,0,options).value,0)
  assert.deepEqual(a.position,[0,0,0])
})
test('collision: hollow geometry allows an axle to travel through its opening',()=>{
  const ring=piece('ring','collision-ring'),pin=piece('pin','collision-pin',[0,0,-12])
  const models=new Map([
    ['collision-ring',model(box(12,3,6,[0,4.5,0]),box(12,3,6,[0,-4.5,0]),box(3,6,6,[4.5,0,0]),box(3,6,6,[-4.5,0,0]))],
    ['collision-pin',model(box(4,4,10))]
  ])
  const s=createCollisionScene([ring,pin],[],models)
  const solve=z=>[moved(pin,0,0,z)]
  assert.equal(s.check(solve(0)),null)
  assert.equal(limitMotion(s,solve,-12,12,options).blocked,false)
  assert.equal(s.check([moved(pin,2,0,0)]).kind,'contact')
})
test('collision: a rotating lever stops at an adjacent structural obstruction',()=>{
  const a=piece('lever','collision-lever'),b=piece('wall','collision-wall',[17,0,16])
  const models=new Map([['collision-lever',model(box(4,4,30,[0,0,15]))],['collision-wall',model(box(8,12,8))]])
  const s=createCollisionScene([a,b],[],models)
  const solve=degrees=>[{...a,rotation:new Quaternion().setFromAxisAngle(new Vector3(0,1,0),degrees*Math.PI/180).toArray()}]
  const result=limitMotion(s,solve,0,90,options)
  assert.equal(result.blocked,true)
  assert.equal(result.contact.kind,'contact')
  assert.ok(result.value>15&&result.value<60,JSON.stringify(result))
  assert.equal(s.check(result.poses),null)
  assert.equal(limitMotion(s,solve,result.value,0,options).blocked,false)
})
test('collision: nested solid detection and rigid co-motion',()=>{
  const a=piece('outer','collision-box'),b=piece('inner','collision-small',[30,0,0])
  const models=fixture();models.set('collision-small',model(box(2,2,2)))
  const s=createCollisionScene([a,b],[],models)
  assert.equal(s.check([moved(b,0)]).kind,'contact')
  assert.equal(s.check([moved(a,10),moved(b,40)]),null)
})
test('collision: budget, locked parts and missing geometry never claim a physical contact',()=>{
  const a=piece('a','collision-box'),b=piece('b','collision-box',[20,0,0])
  const solve=x=>[moved(a,x)]
  const locked=createCollisionScene([a,b],[],fixture(),{fixed:new Set(['a'])})
  assert.equal(limitMotion(locked,solve,0,30,options).contact.kind,'locked')
  const s=createCollisionScene([a,b],[],fixture())
  const limited=limitMotion(s,solve,0,30,{...options,maxSamples:2})
  assert.equal(limited.contact.kind,'budget')
  assert.ok(limited.value<10)
  const missing=createCollisionScene([a,{...b,design:'missing-test-model'}],[],fixture())
  assert.equal(missing.check(solve(1)).kind,'missing-geometry')
})
test('collision load: virtual work uses 0.4 mm per LDU and an explicit stiffness',()=>{
  const e=estimateContactLoad({lduPerUnit:1},{torqueNm:.18,stiffnessNPerMm:100})
  assert.ok(Math.abs(e.forceN-7.853981633974483)<1e-10)
  assert.ok(Math.abs(e.deflectionMm-e.forceN/100)<1e-12)
  const linear=estimateContactLoad({lduPerUnit:2},{linearForceN:10,unit:'linear',stiffnessNPerMm:50})
  assert.equal(linear.forceN,5)
  assert.equal(linear.deflectionMm,.1)
  assert.equal(estimateContactLoad({lduPerUnit:0},{torqueNm:.18}),null)
})
