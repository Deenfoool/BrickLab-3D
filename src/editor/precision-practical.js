import {Quaternion,Vector3} from 'three'
import {createAssembly} from './model.js?v=precision-final-1'
import {auditPrecision,connectionKey,precisionSamePose,precisionLinear,precisionAngle,proposeOrdinaryRepairs,proposePinRepairs} from './precision.js?v=precision-practical-1'
import {snapScene} from './scene-snap.js?v=precision-final-1'
import {portsFor} from '../mechanics/catalog.js?v=linear-actuator-2'

const ids=l=>[l.shaft.part,l.socket.part]
const vec=v=>new Vector3().fromArray(v)
const rot=v=>new Quaternion().fromArray(v).normalize()
const errorValues=i=>[i.lateral,i.axial,i.seatError,i.angle,i.rollError??0]
const worse=(next,old)=>!old||errorValues(next).some((v,i)=>v>errorValues(old)[i]+(i<3?1e-8:1e-9))||
  (old.directionMatches&&!next.directionMatches)
const protectedPart=p=>p.electric||portsFor(p.design).some(port=>port.role==='gear'||port.actuatorInput||port.shift!==undefined||
  ['coil','coil-seat','piston','damper-cylinder','shift-tip','shift-groove','selector-spline','selector-guide'].includes(port.role))

function validate(parts,links,belts,hidden,before,nextParts,nextLinks,{allowAdded=false}={}){
  const checked=createAssembly(nextParts,nextLinks,{belts})
  const accepted=new Set(checked.connections.map(connectionKey))
  if(checked.connections.length!==nextLinks.length||nextLinks.some(l=>!accepted.has(connectionKey(l)))||
    links.some(l=>!accepted.has(connectionKey(l)))||checked.belts.length!==belts.length||
    (!allowAdded&&nextLinks.length!==links.length))return null
  const after=auditPrecision(nextParts,nextLinks,{hidden})
  const old=new Map(before.issues.map(i=>[connectionKey(i),i]))
  if(after.unknown>before.unknown||after.skipped!==before.skipped||after.issues.some(i=>worse(i,old.get(connectionKey(i)))))return null
  return after
}

// A conservative explicit repair planner. Try a batch first; if that fails,
// accept independent repairs one at a time instead of discarding the batch.
// Keep a fixed original movement budget to avoid iterative drift.
export function planLocalPrecision(parts,links,{belts=[],fixed=new Set(),hidden=new Set(),selected=[]}={}){
  const fixedIds=new Set([...fixed,...hidden,...belts.flatMap(b=>[b.a?.part,b.b?.part])])
  if(selected.length)for(const p of parts)if(!selected.includes(p.id))fixedIds.add(p.id)
  for(const p of parts)if(protectedPart(p))fixedIds.add(p.id)
  const original=new Map(parts.map(p=>[p.id,p]))
  let current=parts,currentLinks=links,report=auditPrecision(parts,links,{hidden}),attempts=0
  const before=report
  const withinBudget=p=>vec(p.position).distanceTo(vec(original.get(p.id).position))<=.5+1e-9&&
    rot(p.rotation).angleTo(rot(original.get(p.id).rotation))<=Math.PI/360+1e-9
  function accept(p,l){
    if(p.some(part=>!withinBudget(part)))return false
    const next=validate(current,currentLinks,belts,hidden,report,p,l)
    if(!next||next.issues.length>=report.issues.length)return false
    current=p;currentLinks=l;report=next
    return true
  }
  for(let pass=0;pass<3&&report.issues.length&&attempts<128;pass++){
    let changed=false
    for(const propose of [proposePinRepairs,(...args)=>proposeOrdinaryRepairs(...args,{mixed:true})]){
      const proposal=propose(current,currentLinks,belts,fixedIds,hidden)
      if(!proposal.replacements.size)continue
      attempts++
      if(accept(proposal.parts,proposal.links)){changed=true;continue}
      // Recalculate after every accepted local correction, so no hypothesis
      // is applied against an anchor that has since moved.
      for(const id of proposal.replacements.keys()){
        if(attempts>=128)break
        const localFixed=new Set([...fixedIds,...current.filter(p=>p.id!==id).map(p=>p.id)])
        const local=propose(current,currentLinks,belts,localFixed,hidden)
        if(!local.replacements.size)continue
        attempts++
        if(accept(local.parts,local.links))changed=true
      }
    }
    if(!changed)break
  }
  const remaining=new Set(report.issues.map(connectionKey))
  const resolved=new Set(before.issues.filter(i=>!remaining.has(connectionKey(i))).map(connectionKey))
  const moved=current.filter((p,i)=>!precisionSamePose(p,parts[i]))
  return {before,after:report,result:{parts:current,links:currentLinks},moved,resolved,safe:true,
    applicable:moved.length>0&&resolved.size>0,attempts,limited:attempts>=128}
}

// Explicit separate operation: discover nearby connections, including parts
// absent from the saved graph. In selected mode all other parts are anchors.
export function previewGeometryAlignment(parts,links,{belts=[],fixed=new Set(),hidden=new Set(),selected=[]}={}){
  const anchors=new Set(fixed)
  if(selected.length){const chosen=new Set(selected);for(const p of parts)if(!chosen.has(p.id))anchors.add(p.id)}
  const before=auditPrecision(parts,links,{hidden})
  const snapped=snapScene(parts,links,{belts,fixed:anchors,hidden})
  if(snapped.conflict)return {applicable:false,reason:'conflict',result:{parts,links},added:0,moved:[],before,after:before}
  const after=validate(parts,links,belts,hidden,before,snapped.parts,snapped.links,{allowAdded:true})
  const moved=snapped.parts.filter((p,i)=>!precisionSamePose(p,parts[i]))
  // A newly discovered measured legacy joint can be valid but imprecise.
  // Never apply that implicitly through this precision-specific operation.
  if(!after)return {applicable:false,reason:'validation',result:{parts,links},added:0,moved:[],before,after:before}
  return {applicable:Boolean(snapped.added||moved.length),result:{parts:snapped.parts,links:snapped.links},
    added:snapped.added,moved,before,after}
}
