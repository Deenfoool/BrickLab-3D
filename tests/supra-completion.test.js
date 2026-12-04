import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {registerHooks} from 'node:module'
registerHooks({resolve(specifier,context,next){
 if(specifier==='three')return next(new URL('../vendor/three/build/three.module.min.js',import.meta.url).href,context)
 if(specifier.startsWith('three/addons/'))return next(new URL(specifier.replace('three/addons/','../vendor/three/examples/jsm/'),import.meta.url).href,context)
 return next(specifier,context)
}})
const {BufferGeometry,BufferAttribute,Vector3,Quaternion}=await import('three')
const {compoundHingeCut}=await import('../src/mechanics/compound-hinge.js')
const {subdivideFlexibleMesh}=await import('../src/editor/flexible-axle-mesh.js')
const {evaluateInsertion}=await import('../src/mechanics/axial.js')
const {portsFor}=await import('../src/mechanics/catalog.js')
const {createAssembly,connectPlaced,connectAligned,hingeMotion,hingePoses,rotationMotion,rotationPoses}=await import('../src/editor/model.js')
const {recognizeDifferentials}=await import('../src/editor/differential-recognition.js')
const {recoverVehicleConnections}=await import('../src/editor/vehicle-recovery.js')
test('compound hood opens on both coaxial friction bearings, not on an off-axis or rigid joint',()=>{
 const ids=['base-a','base-b','base-c',...Array.from({length:22},(_,i)=>'hood-'+i),...Array.from({length:30},(_,i)=>'frame-'+i)]
 const fixed=(a,b)=>({a,b,motion:'fixed'})
 const edges=[fixed('base-a','base-b'),fixed('base-b','base-c'),
  ...Array.from({length:30},(_,i)=>fixed('base-a','frame-'+i)),
  ...Array.from({length:21},(_,i)=>fixed('hood-'+i,'hood-'+(i+1))),
  {a:'base-a',b:'hood-0',motion:'continuous',friction:true,start:[-250,144,-20],axis:[0,0,-1]},
  {a:'base-b',b:'hood-21',motion:'continuous',friction:true,start:[-250,144,100],axis:[0,0,1]}]
 const hinge=compoundHingeCut('hood-7',ids,edges)
 assert.equal(hinge?.moving.size,22);assert.equal(hinge.boundary.length,2)
 assert.equal(compoundHingeCut('base-a',ids,edges),null)
 assert.equal(compoundHingeCut('hood-7',ids,[...edges,fixed('hood-2','base-c')]),null)
 assert.equal(compoundHingeCut('hood-7',ids,[...edges.slice(0,-1),{...edges.at(-1),start:[-249,144,100]}]),null)
})
test('flexible axle surface receives longitudinal subdivisions without changing rest geometry',()=>{
 const source=new BufferGeometry()
 source.setAttribute('position',new BufferAttribute(new Float32Array([-110,0,0,110,0,0,110,4,0,-110,0,0,110,4,0,-110,4,0]),3))
 source.addGroup(0,6,2)
 const mesh=subdivideFlexibleMesh(source,{origin:-110,ends:[40,40],centerLength:140})
 const pos=mesh.getAttribute('position')
 assert.equal(source.getAttribute('position').count,6)
 assert.ok(pos.count>100);assert.equal(mesh.groups[0].materialIndex,2)
 let area=0
 for(let i=0;i<pos.count;i+=3){
  const a=new Vector3().fromBufferAttribute(pos,i),b=new Vector3().fromBufferAttribute(pos,i+1),c=new Vector3().fromBufferAttribute(pos,i+2)
  area+=b.sub(a).cross(c.sub(a)).length()/2
 }
 assert.ok(Math.abs(area-880)<.01)
 source.dispose();mesh.dispose()
})
test('89678 stud-side accepts a real underside plate pin only on the correct face',()=>{
 const male=portsFor('3460').find(p=>p.id==='8845-support-1')
 const female=portsFor('89678').find(p=>p.id==='shadow-f823d7560dec')
 assert.ok(male&&female);assert.equal(female.studEnd,'end')
 const fit=evaluateInsertion(male,female,{offset:24,direction:-1,side:'end',roll:0},{seated:true})
 assert.ok(fit.ok,fit.reason);assert.deepEqual(fit.occupancy.socket,[20,24]);assert.equal(fit.motion.rotation,'fixed')
 assert.equal(evaluateInsertion(male,female,{offset:0,direction:1,side:'start',roll:0},{seated:true}).ok,false)
 assert.equal(evaluateInsertion(male,{...female,studEnd:undefined},{offset:24,direction:-1,side:'end',roll:0},{seated:true}).ok,false)
})
test('plain plate clutch tubes expose real fixed stud seats at the half-grid, without changing original IDs',()=>{
 const small=portsFor('3832'),large=portsFor('3958')
 const tubes=ports=>ports.filter(p=>p.id.startsWith('plate-tube-'))
 assert.equal(tubes(small).length,9)
 assert.equal(tubes(large).length,25)
 assert.ok(small.some(p=>p.id==='8845-support-21'))
 assert.ok(large.some(p=>p.id==='shadow-a00ad7750c85'))
 assert.equal(tubes(portsFor('78329')).length,0)
 assert.equal(tubes(portsFor('34103')).length,0)
 for(const p of [...tubes(small),...tubes(large)]){
  assert.equal(p.role,'anti-stud');assert.deepEqual(p.axis,[0,-1,0])
  assert.deepEqual(p.sections,[{shape:'R',radius:6,length:4}])
 }
 const male=portsFor('34103').find(p=>p.role==='stud'),female=tubes(small)[0]
 const good=evaluateInsertion(male,female,{offset:0,direction:1,side:'start',roll:0},{seated:true})
 assert.ok(good.ok,good.reason);assert.equal(good.motion.rotation,'fixed')
 assert.equal(evaluateInsertion(male,female,{offset:4,direction:-1,side:'end',roll:0},{seated:true}).ok,false)
})
test('native recovery connects half-grid rectangular plate assemblies without moving parts or accepting displaced studs',async()=>{
 const pose=(id,design,position)=>({id,design,position,rotation:[1,0,0,0]})
 const front=[pose('plate','3832',[0,8,0]),pose('jumper','34103',[10,0,0])]
 const rear=[pose('plate','3958',[0,8,0]),pose('strip-a','78329',[0,0,40]),pose('strip-b','78329',[0,0,-40])]
 for(const [parts,count] of [[front,2],[rear,10]]){
  const before=JSON.stringify(parts)
  const result=await recoverVehicleConnections(parts,[],{yieldTask:async()=>{}})
  assert.equal(result.added,count)
  assert.ok(result.links.every(l=>l.socket.port.startsWith('plate-tube-')))
  assert.equal(result.assembly.connections.length,count)
  assert.equal(JSON.stringify(parts),before)
  assert.equal((await recoverVehicleConnections(parts,result.links,{yieldTask:async()=>{}})).added,0)
  const displaced=[parts[0],...parts.slice(1).map(p=>({...p,position:[p.position[0]+1,...p.position.slice(1)]}))]
  assert.equal((await recoverVehicleConnections(displaced,[],{yieldTask:async()=>{}})).added,0)
 }
 const duplicate={...front[1],id:'duplicate'}
 const assembly=createAssembly([...front,duplicate],[])
 assert.equal(connectAligned(assembly,[front[1]],[front[0]]).length,2)
 assert.equal(connectAligned(assembly,[duplicate],[front[0]]).length,0)
})
// The private 808-piece reference is not committed to the repository.
test('complete Supra reference: saved connections, hood motion, open differential and both flexible axles',{skip:!process.env.BRICKLAB_SUPRA_REFERENCE},async()=>{
 globalThis.fetch=async url=>{
  const parsed=new URL(url)
  if(parsed.protocol!=='file:')throw Error('offline_only')
  return new Response(await readFile(parsed))
 }
 const {parseProject}=await import('../src/projects/documents.js')
 const {parts:catalog,loadPartModel}=await import('../src/editor/parts.js')
 const {validateStudioGeometry}=await import('../src/editor/studio-geometry.js')
 const {registerStudioProfiles}=await import('../src/mechanics/studio-profiles.js')
 const {normalizeDocumentDesigns,loadPartIndex}=await import('../src/catalog/part-resolver.js')
 const {flexibleAxleProfiles,flexibleAxleProfile}=await import('../src/mechanics/flexible-axles.js')
 await loadPartIndex()
 const doc=normalizeDocumentDesigns(parseProject(await readFile(process.env.BRICKLAB_SUPRA_REFERENCE,'utf8')),catalog)
 const parts=doc.parts,belts=doc.belts??[]
 assert.equal(parts.length,808)
 const release=await registerStudioProfiles(validateStudioGeometry(doc.studioGeometry),{needed:new Set(parts.map(p=>p.design))})
 try{
  const baseline=createAssembly(parts,doc.connections,{belts})
  assert.equal(baseline.connections.length,doc.connections.length,'saved connection validation')
  assert.equal(baseline.belts.length,belts.length)
  const original=JSON.stringify(parts)
  const restored=await recoverVehicleConnections(parts,doc.connections,{belts,yieldTask:async()=>{}})
  const assembly=restored.assembly
  assert.equal(JSON.stringify(parts),original,'recovery must preserve source poses')
  assert.equal(assembly.connections.length,restored.links.length)
  assert.ok(assembly.connections.length>=doc.connections.length)
  assert.equal(assembly.belts.length,belts.length)
  console.log('SUPRA RECOVERED LINKS:',restored.added,'ambiguous:',restored.ambiguous,'limited:',restored.limited)
  assert.equal(restored.limited,0,'candidate solver budget exhausted')
  const repeat=await recoverVehicleConnections([...parts].reverse(),restored.links,{belts,yieldTask:async()=>{}})
  assert.equal(repeat.added,0,'recovery must be idempotent under reversed input')
  const keys=ls=>ls.map(l=>JSON.stringify([l.shaft.part,l.shaft.port,l.socket.part,l.socket.port])).sort()
  const removed=restored.links.filter((_,i)=>i%17===0)
  const retained=restored.links.filter((_,i)=>i%17!==0)
  const repaired=await recoverVehicleConnections([...parts].reverse(),retained,{belts,yieldTask:async()=>{}})
  const restoredKeys=new Set(keys(repaired.links)),removedKeys=keys(removed)
  console.log('SUPRA DELETION RECOVERY:',removedKeys.filter(k=>restoredKeys.has(k)).length,'/',removedKeys.length,'new unexpected:',keys(repaired.links).filter(k=>!keys(restored.links).includes(k)).length)
  assert.ok(keys(retained).every(k=>restoredKeys.has(k)),'retained reference links must survive')
  const flex=parts.filter(p=>p.design.startsWith('studio-flex-32199-'))
  assert.equal(flex.length,2)
  for(const p of flex)assert.equal(assembly.connections.filter(l=>l.shaft.part===p.id||l.socket.part===p.id).length,2,p.design)
  const hood=parts.find(p=>p.design==='71709'&&p.position[0]<-300)
  assert.ok(hood,'hood panel')
  const hinge=hingeMotion(hood.id,parts,assembly.connections)
  assert.ok(hinge?.ok&&hinge.continuous,'compound hood hinge')
  assert.equal(hinge.supports,2);assert.ok(hinge.moving.size>=22&&hinge.moving.size<100)
  for(const angle of [0,.3,.7]){
   const posed=hingePoses(parts,hinge,angle),byId=new Map(posed.map(p=>[p.id,p]))
   const checked=createAssembly(posed,[],{belts})
   for(const link of assembly.connections){
    const fit=connectPlaced(checked,byId.get(link.shaft.part),byId.get(link.socket.part),{shaft:link.shaft,socket:link.socket,placement:link.fit.placement})
    assert.ok(fit.ok,JSON.stringify({angle,shaft:link.shaft,socket:link.socket,reason:fit.reason}))
   }
   assert.equal(checked.connections.length,assembly.connections.length)
  }
  const units=recognizeDifferentials(parts,assembly.connections)
  const unit=units.find(u=>u.status==='recognized'&&parts.find(p=>p.id===u.carrier)?.design==='studio-62821b')
  assert.ok(unit,JSON.stringify(units))
  assert.ok(assembly.connections.some(l=>l.shaft.part===unit.carrier&&l.socket.part===unit.satellite.gear))
  const pinion=parts.find(p=>p.design==='32269'&&Math.abs(p.position[0]-30)<.1&&Math.abs(p.position[1]-54)<.1)
  assert.ok(pinion)
  const motion=rotationMotion(pinion.id,parts,assembly)
  assert.ok(motion?.ok&&motion.differential,motion?.reason??'differential drive missing')
  const axle=motion.differential.axles.find(a=>a.unit.carrier===unit.carrier)
  assert.ok(axle)
  assert.ok(Math.abs(Math.abs(axle.ratio)-5/7)<1e-8,'20T to 28T ratio')
  for(const angle of [-.3,.3]){
   const carrierAngle=axle.carrierAt(angle)
   const poses=new Map(rotationPoses(parts,motion,angle,undefined,carrierAngle).map(p=>[p.id,p]))
   const q=id=>new Quaternion(...parts.find(p=>p.id===id).rotation).angleTo(new Quaternion(...poses.get(id).rotation))
   assert.ok(Math.max(q(unit.left.shaft),q(unit.right.shaft))>.1)
   assert.ok(Math.min(q(unit.left.shaft),q(unit.right.shaft))<1e-5)
  }
  for(const design of Object.keys(flexibleAxleProfiles)){
   assert.ok(catalog[design],design)
   const model=await loadPartModel(catalog[design])
   assert.ok(flexibleAxleProfile(design,model.bounds),design+' actual mesh bounds')
  }
  const adjacent=new Map(parts.map(p=>[p.id,[]]))
  for(const link of assembly.connections){adjacent.get(link.shaft.part).push(link.socket.part);adjacent.get(link.socket.part).push(link.shaft.part)}
  const visited=new Set(),sizes=[]
  for(const id of adjacent.keys()){if(visited.has(id))continue;const queue=[id];visited.add(id);for(const node of queue)for(const other of adjacent.get(node)){if(!visited.has(other)){visited.add(other);queue.push(other)}}sizes.push(queue.length)}
  console.log('SUPRA COMPONENTS:',sizes.sort((a,b)=>b-a).join(', '))
  // Acceptance requires all 808 pieces to form one mechanically connected model.
  assert.deepEqual(sizes,[808],'detached part groups remain')
 }finally{if(typeof release==='function')release()}
})
