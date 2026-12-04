import { Quaternion, Vector3 } from 'three'
import {collectAlignedCandidates,planAlignedCandidates,commitAlignedCandidate,unresolvedPartIds} from './aligned-candidates.js?v=preview-connectivity-4'
import { candidateOffsets, joinedPose, precisionSeatOffset, retainedPlacement, samePose, worldPort } from './placement.js?v=catch-51149-1'
import { connectorEnvelope } from './snap.js?v=catch-51149-1'
import { connectPlaced, createAssembly, gearPoses } from './model.js?v=catch-51149-1'
import { centeredOffset, connectionMode, portLength } from '../mechanics/axial.js?v=linear-actuator-1'
import { portsFor } from '../mechanics/catalog.js?v=catch-51149-1'
import { evaluateGearMesh } from '../mechanics/gears.js?v=volvo-actuator-xl-1'
import { movePose } from '../mechanics/linkage.js'
import { connectionKey, contactEndpointKey, independentContactCount, precisionSamePose, proposePinRepairs, proposeOrdinaryRepairs, keyedRollError, portResidual, precisionLinear, precisionAngle } from './precision.js?v=catch-51149-1'

const maxMove = 4
const maxTurn = 8 * Math.PI / 180
const minAlignment = Math.cos(maxTurn)
const nearTie = .15
const vector = value => new Vector3().fromArray(value)
const rotation = value => new Quaternion().fromArray(value).normalize()

function* nearbyPairs(parts, margin, stableOrder = false) {
  const entries = parts.map(part => ({ part, box: connectorEnvelope(part).clone().expandByScalar(margin) }))
    .filter(({ box }) => !box.isEmpty())
  if(entries.length<2)return
  // Sweep along the widest distribution of connector envelopes. Tall or
  // long assemblies no longer degrade solely because their X coordinates agree.
  const ranges=[0,1,2].map(axis=>{
    let lo=Infinity,hi=-Infinity
    for(const {box} of entries){const mid=(box.min.getComponent(axis)+box.max.getComponent(axis))/2;lo=Math.min(lo,mid);hi=Math.max(hi,mid)}
    return hi-lo
  })
  const axis=stableOrder?0:ranges.indexOf(Math.max(...ranges))
  entries.sort((a,b)=>a.box.min.getComponent(axis)-b.box.min.getComponent(axis))
  let comparisons=0
  for (let i = 0; i < entries.length; i++) {
    const a = entries[i]
    for (let j = i + 1; j < entries.length && entries[j].box.min.getComponent(axis) <= a.box.max.getComponent(axis); j++) {
      const b = entries[j]
      // Even an almost empty sweep can compare millions of non-overlapping
      // boxes on the other axes. Emit a bounded checkpoint for that work too.
      if(++comparisons%128===0)yield null
      if (a.box.intersectsBox(b.box)) yield [a.part, b.part]
    }
  }
}

function components(parts, fixed) {
  const bodies = new Map(parts.map((part, order) => [part.id, { ids: [part.id], fixed: fixed.has(part.id), order }]))
  const join = (idA, idB) => {
    let a = bodies.get(idA), b = bodies.get(idB)
    if (!a || !b || a === b) return
    if (b.ids.length > a.ids.length) [a, b] = [b, a]
    for (const id of b.ids) bodies.set(id, a)
    a.ids.push(...b.ids)
    a.fixed ||= b.fixed
    a.order = Math.min(a.order, b.order)
  }
  return { bodyOf: id => bodies.get(id), join }
}

