import { Quaternion, Vector3 } from 'three'
import { portsFor } from '../mechanics/catalog.js?v=stage2-differential-1'
import { rotationMotion, rotationPoses } from './model.js?v=stage2-crown-2'
import { worldPort } from './placement.js?v=belt-drive'
import { terrainPose } from './drive-terrain.js?v=drive-scale'
import {fitRollingAdvance} from './rolling-fit.js'
import {fitDifferentialAdvance,fitCoupledDifferentials} from '../mechanics/differential.js?v=stage2-crown-2'
import {recognizeDifferentials} from './differential-recognition.js'

const up = new Vector3(0, 1, 0)
const vector = value => new Vector3().fromArray(value)
const rad = Math.PI / 180
const clamp = (value, low, high) => Math.min(high, Math.max(low, value))
const approach = (value, target, step) => value + clamp(target - value, -step, step)
const horizontal = value => value.setY(0)

export const driveScaleLimits = { min: 25, max: 200, step: 5 }

export function driveScale(value) {
  const { min, max, step } = driveScaleLimits
  const percent = Number.isFinite(value) ? Math.round(value * 100 / step) * step : 100
  return clamp(percent, min, max) / 100
}

export function driveSettings(value) {
  const id = value => typeof value === 'string' && value.length ? value : null
  return {
    simulation: value?.simulation === 'kinematic' ? 'kinematic' : 'physical',
    scale: driveScale(value?.scale),
    venue: value?.venue === 'flat' ? 'flat' : 'sketchbook',
    heading: Number.isFinite(value?.heading) ? clamp(value.heading, -180, 180) : 0,
    mode: value?.mode === 'powered' ? 'powered' : 'push',
    driveParts: Array.isArray(value?.driveParts) ? [...new Set(value.driveParts.map(id).filter(Boolean))] : [],
    steering: id(value?.steering),
    invert: value?.invert === true,
  }
}

export const forwardVector = degrees => new Vector3(Math.sin(degrees * rad), 0, Math.cos(degrees * rad))

function wheelGeometry(port, model) {
  const axis = vector(port.axis).normalize()
  const center = model.bounds.getCenter(new Vector3())
  const size = model.bounds.getSize(new Vector3()).multiplyScalar(.5)
  const radial = [0, 1, 2].map(i => size.getComponent(i) * Math.sqrt(1 - axis.getComponent(i) ** 2))
  const radius = Math.max(...radial)
  const line = vector(port.start)
  center.copy(line.clone().addScaledVector(axis, center.sub(line).dot(axis)))
  return { center, radius }
}

export function wheelContact(wheel, part, forward) {
  const rotation = new Quaternion().fromArray(part.rotation)
  const center=wheel.center.clone()
  if(part.mirrored)center.x*=-1
  const position = center.applyQuaternion(rotation).add(vector(part.position))
  const { axis } = worldPort(part, wheel.port)
  const heading = new Vector3().crossVectors(up, axis).normalize()
  if (heading.dot(forward) < 0) heading.negate()
  return { wheel, position, heading, axis }
}

function axisOffset(port, model) {
  return model.bounds.getCenter(new Vector3()).sub(vector(port.start)).cross(vector(port.axis).normalize()).length()
}

export function wheelsIn(parts, connections, models, catalog) {
  const byId = new Map(parts.map(part => [part.id, part]))
  const adjacency=new Map()
  for(const link of connections)for(const id of [link.shaft.part,link.socket.part]){if(!adjacency.has(id))adjacency.set(id,[]);adjacency.get(id).push(link)}
  return parts.flatMap(rim => {
    const ports = portsFor(rim.design)
    const rimPort = ports.find(port => port.role === 'rim-seat')
    const integralWheel = /^Wheel\s+\d/i.test(catalog[rim.design]?.en ?? '')
    if(!rimPort&&!integralWheel)return []
    const mounted = adjacency.get(rim.id)??[]
    const axleMount = mounted.filter(link => link.socket.part === rim.id || link.shaft.port !== rimPort?.id)
    if (!axleMount.length) return []
    const model = models.get(rim.design)
    const mountIds = new Set(axleMount.map(link => (link.shaft.part === rim.id ? link.shaft : link.socket).port))
    const bearing = integralWheel && model && ports.filter(port => mountIds.has(port.id) &&
        ['bearing', 'wheel-bearing', 'key', 'blind-key', 'wheel-spindle'].includes(port.role))
      .sort((a, b) => axisOffset(a, model) - axisOffset(b, model))[0]
    const runningPort = rimPort ?? bearing
    if (!runningPort || (!rimPort && axisOffset(runningPort, model) > .5)) return []
    const tyreLink = rimPort && mounted.find(link => link.shaft.part === rim.id && link.shaft.port === rimPort.id)
    const tyre = byId.get(tyreLink?.socket.part)
    const part = tyre ?? rim
    const runningModel = models.get(part.design)
    const port = tyre ? portsFor(tyre.design).find(port => port.role === 'tyre-seat') : runningPort
    if (!runningModel || !port || Math.abs(worldPort(part, port).axis.dot(up)) > .5) return []
    const { center, radius } = wheelGeometry(port, runningModel)
    return radius > 0 ? [{ id: part.id, rim: rim.id, port, center, radius }] : []
  })
}

