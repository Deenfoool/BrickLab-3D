import { Quaternion, Vector3 } from 'three'
import { measureInsertion } from '../mechanics/assembly.js?v=precision-final-1'
import { centeredOffset, connectionMode, evaluateInsertion, portLength } from '../mechanics/axial.js?v=linear-actuator-1'

import { actuatorOffset, actuatorPhase, isRodPort } from '../mechanics/actuators.js'

const Y = new Vector3(0, 1, 0)
const base = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI)
export const baseRotation = base.toArray()
const vector = value => new Vector3().fromArray(value)
const rotation = value => new Quaternion().fromArray(value).normalize()

function handed(point, pose) {
  if (pose.mirrored) point.x *= -1
  return point
}

export function mirrorPose(part, axis, center) {
  const position = [...part.position]
  position[axis] = 2 * center[axis] - position[axis]
  const [x, y, z, w] = part.rotation
  // S_axis R S_x is a proper rotation. Local X scale carries the reflection.
  const q = new Quaternion(x, -y, -z, w)
  if (axis === 1) q.premultiply(new Quaternion(0, 0, 1, 0))
  if (axis === 2) q.premultiply(new Quaternion(0, 1, 0, 0))
  return { ...part, position, rotation: q.normalize().toArray(), mirrored: !part.mirrored }
}

function localStart(pose,port){const p=vector(port.start);if(isRodPort(pose.design,port))p.z+=actuatorOffset(pose);return p}

export function worldPort(pose, port) {
  const q = rotation(pose.rotation)
  return {
    start: handed(localStart(pose,port), pose).applyQuaternion(q).add(vector(pose.position)),
    axis: handed(vector(port.axis), pose).applyQuaternion(q).normalize(),
  }
}

function reference(port,pose) {
  const axis = vector(port.axis).normalize()
  const basis = port.reference ? vector(port.reference)
    : Math.abs(axis.x) > .5 ? Y.clone() : new Vector3(1, 0, 0)
  basis.addScaledVector(axis, -basis.dot(axis)).normalize()
  return port.actuatorInput?basis.applyAxisAngle(axis,actuatorPhase(pose)):basis
}

// Near antiparallel unit vectors lose precision in the usual 1+dot
// quaternion construction. Use the cross product and atan2 for that case.
function axisAlignment(from,to){
  const cosine=from.dot(to),cross=from.clone().cross(to),sine=cross.length()
  if(cosine<-.999999&&sine>1e-12)
    return new Quaternion().setFromAxisAngle(cross.multiplyScalar(1/sine),Math.atan2(sine,cosine))
  return new Quaternion().setFromUnitVectors(from,to)
}

export function joinedPose(movingPose, movingPort, fixedPose, fixedPort, placement) {
  const fixed = worldPort(fixedPose, fixedPort)
  const moving = worldPort(movingPose, movingPort)
  if (placement.anchor === 'sphere') {
    const q=rotation(movingPose.rotation)
    return { position: fixed.start.clone().sub(handed(localStart(movingPose,movingPort),movingPose).applyQuaternion(q)).toArray(), rotation: q.toArray() }
  }
  const movingShaft = movingPort.gender === 'M'
  const axis = fixed.axis.clone().multiplyScalar(placement.direction)
  const from = handed(reference(movingPort,movingPose), movingPose)
  const fixedReference = handed(reference(fixedPort,fixedPose), fixedPose).applyQuaternion(rotation(fixedPose.rotation))
  const roll = placement.roll ?? 0
  const to = fixedReference.applyAxisAngle(fixed.axis, movingShaft ? roll : -roll * placement.direction)
  const q = rotation(movingPose.rotation)
  q.premultiply(axisAlignment(moving.axis, axis))
  const current = from.applyQuaternion(q)
  const angle = Math.atan2(axis.dot(current.clone().cross(to)), current.dot(to))
  if (placement.keyStep || placement.detents?.length) q.premultiply(new Quaternion().setFromAxisAngle(axis, angle))
  else if (roll) q.premultiply(new Quaternion().setFromAxisAngle(axis, roll))
  q.normalize()
  const socketAxis = movingShaft ? fixed.axis : axis
  const position = fixed.start.clone().addScaledVector(socketAxis, (movingShaft ? 1 : -1) * placement.offset)
    .sub(handed(localStart(movingPose,movingPort), movingPose).applyQuaternion(q))
  return { position: position.toArray(), rotation: q.toArray() }
}

// A blind end marked as a placement datum is different from a freely
// sliding axle bore. The default installation is against the physical
// bottom; an explicit depth adjustment can withdraw it without penetration.
export function bottomSeatOffset(shaft,socket,direction,side){
  if(socket.bottomSeat!=='start'||side!=='end'||![1,-1].includes(direction)||
     !socket.openings.includes(side)||!connectionMode(shaft,socket))return null
  return -Math.min(0,direction*portLength(shaft))
}

