import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
const three=new URL('../vendor/three/build/three.module.min.js',import.meta.url).href
registerHooks({resolve(specifier,context,next){return next(specifier==='three'?three:specifier,context)}})
const {Vector3}=await import('three')
const {flexibleAxleProfiles,flexibleAxleProfile,solveFlexibleAxle,flexibleAxleRecord,flexibleAxleShape,flexibleAxleFrames,deformFlexibleAxleVertex,flexibleAxleEndPorts}=await import('../src/mechanics/flexible-axles.js')
const {createAssembly,assemblyJoints,loadParts,connectAligned}=await import('../src/editor/model.js')
const {flexibleAxleSeats,buildFlexibleAxlePlacement}=await import('../src/editor/flexible-axle-placement.js')
const {portsForPart}=await import('../src/mechanics/catalog.js')
const norm=a=>Math.hypot(...a),sub=(a,b)=>a.map((v,i)=>v-b[i]),near=(a,b,e=1e-5)=>assert.ok(norm(sub(a,b))<e,JSON.stringify({a,b}))
// The asymmetric profile resolves actual geometry bounds. These are a
// synthetic bounds fixture, not a claim that the packaged mesh was loaded.
const longBounds={min:{x:-255},max:{x:261,y:7}}
const profile=design=>flexibleAxleProfile(design,design==='72892'?longBounds:undefined)
for(const design of Object.keys(flexibleAxleProfiles)){
 test(design+' preserves length, both rigid ends and cross section when bent',()=>{
  const p=profile(design)
  for(const [a,b,ra,rb] of [
   [{point:[0,0,0],inward:[1,0,0]},{point:[p.length,0,0],inward:[-1,0,0]},[0,1,0],[0,1,0]],
   [{point:[0,0,0],inward:[0,1,0]},{point:[p.centerLength*.62,0,0],inward:[0,1,0]},[0,0,1],[0,0,1]]
  ]){
   const sol=solveFlexibleAxle(p,a,b)
   assert.ok(sol.ok,sol.reason)
   assert.ok(Math.abs(sol.length-p.length)<.005)
   const record=JSON.parse(JSON.stringify(flexibleAxleRecord(p,sol,ra,rb)))
   const shape=flexibleAxleShape(design,record)
   assert.ok(shape)
   const ends=flexibleAxleEndPorts(design,record)
   assert.equal(ends.length,2)
   near(ends[0].start,a.point);near(ends[1].start,b.point)
   near(ends[0].axis,a.inward);near(ends[1].axis,b.inward)
   const frames=flexibleAxleFrames(shape)
   for(const s of [0,p.ends[0],p.length/2,p.length-p.ends[1],p.length]){
    const x=p.origin+s,u=deformFlexibleAxleVertex(shape,frames,[x,0,0]),v=deformFlexibleAxleVertex(shape,frames,[x,3,4])
    assert.ok(Math.abs(norm(sub(u,v))-5)<1e-5)
   }
   assert.equal(sol.straight,a.inward[0]===1)
  }
  assert.equal(solveFlexibleAxle(p,{point:[0,0,0],inward:[1,0,0]},{point:[p.length+1,0,0],inward:[-1,0,0]}).reason,'flex-too-short')
 })
 test(design+' commits two actual connector seats and survives a save/reload',()=>{
  const p=profile(design)
  const hosts=[{id:'a',design:'3700',position:[0,0,0],rotation:[0,0,0,1]},
   {id:'b',design:'3700',position:[0,0,p.length-20],rotation:[0,0,0,1]}]
  const before=JSON.stringify(hosts),assembly=createAssembly(hosts,[])
  const first=flexibleAxleSeats(p,0,hosts,assembly).find(s=>s.part==='a'&&s.port==='bore'&&s.side==='end')
  const second=flexibleAxleSeats(p,1,hosts,assembly).find(s=>s.part==='b'&&s.port==='bore'&&s.side==='start')
  assert.ok(first&&second)
  const result=buildFlexibleAxlePlacement({id:'flex',design,color:'#202124'},p,first,second,hosts,[])
  assert.ok(result.ok,result.reason)
  assert.equal(result.links.length,2)
  assert.equal(JSON.stringify(hosts),before)
  assert.deepEqual(portsForPart(result.part).map(x=>x.id),['flex-end-0','flex-end-1'])
  const doc=JSON.parse(JSON.stringify({parts:[...hosts,result.part],connections:result.links}))
  const models=new Map([['3700',{bounds:{max:{y:24}}}],[design,{bounds:design==='72892'?longBounds:{max:{y:6}}}]])
  const restored=loadParts(doc,models),reloaded=createAssembly(restored,doc.connections)
  assert.equal(reloaded.connections.length,2)
  assert.ok(assemblyJoints(restored,reloaded).every(x=>x.motion==='flexible'))
  assert.equal(flexibleAxleSeats(p,0,restored,reloaded).some(s=>s.part==='a'&&s.port==='bore'),false)
  assert.equal(buildFlexibleAxlePlacement({id:'other',design},p,first,first,hosts,[]).reason,'flex-same-seat')
 })
}
test('flexible shape validation rejects wrong design, altered length, endpoint axes and missing long bounds',()=>{
 assert.equal(flexibleAxleProfile('72892'),null)
 assert.equal(flexibleAxleProfile('constructor'),null)
 const p=profile('32199'),sol=solveFlexibleAxle(p,{point:[0,0,0],inward:[1,0,0]},{point:[220,0,0],inward:[-1,0,0]})
 const record=flexibleAxleRecord(p,sol,[0,1,0],[0,1,0])
 assert.ok(flexibleAxleShape('32199',record))
 assert.equal(flexibleAxleShape('32200',record),null)
 const bad=structuredClone(record);bad.controls[3][0]+=150
 assert.equal(flexibleAxleShape('32199',bad),null)
 const twist=structuredClone(record);twist.references[1]=[1,0,0]
 assert.equal(flexibleAxleShape('32199',twist),null)
})
test('skinny flexible terminal in a hollow pin excludes the thick shaft section',()=>{
 const p=profile('32199'),host={id:'pin',design:'2780',position:[0,0,0],rotation:[0,0,0,1]}
 const seats=flexibleAxleSeats(p,0,[host],createAssembly([host],[]))
 const core=seats.filter(s=>s.port==='core')
 assert.equal(core.length,2)
 assert.ok(core.every(s=>s.depth===20))
})
