import {Vector3} from 'three'
import {portsFor} from '../mechanics/catalog.js?v=stage2-differential-1'
import {portLength} from '../mechanics/axial.js?v=linear-actuator-2'
import {worldPort} from './placement.js?v=catch-51149-1'
import {createAssembly,connectPlaced} from './model.js?v=stage2-differential-1'

const key=l=>JSON.stringify([l.shaft.part,l.shaft.port,l.socket.part,l.socket.port])
const spanOverlap=(a,b)=>Math.max(0,Math.min(a[1],b[1])-Math.max(a[0],b[0]))
const maxCorrection=.05
const cancel=signal=>{if(signal?.aborted)throw new DOMException('Cancelled','AbortError')}
const pause=()=>new Promise(resolve=>setTimeout(resolve,0))

// Repair only an unmounted 6632 with two unique, full-width axle seats
// and the same adjacent thin beam blocking both. A single axle, ambiguous
// neighbor, lateral displacement, protected part or competing claim is
// insufficient evidence. No global insertion tolerance changes.
export async function alignImportedThinBeamSeats(parts,links,{belts=[],hidden=new Set(),fixed=new Set(),signal,yieldTask=pause,progress=()=>{}}={}){
 cancel(signal)
 if(parts.length>6000)throw Error('thin_beam_part_limit')
 const baseline=createAssembly(parts,links,{belts})
 const existing=baseline.connections,known=new Set(existing.map(key))
 if(known.size!==links.length||links.some(l=>!known.has(key(l)))||baseline.belts.length!==belts.length)throw Error('invalid_baseline')
 const protectedIds=new Set([...hidden,...fixed,...links.flatMap(l=>[l.shaft.part,l.socket.part]),...belts.flatMap(b=>[b.a?.part,b.b?.part])])
 const byId=new Map(parts.map(p=>[p.id,p]))
 const shafts=parts.flatMap(part=>hidden.has(part.id)?[]:portsFor(part.design).filter(p=>!p.legacy&&p.gender==='M'&&p.role==='axle'&&!p.flexible).map(port=>({part,port,world:worldPort(part,port)})))
 const targets=parts.filter(p=>p.design==='6632'&&!p.mirrored&&!protectedIds.has(p.id))
 const repairs=[],skipped=[],proposals=[],updated=new Map(),added=[]
 if(targets.length>128)return {parts,links,repairs,skipped:targets.map(p=>({id:p.id,reason:'thin_beam_limit'})),limited:true}
 for(const [index,part] of targets.entries()){
  await yieldTask();cancel(signal);progress({done:index,total:targets.length,repairs:repairs.length})
  const sockets=portsFor(part.design).filter(p=>p.gender==='F'&&p.role==='key'&&portLength(p)===10)
  if(sockets.length!==2)continue
  const candidates=[]
  for(const female of sockets){
   const f=worldPort(part,female),matches=[]
   for(const {part:shaft,port:male,world:m} of shafts){
    if(shaft.id===part.id||1-Math.abs(m.axis.dot(f.axis))>1e-8)continue
    const delta=m.start.clone().sub(f.start)
    if(delta.clone().addScaledVector(f.axis,-delta.dot(f.axis)).length()>.01)continue
    const link={shaft:{part:shaft.id,port:male.id},socket:{part:part.id,port:female.id}}
    const fit=connectPlaced(createAssembly([shaft,part],[]),shaft,part,link)
    if(!fit.ok||Math.abs(fit.occupancy.socket[1]-fit.occupancy.socket[0]-10)>.001)continue
    matches.push({shaft,male,link,fit,axis:m.axis})
   }
   if(matches.length!==1)break
   candidates.push(matches[0])
  }
  if(candidates.length!==2||candidates[0].shaft.id===candidates[1].shaft.id)continue
  const evidence=[]
  for(const c of candidates){
   const span=c.fit.occupancy.shaft
   const occupied=existing.filter(l=>l.shaft.part===c.shaft.id&&l.shaft.port===c.male.id&&spanOverlap(l.fit.occupancy.shaft,span)>.01)
   if(occupied.length!==1)break
   const neighbor=occupied[0],other=neighbor.fit.occupancy.shaft
   if(byId.get(neighbor.socket.part)?.design!=='6632'||Math.abs(other[1]-other[0]-10)>.001)break
   const shift=other[0]<span[0]?other[1]-span[0]:other[0]-span[1]
   if(Math.abs(shift)<=.01||Math.abs(shift)>maxCorrection)break
   evidence.push({id:neighbor.socket.part,delta:c.axis.clone().multiplyScalar(shift)})
  }
  if(evidence.length!==2||evidence[0].id!==evidence[1].id||evidence[0].delta.distanceTo(evidence[1].delta)>.001)continue
  const delta=evidence[0].delta.clone().add(evidence[1].delta).multiplyScalar(.5)
  const pose={...part,position:new Vector3().fromArray(part.position).add(delta).toArray()}
  proposals.push({part,pose,delta,candidates})
 }
 // Avoid making an arbitrary choice between two repairs on a shared shaft.
 const contested=new Set()
 for(let i=0;i<proposals.length;i++)for(let j=i+1;j<proposals.length;j++){
  const a=proposals[i],b=proposals[j]
  if(a.candidates.some(x=>b.candidates.some(y=>x.shaft.id===y.shaft.id&&x.male.id===y.male.id))){
   contested.add(a.part.id);contested.add(b.part.id)
  }
 }
 for(const {part,pose,delta,candidates} of proposals){
  await yieldTask();cancel(signal)
  if(contested.has(part.id)){skipped.push({id:part.id,reason:'competing_thin_beam_seat'});continue}
  const next=parts.map(p=>p.id===part.id?pose:updated.get(p.id)??p)
  const scratch=createAssembly(next,[...links,...added],{belts})
  const proposed=[]
  for(const c of candidates){
   const fit=connectPlaced(scratch,c.shaft,pose,c.link)
   if(!fit.ok||Math.abs(fit.occupancy.socket[1]-fit.occupancy.socket[0]-10)>.001)break
   // Exact nominal occupancy: don't rely on the solver's wider seated
   // tolerance to leave a new overlap after correction.
   const span=fit.occupancy.shaft
   if(scratch.connections.some(l=>key(l)!==key(c.link)&&l.shaft.part===c.shaft.id&&l.shaft.port===c.male.id&&spanOverlap(l.fit.occupancy.shaft,span)>.001))break
   proposed.push({...c.link,placement:fit.placement})
  }
  if(proposed.length!==2){skipped.push({id:part.id,reason:'thin_beam_seat_still_occupied'});continue}
  updated.set(part.id,pose);added.push(...proposed)
  repairs.push({id:part.id,design:part.design,delta:delta.toArray(),translationLdu:delta.length(),links:2})
 }
 cancel(signal)
 const next=parts.map(p=>updated.get(p.id)??p),nextLinks=[...links,...added]
 const verified=createAssembly(next,nextLinks,{belts}),verifiedKeys=new Set(verified.connections.map(key))
 if(verifiedKeys.size!==nextLinks.length||nextLinks.some(l=>!verifiedKeys.has(key(l)))||verified.belts.length!==belts.length)throw Error('thin_beam_repair_conflict')
 progress({done:targets.length,total:targets.length,repairs:repairs.length})
 return {parts:next,links:nextLinks,repairs,skipped,limited:false}
}
