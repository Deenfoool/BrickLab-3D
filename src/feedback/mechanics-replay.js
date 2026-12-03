import {normalizeFixture} from './black-box.js?v=1'
// Pure solver replay: no DOM, no saved project, no writes. No collision geometry replay.
export function replayWith(fixture,engine){
 const f=normalizeFixture(fixture)
 if(!f)throw Error('invalid_replay_fixture')
 const parts=f.parts.map((p,i)=>({id:'p'+i,...p}))
 const endpoint=e=>({part:'p'+e.part,port:e.port})
 const links=f.links.map(l=>({shaft:endpoint(l.shaft),socket:endpoint(l.socket),placement:l.placement}))
 const assembly=engine.createAssembly(parts,links,{belts:[]})
 if(assembly.connections.length!==links.length)return {status:'unsupported',connections:assembly.connections.length,expectedConnections:links.length}
 const selected='p'+f.selected
 let poses=null
 if(f.kind==='hinge'){
  const motion=engine.hingeMotion(selected,parts,assembly.connections)
  if(motion?.ok)poses=engine.hingePoses(parts,motion,f.target).filter(p=>motion.moving.has(p.id))
 }else{
  const motion=engine.rotationMotion(selected,parts,assembly)
  if(motion?.ok)poses=engine.rotationPoses(parts,motion,f.target,f.axis)
 }
 const actual={ok:Array.isArray(poses),moved:poses?.length??0}
 return {status:actual.ok===f.expected.ok&&actual.moved===f.expected.moved?'match':'changed',expected:f.expected,actual,connections:links.length}
}
export async function replayMechanics(fixture){
 const engine=await import('../editor/model.js?v=rack-contact-1')
 return replayWith(fixture,engine)
}
