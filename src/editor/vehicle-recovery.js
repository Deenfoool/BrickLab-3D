import {createAssembly} from './model.js?v=stage2-differential-1'
import {connectorEnvelope} from './snap.js?v=catch-51149-1'
import {portsForPart} from '../mechanics/catalog.js?v=stage2-differential-1'
import {collectAlignedCandidates,planAlignedCandidates,commitAlignedCandidate,recoveryKey as key} from './aligned-candidates.js?v=preview-connectivity-4'
import {inspectConnectivity} from './connectivity-graph.js?v=preview-connectivity-2'
const pause=()=>new Promise(resolve=>setTimeout(resolve,0))
const abort=signal=>{if(signal?.aborted)throw new DOMException('Cancelled','AbortError')}

// Unlike precision repair, this path never moves a part, even if a Studio
// transform has rounding errors. Only the normal connector/occupancy solver
// may accept a contact. The live document stays untouched until Apply.
export async function recoverVehicleConnections(parts,links,{belts=[],hidden=new Set(),signal,progress=()=>{},yieldTask=pause,maxPairs=350000}={}){
 abort(signal)
 if(parts.length>6000)throw Error('vehicle_part_limit')
 const assembly=createAssembly(parts,links,{belts})
 const baseline=assembly.connections,keys=new Set(baseline.map(key))
 if(keys.size!==links.length||links.some(l=>!keys.has(key(l)))||assembly.belts.length!==belts.length)throw Error('invalid_baseline')
 const visible=parts.filter(p=>!hidden.has(p.id))
 const entries=visible.map((part,index)=>({part,index,box:connectorEnvelope(part).clone().expandByScalar(.015)})).filter(e=>!e.box.isEmpty())
 const ranges=[0,1,2].map(axis=>{let lo=Infinity,hi=-Infinity;for(const {box} of entries){const mid=(box.min.getComponent(axis)+box.max.getComponent(axis))/2;lo=Math.min(lo,mid);hi=Math.max(hi,mid)}return hi-lo})
 const sweep=ranges.indexOf(Math.max(...ranges))
 entries.sort((a,b)=>a.box.min.getComponent(sweep)-b.box.min.getComponent(sweep)||a.index-b.index)
 const added=[],candidates=new Map();let tested=0,comparisons=0,lastYield=performance.now()
 const accept=(shaft,male,socket,female)=>male.shift===undefined&&female.shift===undefined&&!keys.has(key({shaft:{part:shaft.id,port:male.id},socket:{part:socket.id,port:female.id}}))
 for(let i=0;i<entries.length;i++){
  const a=entries[i]
  for(let j=i+1;j<entries.length&&entries[j].box.min.getComponent(sweep)<=a.box.max.getComponent(sweep);j++){
   const b=entries[j]
   if(++comparisons>maxPairs*16)throw Error('vehicle_comparison_limit')
   if(comparisons%128===0&&performance.now()-lastYield>=12){progress({done:i,total:entries.length,tested,added:added.length});await yieldTask();abort(signal);lastYield=performance.now()}
   if(!a.box.intersectsBox(b.box))continue
   if(++tested>maxPairs)throw Error('vehicle_pair_limit')
   collectAlignedCandidates(assembly,a.part,b.part,candidates,{accept})
   if(performance.now()-lastYield>=16){progress({done:i,total:entries.length,tested,added:added.length});await yieldTask();abort(signal);lastYield=performance.now()}
  }
  if(performance.now()-lastYield>=16){progress({done:i+1,total:entries.length,tested,added:added.length});await yieldTask();abort(signal);lastYield=performance.now()}
 }
 abort(signal)
 const selection=planAlignedCandidates(candidates)
 const byId=new Map(parts.map(p=>[p.id,p]))
 for(const candidate of selection.selected){
  abort(signal)
  added.push(commitAlignedCandidate(assembly,byId,candidate))
  if(performance.now()-lastYield>=16){progress({done:entries.length,total:entries.length,tested,added:added.length});await yieldTask();abort(signal);lastYield=performance.now()}
 }
 abort(signal)
 const result=[...links,...added],validated=createAssembly(parts,result,{belts})
 const finalKeys=new Set(validated.connections.map(key))
 if(finalKeys.size!==result.length||result.some(l=>!finalKeys.has(key(l)))||validated.belts.length!==belts.length)throw Error('recovery_validation_failed')
 const connectedIds=new Set(result.flatMap(l=>[l.shaft.part,l.socket.part]))
 const unconnected=visible.filter(p=>!connectedIds.has(p.id))
 return {links:result,added:added.length,tested,comparisons,candidates:candidates.size,ambiguous:selection.ambiguous,limited:selection.limited,unresolved:selection.unresolved.map(c=>({shaft:c.link.shaft,socket:c.link.socket})),connectivity:inspectConnectivity(parts,result,{belts,hidden}),unsupported:[...new Set(visible.filter(p=>!portsForPart(p).some(port=>!port.legacy&&port.role!=='gear')).map(p=>p.design))],unconnected:unconnected.length,assembly:validated}
}
