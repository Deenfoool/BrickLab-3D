import {createAssembly,connectPlaced} from './model.js?v=precision-final-1'
import {auditPrecision,connectionKey,precisionSamePose,precisionLinear,precisionAngle} from './precision.js?v=precision-final-1'
import {repairConnectorSeats} from './scene-snap.js?v=precision-final-1'
import {bottomSeatOffset,joinedPose,retainedPlacement} from './placement.js?v=catch-51149-1'
import {evaluateInsertion} from '../mechanics/axial.js?v=linear-actuator-1'

// Diagnose actual rejected records with the same insertion rules as the
// editor. A closed graph is not inherently a rigid or inconsistent mechanism.
const endpoints=l=>[l?.shaft?.part,l?.socket?.part]
const usable=l=>endpoints(l).every(id=>typeof id==='string')&&
  typeof l?.shaft?.port==='string'&&typeof l?.socket?.port==='string'&&
  l.shaft.part!==l.socket.part
const validPlacement=l=>Number.isFinite(l?.placement?.offset)&&[1,-1].includes(l.placement.direction??1)
const record=l=>({shaft:l.shaft,socket:l.socket,placement:l.fit.placement})
const key=l=>usable(l)?connectionKey(l):null

export function inspectConstraintGraph(parts,links,report){
  const parent=new Map(parts.map(p=>[p.id,p.id])),size=new Map(parts.map(p=>[p.id,1]))
  function root(id){
    let r=id
    while(parent.get(r)!==r)r=parent.get(r)
    while(id!==r){const next=parent.get(id);parent.set(id,r);id=next}
    return r
  }
  function join(a,b){
    let x=root(a),y=root(b)
    if(x===y)return
    if(size.get(x)<size.get(y))[x,y]=[y,x]
    parent.set(y,x);size.set(x,size.get(x)+size.get(y))
  }
  const eligible=links.filter(l=>usable(l)&&endpoints(l).every(id=>parent.has(id)))
  for(const l of eligible)join(...endpoints(l))
  const groups=new Map()
  for(const id of parent.keys()){
    const r=root(id)
    if(!groups.has(r))groups.set(r,{ids:[],connections:0,pairs:new Set(),deviations:0})
    groups.get(r).ids.push(id)
  }
  for(const l of eligible){
    const g=groups.get(root(l.shaft.part))
    g.connections++;g.pairs.add(JSON.stringify(endpoints(l).sort()))
  }
  for(const issue of report.issues){
    if(parent.has(issue.shaft.part))groups.get(root(issue.shaft.part)).deviations++
  }
  return [...groups.values()].filter(g=>g.connections>0).map(g=>({
    partIds:g.ids,connections:g.connections,
    loops:Math.max(0,g.pairs.size-g.ids.length+1),
    redundantContacts:g.connections-g.pairs.size,deviations:g.deviations
  }))
}

export function inspectRejectedConnections(parts,links,rejected,{belts=[],hidden=new Set()}={}){
  if(!rejected.length)return []
  const byId=new Map(parts.map(p=>[p.id,p]))
  const base=createAssembly(parts,links,{belts})
  const existing=new Set(base.connections.map(connectionKey))
  // Preview only: connectPlaced performs the same geometry checks, but this
  // facade never registers another connection in the existing assembly.
  const preview={port:(...a)=>base.port(...a),previewInsertion:(...a)=>base.previewInsertion(...a),
    connect:(...a)=>base.previewInsertion(...a)}
  return rejected.map((l,index)=>{
    const [a,b]=endpoints(l),id=key(l)
    let reason,fit
    if(!id||!byId.has(a)||!byId.has(b))reason='invalid-endpoint'
    else if(existing.has(id))reason='already-restored'
    else if(hidden.has(a)||hidden.has(b))reason='hidden-endpoint'
    else if(!validPlacement(l))reason='invalid-placement'
    else{
      fit=connectPlaced(preview,byId.get(a),byId.get(b),l)
      if(!fit.ok)reason=fit.reason
      else if(Math.abs(fit.placement.offset-l.placement.offset)>.25||
        fit.placement.direction!==(l.placement.direction??1))reason='placement-pose-mismatch'
      else reason='exact-candidate'
    }
    return {index,shaft:l?.shaft,socket:l?.socket,reason,
      ...(reason==='exact-candidate'&&{placement:fit.placement})}
  })
}

function checkedResult(parts,links,belts){
  const assembly=createAssembly(parts,links,{belts})
  if(assembly.connections.length!==links.length||assembly.belts.length!==belts.length)return null
  const keys=new Set(assembly.connections.map(connectionKey))
  if(keys.size!==links.length||links.some(l=>!keys.has(connectionKey(l))))return null
  return {parts,links:assembly.connections.map(record)}
}

