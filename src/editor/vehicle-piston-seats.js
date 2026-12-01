import {Vector3} from 'three'
import {portsFor} from '../mechanics/catalog.js?v=stage2-differential-1'
import {worldPort} from './placement.js?v=catch-51149-1'
import {createAssembly,connectPlaced,assemblyJoints} from './model.js?v=stage2-differential-1'
import {jointBodies} from '../mechanics/linkage.js?v=vehicle-reference-5'
import {validatedRoundPistons} from '../mechanics/engine.js?v=vehicle-stage-2'
const vec=a=>new Vector3().fromArray(a)
const key=l=>JSON.stringify([l.shaft.part,l.shaft.port,l.socket.part,l.socket.port])
const upOf=p=>worldPort(p,{start:[0,0,0],axis:[0,-1,0]}).axis
const abort=s=>{if(s?.aborted)throw new DOMException('Cancelled','AbortError')}

// The piston may slide within its bore; never move its rod, crank or guide.
export async function alignImportedPistons(parts,links,{belts=[],hidden=new Set(),fixed=new Set(),signal,yieldTask=()=>new Promise(r=>setTimeout(r,0)),progress=()=>{}}={}){
 abort(signal)
 if(parts.length>6000)throw Error('piston_repair_part_limit')
 const valid=(assembly,expected)=>{
  const keys=new Set(assembly.connections.map(key))
  return keys.size===expected.length&&expected.every(l=>keys.has(key(l)))&&assembly.belts.length===belts.length
 }
 const baseline=createAssembly(parts,links,{belts})
 if(!valid(baseline,links))throw Error('invalid_baseline')
 const protectedIds=new Set([...hidden,...fixed,...links.flatMap(l=>[l.shaft.part,l.socket.part]),...belts.flatMap(b=>[b.a?.part,b.b?.part])])
 const visible=parts.filter(p=>!hidden.has(p.id)&&!p.mirrored)
 const rods=visible.filter(p=>p.design==='2852').flatMap(part=>portsFor(part.design).filter(p=>!p.legacy&&p.gender==='M'&&p.role==='ball').map(port=>({part,port,center:worldPort(part,port).start})))
 const guides=visible.filter(p=>['2850a','2850b'].includes(p.design))
 const candidates=[],skipped=[],repairs=[],updated=new Map(),added=[]
 const targets=visible.filter(p=>p.design==='2851'&&!protectedIds.has(p.id))
 if(targets.length>128)return {parts,links,repairs,skipped:targets.map(p=>({id:p.id,reason:'piston_repair_limit'})),limited:true}
 // Count every visible piston near a rod, even a locked or ambiguous one.
 const claims=new Map()
 for(const piston of visible.filter(p=>p.design==='2851')){
  const socket=portsFor(piston.design).find(p=>!p.legacy&&p.gender==='F'&&p.role==='ball-socket')
  if(!socket)continue
  const center=worldPort(piston,socket).start
  for(const rod of rods)if(rod.center.distanceTo(center)<=1)claims.set(rod.part.id,(claims.get(rod.part.id)??0)+1)
 }
 for(const piston of targets){
  await yieldTask();abort(signal)
  const sockets=portsFor(piston.design).filter(p=>!p.legacy&&p.gender==='F'&&p.role==='ball-socket')
  if(sockets.length!==1){skipped.push({id:piston.id,reason:'unknown_wrist'});continue}
  const socket=sockets[0],center=worldPort(piston,socket).start,up=upOf(piston)
  const nearby=rods.filter(r=>r.center.distanceTo(center)<=1)
  if(nearby.length!==1){skipped.push({id:piston.id,reason:nearby.length?'ambiguous_wrist':'no_nearby_wrist'});continue}
  const rod=nearby[0],delta=rod.center.clone().sub(center)
  const pose={...piston,position:vec(piston.position).add(delta).toArray()}
  const matching=guides.filter(g=>{
   const offset=vec(g.position).sub(vec(pose.position)),depth=offset.dot(up)
   return upOf(g).dot(up)>.99999&&offset.clone().cross(up).length()<.02&&depth>=0&&depth<=43
  })
  if(matching.length!==1){skipped.push({id:piston.id,reason:matching.length?'ambiguous_cylinder':'outside_cylinder_guide'});continue}
  candidates.push({piston,pose,rod,guide:matching[0],link:{shaft:{part:rod.part.id,port:rod.port.id},socket:{part:piston.id,port:socket.id}}})
 }
 for(const [i,c] of candidates.entries()){
  await yieldTask();abort(signal)
  progress({done:i,total:candidates.length,repairs:repairs.length})
  if(claims.get(c.rod.part.id)!==1||candidates.some(other=>other!==c&&(other.rod.part.id===c.rod.part.id||other.guide.id===c.guide.id))){
   skipped.push({id:c.piston.id,reason:'competing_piston_claim'});continue
  }
  const next=parts.map(p=>p.id===c.piston.id?c.pose:updated.get(p.id)??p)
  const scratch=createAssembly(next,[...links,...added],{belts})
  const fit=connectPlaced(scratch,c.rod.part,c.pose,c.link)
  if(!fit.ok){skipped.push({id:c.piston.id,reason:fit.reason});continue}
  const joints=assemblyJoints(next,scratch),byId=new Map(next.map(p=>[p.id,p]))
  if(!validatedRoundPistons(byId,jointBodies(byId.keys(),joints)).has(c.piston.id)){
   skipped.push({id:c.piston.id,reason:'unvalidated_slider_crank'});continue
  }
  updated.set(c.piston.id,c.pose);added.push({...c.link,placement:fit.placement})
  repairs.push({id:c.piston.id,rod:c.rod.part.id,cylinder:c.guide.id,translationLdu:vec(c.pose.position).distanceTo(vec(c.piston.position)),links:1})
 }
 abort(signal)
 const next=parts.map(p=>updated.get(p.id)??p),result=[...links,...added]
 if(!valid(createAssembly(next,result,{belts}),result))throw Error('piston_repair_conflict')
 progress({done:candidates.length,total:candidates.length,repairs:repairs.length})
 return {parts:next,links:result,repairs,skipped,limited:targets.length>128}
}
