import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {registerHooks} from 'node:module'
const three=new URL('../vendor/three/build/three.module.min.js',import.meta.url).href
registerHooks({resolve(specifier,context,next){return next(specifier==='three'?three:specifier,context)}})
const {eccentricFollowerHeight}=await import('../src/mechanics/cam-followers.js')
const {evaluateInsertion,connectionMode}=await import('../src/mechanics/axial.js')
const stem={role:'cam-follower',gender:'M',follower:{datum:[-41,0,0],forkAxis:[0,0,1]},openings:['start','end'],sections:[{shape:'R',radius:3.38625,length:20.1}]}
const bore={role:'bearing',gender:'F',openings:['start','end'],sections:[{shape:'R',radius:8,length:2},{shape:'R',radius:6,length:16},{shape:'R',radius:8,length:2}]}
test('eccentric ring has eight LDU total travel and is periodic',()=>{
 const h=eccentricFollowerHeight
 assert.equal(h(4,0,21)-h(-4,0,21),8)
 assert.equal(h(0,21,21),null)
 assert.equal(h(0,0,-1),null)
 assert.equal(h(NaN,0,21),null)
 const sample=a=>h(4*Math.sin(a),4*Math.cos(a),21)
 assert.ok(Math.abs(sample(0)-sample(2*Math.PI))<1e-10)
 for(let i=0;i<360;i++)assert.ok(sample(i*Math.PI/180)>=17-1e-10&&sample(i*Math.PI/180)<=25+1e-10)
})
test('loose follower occupies a real guide, not a generic new axle seat',()=>{
 const fit=evaluateInsertion(stem,bore,{offset:20.1,direction:-1},{seated:true})
 assert.ok(fit.ok)
 assert.equal(fit.motion.rotation,'cam-slider')
 assert.deepEqual(fit.occupancy.socket,[0,20])
 assert.equal(evaluateInsertion(stem,bore,{offset:20.1,direction:-1}).ok,false)
 assert.equal(evaluateInsertion(stem,bore,{offset:31,direction:-1},{seated:true}).ok,false)
 assert.equal(connectionMode(stem,{...bore,sections:[{shape:'R',radius:6,length:20}]}),undefined)
 assert.equal(connectionMode({...stem,role:'rod'},bore),undefined)
})
test('private Supra acceptance: recover guides and move six pistons through one full turn',
 {skip:!process.env.BRICKLAB_SUPRA_REFERENCE},async()=>{
 const {validateStudioGeometry}=await import('../src/editor/studio-geometry.js')
 const {registerStudioProfiles}=await import('../src/mechanics/studio-profiles.js')
 const {recoverVehicleConnections}=await import('../src/editor/vehicle-recovery.js')
 const {rotationMotion,rotationPoses}=await import('../src/editor/model.js')
 const {Quaternion,Vector3}=await import('three')
 const doc=JSON.parse(await readFile(process.env.BRICKLAB_SUPRA_REFERENCE,'utf8'))
 const release=await registerStudioProfiles(validateStudioGeometry(doc.studioGeometry))
 try{
  const result=await recoverVehicleConnections(doc.parts,doc.connections,{yieldTask:async()=>{}})
  const pistons=doc.parts.filter(p=>p.design==='studio-4369')
  assert.equal(pistons.length,6)
  assert.equal(result.assembly.connections.filter(l=>l.fit.motion.rotation==='cam-slider').length,6)
  const cam=doc.parts.find(p=>p.design==='studio-4368')
  const drive=rotationMotion(cam.id,doc.parts,result.assembly)
  assert.ok(drive?.ok,JSON.stringify(drive?.reason))
  assert.equal(drive.camFollowers?.length,6)
  const samples=Array.from({length:73},(_,i)=>new Map(rotationPoses(doc.parts,drive,i*Math.PI/36).map(p=>[p.id,p])))
  for(const p of pistons){
   const initial=new Vector3(...p.position),axis=new Vector3(1,0,0).applyQuaternion(new Quaternion(...p.rotation))
   const offsets=samples.map(s=>{
    const moved=s.get(p.id);assert.ok(moved)
    const delta=new Vector3(...moved.position).sub(initial)
    assert.ok(delta.clone().cross(axis).length()<1e-6)
    return delta.dot(axis)
   })
   assert.ok(Math.abs(offsets[0])<1e-6)
   assert.ok(Math.abs(offsets.at(-1))<1e-6)
   assert.ok(Math.abs(Math.max(...offsets)-Math.min(...offsets)-8)<.03)
  }
 }finally{release()}
})

test('private Supra differential: repair the embedded carrier datum only after both shafts seat',
 {skip:!process.env.BRICKLAB_SUPRA_REFERENCE},async()=>{
 const {validateStudioGeometry}=await import('../src/editor/studio-geometry.js')
 const {registerStudioProfiles}=await import('../src/mechanics/studio-profiles.js')
 const {differentialAxisFor,recognizeDifferentials}=await import('../src/editor/differential-recognition.js')
 const {createAssembly,connectAligned}=await import('../src/editor/model.js')
 const {alignImportedKeyedParts}=await import('../src/editor/vehicle-keyed-seats.js')
 const {worldPort}=await import('../src/editor/placement.js')
 const {Vector3}=await import('three')
 const doc=JSON.parse(await readFile(process.env.BRICKLAB_SUPRA_REFERENCE,'utf8'))
 const release=await registerStudioProfiles(validateStudioGeometry(doc.studioGeometry))
 try{
  const carrier=doc.parts.find(p=>p.design==='studio-62821b')
  const {start:origin,axis}=worldPort(carrier,differentialAxisFor(carrier.design))
  const nearby=(part,r)=>new Vector3(...part.position).distanceTo(origin)<r
  const gears=doc.parts.filter(p=>p.design==='6589'&&nearby(p,24))
  const shafts=doc.parts.filter(p=>p.design==='4519'&&nearby(p,45)&&new Vector3(...p.position).sub(origin).cross(axis).length()<.1)
  assert.equal(gears.length,3);assert.equal(shafts.length,2)
  const parts=[carrier,...gears,...shafts],before=JSON.stringify(parts)
  const assembly=createAssembly(parts,[])
  const links=connectAligned(assembly,shafts,gears)
  assert.equal(links.length,2)
  assert.equal(recognizeDifferentials(parts,assembly.connections)[0].status,'incomplete')
  const result=await alignImportedKeyedParts(parts,links,{yieldTask:async()=>{}})
  assert.equal(result.repairs.length,1,JSON.stringify(result.skipped))
  assert.ok(Math.abs(result.repairs[0].translationLdu-.05)<.001)
  assert.equal(result.links.length,4)
  const units=recognizeDifferentials(result.parts,createAssembly(result.parts,result.links).connections)
  assert.equal(units[0].status,'recognized',JSON.stringify(units[0]))
  assert.equal(JSON.stringify(parts),before)
  const fixed=await alignImportedKeyedParts(parts,links,{fixed:new Set([carrier.id]),yieldTask:async()=>{}})
  assert.equal(fixed.repairs.length,0)
 }finally{release()}
})
