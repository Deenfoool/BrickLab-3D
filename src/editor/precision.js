import {Quaternion, Vector3} from 'three'
import {connectionMode, portLength, evaluateInsertion} from '../mechanics/axial.js?v=linear-actuator-1'
import {portsFor} from '../mechanics/catalog.js?v=linear-actuator-2'
import {joinedPose, preferredPinOffset, worldPort} from './placement.js?v=precision-seats-2'

export const precisionLinear = .0001
export const precisionAngle = 1e-6 // radians
const vector = values => new Vector3().fromArray(values)
const quat = values => new Quaternion().fromArray(values).normalize()

// This comparison is for constraint corrections only; it is not the cursor
// dead zone, physics tolerance or a global coordinate rounding policy.
export function precisionSamePose(a,b) {
  const x=quat(a.rotation),y=quat(b.rotation),sign=x.dot(y)<0?-1:1
  const difference=Math.hypot(...x.toArray().map((v,i)=>v-sign*y.toArray()[i]))
  return vector(a.position).distanceTo(vector(b.position))<=precisionLinear/10 &&
    difference<=precisionAngle/10
}

export function portResidual(shaft,male,socket,female,placement) {
  const a=worldPort(shaft,male),b=worldPort(socket,female)
  const delta=a.start.clone().sub(b.start)
  const sphere=connectionMode(male,female)?.anchor==='sphere'
  const dot=a.axis.dot(b.axis)
  const offset=sphere?0:delta.dot(b.axis)
  const lateral=sphere?delta.length():delta.addScaledVector(b.axis,-offset).length()
  const angle=sphere?0:Math.atan2(a.axis.clone().cross(b.axis).length(),Math.abs(dot))
  const direction=sphere?1:Math.sign(dot)
  const axial=Number.isFinite(placement?.offset)?Math.abs(offset-placement.offset):null
  return {offset,lateral,angle,direction,axial,
    directionMatches:placement?.direction===undefined||placement.direction===direction}
}

const isPin=(male,female)=>['pin','friction-pin'].includes(male?.role)&&female?.role==='bearing'&&
  !male.legacy&&!female.legacy&&Boolean(connectionMode(male,female))
const endpointKey=link=>JSON.stringify([link.shaft.part,link.shaft.port,link.socket.part,link.socket.port])

// Conservative local repair, deliberately restricted to pin-only incident
// links. All target sockets stay stationary; a pin with several bores must
// have one pose satisfying every one of them. No global frame deformation.
export function proposePinRepairs(parts,links,belts,fixed,hidden=new Set()) {
  const byId=new Map(parts.map(p=>[p.id,p])),incident=new Map()
  for(const link of links) for(const id of [link.shaft.part,link.socket.part]){
    if(!incident.has(id))incident.set(id,[])
    incident.get(id).push(link)
  }
  const beltParts=new Set(belts.flatMap(b=>[b.a?.part,b.b?.part]))
  const replacements=new Map(),updated=new Map()
  for(const [id,edges] of incident){
    const pin=byId.get(id)
    if(!pin||fixed.has(id)||beltParts.has(id)||edges.some(l=>l.shaft.part!==id||hidden.has(l.socket.part))||
       portsFor(pin.design).some(p=>p.role==='gear'))continue
    const constraints=[]
    for(const link of edges){
      const socket=byId.get(link.socket.part)
      const male=portsFor(pin.design).find(p=>p.id===link.shaft.port)
      const female=socket&&portsFor(socket.design).find(p=>p.id===link.socket.port)
      const saved=link.placement
      if(!isPin(male,female)||!saved||!Number.isFinite(saved.offset)||![1,-1].includes(saved.direction)||
         !female.openings.includes(saved.side))break
      const before=portResidual(pin,male,socket,female,saved)
      // Bounds are in local LDU, not world grid. Avoid moving a badly placed
      // part or interpreting a deliberately partial seat as a nominal one.
      if(!before.directionMatches||before.lateral>.25||before.angle>Math.PI/360||
         Math.abs(before.offset-saved.offset)>.25)break
      const seat=preferredPinOffset(male,female,saved.direction,saved.side,before.offset)
      const target=seat===before.offset?saved.offset:seat
      if(Math.abs(target-before.offset)>.25||
         !evaluateInsertion(male,female,{...saved,offset:target},{seated:true}).ok)break
      constraints.push({link,male,female,socket,target,before})
    }
    if(constraints.length!==edges.length)continue
    if(constraints.every(({before,target})=>before.lateral<=precisionLinear&&before.angle<=precisionAngle&&
       Math.abs(before.offset-target)<=precisionLinear))continue
    const candidates=constraints.map(({male,female,socket,link,target})=>({...pin,
      ...joinedPose(pin,male,socket,female,{...link.placement,offset:target,roll:0,keyStep:null,detents:[]})}))
    const pose=candidates.find(p=>constraints.every(({male,female,socket,link,target})=>{
      const after=portResidual(p,male,socket,female,{...link.placement,offset:target})
      const start=worldPort(pin,male),end=worldPort(p,male),length=portLength(male)
      // Bound the movement of both pin ends, including the angular correction.
      const tipShift=start.start.clone().addScaledVector(start.axis,length)
        .distanceTo(end.start.clone().addScaledVector(end.axis,length))
      return after.directionMatches&&after.lateral<=precisionLinear&&after.angle<=precisionAngle&&
        after.axial<=precisionLinear&&start.start.distanceTo(end.start)<=.5&&tipShift<=.5
    }))
    if(!pose||precisionSamePose(pin,pose))continue
    replacements.set(id,pose)
    for(const {link,target} of constraints)updated.set(endpointKey(link),{...link,placement:{...link.placement,offset:target}})
  }
  return {parts:parts.map(p=>replacements.get(p.id)??p),
    links:links.map(l=>updated.get(endpointKey(l))??l),replacements,updated}
}