export function turnValue(motion, normalized) {
  normalized=Number.isFinite(normalized)?clamp(normalized,-1,1):0
  const [min, max] = motion.range ?? [-45, 45]
  const value = normalized < 0 ? -min * normalized : max * normalized
  return motion.unit === 'linear' ? value : value * rad
}

export function prepareTestDrive(parts, assembly, models, input, catalog = {}) {
  const settings = driveSettings(input)
  const byId = new Map(parts.map(part => [part.id, part]))
  const wheels = wheelsIn(parts, assembly.connections, models, catalog)
  // A new build may face along X instead of Z. Infer a sensible heading
  // from actual wheel axes, not a set-specific orientation.
  if(!Number.isFinite(input?.heading)&&wheels.length>=2){
    const candidates=wheels.map(w=>{
      const c=wheelContact(w,byId.get(w.id),forwardVector(0))
      return Math.atan2(c.heading.x,c.heading.z)/rad
    })
    let best=settings.heading,score=-Infinity
    for(const angle of [settings.heading,...candidates]){
      const f=forwardVector(angle),cs=wheels.map(w=>wheelContact(w,byId.get(w.id),f))
      const aligned=cs.filter(c=>c.heading.dot(f)>.65),stations=aligned.map(c=>c.position.dot(f))
      const span=stations.length?Math.max(...stations)-Math.min(...stations):0
      const value=aligned.length*10000+Math.min(span,1000)
      if(value>score){best=angle;score=value}
    }
    settings.heading=best
  }
  const forward = forwardVector(settings.heading)
  const initial = wheels.map(wheel => wheelContact(wheel, byId.get(wheel.id), forward))
  const origin = new Vector3()
  for (const { position } of initial) origin.add(position)
  if (initial.length) origin.divideScalar(initial.length)
  const track = initial.map(({ position }) => position.clone().sub(origin).dot(forward))
  const rearOffset = track.length ? Math.min(...track) : 0
  const wheelbase = track.length ? Math.max(...track) - rearOffset : 0
  const rear = initial.filter((_, i) => track[i] <= rearOffset + wheelbase * .25)
  if (rear.length) origin.copy(rear.reduce((sum, item) => sum.add(item.position), new Vector3()).divideScalar(rear.length))
  origin.y = 0
  const lift = initial.length ? -Math.min(...initial.map(c => c.position.y - c.wheel.radius)) : 0

  const steering = settings.steering && rotationMotion(settings.steering, parts, assembly)
  const previewSteering = value => {
    const poses=rotationPoses(parts,steering,value)
    return poses?new Map(poses.map(part=>[part.id,part])):null
  }
  const base = steering?.ok ? previewSteering(0) : null
  const neutral = new Map([...base?.keys()??[]].map(id=>[id,byId.get(id)]))
  const steeringParts = normalized => {
    if (!base || !normalized) return new Map(neutral)
    const sign = settings.invert ? -1 : 1
    const target=turnValue(steering,normalized*sign)
    let result=previewSteering(target)
    if(!result){
      // A closed linkage can reach a singularity before the requested angle.
      // Keep the last reachable position on the same side of neutral.
      let lo=0,hi=1
      result=new Map(neutral)
      for(let i=0;i<8;i++){
        const fraction=(lo+hi)/2,trial=previewSteering(target*fraction)
        if(trial){lo=fraction;result=trial}else hi=fraction
      }
    }
    return new Map([...neutral,...result])
  }
  const left = steeringParts(-.6)
  const right = steeringParts(.6)
  const steered = initial.filter(c => [left, right].some(poses => {
    const part = poses.get(c.wheel.id)
    return part && c.heading.dot(wheelContact(c.wheel, part, forward).heading) < .9999
  })).map(c => c.wheel.id)

  const groups = []
  const assigned = new Set(),claimedParts=new Set()
  function addDrive(id) {
    if (!byId.has(id)) return
    const plan = rotationMotion(id, parts, assembly)
    if (!plan?.ok || !plan.spins) return
    const reached = initial.filter(c => {
      const spin = plan.spins.get(c.wheel.id)
      return spin && Math.abs(vector(spin.axis).dot(c.axis)) > .99
    })
    const movingIds=new Set([...plan.spins.keys(),...(plan.cardans?.keys()??[]),...(plan.differential?.axles??[]).map(a=>a.unit.satellite.gear)])
    if(plan.differential&&!plan.differential.axles.every(a=>[a.left,a.right].every(branch=>reached.some(c=>branch.spins.has(c.wheel.id)))))return
    if (!reached.length || reached.some(c => assigned.has(c.wheel.id))||[...movingIds].some(id=>claimedParts.has(id))) return
    for(const id of movingIds)claimedParts.add(id)
    reached.forEach(c => assigned.add(c.wheel.id))
    groups.push({ plan, sample: reached[0], contacts: reached })
  }
  if (settings.mode === 'powered') {
    for (const id of settings.driveParts) {
      const wheel = wheels.find(w => w.id === id)
      addDrive(wheel?.rim ?? id)
    }
  }
  const driven = [...assigned]
  // Free-rolling recognized differentials must be grouped before individual
  // wheels so they retain one carrier and two independent angular outputs.
  for(const unit of recognizeDifferentials(parts,assembly.connections))if(unit.status==='recognized')addDrive(unit.carrier)
  for (const wheel of wheels) {
    if (!assigned.has(wheel.id)) addDrive(wheel.rim)
  }

  const rolling=[...assigned]
  const aligned = initial.filter(c => c.heading.dot(forward) > .65).length >= 2
  return { parts, byId, settings, forward, origin, lift, wheelbase, initial, groups, driven, rolling, steered, steeringParts, aligned,
    ready: wheelbase > 5 && aligned && (settings.mode === 'push' || driven.length > 0) && (!settings.steering || steered.length > 0) }
}

