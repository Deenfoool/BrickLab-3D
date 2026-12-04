import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {test} from 'node:test'
const three=new URL('../vendor/three/build/three.module.min.js',import.meta.url).href
registerHooks({resolve(specifier,context,next){if(specifier.startsWith('three/addons/'))return next(new URL(specifier.replace('three/addons/','../vendor/three/examples/jsm/'),import.meta.url).href,context)
  return next(specifier==='three'?three:specifier,context)}})
const {Box3,BoxGeometry,Quaternion,Vector3}=await import('three')
const {createCollisionScene,limitMotion,estimateContactLoad,createInstructionSweepQuery}=await import('../src/editor/collision-engine.js')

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

test('a long slider sweep resumes from the accepted position and still stops at the wall',()=>{
  const a=piece('slider','collision-box'),b=moved(piece('stop','collision-box'),37)
  const scene=createCollisionScene([a,b],[],fixture())
  const solve=x=>[moved(a,x)]
  let value=0,result
  for(let frame=0;frame<100;frame++){
    result=limitMotion(scene,solve,value,80,{...options,maxSamples:5})
    if(!result.resumable)break
    assert.ok(result.value>value)
    assert.equal(scene.check(result.poses),null)
    value=result.value
  }
  assert.equal(result.contact.kind,'contact')
  assert.ok(result.value<=27.001 && result.value>=26.5)
})

test('bent and straight instances of one design use their own collision surfaces',()=>{
  const straight=piece('straight','shaft'),bent=piece('bent','shaft',[0,0,20])
  const probe=piece('probe','probe',[-10,0,20])
  const models=new Map([['shaft',model(box(8,4,4))],['probe',model(box(2,2,2))]])
  const bend=model(box(8,4,4,[0,8,0]))
  const scene=createCollisionScene([straight,bent,probe],[],models,{
    modelFor:p=>p.id==='bent'?bend:models.get(p.design)
  })
  assert.equal(scene.check([moved(probe,0,0,20)]),null)
  assert.equal(scene.check([moved(probe,0,8,20)]).kind,'contact')
  assert.equal(scene.check([moved(probe,0)]).kind,'contact')
})

test('load at an actuator rod stop uses rod travel with a stationary housing',()=>{
  const actuator=piece('actuator','test-actuator'),wall=piece('wall','stop',[0,0,10])
  const rod=box(2,2,4)
  rod.userData.actuatorSection='rod'
  const models=new Map([['test-actuator',model(rod)],['stop',model(box(4,4,2))]])
  const scene=createCollisionScene([actuator,wall],[],models)
  const result=limitMotion(scene,z=>[{...actuator,previewActuatorRod:z}],0,12,options)
  assert.equal(result.contact.kind,'contact')
  assert.ok(Math.abs(result.value-7)<.01)
  assert.ok(Math.abs(result.contact.lduPerUnit-1)<.001)
})

test('87761 allows the 12T pinion at its pitch plane and blocks contact at its hub',()=>{
  const rack=piece('rack','87761'),gear=piece('pinion','32270',[0,-20,0])
  const surfaces=new Map([['87761',model(box(8,2,4,[0,-5,0]))],
    ['32270',model(box(4,3,4,[0,15,0]))]])
  const solve=()=>[moved(rack,1)]
  assert.equal(createCollisionScene([rack,gear],[],surfaces).check(solve()),null)
  surfaces.set('87761',model(box(8,2,4,[0,-5,0]),box(8,4,4,[0,-20,0])))
  surfaces.set('32270',model(box(4,3,4,[0,15,0]),box(3,3,3)))
  assert.equal(createCollisionScene([rack,gear],[],surfaces).check(solve()).kind,'contact')
})

