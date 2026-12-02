import {Quaternion,Vector3} from 'three'
import {portsForPart} from '../mechanics/catalog.js?v=stage2-differential-1'
import {connectionMode,evaluateInsertion,portLength,overlap} from '../mechanics/axial.js?v=linear-actuator-2'
import {flexibleAxleTerminal,solveFlexibleAxle,flexibleAxleRecord} from '../mechanics/flexible-axles.js'
import {worldPort} from './placement.js?v=catch-51149-1'
import {createAssembly,connectPlaced} from './model.js?v=stage2-crown-2'

// Candidates come from actual female connector profiles, not arbitrary
// clicks on a mesh. Keep only the best seated insertion at each opening.
export function flexibleAxleSeats(profile,index,parts,assembly){
 const terminal=flexibleAxleTerminal(profile,index)
 if(!terminal)return []
 const existing=new Map()
 for(const link of assembly.connections){
  const port=assembly.port(link.socket.part,link.socket.port)
  const key=JSON.stringify([link.socket.part,port?.slot?['slot',port.slot]:['port',link.socket.port]])
  if(!existing.has(key))existing.set(key,[])
  existing.get(key).push(link.fit.occupancy.socket)
 }
 const seats=[]
 for(const part of parts)for(const port of portsForPart(part)){
  if(port.legacy||port.gender!=='F'||!connectionMode(terminal,port))continue
  const w=worldPort(part,port),span=portLength(port),length=portLength(terminal)
  const occupied=existing.get(JSON.stringify([part.id,port.slot?['slot',port.slot]:['port',port.id]]))??[]
  const localAxis=new Vector3(...port.axis).normalize()
  const ref=new Vector3(...(port.reference??(Math.abs(localAxis.x)>.5?[0,1,0]:[1,0,0])))
  ref.addScaledVector(localAxis,-ref.dot(localAxis)).normalize()
  if(ref.lengthSq()<.9)continue
  if(part.mirrored)ref.x*=-1
  ref.applyQuaternion(new Quaternion(...part.rotation).normalize()).normalize()
  for(const side of port.openings??[]){
   const direction=side==='start'?-1:1
   const opening=w.start.clone().addScaledVector(w.axis,side==='start'?0:span)
   // Prefer a fully inserted tip. Shorter exact seats may be needed for
   // blind bores or where a portion of the terminal has a larger section.
   const depths=[Math.min(span,length),...terminal.sections.map((_,i)=>Math.min(span,terminal.sections.slice(0,i+1).reduce((s,v)=>s+v.length,0)))]
   for(const depth of [...new Set(depths)].sort((a,b)=>b-a)){
    if(depth<1)continue
    const offset=side==='start'?depth:span-depth
    const fit=evaluateInsertion(terminal,port,{offset,direction,side,roll:0},{seated:true})
    if(!fit.ok||occupied.some(interval=>overlap(interval,fit.occupancy.socket)>.01))continue
    const point=w.start.clone().addScaledVector(w.axis,offset).toArray()
    const inward=w.axis.clone().multiplyScalar(direction).toArray()
    seats.push({key:JSON.stringify([part.id,port.id,side]),part:part.id,port:port.id,side,point,inward,
      reference:ref.toArray(),opening:opening.toArray(),depth})
    break
   }
  }
 }
 return seats
}

export function buildFlexibleAxlePlacement(initial,profile,first,second,parts,links,belts=[]){
 if(!first||!second||first.part===second.part&&first.port===second.port)return {ok:false,reason:'flex-same-seat'}
 const solution=solveFlexibleAxle(profile,first,second)
 if(!solution.ok)return solution
 const flexibleAxle=flexibleAxleRecord(profile,solution,first.reference,second.reference)
 if(!flexibleAxle)return {ok:false,reason:'flex-invalid-curve'}
 const part={...initial,position:first.point.slice(),rotation:[0,0,0,1],flexibleAxle}
 const scratch=createAssembly([...parts,part],links,{belts})
 if(scratch.connections.length!==links.length||scratch.belts.length!==belts.length)return {ok:false,reason:'flex-invalid-baseline'}
 const byId=new Map(parts.map(p=>[p.id,p])),added=[]
 for(const [i,seat] of [first,second].entries()){
  const shaft={part:part.id,port:'flex-end-'+i},socket={part:seat.part,port:seat.port}
  const host=byId.get(seat.part)
  if(!host)return {ok:false,reason:'flex-missing-seat'}
  const fit=connectPlaced(scratch,part,host,{shaft,socket,placement:{side:seat.side}})
  if(!fit.ok||fit.placement.side!==seat.side)return {ok:false,reason:fit.reason??'flex-seat-side'}
  added.push({shaft,socket,placement:fit.placement})
 }
 return {ok:true,part,links:[...links,...added],solution}
}
