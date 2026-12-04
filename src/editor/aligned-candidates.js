import {connectAligned,connectPlaced} from './model.js?v=preview-connectivity-2'
import {selectRecoveryCandidates} from './recovery-candidates.js?v=preview-connectivity-2'
export const recoveryKey=l=>JSON.stringify([l.shaft.part,l.shaft.port,l.socket.part,l.socket.port])
// Shared by imported-model recovery and full scene snap. Candidate discovery
// never consumes occupancy; only the native assembly solver may commit a fit.
export function collectAlignedCandidates(assembly,a,b,candidates,{accept=()=>true,maxCandidates=50000}={}){
 for(const link of connectAligned(assembly,[a],[b],{accept,previewOnly:true})){
  const key=recoveryKey(link)
  if(candidates.has(key))continue
  const male=assembly.port(link.shaft.part,link.shaft.port),female=assembly.port(link.socket.part,link.socket.port)
  const resource=(endpoint,port,side)=>JSON.stringify([side,endpoint.part,port.slot?['slot',port.slot]:['port',endpoint.port]])
  candidates.set(key,{key,link,solid:!(male.flexible&&male.flexTipRanges&&['key','bearing'].includes(female.role)),resources:[
   {key:resource(link.shaft,male,'shaft'),interval:link.fit.occupancy.shaft},
   {key:resource(link.socket,female,'socket'),interval:link.fit.occupancy.socket}
  ]})
  if(candidates.size>maxCandidates)throw Error('recovery_candidate_limit')
 }
}
export function planAlignedCandidates(candidates,options){
 return selectRecoveryCandidates([...candidates.values()],options)
}
export function commitAlignedCandidate(assembly,byId,candidate){
 const {shaft,socket,placement}=candidate.link
 const fit=connectPlaced(assembly,byId.get(shaft.part),byId.get(socket.part),{shaft,socket,placement})
 if(!fit.ok)throw Error('recovery_candidate_revalidation_failed:'+fit.reason)
 return {shaft,socket,placement:fit.placement}
}
export function unresolvedPartIds(selection){
 return new Set(selection.unresolved.flatMap(c=>[c.link.shaft.part,c.link.socket.part]))
}
