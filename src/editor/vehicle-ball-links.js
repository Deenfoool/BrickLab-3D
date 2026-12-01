import {Vector3,Quaternion} from 'three'
import {portsFor} from '../mechanics/catalog.js?v=stage2-differential-1'
import {worldPort} from './placement.js?v=catch-51149-1'
import {connectionMode} from '../mechanics/axial.js?v=linear-actuator-2'
import {createAssembly,connectPlaced} from './model.js?v=stage2-differential-1'
const vec=a=>new Vector3().fromArray(a)
const endpointKey=(part,port)=>JSON.stringify([part,port])
const round=n=>Math.round(n*1e6)/1e6

// Diagnostic only. Two rigid sockets cannot simultaneously be seated if
// their supporting ball centers are not the same distance apart. Do not
// relax the spherical joint tolerance to hide errors in the imported pose.
export function auditBallLinks(parts,connections,{searchRadius=3,includeAllCandidates=false}={}){
 const byId=new Map(parts.map(p=>[p.id,p])),occupied=new Map()
 for(const l of connections){
  const male=portsFor(byId.get(l.shaft.part)?.design??'').find(p=>p.id===l.shaft.port)
  const female=portsFor(byId.get(l.socket.part)?.design??'').find(p=>p.id===l.socket.port)
  if(male?.role!=='ball'||female?.role!=='ball-socket')continue
  occupied.set(endpointKey(l.socket.part,l.socket.port),l.shaft)
  occupied.set(endpointKey(l.shaft.part,l.shaft.port),l.socket)
 }
 const balls=parts.flatMap(part=>portsFor(part.design).filter(p=>!p.legacy&&p.gender==='M'&&p.role==='ball').map(port=>({part,port,center:worldPort(part,port).start})))
 const result=[]
 for(const part of parts){
  const sockets=portsFor(part.design).filter(p=>!p.legacy&&p.gender==='F'&&p.role==='ball-socket')
  if(sockets.length!==2)continue
  const ends=sockets.map(port=>{
   const center=worldPort(part,port).start,linked=occupied.get(endpointKey(part.id,port.id))
   const options=balls.flatMap(ball=>{
    if(ball.part.id===part.id||!connectionMode(ball.port,port))return []
    const claim=occupied.get(endpointKey(ball.part.id,ball.port.id))
    if(linked?(linked.part!==ball.part.id||linked.port!==ball.port.id):claim&&(claim.part!==part.id||claim.port!==port.id))return []
    const distance=ball.center.distanceTo(center)
    if(!linked&&distance>searchRadius)return []
    return [{part:ball.part.id,design:ball.part.design,port:ball.port.id,center:ball.center.toArray(),residualLdu:round(distance),linked:Boolean(linked)}]
   }).sort((a,b)=>a.residualLdu-b.residualLdu)
   return {port:port.id,center:center.toArray(),candidates:includeAllCandidates?options:options.slice(0,4),candidateCount:options.length}
  })
  const nominal=vec(sockets[0].start).distanceTo(vec(sockets[1].start))
  const [a,b]=ends.map(e=>e.candidateCount===1?e.candidates[0]:null)
  let status='unresolved',actual=null,error=null
  if(a&&b&&endpointKey(a.part,a.port)!==endpointKey(b.part,b.port)){
   actual=vec(a.center).distanceTo(vec(b.center));error=actual-nominal
   // Each end must satisfy the native 0.01 LDU spherical tolerance.
   status=Math.abs(error)>.020001?'length_mismatch':a.linked&&b.linked?'connected':a.residualLdu<=.01&&b.residualLdu<=.01?'exact_candidate':'pose_mismatch'
  }else if(ends.some(e=>e.candidateCount>1))status='ambiguous'
  result.push({part:part.id,design:part.design,nominalLdu:round(nominal),actualLdu:actual===null?null:round(actual),lengthErrorLdu:error===null?null:round(error),status,ends})
 }
 return result
}