// Pose records are immutable within a snap transaction. Cache transformed
// connector coordinates once per record, rather than once per neighbor pair.
const seatPorts=new WeakMap()
function portsAt(part){
  let ports=seatPorts.get(part)
  if(!ports){ports=portsFor(part.design).filter(port=>!port.legacy&&port.role!=='gear').map(port=>({port,world:worldPort(part,port)}));seatPorts.set(part,ports)}
  return ports
}
function proposedSeats(moving, fixed, assembly, accept) {
  const movers = portsAt(moving)
  const targets = portsAt(fixed)
  const movingPosition = vector(moving.position)
  const movingRotation = rotation(moving.rotation)
  for (const {port:own,world:ownWorld} of movers) {
    const movingShaft = own.gender === 'M'
    for (const {port:target,world:targetWorld} of targets) {
      const male = movingShaft ? own : target
      const female = movingShaft ? target : own
      const mode = connectionMode(male, female)
      // Selector contacts change with the mechanism's state, not with assembly pose.
      if (!mode || own.shift !== undefined || target.shift !== undefined) continue
      const shaftWorld = movingShaft ? ownWorld : targetWorld
      const socketWorld = movingShaft ? targetWorld : ownWorld
      const alignment = shaftWorld.axis.dot(socketWorld.axis)
      const sphere = mode.anchor === 'sphere'
      if (!sphere && Math.abs(alignment) < minAlignment) continue
      const direction = sphere ? 1 : Math.sign(alignment)
      const delta = shaftWorld.start.clone().sub(socketWorld.start)
      const projected = sphere ? 0 : delta.dot(socketWorld.axis)
      const lateral = sphere ? delta.length() : delta.addScaledVector(socketWorld.axis, -projected).length()
      const reach = ownWorld.start.distanceTo(movingPosition) + (movingShaft ? 0 : Math.abs(projected))
      if (lateral > maxMove + reach * Math.sin(maxTurn)) continue
      const shaftLength = portLength(male), socketLength = portLength(female)
      if (!mode.anchor && !mode.rimSeat &&
          (projected + Math.max(0, direction * shaftLength) < -maxMove ||
           projected + Math.min(0, direction * shaftLength) > socketLength + maxMove)) continue

      const shaftPart = movingShaft ? moving : fixed
      const socketPart = movingShaft ? fixed : moving
      const shaft = { part: shaftPart.id, port: male.id }
      const socket = { part: socketPart.id, port: female.id }
      const aligned = { ...moving, ...joinedPose(moving, own, fixed, target, {
        offset: projected, direction, roll: 0, anchor: mode.anchor,
      }) }
      const roll = (movingShaft
        ? retainedPlacement(aligned, male, fixed, female)
        : retainedPlacement(fixed, male, aligned, female))?.placement.roll ?? 0

      for (const side of female.openings) {
        const depth = mode.axialRange ? projected - centeredOffset(male, female, direction)
          : mode.anchor === 'slide' ? projected - mode.stroke[1] : 0
        const preferred = precisionSeatOffset(male, female, direction, side, projected)
        const offsets = new Set([preferred, ...candidateOffsets(male, female, direction, side, depth)])
        for (const offset of offsets) {
          if (Math.abs(offset - projected) > maxMove + reach * Math.sin(maxTurn)) continue
          const fit = assembly.previewInsertion(shaft, socket, { offset, direction, side, roll }, { seated: true })
          if (!fit.ok) continue
          const { placement } = fit
          const pose = {
            ...moving,
            ...joinedPose(moving, own, fixed, target, {
              ...placement, roll: placement.keyStep || placement.detents?.length ? placement.roll : 0,
            }),
          }
          const shift = movingPosition.distanceTo(vector(pose.position))
          const turn = movingRotation.angleTo(rotation(pose.rotation))
          const pinSeat=(['pin','friction-pin'].includes(male.role)&&female.role==='bearing')||mode.seat
          if (shift > maxMove || turn > maxTurn || (pinSeat?precisionSamePose(moving,pose):samePose(moving, pose))) continue
          accept({ moving, fixed, pose, link: { shaft, socket, placement }, score: shift + turn * maxMove / maxTurn })
        }
      }
    }
  }
}

function sameAdjustment(a, b) {
  return vector(a.position).distanceTo(vector(b.position)) < .025 &&
    rotation(a.rotation).angleTo(rotation(b.rotation)) < Math.PI / 1800
}

function validateRepair(parts,links,belts,proposal){
  if (!proposal.replacements.size) return {parts,links}
  const before = createAssembly(parts,links,{belts})
  const after = createAssembly(proposal.parts,proposal.links,{belts})
  const valid = new Set(after.connections.map(connectionKey))
  const beltIds=new Set(after.belts.map(belt=>belt.record.id))
  if (before.connections.some(link=>!valid.has(connectionKey(link))) ||
      [...proposal.updated.keys()].some(key=>!valid.has(key)) ||
      before.belts.length !== after.belts.length ||
      before.belts.some(belt=>!beltIds.has(belt.record.id))) return {parts,links}
  // A socket may itself be moved by a different proposal. Recheck the actual
  // combined result, not just the independent local hypotheses.
  const byId = new Map(proposal.parts.map(p=>[p.id,p]))
  for(const link of proposal.updated.values()){
    const shaft=byId.get(link.shaft.part),socket=byId.get(link.socket.part)
    const male=portsFor(shaft.design).find(p=>p.id===link.shaft.port)
    const female=portsFor(socket.design).find(p=>p.id===link.socket.port)
    const residual=portResidual(shaft,male,socket,female,link.placement)
    if(!residual.directionMatches||residual.lateral>precisionLinear||
       residual.angle>precisionAngle||residual.axial>precisionLinear||
       keyedRollError(shaft,male,socket,female,link.placement)>precisionAngle)return {parts,links}
  }
  return {parts:proposal.parts,links:proposal.links}
}