// Return actual link identities, not just counts: a new valid link must not
// hide an existing valid connection lost by a proposed correction.
export const connectionKey=endpointKey
export const contactEndpointKey=(assembly,endpoint)=>JSON.stringify([endpoint.part,assembly.port(endpoint.part,endpoint.port)?.slot||endpoint.port])

// A read-only audit of saved connectors. Unknown ports are reported separately
// from numerical deviations. It is not a mesh collision or strength analysis.
export function auditPrecision(parts,links,{hidden=new Set()}={}){
  const byId=new Map(parts.map(p=>[p.id,p]))
  const issues=[]
  let checked=0,skipped=0,unknown=0,maxLateral=0,maxAxial=0,maxAngle=0
  for(const link of links){
    const shaft=byId.get(link?.shaft?.part),socket=byId.get(link?.socket?.part)
    if(hidden.has(shaft?.id)||hidden.has(socket?.id)){skipped++;continue}
    const male=shaft&&portsFor(shaft.design).find(p=>p.id===link.shaft.port)
    const female=socket&&portsFor(socket.design).find(p=>p.id===link.socket.port)
    if(!male||!female||male.legacy||female.legacy||!connectionMode(male,female)||
      !Number.isFinite(link.placement?.offset)){unknown++;continue}
    const residual=portResidual(shaft,male,socket,female,link.placement)
    const nominal=preferredPinOffset(male,female,residual.direction,link.placement.side,residual.offset)
    const seatError=Math.abs(nominal-residual.offset)
    checked++
    maxLateral=Math.max(maxLateral,residual.lateral)
    maxAxial=Math.max(maxAxial,residual.axial,seatError)
    maxAngle=Math.max(maxAngle,residual.angle)
    if(!residual.directionMatches||residual.lateral>precisionLinear||residual.axial>precisionLinear||
       seatError>precisionLinear||residual.angle>precisionAngle)
      issues.push({shaft:link.shaft,socket:link.socket,shaftDesign:shaft.design,socketDesign:socket.design,
        lateral:residual.lateral,axial:residual.axial,seatError,angle:residual.angle,
        directionMatches:residual.directionMatches})
  }
  issues.sort((a,b)=>Math.max(b.lateral,b.axial,b.seatError,b.angle/precisionAngle*precisionLinear)-
    Math.max(a.lateral,a.axial,a.seatError,a.angle/precisionAngle*precisionLinear))
  return {checked,skipped,unknown,maxLateral,maxAxial,maxAngle,issues}
}

// Distinct moving and fixed ports form a small bipartite graph. Maximum
// matching avoids counting repeated targets or missing a valid combination
// merely because candidate enumeration order changed.
export function independentContactCount(evidence){
  const graph=new Map()
  for(const {movingPort,fixedPort} of evidence){
    if(!graph.has(movingPort))graph.set(movingPort,new Set())
    graph.get(movingPort).add(fixedPort)
  }
  const assigned=new Map()
  function augment(own,seen){
    for(const target of graph.get(own)??[]){
      if(seen.has(target))continue
      seen.add(target)
      if(!assigned.has(target)||augment(assigned.get(target),seen)){assigned.set(target,own);return true}
    }
    return false
  }
  for(const own of graph.keys())augment(own,new Set())
  return assigned.size
}