export function newDriveState(vehicle, terrain) {
  const position = terrain ? terrain.start.clone().sub(vehicle.origin) : new Vector3()
  const { scale } = vehicle.settings
  position.y += vehicle.lift * scale
  const yaw = terrain ? terrain.heading - Math.atan2(vehicle.forward.x, vehicle.forward.z) : 0
  return { position, yaw, tilt: new Quaternion(), scale, speed: 0, steering: 0,
    turns: vehicle.groups.map(() => 0),splits:vehicle.groups.map(({plan})=>plan.differential?{}:0) }
}

export function wheelBottom(contact, origin, rotation, offset = 0) {
  return contact.position.clone().sub(origin).addScaledVector(up, offset - contact.wheel.radius)
    .applyQuaternion(rotation).y
}

export function resizeKinematicDrive(vehicle, state, scale) {
  const rotation = new Quaternion().setFromAxisAngle(up, state.yaw).premultiply(state.tilt)
  const bottom = Math.min(...vehicle.initial.map(contact => wheelBottom(contact, vehicle.origin, rotation)))
  state.position.y += (state.scale - scale) * bottom
  state.scale = scale
}

export function carryPose(original, rolling, steered) {
  if (!steered) return rolling
  const local = new Quaternion().fromArray(steered.rotation).multiply(new Quaternion().fromArray(original.rotation).invert())
  return {
    ...rolling,
    position: vector(rolling.position).sub(vector(original.position)).applyQuaternion(local).add(vector(steered.position)).toArray(),
    rotation: local.multiply(new Quaternion().fromArray(rolling.rotation)).toArray(),
    ...(steered.previewScale && { previewScale: steered.previewScale }),
  }
}

export function advanceRotor(spin, angle, increment) {
  if (!increment) return angle
  if (!spin.angleAt) return angle + increment / spin.ratio
  const target = spin.angleAt(angle) + increment
  let next = angle
  for (let step = 0; step < 8; step++) {
    const error = target - spin.angleAt(next)
    if (Math.abs(error) < 1e-7) break
    const slope = (spin.angleAt(next + .0001) - spin.angleAt(next - .0001)) / .0002
    if (Math.abs(slope) < 1e-8) break
    next += clamp(error / slope, -1, 1)
  }
  return next
}

