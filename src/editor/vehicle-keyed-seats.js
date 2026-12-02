import {Vector3} from 'three'
import {portsFor} from '../mechanics/catalog.js?v=stage2-differential-1'
import {connectionMode,portLength} from '../mechanics/axial.js?v=linear-actuator-2'
import {worldPort} from './placement.js?v=catch-51149-1'
import {createAssembly,connectPlaced} from './model.js?v=stage2-differential-1'
import {recognizeDifferentials} from './differential-recognition.js'
// The canonical LDraw housing and digest-verified embedded variants share the same bearing IDs.
const differentialCarrier=part=>portsFor(part.design).some(p=>p.crown)&&portsFor(part.design).some(p=>p.id==='differential-bearing-left')

// Confirmed source-datum errors on these catalog families. Do not repair
// arbitrary imported parts, unknown geometry or already connected bodies.
const supported=new Set(['33299a','33299b','32198a','32198b','89679'])
const capture=.6
const key=l=>JSON.stringify([l.shaft.part,l.shaft.port,l.socket.part,l.socket.port])
const cancel=signal=>{if(signal?.aborted)throw new DOMException('Cancelled','AbortError')}
const pause=()=>new Promise(resolve=>setTimeout(resolve,0))

export async function alignImportedKeyedParts(parts,links,{belts=[],hidden=new Set(),fixed=new Set(),signal,yieldTask=pause,progress=()=>{},onlyCarriers=false}={}){
 cancel(signal)
 if(parts.length>6000)throw Error('keyed_repair_part_limit')
 const baseline=createAssembly(parts,links,{belts})
 const baselineKeys=new Set(baseline.connections.map(key))
 if(baselineKeys.size!==links.length||links.some(l=>!baselineKeys.has(key(l)))||baseline.belts.length!==belts.length)throw Error('invalid_baseline')
 const protectedIds=new Set([...hidden,...fixed,...links.flatMap(l=>[l.shaft.part,l.socket.part]),...belts.flatMap(b=>[b.a?.part,b.b?.part])])
 const shafts=parts.flatMap(part=>hidden.has(part.id)?[]:portsFor(part.design).filter(p=>!p.legacy&&p.gender==='M'&&p.role==='axle').map(port=>({part,port,world:worldPort(part,port)})))
 const targets=parts.filter(p=>(differentialCarrier(p)||!onlyCarriers&&supported.has(p.design))&&!protectedIds.has(p.id)&&!p.mirrored)
 const updated=new Map(),repairs=[],skipped=[],added=[]
 const limit=128
 const proposals=[],contested=new Set()
 // Never process only a prefix: an uninspected target could claim the same seat.
 if(targets.length>limit)return {parts,links,repairs,skipped:targets.map(p=>({id:p.id,reason:'keyed_repair_limit'})),limited:true}
 for(const [index,part] of targets.entries()){
  await yieldTask()
  cancel(signal)
  progress({done:index,total:Math.min(targets.length,limit),repairs:repairs.length})
  const candidates=[],carrier=differentialCarrier(part)
  for(const female of portsFor(part.design).filter(p=>p.gender==='F'&&!p.legacy&&(carrier?p.id.startsWith('differential-bearing-'):p.role==='key'))){
   const f=worldPort(part,female)
   for(const {part:shaftPart,port:male,world:m} of shafts){
    if(shaftPart.id===part.id||!connectionMode(male,female))continue
    const alignment=m.axis.dot(f.axis)
    if(1-Math.abs(alignment)>1e-8)continue
    const delta=m.start.clone().sub(f.start),offset=delta.dot(f.axis)
    delta.addScaledVector(f.axis,-offset)
    const length=delta.length()
    if((!carrier&&length<=.01)||length>((carrier||part.design==='89679') ? .1 : capture))continue
    const end=offset+Math.sign(alignment)*portLength(male)
    if(Math.min(portLength(female),Math.max(offset,end))-Math.max(0,Math.min(offset,end))<=.01)continue
    const pose={...part,position:new Vector3().fromArray(part.position).add(delta).toArray()}
    const link={shaft:{part:shaftPart.id,port:male.id},socket:{part:part.id,port:female.id}}
    const fit=connectPlaced(createAssembly([shaftPart,pose],[]),shaftPart,pose,link)
    if(fit.ok)candidates.push({delta,link,shaftPart})
   }
  }
  if(!candidates.length){skipped.push({id:part.id,reason:'no_valid_keyed_seat'});continue}
  if(carrier&&(candidates.length!==2||new Set(candidates.map(c=>c.shaftPart.id)).size!==2)){
   skipped.push({id:part.id,reason:'missing_or_ambiguous_carrier_bearings'});continue
  }
  // Distinct shafts at the same socket are ambiguous, even if they agree
  // on the translation. A second independent keyed socket is allowed.
  if(new Set(candidates.map(c=>c.link.socket.port)).size!==candidates.length||
     candidates.some(c=>c.delta.distanceTo(candidates[0].delta)>.005)){
   skipped.push({id:part.id,reason:'ambiguous_keyed_seat'});continue
  }
  const delta=candidates.reduce((v,c)=>v.add(c.delta),new Vector3()).divideScalar(candidates.length)
  const pose={...part,position:new Vector3().fromArray(part.position).add(delta).toArray()}
  const intervals=[]
  for(const c of candidates){
   const trial=connectPlaced(createAssembly([c.shaftPart,pose],[]),c.shaftPart,pose,c.link)
   if(trial.ok){const port=portsFor(c.shaftPart.design).find(p=>p.id===c.link.shaft.port);intervals.push({slot:JSON.stringify([c.shaftPart.id,port.slot?['slot',port.slot]:['port',port.id]]),span:trial.occupancy.shaft})}
  }
  if(intervals.length!==candidates.length){skipped.push({id:part.id,reason:'inconsistent_keyed_seats'});continue}
  proposals.push({part,pose,delta,candidates,intervals})
 }
 // Detect competing claims before applying any proposal. Non-overlapping
 // seats on a common shaft are independent and remain eligible.
 for(let i=0;i<proposals.length;i++)for(let j=i+1;j<proposals.length;j++){
  const a=proposals[i],b=proposals[j]
  if(a.intervals.some(x=>b.intervals.some(y=>x.slot===y.slot&&Math.min(x.span[1],y.span[1])-Math.max(x.span[0],y.span[0])>.01))){contested.add(a.part.id);contested.add(b.part.id)}
 }
 for(const {part,pose,delta,candidates} of proposals){
  await yieldTask();cancel(signal)
  if(contested.has(part.id)){skipped.push({id:part.id,reason:'competing_keyed_seat'});continue}
  // Test against the saved occupancy and other independent repairs.
  // A failed trial must not leak partial links into the result.
  const next=parts.map(p=>p.id===part.id?pose:updated.get(p.id)??p)
  const scratch=createAssembly(next,[...links,...added],{belts})
  const proposed=[];let failure,conflicts=[]
  for(const c of candidates){
   const fit=connectPlaced(scratch,c.shaftPart,pose,c.link)
   if(fit.ok)proposed.push({...c.link,placement:fit.placement})
   else{
    failure=fit.reason
    if(failure==='shaft-occupied'||failure==='socket-occupied'){
     const solo=createAssembly([c.shaftPart,pose],[])
     const trial=connectPlaced(solo,c.shaftPart,pose,c.link)
     if(trial.ok){
      const side=failure==='shaft-occupied'?'shaft':'socket'
      const endpoint=c.link[side],span=trial.occupancy[side]
      const port=scratch.port(endpoint.part,endpoint.port)
      conflicts=scratch.connections.filter(l=>l[side].part===endpoint.part&&(port.slot?scratch.port(endpoint.part,l[side].port)?.slot===port.slot:l[side].port===endpoint.port))
       .map(l=>({shaft:l.shaft,socket:l.socket,interval:l.fit.occupancy[side],overlapLdu:Math.max(0,Math.min(span[1],l.fit.occupancy[side][1])-Math.max(span[0],l.fit.occupancy[side][0]))}))
       .filter(l=>l.overlapLdu>0)
     }
    }
    break
   }
  }
  if(proposed.length!==candidates.length){skipped.push({id:part.id,reason:failure??'inconsistent_keyed_seats',...(conflicts.length?{conflicts}:{})});continue}
  if(differentialCarrier(part)){
   const unit=recognizeDifferentials(next,scratch.connections).find(r=>r.carrier===part.id&&r.status==='recognized')
   if(!unit){skipped.push({id:part.id,reason:'unvalidated_carrier_geometry'});continue}
   const satellite=next.find(p=>p.id===unit.satellite.gear)
   if(hidden.has(satellite.id)||fixed.has(satellite.id)){skipped.push({id:part.id,reason:'protected_carrier_satellite'});continue}
   const rod=portsFor(pose.design).find(p=>p.gender==='M'&&p.role==='rod'&&p.satelliteSupport)
   const bore=portsFor(satellite.design).find(p=>p.gender==='F'&&p.satelliteBore)
   if(!rod||!bore){skipped.push({id:part.id,reason:'missing_satellite_profile'});continue}
   const support={shaft:{part:pose.id,port:rod.id},socket:{part:satellite.id,port:bore.id}}
   const fit=connectPlaced(scratch,pose,satellite,support)
   if(!fit.ok||fit.motion.rotation!=='continuous'){
    skipped.push({id:part.id,reason:'invalid_satellite_support',detail:fit.reason});continue
   }
   proposed.push({...support,placement:fit.placement})
   if(!recognizeDifferentials(next,scratch.connections).some(r=>r.carrier===part.id&&r.status==='recognized')){
    skipped.push({id:part.id,reason:'unvalidated_satellite_support'});continue
   }
  }
  updated.set(part.id,pose);added.push(...proposed)
  repairs.push({id:part.id,design:part.design,delta:delta.toArray(),translationLdu:delta.length(),links:proposed.length})
 }
 cancel(signal)
 const next=parts.map(p=>updated.get(p.id)??p),nextLinks=[...links,...added]
 const verified=createAssembly(next,nextLinks,{belts})
 const verifiedKeys=new Set(verified.connections.map(key))
 if(verifiedKeys.size!==nextLinks.length||nextLinks.some(l=>!verifiedKeys.has(key(l)))||verified.belts.length!==belts.length)throw Error('keyed_repair_conflict')
 progress({done:Math.min(targets.length,limit),total:Math.min(targets.length,limit),repairs:repairs.length})
 return {parts:next,links:nextLinks,repairs,skipped,limited:targets.length>limit}
}
