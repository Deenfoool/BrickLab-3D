import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {registerHooks} from 'node:module'
registerHooks({resolve(s,c,next){
 if(s==='three')return next(new URL('../vendor/three/build/three.module.min.js',import.meta.url).href,c)
 if(s.startsWith('three/addons/'))return next(new URL(s.replace('three/addons/','../vendor/three/examples/jsm/'),import.meta.url).href,c)
 return next(s,c)
}})
const reference=process.env.BRICKLAB_SUPRA_PRECISION_REFERENCE
test('private Supra precision acceptance: measurable improvement without losing any saved joint',{skip:!reference},async()=>{
 globalThis.fetch=async url=>{const parsed=new URL(url);if(parsed.protocol!=='file:')throw Error('offline_only');return new Response(await readFile(parsed))}
 const {parseProject}=await import('../src/projects/documents.js')
 const {parts:catalog,loadPartModel,loadCoreModels,loadStudioGeometryModel}=await import('../src/editor/parts.js')
 const {validateStudioGeometry,studioRenderAsset}=await import('../src/editor/studio-geometry.js')
 const {registerStudioProfiles}=await import('../src/mechanics/studio-profiles.js')
 const {normalizeDocumentDesigns,loadPartIndex}=await import('../src/catalog/part-resolver.js')
 const {createAssembly}=await import('../src/editor/model.js')
 const {connectionKey,auditPrecision,precisionLinear,precisionAngle}=await import('../src/editor/precision.js')
 const {previewPrecisionRepair}=await import('../src/editor/precision-inspector.js')
 const {createCollisionScene}=await import('../src/editor/collision-engine.js')
 await loadPartIndex()
 const doc=normalizeDocumentDesigns(parseProject(await readFile(reference,'utf8')),catalog)
 const parts=doc.parts,links=doc.connections,belts=doc.belts??[],hidden=new Set(doc.sceneLayers?.hiddenPartIds??[]),fixed=new Set(doc.sceneLayers?.lockedPartIds??[])
 assert.equal(parts.length,808);assert.equal(links.length,1083)
 const pack=validateStudioGeometry(doc.studioGeometry)
 const release=await registerStudioProfiles(pack,{needed:new Set(parts.map(p=>p.design))})
 const models=new Map()
 try{
  if(process.env.BRICKLAB_SUPRA_COLLISIONS==='1'){
   const core=await loadCoreModels();for(const [id,m] of core)models.set(id,m)
   for(const design of new Set(parts.map(p=>p.design))){
    if(models.has(design))continue
    if(pack.parts[design])models.set(design,await loadStudioGeometryModel((await studioRenderAsset(pack,design)).text))
    else{assert.ok(catalog[design],design);models.set(design,await loadPartModel(catalog[design]))}
   }
  }
  const original=JSON.stringify({parts,links})
  const keys=ls=>ls.map(connectionKey).sort()
  assert.equal(createAssembly(parts,links,{belts}).connections.length,links.length)
  const validateCollision=models.size?(p,l,n,o)=>createCollisionScene(p,l,models,o).check(n):undefined
  const plan=previewPrecisionRepair(parts,links,{belts,hidden,fixed,validateCollision})
  const before=auditPrecision(parts,links,{hidden}),after=auditPrecision(plan.result.parts,plan.result.links,{hidden})
  const score=r=>r.issues.reduce((n,i)=>n+Math.max(i.lateral,i.axial,i.seatError,i.angle*precisionLinear/precisionAngle,(i.rollError??0)*precisionLinear/precisionAngle)**2,0)
  console.log('SUPRA PRECISION',JSON.stringify({before:before.issues.length,after:after.issues.length,scoreBefore:score(before),scoreAfter:score(after),moved:plan.moved.length,cadEvaluations:plan.cadEvaluations,scope:plan.cadScope,blocked:plan.cadBlockedParts,stages:plan.stageDiagnostics,groups:plan.cadDiagnostics?.map(({ids,...d})=>({size:ids?.length,...d})),collisionValidation:!!validateCollision}))
  assert.equal(JSON.stringify({parts,links}),original,'preview must not mutate input')
  assert.deepEqual(keys(plan.result.links),keys(links),'all original connectors must survive')
  assert.equal(createAssembly(plan.result.parts,plan.result.links,{belts}).connections.length,links.length)
  assert.equal(after.unknown,before.unknown)
  assert.ok(after.issues.length<=before.issues.length)
  assert.ok(plan.applicable&&plan.moved.length>0&&score(after)<score(before),'no measurable precision improvement on private Supra')
 }finally{release();for(const model of models.values())for(const mesh of model.meshes??[])mesh.dispose()}
})