export function candidateOffsets(shaft, socket, direction, side, depth) {
  const shaftSize = portLength(shaft)
  const socketSize = portLength(socket)
  const mode = connectionMode(shaft, socket)
  const bottom=bottomSeatOffset(shaft,socket,direction,side)
  if(bottom!==null)return [bottom+depth]
  if (mode?.axialRange) {
    const [min, max] = mode.axialRange
    return [centeredOffset(shaft, socket, direction) + Math.max(min, Math.min(max, depth))]
  }
  if (mode?.anchor === 'slide') return direction === 1 ? [Math.max(mode.stroke[0], Math.min(mode.stroke[1], mode.stroke[1] + depth))] : []
  if (mode?.anchor) return direction === 1 || mode.anchor === 'pivot' ? [0] : []
  if (mode?.clutch) return direction === -1 && side === 'start' ? [Math.min(shaftSize, socketSize)] : []
  if (mode?.tube) return direction === 1 && side === 'start' ? [0] : []
  if (mode?.rimSeat) return direction === mode.rimSeat[1] ? [mode.rimSeat[0]] : []
  if (mode?.seat) return [side === 'start' ? 0 : socketSize]
  if (socket.seat !== undefined) return [socket.seat]
  const points = [
    (socketSize - direction * shaftSize) / 2,
    side === 'start' ? socketSize - Math.max(0, direction * shaftSize) : -Math.min(0, direction * shaftSize),
  ]
  const maleEnds = [0]
  const femaleEnds = [0]
  for (const section of shaft.sections) maleEnds.push(maleEnds.at(-1) + direction * section.length)
  for (const section of socket.sections) femaleEnds.push(femaleEnds.at(-1) + section.length)
  for (const f of femaleEnds) for (const m of maleEnds) points.push(f - m)
  return [...new Set(points)].map(offset => offset + depth)
}

// Capture a near-nominal pin seat in local connector coordinates, never on a
// global grid. A deliberate free position outside the small capture band is
// unchanged. Sliding axles, actuators, hinges and special connectors are excluded.
export const pinSeatCapture = .25
const pinSeatCache = new WeakMap()
function validPinSeats(male,female,direction,side){
  let sockets=pinSeatCache.get(male)
  if(!sockets)pinSeatCache.set(male,sockets=new WeakMap())
  let options=sockets.get(female)
  if(!options)sockets.set(female,options=new Map())
  const key=direction+':'+side
  if(!options.has(key))options.set(key,candidateOffsets(male,female,direction,side,0)
    .filter(offset=>evaluateInsertion(male,female,{offset,direction,side},{seated:true}).ok))
  return options.get(key)
}
export function nominalPinSeat(male, female, direction, side, offset, capture=pinSeatCapture) {
  const roundPin=['pin','friction-pin'].includes(male?.role)&&female?.role==='bearing'
  const hybridPin=['axle-pin','friction-axle-pin'].includes(male?.role)&&
    ['bearing','key','blind-key','bush'].includes(female?.role)&&!female.actuatorInput
  // A hybrid pin has a discrete transition from its round pin section to
  // its cross axle. Do not generalize this capture to freely sliding axles.
  if (!Number.isFinite(offset) || !(roundPin||hybridPin) ||
      !female.openings.includes(side)||male.legacy||female.legacy) return null
  const mode = connectionMode(male, female)
  if (!mode || mode.translation || mode.anchor || mode.axialRange) return null
  const near = validPinSeats(male, female, direction, side)
    .filter(value => Math.abs(value - offset) <= capture)
    .sort((a,b) => Math.abs(a-offset)-Math.abs(b-offset))
  if (!near.length || (near.length > 1 && Math.abs(Math.abs(near[0]-offset)-Math.abs(near[1]-offset)) < 1e-6)) return null
  return near[0]
}
export function preferredPinOffset(male,female,direction,side,offset){
  return nominalPinSeat(male,female,direction,side,offset)??offset
}

// Measure roll in the socket plane even before the two axes are perfectly
// aligned. A free roll remains a degree of freedom, not a precision defect.
export function connectorRoll(shaft,male,socket,female){
  const axis=worldPort(socket,female).axis
  const projected=(port,pose)=>{
    const ref=handed(reference(port,pose),pose).applyQuaternion(rotation(pose.rotation))
    return ref.addScaledVector(axis,-ref.dot(axis)).normalize()
  }
  const a=projected(male,shaft),b=projected(female,socket)
  return Math.atan2(axis.dot(b.clone().cross(a)),b.dot(a))
}

export function precisionSeatOffset(male,female,direction,side,offset){
  const pin=preferredPinOffset(male,female,direction,side,offset)
  if(pin!==offset)return pin
  const mode=connectionMode(male,female)
  if(!mode?.seat||!female.openings.includes(side)||!Number.isFinite(offset))return offset
  const target=side==='start'?0:portLength(female)
  if(Math.abs(target-offset)>pinSeatCapture)return offset
  return evaluateInsertion(male,female,{offset:target,direction,side},{seated:true}).ok?target:offset
}

// Find the actual offset and roll of a connection after a manual transform.
export function retainedPlacement(shaft, male, socket, female, previous) {
  const a = worldPort(shaft, male)
  const b = worldPort(socket, female)
  const world = {
    shaft: { start: a.start.toArray(), axis: a.axis.toArray() },
    socket: { start: b.start.toArray(), axis: b.axis.toArray() },
  }
  const measured = measureInsertion(world.shaft, world.socket, connectionMode(male, female)?.anchor)
  if (!measured) return null
  const aRef = handed(reference(male,shaft), shaft).applyQuaternion(rotation(shaft.rotation))
  const bRef = handed(reference(female,socket), socket).applyQuaternion(rotation(socket.rotation))
  const roll = Math.atan2(b.axis.dot(bRef.clone().cross(aRef)), bRef.dot(aRef))
  return { placement: { ...previous, ...measured, roll }, world }
}

export function samePose(a, b) {
  const position = vector(a.position).distanceToSquared(vector(b.position))
  const alignment = Math.abs(rotation(a.rotation).dot(rotation(b.rotation)))
  return position < 1e-10 && alignment > 1 - 1e-10
}
