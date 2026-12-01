import {Vector3} from 'three'
import {portsFor} from '../mechanics/catalog.js?v=stage2-differential-1'
import {connectionMode,portLength} from '../mechanics/axial.js?v=linear-actuator-2'
import {evaluateGearMesh} from '../mechanics/gears.js?v=stage2-crown-2'
import {worldPort} from './placement.js?v=catch-51149-1'
import {createAssembly,connectPlaced,gearPoses} from './model.js?v=stage2-crown-2'
import {connectionKey} from './precision.js?v=catch-51149-1'

const supported=new Set(['69778','69779','94925'])
const capture=.6
const axle=p=>!p.legacy&&p.gender==='M'&&['axle','axle-pin','friction-axle-pin'].includes(p.role)
const key=p=>!p.legacy&&p.gender==='F'&&p.role==='key'
const preserve=(before,after,neighbors)=>neighbors.every(g=>{
 const a=evaluateGearMesh(before,g),b=evaluateGearMesh(after,g)
 return !a.ok||b.ok&&Math.abs(a.ratio-b.ratio)<1e-10
})
const overlap=(a,b)=>Math.min(a[1],b[1])-Math.max(a[0],b[0])
const keys=l=>new Set(l.map(connectionKey))
const valid=(assembly,links,belts)=>assembly.connections.length===links.length&&links.every(l=>keysCache(assembly).has(connectionKey(l)))&&assembly.belts.length===belts.length
const linkCache=new WeakMap()
function keysCache(assembly){let k=linkCache.get(assembly);if(!k){k=keys(assembly.connections);linkCache.set(assembly,k)}return k}

// A loose gear can already mesh with its neighbor. Ordinary component
// snapping groups that mesh into a rigid body, preventing independent seat
// correction. Correct just its lateral axle datum first; never move shafts,
// connected gears, hidden/locked parts, or an entire transmission.
export function repairLooseGearSeats(parts,links,{belts=[],hidden=new Set(),fixed=new Set(),signal,maxTargets=128}={}){
 const unchanged=(skipped=[],limited=false)=>({parts,links,repairs:[],skipped,limited})
 signal?.throwIfAborted()
 if(parts.length>6000)return unchanged([],true)
 const protectedIds=new Set([...hidden,...fixed,...links.flatMap(l=>[l.shaft.part,l.socket.part]),...belts.flatMap(b=>[b.a?.part,b.b?.part])])
 const targets=parts.filter(p=>supported.has(p.design)&&!protectedIds.has(p.id)&&!p.mirrored)
 if(!targets.length)return unchanged()
 if(targets.length>maxTargets)return unchanged([],true)
 const baseline=createAssembly(parts,links,{belts})
 if(!valid(baseline,links,belts))return unchanged([{reason:'invalid_baseline'}])
 const shafts=parts.flatMap(part=>hidden.has(part.id)?[]:portsFor(part.design).filter(axle).map(port=>({part,port,world:worldPort(part,port)})))
 const gears=new Map(gearPoses(parts).map(g=>[g.part,g])),claims=[],skipped=[],contested=new Set()
 for(const part of targets){
  signal?.throwIfAborted()
  const sockets=portsFor(part.design).filter(key)
  if(sockets.length!==1)continue
  const female=sockets[0],f=worldPort(part,female),candidates=[]
  for(const {part:shaft,port:male,world:m} of shafts){
   if(shaft.id===part.id||connectionMode(male,female)?.rotation!=='locked')continue
   const alignment=m.axis.dot(f.axis)
   if(1-Math.abs(alignment)>1e-8)continue
   const delta=m.start.clone().sub(f.start),offset=delta.dot(f.axis)
   delta.addScaledVector(f.axis,-offset)
   if(delta.length()>capture)continue
   const end=offset+Math.sign(alignment)*portLength(male)
   if(overlap([Math.min(offset,end),Math.max(offset,end)],[0,portLength(female)])<=.01)continue
   const pose={...part,position:new Vector3().fromArray(part.position).add(delta).toArray()}
   const link={shaft:{part:shaft.id,port:male.id},socket:{part:part.id,port:female.id}}
   const fit=connectPlaced(createAssembly([shaft,pose],[]),shaft,pose,link)
   if(fit.ok)candidates.push({part,shaft,pose,delta,link:{...link,placement:fit.placement},slot:JSON.stringify([shaft.id,male.slot?['slot',male.slot]:['port',male.id]]),span:fit.occupancy.shaft})
  }
  // Include all candidates in the competition check, even ambiguous or
  // already aligned gears. Never pick a winner by import order.
  if(claims.length+candidates.length>512)return unchanged([{reason:'gear_claim_limit'}],true)
  for(const c of candidates)claims.push({...c,unique:candidates.length===1})
  if(candidates.length>1)skipped.push({id:part.id,reason:'ambiguous_gear_seat'})
 }
 for(let i=0;i<claims.length;i++)for(let j=i+1;j<claims.length;j++){
  const a=claims[i],b=claims[j]
  if(a.part.id!==b.part.id&&a.slot===b.slot&&overlap(a.span,b.span)>.01){contested.add(a.part.id);contested.add(b.part.id)}
 }
 let current=parts,currentLinks=links
 const repairs=[]
 for(const c of claims.filter(c=>c.unique)){
  signal?.throwIfAborted()
  if(contested.has(c.part.id)){skipped.push({id:c.part.id,reason:'competing_gear_seat'});continue}
  const before=gears.get(c.part.id),after=gearPoses([c.pose])[0]
  if(!before||!after||!preserve(before,after,[...gears.values()].filter(g=>g.part!==c.part.id))){skipped.push({id:c.part.id,reason:'gear_mesh_conflict'});continue}
  const next=current.map(p=>p.id===c.part.id?c.pose:p),nextLinks=[...currentLinks,c.link]
  const checked=createAssembly(next,nextLinks,{belts})
  if(!valid(checked,nextLinks,belts)){skipped.push({id:c.part.id,reason:'occupied_or_invalid_gear_seat'});continue}
  current=next;currentLinks=nextLinks;gears.set(c.part.id,after)
  repairs.push({id:c.part.id,design:c.part.design,translationLdu:c.delta.length(),links:1})
 }
 signal?.throwIfAborted()
 return {parts:current,links:currentLinks,repairs,skipped,limited:false}
}
