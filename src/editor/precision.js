import {Quaternion, Vector3} from 'three'
import {connectionMode, portLength, evaluateInsertion} from '../mechanics/axial.js?v=linear-actuator-1'
import {portsFor,portsForPart} from '../mechanics/catalog.js?v=catch-51149-1'
import {joinedPose, nominalPinSeat, precisionSeatOffset, connectorRoll, worldPort} from './placement.js?v=catch-51149-1'

export const precisionLinear = .0001
export const precisionAngle = 1e-6 // radians
const vector = values => new Vector3().fromArray(values)
const quat = values => new Quaternion().fromArray(values).normalize()

// This comparison is for constraint corrections only; it is not the cursor
// dead zone, physics tolerance or a global coordinate rounding policy.
export function precisionSamePose(a,b) {
  if(a.design!==b.design||Boolean(a.mirrored)!==Boolean(b.mirrored)||a.actuatorExtension!==b.actuatorExtension||a.actuatorInputPhase!==b.actuatorInputPhase)return false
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

// Only conventional rigid stud seats and ordinary axle profiles are eligible.
const ordinaryStud=(male,female)=>['stud:anti-stud','duplo-stud:duplo-anti-stud','stud-pin:hollow-stud'].includes(male?.role+':'+female?.role)
const ordinaryAxle=(male,female)=>['axle','axle-pin','friction-axle-pin'].includes(male?.role)&&['bearing','key','blind-key','bush'].includes(female?.role)&&!female.actuatorInput
const ordinary=(male,female)=>!male?.legacy&&!female?.legacy&&Boolean(connectionMode(male,female))&&
  (ordinaryStud(male,female)||ordinaryAxle(male,female))
const angleDifference=(a,b)=>Math.abs(Math.atan2(Math.sin(a-b),Math.cos(a-b)))

export function keyedRollError(shaft,male,socket,female,placement){
  if(!ordinary(male,female))return 0
  const mode=connectionMode(male,female)
  if(!['fixed','locked'].includes(mode.rotation))return 0
  const roll=connectorRoll(shaft,male,socket,female)
  return angleDifference(roll,Math.round(roll/(Math.PI/2))*Math.PI/2)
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
      const target=nominalPinSeat(male,female,saved.direction,saved.side,before.offset)??saved.offset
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

// Correct ordinary stud/axle joints without changing the saved degree of
// freedom. Prefer moving the less-connected part; never move both sides of
// one constraint in the same pass. All incident links must be understood.
export function proposeOrdinaryRepairs(parts,links,belts,fixed,hidden=new Set(),{mixed=false,allowPinSocket=false}={}){
  const byId=new Map(parts.map(p=>[p.id,p])),order=new Map(parts.map((p,i)=>[p.id,i]))
  const incident=new Map(),protectedIds=new Set([...fixed,...hidden,...belts.flatMap(b=>[b.a?.part,b.b?.part])])
  for(const l of links)for(const id of [l.shaft.part,l.socket.part]){
    if(!incident.has(id))incident.set(id,[])
    incident.get(id).push(l)
  }
  for(const p of parts)if(p.electric||portsFor(p.design).some(port=>port.role==='gear'||port.actuatorInput||port.shift!==undefined))protectedIds.add(p.id)
  const replacements=new Map(),updated=new Map(),anchors=new Set()
  const candidates=[...incident.keys()].sort((a,b)=>(incident.get(a).length-incident.get(b).length)||(order.get(b)-order.get(a)))
  for(const id of candidates){
    const moving=byId.get(id),edges=incident.get(id)
    if(!moving||protectedIds.has(id)||anchors.has(id))continue
    const constraints=[]
    for(const link of edges){
      const ownMale=link.shaft.part===id
      const shaft=byId.get(link.shaft.part),socket=byId.get(link.socket.part)
      const other=ownMale?socket:shaft
      if(!shaft||!socket||!other||hidden.has(other.id)||replacements.has(other.id))break
      const male=portsFor(shaft.design).find(p=>p.id===link.shaft.port)
      const female=portsFor(socket.design).find(p=>p.id===link.socket.port)
      const saved=link.placement
      if(!(ordinary(male,female)||(mixed&&isPin(male,female)))||!saved||!Number.isFinite(saved.offset)||
        ![1,-1].includes(saved.direction)||!female.openings.includes(saved.side))break
      const before=portResidual(shaft,male,socket,female,saved)
      const roll=connectorRoll(shaft,male,socket,female)
      const twist=keyedRollError(shaft,male,socket,female,saved)
      if(!before.directionMatches||before.lateral>.25||before.angle>Math.PI/360||
        twist>Math.PI/360||Math.abs(before.offset-saved.offset)>.25)break
      const mode=connectionMode(male,female)
      // The exact face is defined by the System connector. Ordinary axles
      // retain their actual depth when sliding; bush joints retain saved depth.
      const nominal=nominalPinSeat(male,female,saved.direction,saved.side,before.offset)
      const offset=nominal!==null?nominal:ordinaryStud(male,female)?
        (saved.side==='start'?0:portLength(female)):mode.translation?before.offset:saved.offset
      if(Math.abs(offset-before.offset)>.25)break
      const fit=evaluateInsertion(male,female,{...saved,offset,roll},{seated:true})
      if(!fit.ok)break
      constraints.push({link,shaft,socket,other,male,female,ownMale,before,twist,sliding:mixed&&mode.translation&&!mode.anchor&&!mode.axialRange,placement:fit.placement})
    }
    if(constraints.length!==edges.length)continue
    // Preserve the installed pin's stationary socket by default. Moving a
    // pure pin socket is only allowed in an explicit selected/group repair.
    if(!allowPinSocket&&constraints.every(c=>isPin(c.male,c.female))&&constraints.some(c=>!c.ownMale))continue
    if(constraints.every(c=>c.before.lateral<=precisionLinear&&c.before.angle<=precisionAngle&&
      c.twist<=precisionAngle&&Math.abs(c.before.offset-c.placement.offset)<=precisionLinear))continue
    const poses=constraints.map(c=>({...moving,...joinedPose(moving,c.ownMale?c.male:c.female,c.other,
      c.ownMale?c.female:c.male,{...c.placement,roll:c.placement.keyStep?c.placement.roll:0})}))
    const pose=poses.find(p=>constraints.every(c=>{
      const shaft=c.ownMale?p:c.shaft,socket=c.ownMale?c.socket:p
      const after=portResidual(shaft,c.male,socket,c.female,c.placement)
      const own=c.ownMale?c.male:c.female
      const start=worldPort(moving,own),end=worldPort(p,own),length=portLength(own)
      return after.directionMatches&&after.lateral<=precisionLinear&&after.angle<=precisionAngle&&
        (c.sliding?Math.abs(after.offset-c.before.offset)<=.25&&evaluateInsertion(c.male,c.female,{...c.placement,offset:after.offset},{seated:true}).ok:after.axial<=precisionLinear)&&
        keyedRollError(shaft,c.male,socket,c.female,c.placement)<=precisionAngle&&
        start.start.distanceTo(end.start)<=.5&&start.start.clone().addScaledVector(start.axis,length)
          .distanceTo(end.start.clone().addScaledVector(end.axis,length))<=.5
    }))
    if(!pose||precisionSamePose(moving,pose)||vector(moving.position).distanceTo(vector(pose.position))>.5)continue
    replacements.set(id,pose)
    for(const c of constraints){
      anchors.add(c.other.id)
      // A neighbouring fixed seat may legitimately use a fraction of a
      // sliding axle's available travel. Store the new measured depth and
      // let assembly occupancy validation reject interference or a closed end.
      const placement=c.sliding?evaluateInsertion(c.male,c.female,{...c.placement,
        offset:portResidual(c.ownMale?pose:c.shaft,c.male,c.ownMale?c.socket:pose,c.female,c.placement).offset},{seated:true}).placement:c.placement
      updated.set(endpointKey(c.link),{...c.link,placement})
    }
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
  let checked=0,skipped=0,unknown=0,maxLateral=0,maxAxial=0,maxAngle=0,maxRoll=0
  for(const link of links){
    const shaft=byId.get(link?.shaft?.part),socket=byId.get(link?.socket?.part)
    if(hidden.has(shaft?.id)||hidden.has(socket?.id)){skipped++;continue}
    const male=shaft&&portsForPart(shaft).find(p=>p.id===link.shaft.port)
    const female=socket&&portsForPart(socket).find(p=>p.id===link.socket.port)
    if(!male||!female||male.legacy||female.legacy||!connectionMode(male,female)||
      !Number.isFinite(link.placement?.offset)){unknown++;continue}
    const residual=portResidual(shaft,male,socket,female,link.placement)
    const nominal=precisionSeatOffset(male,female,residual.direction,link.placement.side,residual.offset)
    const rollError=keyedRollError(shaft,male,socket,female,link.placement)
    const seatError=Math.abs(nominal-residual.offset)
    checked++
    maxLateral=Math.max(maxLateral,residual.lateral)
    maxAxial=Math.max(maxAxial,residual.axial,seatError)
    maxAngle=Math.max(maxAngle,residual.angle)
    maxRoll=Math.max(maxRoll,rollError)
    if(!residual.directionMatches||residual.lateral>precisionLinear||residual.axial>precisionLinear||
       seatError>precisionLinear||residual.angle>precisionAngle||rollError>precisionAngle)
      issues.push({shaft:link.shaft,socket:link.socket,shaftDesign:shaft.design,socketDesign:socket.design,
        lateral:residual.lateral,axial:residual.axial,seatError,angle:residual.angle,rollError,
        directionMatches:residual.directionMatches})
  }
  issues.sort((a,b)=>Math.max(b.lateral,b.axial,b.seatError,Math.max(b.angle,b.rollError)/precisionAngle*precisionLinear)-
    Math.max(a.lateral,a.axial,a.seatError,Math.max(a.angle,a.rollError)/precisionAngle*precisionLinear))
  return {checked,skipped,unknown,maxLateral,maxAxial,maxAngle,maxRoll,issues}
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
