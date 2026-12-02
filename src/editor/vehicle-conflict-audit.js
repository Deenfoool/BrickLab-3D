import {createAssembly,connectAligned} from './model.js?v=stage2-differential-1'
import {connectorEnvelope} from './snap.js?v=catch-51149-1'

// Offline diagnostics only. A candidate is first validated in isolation,
// then checked against the real assembled occupancy. Never move a part,
// remove an existing link or use a wider tolerance to make a candidate fit.
const key=l=>JSON.stringify([l.shaft.part,l.shaft.port,l.socket.part,l.socket.port])
const spanOverlap=(a,b)=>Math.max(0,Math.min(a[1],b[1])-Math.max(a[0],b[0]))
export function auditVehicleConflicts(parts,assembly,{designs=[],maxPairs=350000}={}){
 const links=assembly.connections,known=new Set(links.map(key))
 const connected=new Set(links.flatMap(l=>[l.shaft.part,l.socket.part]))
 const byId=new Map(parts.map(p=>[p.id,p]))
 const wanted=new Set(designs)
 const entries=parts.map(p=>({p,box:connectorEnvelope(p).clone().expandByScalar(.015)})).filter(e=>!e.box.isEmpty())
 const targets=entries.filter(e=>!connected.has(e.p.id)||wanted.has(e.p.design))
 const targetIds=new Set(targets.map(e=>e.p.id)),seen=new Set(),conflicts=[]
 let tested=0,comparisons=0
 const isolated=parts.filter(p=>!connected.has(p.id)).map(p=>({id:p.id,design:p.design,position:p.position}))
 for(const a of targets)for(const b of entries){
  if(a.p.id===b.p.id)continue
  if(targetIds.has(b.p.id)&&a.p.id>b.p.id)continue
  if(++comparisons>maxPairs*16)return {isolated,conflicts,tested,limited:true}
  if(!a.box.intersectsBox(b.box))continue
  if(++tested>maxPairs)return {isolated,conflicts,tested,limited:true}
  const pair=createAssembly([a.p,b.p],[])
  // connectAligned's accept hook runs before occupancy; validate each port
  // pair separately so competing contacts inside one pair are not hidden.
  const candidates=[]
  connectAligned(pair,[a.p],[b.p],{accept:(shaft,male,socket,female)=>{
   candidates.push({shaft:{part:shaft.id,port:male.id},socket:{part:socket.id,port:female.id}})
   return false
  }})
  for(const candidate of candidates){
   const k=key(candidate)
   if(known.has(k)||seen.has(k))continue
   seen.add(k)
   const solo=createAssembly([a.p,b.p],[])
   const valid=connectAligned(solo,[a.p],[b.p],{accept:(shaft,male,socket,female)=>key({shaft:{part:shaft.id,port:male.id},socket:{part:socket.id,port:female.id}})===k})
   if(!valid.length)continue
   const fit=solo.connections[0].fit
   const rejected=assembly.previewInsertion(candidate.shaft,candidate.socket,fit.placement,{seated:true})
   if(!['shaft-occupied','socket-occupied'].includes(rejected.reason))continue
   const side=rejected.reason==='shaft-occupied'?'shaft':'socket'
   const endpoint=candidate[side],port=assembly.port(endpoint.part,endpoint.port),interval=fit.occupancy[side]
   const blockers=links.filter(l=>l[side].part===endpoint.part&&(port.slot?assembly.port(endpoint.part,l[side].port)?.slot===port.slot:l[side].port===endpoint.port))
    .map(l=>({shaft:l.shaft,socket:l.socket,interval:l.fit.occupancy[side],overlapLdu:spanOverlap(interval,l.fit.occupancy[side])}))
    .filter(l=>l.overlapLdu>.01)
   conflicts.push({...candidate,shaftDesign:byId.get(candidate.shaft.part).design,socketDesign:byId.get(candidate.socket.part).design,reason:rejected.reason,interval,blockers})
  }
 }
 return {isolated,conflicts,tested,limited:false}
}
