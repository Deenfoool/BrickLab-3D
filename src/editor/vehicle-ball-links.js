import {Vector3} from 'three'
import {portsFor} from '../mechanics/catalog.js?v=vehicle-reference-5'
import {worldPort} from './placement.js?v=catch-51149-1'
import {connectionMode} from '../mechanics/axial.js?v=linear-actuator-2'
const vec=a=>new Vector3().fromArray(a)
const endpointKey=(part,port)=>JSON.stringify([part,port])
const round=n=>Math.round(n*1e6)/1e6

// Diagnostic only. Two rigid sockets cannot simultaneously be seated if
// their supporting ball centers are not the same distance apart. Do not
// relax the spherical joint tolerance to hide errors in the imported pose.
export function auditBallLinks(parts,connections,{searchRadius=3}={}){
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
   return {port:port.id,center:center.toArray(),candidates:options.slice(0,4),candidateCount:options.length}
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
