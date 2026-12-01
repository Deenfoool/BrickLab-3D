import {Quaternion,Vector3} from 'three'
import {portsFor} from '../mechanics/catalog.js?v=vehicle-reference-5'
import {connectionMode,portLength} from '../mechanics/axial.js?v=linear-actuator-2'
import {worldPort,retainedPlacement,joinedPose} from './placement.js?v=catch-51149-1'
import {createAssembly,connectPlaced} from './model.js?v=vehicle-reference-5'
const vec=a=>new Vector3().fromArray(a)
const quat=p=>new Quaternion().fromArray(p.rotation).normalize()
const key=l=>JSON.stringify([l.shaft.part,l.shaft.port,l.socket.part,l.socket.port])
const rad=Math.PI/180
const touch=(l,id)=>l.shaft.part===id||l.socket.part===id
const pause=()=>new Promise(resolve=>setTimeout(resolve,0))

// Optional, explicitly applied repair of imported wheel seating. Only isolated
// rim+tyre groups may move, and only onto one compatible nearby shaft. No
// guessed axle IDs, no change to steering, frame or transmission geometry.
export async function alignVehicleWheelSeats(parts,links,{belts=[],hidden=new Set(),fixed=new Set(),signal,yieldTask=pause,progress=()=>{}}={}){
 if(parts.length>6000)throw Error('wheel_repair_part_limit')
 const cancelled=()=>{if(signal?.aborted)throw new DOMException('Cancelled','AbortError')}
 cancelled()
 const before=createAssembly(parts,links,{belts}),baseKeys=new Set(before.connections.map(key))
 if(baseKeys.size!==links.length||links.some(l=>!baseKeys.has(key(l)))||before.belts.length!==belts.length)throw Error('invalid_baseline')
 const byId=new Map(parts.map(p=>[p.id,p])),updated=new Map(),add=[],repairs=[],skipped=[]
 const protectedIds=new Set([...hidden,...fixed,...belts.flatMap(b=>[b.a?.part,b.b?.part])])
 const adjacency=new Map()
 for(const l of links)for(const id of [l.shaft.part,l.socket.part]){if(!adjacency.has(id))adjacency.set(id,[]);adjacency.get(id).push(l)}
 const shafts=parts.flatMap(p=>hidden.has(p.id)?[]:portsFor(p.design).filter(m=>!m.legacy&&m.gender==='M'&&m.role==='axle').map(m=>({p,m,w:worldPort(p,m)})))
 const rims=parts.filter(p=>portsFor(p.design).some(port=>port.role==='rim-seat'))
 let checked=0
 for(const rim of rims){
  cancelled()
  const rimPorts=portsFor(rim.design),rimSeat=rimPorts.find(p=>p.role==='rim-seat')
  const touching=adjacency.get(rim.id)??[]
  // Do not change already-mounted rims, ambiguous pairings or locked parts.
  const link=touching.find(l=>l.shaft.part===rim.id&&l.shaft.port===rimSeat.id)
  if(touching.length!==1||!link||protectedIds.has(rim.id))continue
  const tyre=byId.get(link.socket.part)
  if(!tyre||protectedIds.has(tyre.id)||(adjacency.get(tyre.id)??[]).length!==1)continue
  const bore=rimPorts.filter(p=>!p.legacy&&p.role==='key'&&p.gender==='F').filter(p=>{
   const a=vec(p.axis).normalize(),b=vec(rimSeat.axis).normalize()
   return Math.abs(a.dot(b))>.99999&&vec(p.start).sub(vec(rimSeat.start)).cross(b).length()<.01
  })
  if(bore.length!==1){skipped.push({rim:rim.id,reason:'unknown_central_bore'});continue}
  const female=bore[0],socketWorld=worldPort(rim,female)
  const candidates=[]
  for(const {p:shaft,m:male,w} of shafts){
   if(shaft.id===rim.id||shaft.id===tyre.id||!connectionMode(male,female))continue
   const alignment=w.axis.dot(socketWorld.axis)
   if(Math.abs(alignment)<Math.cos(rad*1.1))continue
   const direction=Math.sign(alignment),axis=w.axis.clone().multiplyScalar(direction)
   const delta=w.start.clone().sub(socketWorld.start)
   const offset=delta.dot(axis)
   if(delta.addScaledVector(axis,-offset).length()>1.01)continue
   const end=offset+direction*portLength(male)
   if(Math.min(portLength(female),Math.max(offset,end))-Math.max(0,Math.min(offset,end))<1)continue
   const socket={part:rim.id,port:female.id},source={part:shaft.id,port:male.id}
   const axial={...rim,...joinedPose(rim,female,shaft,male,{direction,offset,roll:0})}
   const measured=retainedPlacement(shaft,male,axial,female)
   if(!measured)continue
   const roll=Math.round(measured.placement.roll/(Math.PI/2))*Math.PI/2
   const pose={...rim,...joinedPose(axial,female,shaft,male,{direction,offset,roll,keyStep:Math.PI/2})}
   const distance=vec(pose.position).distanceTo(vec(rim.position)),angle=quat(pose).angleTo(quat(rim))
   if(distance>1.01||angle>rad*1.1)continue
   const turn=quat(pose).multiply(quat(rim).invert())
   const movedTyre={...tyre,position:vec(tyre.position).sub(vec(rim.position)).applyQuaternion(turn).add(vec(pose.position)).toArray(),rotation:turn.clone().multiply(quat(tyre)).normalize().toArray()}
   const scratch=createAssembly([shaft,pose,movedTyre],[link])
   if(scratch.connections.length!==1)continue
   const fit=connectPlaced(scratch,shaft,pose,{shaft:source,socket})
   if(!fit.ok)continue
   candidates.push({pose,movedTyre,link:{shaft:source,socket,placement:fit.placement},distance,angle})
  }
  if(candidates.length!==1){skipped.push({rim:rim.id,reason:candidates.length?'ambiguous_shaft':'no_valid_shaft',candidates:candidates.length});continue}
  const c=candidates[0]
  updated.set(rim.id,c.pose);updated.set(tyre.id,c.movedTyre);add.push(c.link)
  repairs.push({rim:rim.id,tyre:tyre.id,shaft:c.link.shaft.part,translationLdu:c.distance,rotationDeg:c.angle/rad})
  progress({done:++checked,total:rims.length,repairs:repairs.length})
  await yieldTask()
 }
 cancelled()
 const next=parts.map(p=>updated.get(p.id)??p),nextLinks=[...links,...add]
 const validated=createAssembly(next,nextLinks,{belts})
 const actual=new Set(validated.connections.map(key))
 if(actual.size!==nextLinks.length||nextLinks.some(l=>!actual.has(key(l)))||validated.belts.length!==belts.length)throw Error('wheel_repair_conflict')
 return {parts:next,links:nextLinks,repairs,skipped}
}