export function previewImportRecovery(parts,links,rejected,{belts=[],hidden=new Set(),fixed=new Set()}={}){
  const diagnostics=inspectRejectedConnections(parts,links,rejected,{belts,hidden})
  const baseline=auditPrecision(parts,links,{hidden})
  const prior=new Set(baseline.issues.map(connectionKey))
  const existing=new Set(links.map(connectionKey))
  const counts=new Map()
  for(const l of rejected){const k=key(l);if(k)counts.set(k,(counts.get(k)??0)+1)}
  const candidates=diagnostics.filter(d=>!['already-restored','invalid-endpoint','invalid-placement','hidden-endpoint'].includes(d.reason)&&
    counts.get(key(rejected[d.index]))===1&&!existing.has(key(rejected[d.index])))
  const exact=candidates.filter(d=>d.reason==='exact-candidate').map(d=>({...rejected[d.index],placement:d.placement}))
  function approve(result,added){
    if(!result||!added.length)return null
    const next=auditPrecision(result.parts,result.links,{hidden})
    if(next.issues.some(i=>!prior.has(connectionKey(i)))||next.unknown>baseline.unknown)return null
    // Do not worsen existing deviations, including when a recovered joint
    // constrains a previously accepted part.
    const old=new Map(baseline.issues.map(i=>[connectionKey(i),i]))
    if(next.issues.some(i=>{const p=old.get(connectionKey(i));return !p||
      i.lateral>p.lateral+precisionLinear/10||i.axial>p.axial+precisionLinear/10||
      i.seatError>p.seatError+precisionLinear/10||i.angle>p.angle+precisionAngle/10||
      i.rollError>p.rollError+precisionAngle/10||(p.directionMatches&&!i.directionMatches)}))return null
    return {result,restored:added.length,moved:result.parts.filter((p,i)=>!precisionSamePose(p,parts[i])).length,
      after:next,diagnostics,applicable:true}
  }
  // Old 51149 files treated the longitudinal blind bore as a through
  // hole. Restore the original joint by seating the loose catch against
  // the real bottom, never moving its shaft or an already mounted catch.
  const catchMounts=candidates.filter(d=>d.reason!=='exact-candidate')
  const byId=new Map(parts.map(p=>[p.id,p]))
  let correctedParts=parts,correctedLinks=links
  const corrected=[]
  for(const d of catchMounts){
    const l=rejected[d.index],a=byId.get(l.shaft.part),b=byId.get(l.socket.part)
    if(b?.design!=='51149'||l.socket.port!=='shadow-bd9238322ea4'||
       fixed.has(b.id)||hidden.has(b.id)||hidden.has(a?.id)||
       correctedLinks.some(link=>endpoints(link).includes(b.id))||
       rejected.filter(other=>usable(other)&&endpoints(other).includes(b.id)).length!==1||
       belts.some(belt=>belt.a?.part===b.id||belt.b?.part===b.id))continue
    const base=createAssembly(correctedParts,correctedLinks,{belts})
    const male=base.port(a.id,l.shaft.port),female=base.port(b.id,l.socket.port)
    if(!male||!female)continue
    const measured=retainedPlacement(a,male,b,female,l.placement)
    if(!measured||measured.placement.direction!==(l.placement.direction??1)||
       Math.abs(measured.placement.offset-l.placement.offset)>.01)continue
    const offset=bottomSeatOffset(male,female,measured.placement.direction,'end')
    if(offset===null||offset-measured.placement.offset<=.01||
       offset-measured.placement.offset>3)continue
    const fit=evaluateInsertion(male,female,{...measured.placement,side:'end',offset},{seated:true})
    if(!fit.ok)continue
    const pose={...b,...joinedPose(b,female,a,male,fit.placement)}
    if(Math.hypot(...pose.position.map((v,i)=>v-b.position[i]))>3.000001||
       Math.abs(Math.abs(pose.rotation.reduce((s,v,i)=>s+v*b.rotation[i],0))-1)>1e-8)continue
    const candidate={...l,placement:fit.placement}
    const result=checkedResult(correctedParts.map(p=>p.id===b.id?pose:p),[...correctedLinks,candidate],belts)
    if(!approve(result,[...corrected,candidate]))continue
    correctedParts=result.parts;correctedLinks=result.links;corrected.push(candidate)
    byId.set(b.id,pose)
  }
  if(corrected.length){
    const remaining=rejected.filter(l=>!corrected.some(c=>key(c)===key(l)))
    const rest=remaining.length?previewImportRecovery(correctedParts,correctedLinks,remaining,{belts,hidden,fixed}):null
    if(rest?.applicable){
      const combined=approve(rest.result,rest.result.links.filter(l=>!existing.has(connectionKey(l))))
      if(combined)return combined
    }
    const accepted=approve({parts:correctedParts,links:correctedLinks},corrected)
    if(accepted)return accepted
  }
  // Recover the entire compatible batch or none. Never pick an arbitrary
  // winner when two imported records compete for the same occupied port.
  if(exact.length===candidates.length&&exact.length){
    const direct=approve(checkedResult(parts,[...links,...exact],belts),exact)
    if(direct)return direct
  }
  if(candidates.length&&candidates.length<=200){
    const added=candidates.map(d=>({...rejected[d.index],placement:{direction:1,...rejected[d.index].placement,...(d.placement??{})}}))
    const involved=new Set(added.flatMap(endpoints))
    const blocked=new Set([...fixed,...hidden,...parts.filter(p=>!involved.has(p.id)).map(p=>p.id)])
    // Protect endpoints of every unresolved/excluded record.
    const candidateIndexes=new Set(candidates.map(d=>d.index))
    for(const d of diagnostics)if(!candidateIndexes.has(d.index)&&d.reason!=='already-restored')
      for(const id of endpoints(rejected[d.index]))if(id)blocked.add(id)
    const proposed=repairConnectorSeats(parts,[...links,...added],belts,blocked,hidden)
    const checked=checkedResult(proposed.parts,proposed.links,belts)
    const approved=approve(checked,added)
    if(approved)return approved
  }
  const exactResult=approve(checkedResult(parts,[...links,...exact],belts),exact)
  if(exactResult)return exactResult
  return {result:{parts,links},restored:0,moved:0,after:baseline,diagnostics,applicable:false}
}
