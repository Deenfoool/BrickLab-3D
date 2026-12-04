import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
registerHooks({resolve(s,c,next){return next(s==='three'?new URL('../vendor/three/build/three.module.min.js',import.meta.url).href:s,c)}})
const {recoverVehicleConnections}=await import('../src/editor/vehicle-recovery.js')
const {snapScene}=await import('../src/editor/scene-snap.js')
const {createAssembly}=await import('../src/editor/model.js')
const {Quaternion,Vector3}=await import('three')
const part=(id,position)=>({id,design:'3700',position,rotation:[0,0,0,1]})
const key=l=>JSON.stringify([l.shaft.part,l.shaft.port,l.socket.part,l.socket.port])
const keys=ls=>ls.map(key).sort()
test('exact brick assembly survives deletion, order changes and world transforms',async()=>{
 const parts=[part('a',[0,0,0]),part('b',[0,-24,0]),part('c',[0,-48,0])]
 const expected=await recoverVehicleConnections(parts,[])
 assert.equal(expected.links.length,4)
 const q=new Quaternion().setFromAxisAngle(new Vector3(1,2,3).normalize(),.63)
 const transformed=parts.map(p=>({...p,position:new Vector3(...p.position).applyQuaternion(q).add(new Vector3(13,29,-17)).toArray(),rotation:q.toArray()})).reverse()
 const before=JSON.stringify(transformed)
 const recovered=await recoverVehicleConnections(transformed,expected.links.slice(0,1))
 assert.deepEqual(keys(recovered.links),keys(expected.links));assert.equal(JSON.stringify(transformed),before)
 assert.equal(recovered.connectivity.components.length,1)
 assert.equal((await recoverVehicleConnections(transformed,recovered.links)).added,0)
 const snapped=snapScene(transformed,recovered.links)
 assert.equal(snapped.added,0);assert.equal(snapped.adjusted,0)
 assert.equal(createAssembly(snapped.parts,snapped.links).connections.length,4)
})
test('duplicate geometry cannot win ambiguous ports by input order',async()=>{
 const parts=[part('base',[0,0,0]),part('a',[0,-24,0]),part('b',[0,-24,0])]
 for(const input of [parts,[...parts].reverse()]){
  const r=await recoverVehicleConnections(input,[])
  assert.equal(r.added,0);assert.ok(r.ambiguous>0);assert.equal(r.connectivity.components.length,3)
  const snap=snapScene(input,[],{fixed:new Set(['base'])})
  assert.equal(snap.added,0);assert.equal(snap.adjusted,0)
 }
})
test('saved links remain authoritative when another coincident part competes',async()=>{
 const parts=[part('base',[0,0,0]),part('a',[0,-24,0])]
 const baseline=await recoverVehicleConnections(parts,[])
 const all=[...parts,part('duplicate',[0,-24,0])]
 const r=await recoverVehicleConnections(all,baseline.links)
 assert.deepEqual(keys(r.links),keys(baseline.links));assert.equal(r.added,0)
})