test('catalog rack and mounted actuator move through their designed contacts',async()=>{
  const {readFile}=await import('node:fs/promises')
  const {parts,loadPartModel}=await import('../src/editor/parts.js')
  const {createAssembly,rotationMotion,rotationPoses,connectAligned}=await import('../src/editor/model.js')
  const models=new Map(),fetch=globalThis.fetch
  try {
    globalThis.fetch=async url=>new Response(await readFile(url))
    for(const id of ['87761','32270','43097-f2','61904'])models.set(id,await loadPartModel(parts[id]))
  } finally {globalThis.fetch=fetch}
  const rack=piece('rack','87761'),gear=piece('pinion','32270',[0,-20,0])
  const steering=createCollisionScene([rack,gear],[],models)
  for(const x of [.1,2,5]){
    const turn=new Quaternion().setFromAxisAngle(new Vector3(0,0,1),-x/15)
    assert.equal(steering.check([moved(rack,x),{...gear,rotation:turn.toArray()}]),null)
  }
  const actuator=piece('actuator','43097-f2'),mount=piece('mount','61904')
  const pair=[actuator,mount],assembly=createAssembly(pair,[])
  connectAligned(assembly,[actuator],[mount])
  const motion=rotationMotion(actuator.id,pair,assembly)
  const scene=createCollisionScene(pair,assembly.connections,models)
  for(const x of [-.1,-5,-100])assert.equal(scene.check(rotationPoses(pair,motion,x)),null)
})

test('instruction sweep refines a hollow opening and detects continuous surface obstacles',()=>{
 const ring=piece('ring','collision-ring'),pin=piece('pin','collision-pin',[0,0,-12])
 const models=new Map([
  ['collision-ring',model(box(12,3,6,[0,4.5,0]),box(12,3,6,[0,-4.5,0]),box(3,6,6,[4.5,0,0]),box(3,6,6,[-4.5,0,0]))],
  ['collision-pin',model(box(4,4,10))]
 ])
 const sweep=createInstructionSweepQuery(models,{maxWork:500000})
 assert.equal(sweep(pin,ring,[0,0,1],24),'clear')
 assert.equal(sweep({...pin,position:[2,0,-12]},ring,[0,0,1],24),'blocked')
 assert.equal(createInstructionSweepQuery(models,{maxWork:0})(pin,ring,[0,0,1],24),'unknown')
})

test('static audit detects pre-existing penetration without changing motion semantics',()=>{
 const a=piece('a','collision-box'),b=piece('b','collision-box',[3,0,0])
 const s=createCollisionScene([a,b],[],fixture())
 assert.equal(s.check([]),null)
 const report=s.audit();assert.equal(report.complete,true);assert.equal(report.contacts.length,1)
 assert.deepEqual(report.contacts[0].ids.sort(),['a','b'])
})
test('static audit reports missing geometry and exhausted work as incomplete',()=>{
 const a=piece('a','collision-box'),b=piece('b','missing')
 assert.equal(createCollisionScene([a,b],[],fixture()).audit().complete,false)
 assert.equal(createCollisionScene([a,{...b,design:a.design}],[],fixture(),{workBudget:0}).audit().complete,false)
})
test('sweep travel accounts for opposing moving bodies',()=>{
 const a=piece('a','collision-box'),b=piece('b','collision-box',[20,0,0])
 assert.equal(createCollisionScene([a,b],[],fixture()).travel([a,b],[moved(a,2),moved(b,18)]),4)
})

test('motion escapes an existing overlap, blocks deeper penetration and does not re-enter',()=>{
 const a=piece('a','collision-box'),b=piece('b','collision-box',[9.5,0,0])
 const scene=createCollisionScene([a,b],[],fixture())
 const solve=x=>[moved(a,x)]
 const deeper=limitMotion(scene,solve,0,2,options)
 assert.equal(deeper.blocked,true);assert.ok(deeper.value<.001)
 const escape=limitMotion(scene,solve,0,-2,options)
 assert.equal(escape.blocked,false);assert.equal(escape.value,-2)
 const reverse=limitMotion(scene,solve,-2,2,options)
 assert.equal(reverse.contact.kind,'contact');assert.ok(reverse.value<=-.499)
})
test('unrelated stationary overlaps cannot exhaust a moving part budget',()=>{
 const a=piece('moving','collision-box',[100,0,0])
 const staticParts=Array.from({length:500},(_,i)=>piece('static-'+i,'collision-box',[0,0,0]))
 const scene=createCollisionScene([a,...staticParts],[],fixture(),{workBudget:20})
 assert.equal(scene.check([moved(a,101)]),null)
})
