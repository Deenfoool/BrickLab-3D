import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {linearActuators,actuatorTravel,isRodPort} from '../src/mechanics/actuators.js'
import {portsFor} from '../src/mechanics/catalog.js'
import {evaluateGearMesh} from '../src/mechanics/gears.js'
import {splitXL} from '../src/editor/actuator-model.js'
registerHooks({resolve(specifier,context,next){if(specifier==='three')return next(new URL('../vendor/three/build/three.module.min.js',import.meta.url).href,context);if(specifier.startsWith('three/addons/'))return next(new URL(specifier.replace('three/addons/','../vendor/three/examples/jsm/'),import.meta.url).href,context);return next(specifier,context)}})
const {createAssembly,rotationMotion,rotationPoses,gearPoses}=await import('../src/editor/model.js')
const {worldPort}=await import('../src/editor/placement.js')
const part=(id,design,position,rotation=[0,0,0,1])=>({id,design,position,rotation})
test('XL 40918 has distinct 160 LDU stroke and moving rod ports',()=>{
 const a=part('a','40918-f2',[0,0,0])
 assert.equal(linearActuators[a.design].stroke,160)
 assert.equal(actuatorTravel(a.design,-44*2*Math.PI).extension,0)
 const rod=portsFor(a.design).filter(p=>isRodPort(a.design,p))
 assert.equal(rod.length,2)
 assert.equal(worldPort({...a,actuatorExtension:0},rod[0]).start.z,250)
 const motion=rotationMotion('a',[a],createAssembly([a],[]))
 assert.ok(motion.ok);assert.deepEqual(motion.range,[-160,0])
 const rodOffset=rotationPoses([a],motion,-80)[0].previewActuatorRod
 assert.ok(Math.abs(rodOffset+80)<1e-9,`Expected rod offset -80 LDU, got ${rodOffset}`)
})
test('both bevel pairs from uploaded Volvo positions mesh without falsely meshing the opposing coaxial 12T gears',()=>{
 const q=Math.SQRT1_2
 const parts=[
 part('l1','6589',[288.79552,202.81426,269.83421],[0,0,q,-q]),
 part('l2','6589',[287.64270,202.93208,323.83421],[-1,0,0,0]),
 part('lm','87407',[307.72025,202.93208,296.83421],[q,0,q,0]),
 part('r1','6589',[448.79552,202.81426,269.83421],[0,0,1,0]),
 part('r2','6589',[449.04279,202.93208,323.83421],[-1,0,0,0]),
 part('rm','87407',[428.63778,202.93208,296.83421],[q,0,-q,0])]
 const gears=new Map(gearPoses(parts).map(g=>[g.part,g]))
 assert.equal(gears.size,6)
 for(const [a,b] of [['l1','lm'],['l2','lm'],['r1','rm'],['r2','rm']]){
  const mesh=evaluateGearMesh(gears.get(a),gears.get(b))
  assert.ok(mesh.ok,JSON.stringify(mesh));assert.equal(mesh.ratio,.6)
  assert.ok(Math.abs(evaluateGearMesh(gears.get(b),gears.get(a)).ratio*mesh.ratio-1)<1e-8)
 }
 assert.equal(evaluateGearMesh(gears.get('l1'),gears.get('l2')).ok,false)
 assert.equal(evaluateGearMesh(gears.get('l1'),gears.get('rm')).ok,false)
 const wrong={...gears.get('lm'),bevelFace:1}
 assert.equal(evaluateGearMesh(gears.get('l1'),wrong).ok,false)
 const skew={...gears.get('lm'),center:gears.get('lm').center.map((v,i)=>i===1?v+3:v)}
 assert.equal(evaluateGearMesh(gears.get('l1'),skew).ok,false)
})
test('XL catalog variants determine rod from exact translated references',()=>{
 const source='1 16 0 0 0 1 0 0 0 1 0 0 0 1 body.dat\n1 72 0 0 410 1 0 0 0 1 0 0 0 1 rod.dat'
 const other=source.replace('0 0 410','0 0 250')
 assert.deepEqual(splitXL(source,other,160,-1).map(r=>r.section),['housing','rod'])
 assert.throws(()=>splitXL(source,other,100,-1))
})
test('actual XL LDraw pack yields independently movable housing and rod geometry',async()=>{
 const {readFile}=await import('node:fs/promises')
 const {loadPartModel,parts,partMesh,previewActuatorMesh}=await import('../src/editor/parts.js')
 const old=globalThis.fetch
 try{
  globalThis.fetch=async url=>new Response(await readFile(url))
  for(const design of ['40918-f1','40918-f2']){
   const model=await loadPartModel(parts[design])
   const object=partMesh(model,'#555555')
   assert.ok(object.children.some(m=>m.geometry.userData.actuatorSection==='rod'))
   assert.ok(object.children.some(m=>m.geometry.userData.actuatorSection==='housing'))
   const pose={design,previewActuatorRod:design.endsWith('f1')?80:-80}
   previewActuatorMesh(object,pose)
   for(const mesh of object.children)assert.equal(mesh.position.z,mesh.geometry.userData.actuatorSection==='rod'?pose.previewActuatorRod:0)
   object.userData.finish.dispose()
  }
 }finally{globalThis.fetch=old}
})

