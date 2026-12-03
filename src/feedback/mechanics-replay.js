import {normalizeFixture} from './black-box.js?v=2'
// Isolated solver replay: no project writes. Collision replay uses a supplied catalog geometry map.
export function replayWith(fixture,engine,collisionEngine,models){
 const f=normalizeFixture(fixture)
 if(!f)throw Error('invalid_replay_fixture')
 const parts=f.parts.map((p,i)=>({id:'p'+i,...p}))
 const endpoint=e=>({part:'p'+e.part,port:e.port})
 const links=f.links.map(l=>({shaft:endpoint(l.shaft),socket:endpoint(l.socket),placement:l.placement}))
 const assembly=engine.createAssembly(parts,links,{belts:[]})
 if(assembly.connections.length!==links.length)return {status:'unsupported',connections:assembly.connections.length,expectedConnections:links.length}
 const selected='p'+f.selected
 const motion=f.kind==='hinge'?engine.hingeMotion(selected,parts,assembly.connections):engine.rotationMotion(selected,parts,assembly)
 const solve=target=>!motion?.ok?null:f.kind==='hinge'?engine.hingePoses(parts,motion,target).filter(p=>motion.moving.has(p.id)):engine.rotationPoses(parts,motion,target,f.axis)
 let poses=null,collision=null,collisionMatches=true
 if(f.collision){
  if(!collisionEngine||!models)return {status:'unsupported',reason:'catalog-geometry-required'}
  const c=f.collision
  if(c.contact==='budget'||c.contact==='missing-geometry')return {status:'inconclusive',reason:c.contact}
  if(!motion?.ok)return {status:'changed',reason:'motion-unavailable'}
  if(f.kind==='rotation'&&c.linear!==(motion.unit==='linear'))return {status:'changed',reason:'motion-unit-changed'}
  const scene=collisionEngine.createCollisionScene(parts,assembly.connections,models,{fixed:new Set(c.fixed.map(i=>'p'+i))})
  const result=collisionEngine.limitMotion(scene,x=>solve(c.linear?x:x*Math.PI/180),c.from,c.to,{maxStep:c.maxStep})
  if(result.contact?.kind==='budget'||result.contact?.kind==='missing-geometry')return {status:'inconclusive',reason:result.contact.kind}
  poses=result.poses
  collision={blocked:result.blocked,contact:result.contact?.kind??null,value:result.value,contactParts:[...new Set((result.contact?.ids??[]).map(id=>Number(id.slice(1))))].sort((a,b)=>a-b)}
  collisionMatches=collision.blocked===c.blocked&&collision.contact===c.contact&&Math.abs(collision.value-c.value)<=.001&&JSON.stringify(collision.contactParts)===JSON.stringify(c.contactParts)
 }else poses=solve(f.target)
 const actual={ok:Array.isArray(poses),moved:poses?.length??0}
 const remaining=Array.isArray(poses)?[...poses]:[]
 const near=(a,b,t)=>Array.isArray(a)&&a.length===b.length&&a.every((x,i)=>Number.isFinite(x)&&Math.abs(x-b[i])<=t)
 const mismatches=[]
 for(const p of f.expected.poses){const i=remaining.findIndex(q=>q.id==='p'+p.part&&q.design===p.design&&Boolean(q.mirrored)===p.mirrored&&near(q.position,p.position,1e-4)&&(near(q.rotation,p.rotation,1e-5)||near(q.rotation,p.rotation.map(x=>-x),1e-5)));if(i<0)mismatches.push(p.part);else remaining.splice(i,1)}
 const match=actual.ok===f.expected.ok&&actual.moved===f.expected.moved&&!mismatches.length&&!remaining.length&&collisionMatches
 return {status:match?'match':'changed',expected:{ok:f.expected.ok,moved:f.expected.moved},actual,connections:links.length,mismatchedParts:mismatches,unmatchedActual:remaining.length,...(collision?{collision,collisionMatches}:{})}
}
export async function replayMechanics(fixture){
 const f=normalizeFixture(fixture)
 if(!f)throw Error('invalid_replay_fixture')
 const engine=await import('../editor/model.js?v=rack-contact-1')
 if(!f.collision)return replayWith(f,engine)
 if(typeof window==='undefined')return {status:'unsupported',reason:'collision-replay-requires-browser-catalog'}
 const [{parts,loadPartModel},collisionEngine]=await Promise.all([import('../editor/parts.js?v=compat-2'),import('../editor/collision-engine.js?v=rack-contact-1')])
 const designs=[...new Set(f.parts.map(p=>p.design))],models=new Map(),owned=[]
 try{
  for(const design of designs){const part=parts[design];if(!part||part.sourceDesign)return {status:'unsupported',reason:'catalog-design-unavailable'};const model=await loadPartModel(part);if(!model)return {status:'unsupported',reason:'catalog-geometry-unavailable'};models.set(design,model);if(part.pack)owned.push(model)}
  return replayWith(f,engine,collisionEngine,models)
 }finally{for(const model of owned)for(const geometry of model.meshes??[])geometry.dispose()}
}
