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
 const remaining=Array.isArray(poses)?[...poses]:[]
 const near=(a,b,t)=>Array.isArray(a)&&a.length===b.length&&a.every((x,i)=>Number.isFinite(x)&&Math.abs(x-b[i])<=t)
 const mismatches=[]
 for(const p of f.expected.poses){const i=remaining.findIndex(q=>q.id==='p'+p.part&&q.design===p.design&&Boolean(q.mirrored)===p.mirrored&&near(q.position,p.position,1e-4)&&(near(q.rotation,p.rotation,1e-5)||near(q.rotation,p.rotation.map(x=>-x),1e-5)));if(i<0)mismatches.push(p.part);else remaining.splice(i,1)}
 const match=actual.ok===f.expected.ok&&actual.moved===f.expected.moved&&!mismatches.length&&!remaining.length
 return {status:match?'match':'changed',expected:{ok:f.expected.ok,moved:f.expected.moved},actual,connections:links.length,mismatchedParts:mismatches,unmatchedActual:remaining.length}
}
export async function replayMechanics(fixture){
 const engine=await import('../editor/model.js?v=rack-contact-1')
 return replayWith(fixture,engine)
}