test('legacy Volvo support bracket and 20T idler recover exact missing seats only on import',()=>{
 const q=Math.SQRT1_2
 const a=part('a','40918-f2',[287.64270,202.93208,346.83421],[0,0,1,0])
 const bracket=part('bracket','61904',a.position,a.rotation)
 const axle=part('axle','15462',[288.11318,202.93208,296.83421],[1,0,0,0])
 const idler=part('idler','87407',[307.72025,202.93208,296.83421],[q,0,q,0])
 const parts=[a,bracket,axle,idler]
 const recovered=createAssembly(parts,[],{repairLegacyActuators:true})
 assert.ok(recovered.connections.some(c=>c.shaft.part==='a'&&c.socket.part==='bracket'&&c.shaft.port==='actuator-housing-seat'))
 assert.ok(recovered.connections.some(c=>c.shaft.part==='axle'&&c.socket.part==='idler'))
 assert.equal(createAssembly(parts,[]).connections.length,0)
})
test('input drive passes through the two bevel meshes to XL rod',async()=>{
 const {connectAligned}=await import('../src/editor/model.js')
 const {joinedPose}=await import('../src/editor/placement.js')
 const {evaluateInsertion}=await import('../src/mechanics/axial.js')
 const q=Math.SQRT1_2
 const a=part('a','40918-f2',[287.64270,202.93208,346.83421],[0,0,1,0])
 const bracket=part('bracket','61904',a.position,a.rotation)
 const input=part('input','4519',[287.64270,202.93208,336.83421],[q,0,-q,0])
 const outputGear=part('outputGear','6589',[287.64270,202.93208,323.83421],[-1,0,0,0])
 const sourceGear=part('sourceGear','6589',[288.79552,202.81426,269.83421],[0,0,q,-q])
 const idler=part('idler','87407',[307.72025,202.93208,296.83421],[q,0,q,0])
 const axle=part('axle','15462',[288.11318,202.93208,296.83421],[1,0,0,0])
 const driver=part('driver','99008',[288.79552,202.81426,246.86888],[-q,0,-q,0])
 const parts=[a,bracket,input,outputGear,sourceGear,idler,axle,driver]
 const assembly=createAssembly(parts,[],{repairLegacyActuators:true})
 connectAligned(assembly,[input],[a,bracket,outputGear])
 connectAligned(assembly,[driver],[sourceGear])
 const motion=rotationMotion('driver',parts,assembly)
 assert.ok(motion?.ok,JSON.stringify(motion));assert.equal(motion.kind,'actuator')
 assert.equal(motion.meshes.length,2)
 const end=motion.range.find(n=>Math.abs(n)>1)
 const poses=rotationPoses(parts,motion,end*Math.PI/180)
 assert.ok(Math.abs(poses.find(p=>p.id==='a').previewActuatorRod+160)<1e-6)
})
