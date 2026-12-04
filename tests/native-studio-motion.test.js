import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {readFile} from 'node:fs/promises'
registerHooks({resolve(s,c,next){return next(s==='three'?new URL('../vendor/three/build/three.module.min.js',import.meta.url).href:s,c)}})
globalThis.fetch=async url=>{const u=new URL(url);if(u.protocol!=='file:')throw Error('offline');return new Response(await readFile(u))}
const {retainMotionPose}=await import('../src/editor/retained-motion.js')
const {nativeStudioCandidate,migrateNativeStudioParts}=await import('../src/editor/native-studio-migration.js')
const {portsFor}=await import('../src/mechanics/catalog.js?v=stage2-differential-1')
const {createAssembly}=await import('../src/editor/model.js?v=rack-contact-1')
const {validateStudioGeometry}=await import('../src/editor/studio-geometry.js')
const {registerStudioProfiles}=await import('../src/mechanics/studio-profiles.js')
const p=(id,x=0)=>({id,design:'3700',position:[x,0,0],rotation:[0,0,0,1]})
test('retaining a second independent pose leaves the previous one untouched',()=>{
 const parts=[p('hood'),p('door',100)]
 const first=retainMotionPose(parts,[],[{...parts[0],position:[0,10,0]}])
 assert.equal(first.ok,true);assert.equal(first.changed.size,1)
 const second=retainMotionPose(first.parts,[],[{...first.parts[1],position:[100,20,0]}])
 assert.equal(second.ok,true);assert.deepEqual(second.parts[0].position,[0,10,0]);assert.deepEqual(second.parts[1].position,[100,20,0])
 assert.deepEqual(parts[0].position,[0,0,0])
 assert.equal(retainMotionPose(first.parts,[],[{...first.parts[0],position:[0,20,0]}],{fixed:new Set(['hood'])}).ok,false)
})
test('native Studio datum mapping does not use a claimed name alone',()=>{
 const old={...p('panel'),design:'studio-7101-part'}
 assert.equal(nativeStudioCandidate(old,{sourceDesign:'7101'},undefined),null)
 const n=nativeStudioCandidate(old,{sourceDesign:'7101'},portsFor('7101'))
 assert.equal(n.part.design,'7101');assert.deepEqual(n.part.position,[0,-10,0])
})
test('private reference: native migration retains all valid connections',{skip:!process.env.BRICKLAB_SUPRA_REFERENCE},async()=>{
 const doc=JSON.parse(await readFile(process.env.BRICKLAB_SUPRA_REFERENCE,'utf8'))
 const pack=validateStudioGeometry(doc.studioGeometry),release=await registerStudioProfiles(pack)
 try{
  const catalog=Object.fromEntries(['4368','4369','7101','7244','62821','32199'].map(id=>[id,{}]))
  const before=createAssembly(doc.parts,doc.connections,{belts:doc.belts})
  const r=await migrateNativeStudioParts(doc,pack,catalog)
  const after=createAssembly(r.document.parts,r.document.connections,{belts:doc.belts})
  console.log('NATIVE MIGRATION',JSON.stringify({converted:r.converted.length,remaining:r.remaining}))
  assert.equal(after.connections.length,before.connections.length)
  assert.equal(r.document.parts.length,doc.parts.length)
  assert.ok(r.converted.length>=20)
 }finally{release()}
})