// Wheel increments are measured in each wheel's spin-axis convention.
// Convert to a common carrier convention, weighting by the branch gearing.
// No one-sided free contact is used to invent an undetermined split.
export function advanceDriveGroup(plan,turn,split,demands){
 if(!plan.differential)return {turn:fitRollingAdvance(turn,demands),split:0}
 const axles=plan.differential.axles??[{...plan.differential,unit:{carrier:'single'},carrierAt:a=>a,ratio:1}]
 const prior=typeof split==='number'?Object.fromEntries(axles.map(a=>[a.unit.carrier,split])):split??{}
 const rows=axles.map(a=>{
  const converted=demands.flatMap(d=>{
   const side=a.left.spins.has(d.id)?'left':a.right.spins.has(d.id)?'right':null
   const local=side?a[side].spins.get(d.id):null,ratio=local?.ratio
   if(!side||!Number.isFinite(ratio)||Math.abs(ratio)<1e-10||local.angleAt)return []
   return [{side,increment:d.increment/ratio,radius:d.radius*Math.abs(ratio)}]
  })
  // Cardan angles are nonlinear. Linearize at the current shaft angle,
  // then evaluate the exact carrier advance after fitting the input.
  const ratio=a.ratio??(a.carrierAt(turn+1e-4)-a.carrierAt(turn-1e-4))/2e-4
  return {id:a.unit.carrier,ratio,demands:converted,axle:a}
 })
 const fitted=fitCoupledDifferentials(rows)
 if(!fitted)return {turn,split}
 const next=turn+fitted.input,nextSplit={...prior}
 for(const row of rows){
  const delta=row.axle.carrierAt(next)-row.axle.carrierAt(turn)
  const angles=fitDifferentialAdvance(row.demands,{carrier:delta})
  if(!angles)return {turn,split}
  nextSplit[row.id]=(prior[row.id]??0)+angles.planet
 }
 return {turn:next,split:typeof split==='number'&&axles.length===1?nextSplit[axles[0].unit.carrier]:nextSplit}
}

export function stepTestDrive(vehicle, state, controls, dt, terrain) {
  const { forward, origin, byId, groups, ready } = vehicle
  const { scale } = state
  const step = clamp(dt, 0, .05)
  state.steering = approach(state.steering, vehicle.steered.length ? controls.steer : 0, 2.7 * step)
  const target = controls.brake || !ready ? 0 : (controls.throttle > 0 ? 320 : 190) * controls.throttle
  const acceleration = controls.brake ? 1150 : controls.throttle ? 300 : 125
  state.speed = approach(state.speed, target, acceleration * step)

  const poses = vehicle.steeringParts(state.steering)
  const contacts = vehicle.initial.map(c => poses.has(c.wheel.id) ? wheelContact(c.wheel, poses.get(c.wheel.id), forward) : c)
  let sum = 0
  let weight = 0
  // Minimize lateral motion at the actual wheel headings around the rear contact line.
  for (const c of contacts) {
    const lateral = new Vector3().crossVectors(up, c.heading)
    const tangent = new Vector3().crossVectors(up, horizontal(c.position.clone().sub(origin)).multiplyScalar(scale))
    const arm = lateral.dot(tangent)
    sum += arm * lateral.dot(forward)
    weight += arm * arm
  }
  const curvature = weight > 1 && vehicle.steered.length && Math.abs(sum / weight) > 1e-8 ? -sum / weight : 0
  let distance = state.speed * step
  let yawStep = curvature * distance
  const nextPosition = state.position.clone().addScaledVector(
    forward.clone().applyAxisAngle(up, state.yaw + yawStep / 2), distance)
  const nextYaw = (state.yaw + yawStep) % (2 * Math.PI)
  const support = terrain && terrainPose(terrain, origin, state, contacts, nextPosition, nextYaw)
  const blocked = Boolean(terrain && !support && distance)
  if (terrain && !support) {
    distance = yawStep = state.speed = 0
  } else {
    if (support) {
      if (distance) distance = Math.sign(distance) * Math.hypot(distance, support.height - state.position.y)
      nextPosition.y = support.height
      state.tilt.copy(support.tilt)
    }
    state.position.copy(nextPosition)
    state.yaw = nextYaw
  }
  const contactById = new Map(contacts.map(c => [c.wheel.id, c]))
  groups.forEach(({ plan, sample, contacts: members = [sample] }, index) => {
    const demands = members.map(member=>{
      const c=contactById.get(member.wheel.id)
      const tangent=new Vector3().crossVectors(up,horizontal(c.position.clone().sub(origin)).multiplyScalar(scale))
      const traveled=forward.clone().multiplyScalar(distance).addScaledVector(tangent,yawStep).dot(c.heading)
      const spin=plan.spins.get(c.wheel.id)
      const sign=Math.sign(vector(spin.axis).dot(new Vector3().crossVectors(up,member.heading)))
      return {id:c.wheel.id,spin,increment:traveled*sign/(c.wheel.radius*scale),radius:c.wheel.radius*scale}
    })
    state.splits??=vehicle.groups.map(({plan})=>plan.differential?{}:0)
    const advance=advanceDriveGroup(plan,state.turns[index],state.splits[index],demands)
    state.turns[index]=advance.turn;state.splits[index]=advance.split
    for (const part of rotationPoses(vehicle.parts, plan, state.turns[index],undefined,state.splits[index])??[]) {
      poses.set(part.id, carryPose(byId.get(part.id), part, poses.get(part.id)))
    }
  })

  return { poses: [...poses.values()], yaw: state.yaw, tilt: state.tilt, position: state.position, scale, blocked, radius: Math.abs(curvature) > 1e-6 ? 1 / Math.abs(curvature) : Infinity,
    speed: state.speed, distance }
}
