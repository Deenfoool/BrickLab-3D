import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {registerHooks} from 'node:module'
import {repairVerifiedSurface} from '../src/editor/studio-surface.js'
import {validateStudioGeometry,studioRenderAsset,studioModelText} from '../src/editor/studio-geometry.js'
import {studioGeometryDigest,deriveStudioProfiles} from '../src/mechanics/studio-profiles.js'
registerHooks({resolve(specifier,context,next){
 if(specifier==='three')return next(new URL('../vendor/three/build/three.module.min.js',import.meta.url).href,context)
 if(specifier.startsWith('three/addons/'))return next(new URL(specifier.replace('three/addons/','../vendor/three/examples/jsm/'),import.meta.url).href,context)
 return next(specifier,context)
}})
const {Vector3}=await import('three')
const {loadPartModel,loadStudioGeometryModel,parts}=await import('../src/editor/parts.js')

test('surface repair preserves coordinates, explicit winding and opposite faces',()=>{
 const a='3 16 0 0 0 1 0 0 0 1 0',b='3 16 1 0 0 0 1 0 0 0 0',opposite='3 16 0 0 0 0 1 0 1 0 0'
 const ref='1 16 0 0 0 -1 0 0 0 1 0 0 0 1 hole.dat'
 const input=[a,b,opposite,'0 BFC INVERTNEXT',ref].join('\n')
 const result=repairVerifiedSurface(input)
 assert.equal(result,['0 BFC CERTIFY CCW',a,opposite,'0 BFC INVERTNEXT',ref].join('\n'))
 assert.equal(repairVerifiedSurface(result),result)
 for(const meta of ['0 BFC CERTIFY CW','0 BFC NOCERTIFY','0 BFC NOCLIP']){
  const text=meta+'\n'+input
  assert.equal(repairVerifiedSurface(text),text)
 }
})

test('an arbitrary embedded part cannot opt into verified winding repair by claiming a known ID',async()=>{
 const raw={version:1,parts:{'studio-4368':{sourceDesign:'4368',file:'cam.dat'}},files:{'cam.dat':'3 16 0 0 0 1 0 0 0 1 0'}}
 const pack=validateStudioGeometry(raw),before=JSON.stringify(pack.files)
 const asset=await studioRenderAsset(pack,'studio-4368')
 assert.equal(asset.design,null)
 assert.equal(asset.text,studioModelText(pack,'studio-4368'))
 assert.equal(JSON.stringify(pack.files),before)
})
const expected={
 '7101':{faces:3146,bounds:[[-9,-29.691,-50.002],[9,10,50.002]]},
 '4368':{faces:2714,bounds:[[-23.793,-27.793,-10],[23.793,19.793,10]]},
 '4369':{faces:2451,bounds:[[-46.5,-7.5,-7.5],[4,7.5,7.5]]}
}
function verifyMesh(model,design,offsetY=0){
 const {faces,bounds}=expected[design]
 assert.ok(model?.meshes.length)
 let count=0,signedVolume=0
 const a=new Vector3(),b=new Vector3(),c=new Vector3(),cross=new Vector3(),normal=new Vector3()
 for(const geo of model.meshes){
  const pos=geo.getAttribute('position'),norm=geo.getAttribute('normal'),index=geo.index,n=index?.count??pos.count
  assert.ok(norm)
  count+=n/3
  for(let i=0;i<n;i+=3){
   const ids=[i,i+1,i+2].map(j=>index?index.getX(j):j)
   a.fromBufferAttribute(pos,ids[0]);b.fromBufferAttribute(pos,ids[1]);c.fromBufferAttribute(pos,ids[2])
   signedVolume+=a.dot(cross.crossVectors(b,c))/6
   cross.crossVectors(b.sub(a),c.sub(a)).normalize()
   for(const id of ids){
    normal.fromBufferAttribute(norm,id)
    assert.ok(normal.lengthSq()>.5&&Number.isFinite(normal.lengthSq()),design+' invalid normal')
    assert.ok(normal.dot(cross)>=-.01,design+' inverted normal')
   }
  }
 }
 assert.equal(count,faces,design+' duplicate or missing triangles')
 assert.ok(signedVolume>100,design+' reversed surface')
 for(const [i,p] of [model.bounds.min,model.bounds.max].entries()){
  const wanted=new Vector3(...bounds[i]);wanted.y+=offsetY
  assert.ok(p.distanceTo(wanted)<.005,design+' changed geometry bounds')
 }
}
async function withLocalAssets(run){
 const originalFetch=globalThis.fetch
 const originalProgress=globalThis.ProgressEvent
 globalThis.ProgressEvent??=class ProgressEvent extends Event{constructor(type,options){super(type);Object.assign(this,options)}}
 globalThis.fetch=async url=>{
  const file=new URL(url instanceof Request?url.url:url)
  if(file.protocol!=='file:')throw Error('unexpected network request')
  file.search=''
  return new Response(await readFile(file))
 }
 try{await run()}finally{globalThis.fetch=originalFetch;if(originalProgress)globalThis.ProgressEvent=originalProgress;else delete globalThis.ProgressEvent}
}
test('all three supplemental parts load with corrected winding and unchanged dimensions',async()=>{
 await withLocalAssets(async()=>{
  for(const design of Object.keys(expected)){
   const model=await loadPartModel(parts[design],{smoothNormals:false})
   try{verifyMesh(model,design)}finally{for(const g of model.meshes)g.dispose()}
  }
 })
})
test('optional original Supra pack renders all three parts without mutating geometry or profiles',
 {skip:!process.env.BRICKLAB_SUPRA_REFERENCE},async()=>{
 const doc=JSON.parse(await readFile(process.env.BRICKLAB_SUPRA_REFERENCE,'utf8'))
 const pack=validateStudioGeometry(doc.studioGeometry)
 const before=JSON.stringify(pack.files),profiles=await deriveStudioProfiles(pack)
 await withLocalAssets(async()=>{
  for(const id of ['studio-4368','studio-4369','studio-7101-part']){
   const spec=pack.parts[id],digest=await studioGeometryDigest(pack,spec.file)
   const asset=await studioRenderAsset(pack,id)
   assert.equal(asset.design,spec.sourceDesign)
   const model=await loadStudioGeometryModel(asset.text)
   try{verifyMesh(model,spec.sourceDesign,spec.sourceDesign==='7101'?-10:0)}finally{for(const g of model.meshes)g.dispose()}
   assert.equal(await studioGeometryDigest(pack,spec.file),digest)
  }
 })
 assert.equal(JSON.stringify(pack.files),before)
 assert.deepEqual(await deriveStudioProfiles(pack),profiles)
})