// Repair only an isolated rigid two-socket link with a unique pair of balls.
// Rotate around its midpoint, never stretch it or move its supporting bodies.
export async function alignImportedBallLinks(parts,links,{belts=[],hidden=new Set(),fixed=new Set(),signal,yieldTask=()=>new Promise(r=>setTimeout(r,0)),progress=()=>{}}={}){
 const abort=()=>{if(signal?.aborted)throw new DOMException('Cancelled','AbortError')}
 abort()
 if(parts.length>6000)throw Error('ball_repair_part_limit')
 const key=l=>JSON.stringify([l.shaft.part,l.shaft.port,l.socket.part,l.socket.port])
 const valid=(assembly,expected)=>{
  const keys=new Set(assembly.connections.map(key))
  return keys.size===expected.length&&expected.every(l=>keys.has(key(l)))&&assembly.belts.length===belts.length
 }
 if(!valid(createAssembly(parts,links,{belts}),links))throw Error('invalid_baseline')
 const protectedIds=new Set([...hidden,...fixed,...links.flatMap(l=>[l.shaft.part,l.socket.part]),...belts.flatMap(b=>[b.a?.part,b.b?.part])])
 const byId=new Map(parts.map(p=>[p.id,p])),updated=new Map(),added=[],repairs=[],skipped=[]
 const reports=auditBallLinks(parts.filter(p=>!hidden.has(p.id)),links,{searchRadius:1,includeAllCandidates:true})
 const targets=reports.filter(r=>!protectedIds.has(r.part)&&!byId.get(r.part).mirrored)
 const movingIds=new Set(targets.map(r=>r.part))
 // Do not let iteration order decide between two links claiming one ball.
 const claims=new Map()
 for(const r of reports)for(const e of r.ends)for(const c of e.candidates){
  const k=endpointKey(c.part,c.port)
  claims.set(k,(claims.get(k)??0)+1)
 }
 for(const [i,r] of targets.slice(0,128).entries()){
  await yieldTask();abort()
  progress({done:i,total:Math.min(targets.length,128),repairs:repairs.length})
  if(r.status!=='pose_mismatch'&&r.status!=='exact_candidate'){skipped.push({id:r.part,reason:r.status});continue}
  const [a,b]=r.ends.map(e=>e.candidates[0])
  if(!a||!b||[a,b].some(c=>claims.get(endpointKey(c.part,c.port))!==1||movingIds.has(c.part))){skipped.push({id:r.part,reason:'competing_ball_claim'});continue}
  const part=byId.get(r.part),from=r.ends.map(e=>vec(e.center)),to=[vec(a.center),vec(b.center)]
  if(from[0].distanceTo(from[1])<.01||to[0].distanceTo(to[1])<.01||Math.abs(from[0].distanceTo(from[1])-to[0].distanceTo(to[1]))>.01){skipped.push({id:r.part,reason:'length_mismatch'});continue}
  const q=new Quaternion().setFromUnitVectors(from[1].clone().sub(from[0]).normalize(),to[1].clone().sub(to[0]).normalize())
  const mid=from[0].clone().add(from[1]).multiplyScalar(.5),dest=to[0].clone().add(to[1]).multiplyScalar(.5)
  const position=vec(part.position).sub(mid).applyQuaternion(q).add(dest)
  if(position.distanceTo(vec(part.position))>1||q.angleTo(new Quaternion())>.035){skipped.push({id:r.part,reason:'pose_capture_limit'});continue}
  const pose={...part,position:position.toArray(),rotation:q.multiply(new Quaternion().fromArray(part.rotation)).normalize().toArray()}
  const next=parts.map(p=>p.id===part.id?pose:updated.get(p.id)??p)
  const scratch=createAssembly(next,[...links,...added],{belts}),proposed=[]
  for(const [j,c] of [a,b].entries()){
   const l={shaft:{part:c.part,port:c.port},socket:{part:part.id,port:r.ends[j].port}}
   const fit=connectPlaced(scratch,updated.get(c.part)??byId.get(c.part),pose,l)
   if(!fit.ok)break
   proposed.push({...l,placement:fit.placement})
  }
  if(proposed.length!==2){skipped.push({id:r.part,reason:'native_joint_rejected'});continue}
  updated.set(part.id,pose);added.push(...proposed);repairs.push({id:part.id,design:part.design,links:2})
 }
 abort()
 const next=parts.map(p=>updated.get(p.id)??p),result=[...links,...added]
 if(!valid(createAssembly(next,result,{belts}),result))throw Error('ball_repair_conflict')
 progress({done:Math.min(targets.length,128),total:Math.min(targets.length,128),repairs:repairs.length})
 return {parts:next,links:result,repairs,skipped,limited:targets.length>128}
}
