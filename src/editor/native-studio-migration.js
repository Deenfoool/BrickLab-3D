// Replace independently verified embedded Studio geometry with the real
// local catalog. Identity is established by the registered geometry digest,
// not by the filename. A conversion is transactional per part.
import {Quaternion,Vector3} from 'three'
import {studioPorts} from '../mechanics/studio-profiles.js'
import {portsForPart} from '../mechanics/catalog.js?v=stage2-differential-1'
import {flexibleAxleProfile,solveFlexibleAxle,flexibleAxleRecord} from '../mechanics/flexible-axles.js'
import {worldPort} from './placement.js?v=catch-51149-1'
import {createAssembly,connectPlaced} from './model.js?v=rack-contact-1'

const datums=Object.freeze({
 '4368':{design:'4368',shift:[0,0,0]},
 '4369':{design:'4369',shift:[0,0,0]},
 '7101':{design:'7101',shift:[0,-10,0]},
 '7244':{design:'7244',shift:[-10.5,-10,0]},
 // Native satellite support is along Y, imported support along X.
 '62821b':{design:'62821',shift:[0,-36.25,0],turn:-Math.PI/2,ports:{'differential-satellite-support':'shadow-cf0d5773226b'}}
})
const key=l=>JSON.stringify([l.shaft.part,l.shaft.port,l.socket.part,l.socket.port])
const record=({shaft,socket,fit})=>({shaft,socket,placement:fit.placement})
const touches=(l,id)=>l.shaft?.part===id||l.socket?.part===id
const vec=a=>new Vector3(...a)
const quat=a=>new Quaternion(...a).normalize()
export function nativeStudioCandidate(part,spec,verified){
 if(!verified?.length||part.mirrored)return null
 if(spec.sourceDesign==='32199'){
  if(verified.length!==2)return null
  const q=quat(part.rotation)
  const ends=verified.map(p=>{const w=worldPort(part,p);return {point:w.start.toArray(),inward:w.axis.toArray(),reference:vec(p.reference).applyQuaternion(q).normalize().toArray()}})
  const profile=flexibleAxleProfile('32199'),solution=solveFlexibleAxle(profile,ends[0],ends[1])
  if(!solution.ok)return null
  const flexibleAxle=flexibleAxleRecord(profile,solution,ends[0].reference,ends[1].reference)
  if(!flexibleAxle)return null
  return {part:{...part,design:'32199',position:ends[0].point,rotation:[0,0,0,1],flexibleAxle},ports:new Map(verified.map((p,i)=>[p.id,'flex-end-'+i]))}
 }
 const datum=datums[spec.sourceDesign];if(!datum)return null
 const q=quat(part.rotation),position=vec(datum.shift).applyQuaternion(q).add(vec(part.position))
 const rotation=q.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(0,0,1),datum.turn??0)).normalize()
 return {part:{...part,design:datum.design,position:position.toArray(),rotation:rotation.toArray()},ports:new Map(verified.map(p=>[p.id,datum.ports?.[p.id]??p.id]))}
}

function samePort(old,oldPort,next,nextPort){
 if(!oldPort||!nextPort||oldPort.role!==nextPort.role||oldPort.gender!==nextPort.gender)return false
 const a=worldPort(old,oldPort),b=worldPort(next,nextPort)
 return a.start.distanceTo(b.start)<.001&&a.axis.dot(b.axis)>1-1e-8
}
export async function migrateNativeStudioParts(document,pack,catalog,{ensureModel=async()=>true,signal}={}){
 let parts=document.parts,links=document.connections??[]
 const belts=document.belts??[],converted=[],remaining=[]
 let baseline=createAssembly(parts,links,{belts})
 const baselineKeys=()=>new Set(baseline.connections.map(key))
 const nativeReady=new Map()
 for(const old of document.parts){
  const spec=pack.parts[old.design];if(!spec)continue
  signal?.throwIfAborted()
  const verified=studioPorts(old.design),candidate=nativeStudioCandidate(old,spec,verified)
  const skip=reason=>remaining.push({id:old.id,design:old.design,reason})
  if(!candidate||!Object.hasOwn(catalog,candidate.part.design)){skip('native-profile-unavailable');continue}
  const next=candidate.part
  // Belts have independent groove IDs; do not silently invalidate them.
  if(belts.some(b=>b.a?.part===old.id||b.b?.part===old.id)){skip('belt-endpoint');continue}
  const incident=links.filter(l=>touches(l,old.id)),known=baselineKeys()
  if(incident.some(l=>!known.has(key(l)))){skip('invalid-original-link');continue}
  const nativePorts=portsForPart(next)
  const mapped=incident.map(l=>{
   const field=l.shaft.part===old.id?'shaft':'socket',e=l[field],id=candidate.ports.get(e.port)
   if(!samePort(old,verified.find(p=>p.id===e.port),next,nativePorts.find(p=>p.id===id)))return null
   return {...l,[field]:{...e,port:id}}
  })
  if(mapped.some(l=>!l)){skip('native-port-datum-mismatch');continue}
  const nextParts=parts.map(p=>p.id===old.id?next:p),byId=new Map(nextParts.map(p=>[p.id,p]))
  const untouched=links.filter(l=>!touches(l,old.id))
  const scratch=createAssembly(nextParts,untouched,{belts})
  const rebuilt=[]
  for(const l of mapped){
   const fit=connectPlaced(scratch,byId.get(l.shaft.part),byId.get(l.socket.part),l)
   if(!fit.ok)break
   rebuilt.push(record({...l,fit}))
  }
  if(rebuilt.length!==mapped.length||scratch.connections.length!==baseline.connections.length||scratch.belts.length!==baseline.belts.length){skip('native-fit-rejected');continue}
  // Keep the original link order and all untouched records, including
  // unresolved records unrelated to this conversion.
  const replacements=new Map(incident.map((l,i)=>[l,rebuilt[i]]))
  const nextLinks=links.map(l=>replacements.get(l)??l)
  const checked=createAssembly(nextParts,nextLinks,{belts})
  const expected=new Set([...baseline.connections.filter(l=>!touches(l,old.id)).map(key),...rebuilt.map(key)])
  if(checked.connections.length!==baseline.connections.length||checked.belts.length!==baseline.belts.length||checked.connections.some(l=>!expected.has(key(l)))){skip('topology-changed');continue}
  if(!nativeReady.has(next.design))nativeReady.set(next.design,Promise.resolve().then(()=>ensureModel(next.design)).catch(()=>false))
  if(!await nativeReady.get(next.design)){skip('native-model-unavailable');continue}
  signal?.throwIfAborted()
  parts=nextParts;links=nextLinks;baseline=checked;converted.push({id:old.id,from:old.design,to:next.design})
 }
 const result={...document,parts,connections:links}
 if(converted.length){
  const used=new Set(parts.map(p=>p.design))
  const left=Object.entries(document.studioGeometry.parts).filter(([id])=>used.has(id))
  if(left.length)result.studioGeometry={...document.studioGeometry,parts:Object.fromEntries(left)}
  else delete result.studioGeometry
 }
 return {document:result,converted,remaining}
}