export function repairPinSeats(parts,links,belts=[],fixed=new Set(),hidden=new Set()){
  return validateRepair(parts,links,belts,proposePinRepairs(parts,links,belts,new Set([...fixed,...hidden]),hidden))
}

export function repairConnectorSeats(parts,links,belts=[],fixed=new Set(),hidden=new Set()){
  const pin=repairPinSeats(parts,links,belts,fixed,hidden)
  return validateRepair(pin.parts,pin.links,belts,
    proposeOrdinaryRepairs(pin.parts,pin.links,belts,fixed,hidden))
}

// Only count evidence from different moving and stationary ports. Repeated
// samples of one bore do not increase the confidence of an adjustment.
function evidenceFor(proposal,assembly){
  const {moving,fixed,link}=proposal
  const male=link.shaft.part===moving.id
  return {movingPort:contactEndpointKey(assembly,male?link.shaft:link.socket),
    fixedPort:contactEndpointKey(assembly,male?link.socket:link.shaft),fixed}
}
// The same generator powers both synchronous callers and the yielding UI path.
function* snapSceneSteps(parts, links, { belts = [], hidden = new Set(), fixed = new Set(), maxPairs=350000, maxRounds=64 } = {}) {
  let tested=0,rounds=0,limited=false,scans=0,ambiguous=0
  let disputed=new Set()
  const checkpoint=()=>++tested<=maxPairs
  const unchanged=()=>({parts,links,added:0,adjusted:0,limited:true,stats:{tested,rounds,scans}})
  const scanAllowed=()=>++scans<=Math.max(1,Math.ceil(maxPairs*16/128))
  const known=new Set(links.map(connectionKey))
  const acceptNew=(shaft,male,socket,female)=>male.shift===undefined&&female.shift===undefined&&!known.has(connectionKey({shaft:{part:shaft.id,port:male.id},socket:{part:socket.id,port:female.id}}))
  yield
  const original = new Map(parts.map(part => [part.id, part]))
  const repaired = repairConnectorSeats(parts, links, belts, fixed, hidden)
  const current = new Map(repaired.parts.map(part => [part.id,part]))
  let assembly = createAssembly(repaired.parts, repaired.links, { belts })
  const nextLinks = [...repaired.links]
  let { bodyOf, join } = components(parts, new Set([...fixed, ...hidden]))
  for (const { shaft, socket } of links) join(shaft.part, socket.part)
  for (const { a, b } of assembly.belts) join(a, b)
  const visible = () => [...current.values()].filter(part => !hidden.has(part.id))

  // Retain existing gear meshes as well as saved connector and belt links.
  const gears = new Map(gearPoses(parts).map(gear => [gear.part, gear]))
  const meshPairs=[]
  for(const pair of nearbyPairs(parts.filter(part => gears.has(part.id)),1)){
    if(!pair){if(!scanAllowed())return unchanged();yield;continue}
    const [a,b]=pair
    if(!checkpoint())return unchanged()
    if(tested%128===0)yield
    if(evaluateGearMesh(gears.get(a.id),gears.get(b.id)).ok)meshPairs.push([a,b])
  }
  for(const [a,b] of meshPairs)join(a.id,b.id)

  // First establish the complete physically admissible topology in the
  // original deterministic occupancy order. Precision must not silently
  // discard valid contacts in an already assembled mechanism.
  const baselineLinks=[],baselineCandidates=new Map()
  for(const pair of nearbyPairs(visible(),.015,true)){
    if(!pair){if(!scanAllowed())return unchanged();yield;continue}
    const [a,b]=pair
    if(!checkpoint())return unchanged()
    if(tested%128===0)yield
    collectAlignedCandidates(assembly,a,b,baselineCandidates,{accept:acceptNew})
  }
  const baselineSelection=planAlignedCandidates(baselineCandidates)
  ambiguous=baselineSelection.ambiguous;limited||=Boolean(baselineSelection.limited)
  disputed=unresolvedPartIds(baselineSelection)
  for(const candidate of baselineSelection.selected){
    const link=commitAlignedCandidate(assembly,current,candidate)
    baselineLinks.push(link);join(link.shaft.part,link.socket.part)
  }
  const deferred=new Set()
  const byId=current
  for(const link of baselineLinks){
    const shaft=byId.get(link.shaft.part),socket=byId.get(link.socket.part)
    const body=bodyOf(shaft.id)
    // Only an isolated pair is eligible for speculative correction during
    // link discovery. Existing multi-part mechanisms retain measured seats;
    // intentional changes to them belong to the explicit precision inspector.
    if(body.ids.length!==2||bodyOf(socket.id)!==body||
      (fixed.has(shaft.id)&&fixed.has(socket.id)))continue
    const male=assembly.port(shaft.id,link.shaft.port),female=assembly.port(socket.id,link.socket.port)
    if(!male||!female)continue
    const residual=portResidual(shaft,male,socket,female,link.placement)
    const pin=['pin','friction-pin'].includes(male.role)&&female.role==='bearing'
    const stud=connectionMode(male,female)?.seat
    if(!(pin||stud))continue
    if(residual.lateral>precisionLinear||residual.angle>precisionAngle||
      keyedRollError(shaft,male,socket,female,link.placement)>precisionAngle||
      Math.abs(precisionSeatOffset(male,female,residual.direction,link.placement.side,residual.offset)-residual.offset)>precisionLinear)
      deferred.add(connectionKey(link))
  }
  if(deferred.size){
    const retained=baselineLinks.filter(link=>!deferred.has(connectionKey(link)))
    assembly=createAssembly(repaired.parts,[...repaired.links,...retained],{belts})
    ;({bodyOf,join}=components(parts,new Set([...fixed,...hidden])))
    for(const {shaft,socket} of [...links,...retained])join(shaft.part,socket.part)
    for(const {a,b} of assembly.belts)join(a,b)
    for(const [a,b] of meshPairs)join(a.id,b.id)
    nextLinks.push(...retained)
  }else nextLinks.push(...baselineLinks)
  for(const l of nextLinks)known.add(connectionKey(l))

  function* attachAligned(preserve=false) {
    const candidates=new Map()
    for (const pair of nearbyPairs(visible(), .015,true)) {
      if(!pair){if(!scanAllowed())return false;yield;continue}
      const [a,b]=pair
      if(!checkpoint())return false
      if(tested%128===0)yield
      const accept = (shaft, male, socket, female) => {
        if(!acceptNew(shaft,male,socket,female))return false
        if(preserve)return true
        const first = bodyOf(shaft.id), second = bodyOf(socket.id)
        if (first === second || (first.fixed && second.fixed) || first.ids.length+second.ids.length>2) return true
        const measured = retainedPlacement(shaft, male, socket, female)?.placement
        if (!measured) return true
        const {offset, direction} = measured
        // Do not freeze a correctable pin error into a newly inferred link.
        if((['pin','friction-pin'].includes(male.role)&&female.role==='bearing')||connectionMode(male,female)?.seat){
          const residual=portResidual(shaft,male,socket,female,measured)
          if(residual.lateral>precisionLinear||residual.angle>precisionAngle||keyedRollError(shaft,male,socket,female,measured)>precisionAngle)return false
        }
        return !female.openings.some(side =>
          Math.abs(precisionSeatOffset(male, female, direction, side, offset) - offset) > precisionLinear)
      }
      collectAlignedCandidates(assembly,a,b,candidates,{accept})
    }
    const selection=planAlignedCandidates(candidates)
    ambiguous=selection.ambiguous;limited||=Boolean(selection.limited)
    disputed=unresolvedPartIds(selection)
    for(const candidate of selection.selected){
      const link=commitAlignedCandidate(assembly,current,candidate)
      nextLinks.push(link);known.add(connectionKey(link));join(link.shaft.part,link.socket.part)
    }
    return true
  }

  for (;;) {
    if(rounds++>=maxRounds){limited=true;break}
    yield
    const choices = new Map()
    for (const pair of nearbyPairs(visible(), maxMove)) {
      if(!pair){if(!scanAllowed())return unchanged();yield;continue}
      const [a,b]=pair
      if(!checkpoint())return unchanged()
      if(tested%128===0)yield
      const bodyA = bodyOf(a.id), bodyB = bodyOf(b.id)
      if (bodyA === bodyB || (bodyA.fixed && bodyB.fixed) || bodyA.ids.some(id=>disputed.has(id)) || bodyB.ids.some(id=>disputed.has(id))) continue
      const moveSecond = bodyA.fixed || (!bodyB.fixed && (bodyA.ids.length > bodyB.ids.length ||
        (bodyA.ids.length === bodyB.ids.length && bodyA.order < bodyB.order)))
      const moving = moveSecond ? b : a
      const stationary = moveSecond ? a : b
      const mover = moveSecond ? bodyB : bodyA
      proposedSeats(moving, stationary, assembly, proposal => {
        const options = choices.get(mover) ?? []
        if (options.length && proposal.score > options[0].score + nearTie) return
        const turn = rotation(proposal.pose.rotation).multiply(rotation(moving.rotation).invert())
        const translation = vector(proposal.pose.position).sub(vector(moving.position).applyQuaternion(turn))
        const transform = { rotation: turn, translation }
        const poses = mover.ids.map(id => movePose(current.get(id), transform))
        if (poses.some(pose => {
          const start = original.get(pose.id)
          return vector(pose.position).distanceTo(vector(start.position)) > maxMove ||
            rotation(pose.rotation).angleTo(rotation(start.rotation)) > maxTurn
        })) return
        const duplicate = options.findIndex(option => sameAdjustment(option.poses[0], poses[0]))
        let evidence=[evidenceFor(proposal,assembly)]
        if (duplicate >= 0) {
          const previous=options[duplicate]
          if(precisionSamePose(previous.poses[0],poses[0])){
            evidence=[...previous.evidence,...evidence]
            if(previous.score<=proposal.score){previous.evidence=evidence;return}
          }else if(previous.score<=proposal.score)return
          options.splice(duplicate, 1)
        }
        options.push({ ...proposal, poses, mover, size: mover.ids.length, evidence })
        options.sort((a, b) => a.score - b.score)
        while (options.at(-1).score > options[0].score + nearTie) options.pop()
        choices.set(mover, options)
      })
    }

    const clear = [...choices.values()].flatMap(options => {
      if(options.length===1)return options
      const ranked=options.map(option=>({option,support:independentContactCount(option.evidence)}))
        .sort((a,b)=>b.support-a.support)
      // Keep ambiguous seats unchanged unless multiple independent connector
      // pairs support exactly the same transform.
      return ranked[0].support>1&&ranked[0].support>ranked[1].support?[ranked[0].option]:[]
    }).sort((a,b)=>a.score-b.score)
    let changed = false
    for (const { moving, fixed: stationary, mover, size, pose, poses, link, evidence } of clear) {
      if (current.get(moving.id) !== moving || current.get(stationary.id) !== stationary ||
          bodyOf(moving.id) !== mover || mover.ids.length !== size || mover === bodyOf(stationary.id) ||
          evidence.some(({fixed})=>current.get(fixed.id)!==fixed)) continue
      const a = link.shaft.part === moving.id ? pose : stationary
      const b = link.socket.part === moving.id ? pose : stationary
      const fit = connectPlaced(assembly, a, b, link)
      if (!fit.ok) continue
      for (const member of poses) current.set(member.id, member)
      nextLinks.push({ ...link, placement: fit.placement })
      known.add(connectionKey(link))
      join(moving.id, stationary.id)
      changed = true
    }
    if (!changed) break
    if(!(yield* attachAligned()))return unchanged()
  }

  // If a deferred pair could not be corrected unambiguously, retain its
  // mechanically valid measured joint instead of silently losing it.
  if(!(yield* attachAligned(true)))return unchanged()
  yield
  const nextParts = parts.map(part => {
    const pose = current.get(part.id)
    return precisionSamePose(part, pose) ? part : pose
  })
  const adjusted=nextParts.filter((part,index)=>part!==parts[index]).length
  if(adjusted||nextLinks.length!==links.length){
    const checked=createAssembly(nextParts,nextLinks,{belts})
    const accepted=new Set(checked.connections.map(connectionKey))
    const previous=createAssembly(parts,links,{belts})
    const beltIds=new Set(checked.belts.map(b=>b.record.id))
    if(nextLinks.some(l=>!accepted.has(connectionKey(l)))||
      checked.connections.length!==nextLinks.length||
      previous.connections.some(l=>!accepted.has(connectionKey(l)))||
      previous.belts.length!==checked.belts.length||previous.belts.some(b=>!beltIds.has(b.record.id)))
      return {parts,links,added:0,adjusted:0,conflict:true}
  }
  return {parts:nextParts,links:nextLinks,added:nextLinks.length-links.length,adjusted,limited,ambiguous,stats:{tested,rounds,scans}}
}

export function snapScene(parts,links,options={}){
 const iterator=snapSceneSteps(parts,links,options)
 let step
 do{step=iterator.next()}while(!step.done)
 return step.value
}

export async function snapSceneAsync(parts,links,{signal,yieldTask=()=>new Promise(r=>setTimeout(r,0)),...options}={}){
 const iterator=snapSceneSteps(parts,links,options)
 let step,last=performance.now()
 signal?.throwIfAborted()
 do{
  step=iterator.next()
  if(!step.done&&performance.now()-last>=12){
   await yieldTask();signal?.throwIfAborted();last=performance.now()
  }
 }while(!step.done)
 signal?.throwIfAborted()
 return step.value
}
