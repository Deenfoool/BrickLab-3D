import { Quaternion, Vector3 } from 'three'

const vector = value => new Vector3().fromArray(value)

export function jointBodies(ids, joints) {
  const byPart = new Map(Array.from(ids, id => [id, { ids: [id], edges: [] }]))
  for (const joint of joints) {
    if (!['fixed', 'locked'].includes(joint.motion)) continue
    const a = byPart.get(joint.a)
    const b = byPart.get(joint.b)
    if (a === b) continue
    for (const id of b.ids) {
      byPart.set(id, a)
      a.ids.push(id)
    }
  }
  const edges = []
  for (const joint of joints) {
    const a = byPart.get(joint.a)
    const b = byPart.get(joint.b)
    if (a === b) continue
    const line = joint.socketLine
    const start = vector(line.start)
    const axis = vector(line.axis)
    const same = a.edges.find(edge => edge.other(a) === b && edge.joint.motion === joint.motion &&
      Math.abs(edge.axis.dot(axis)) > .99999 && start.clone().sub(edge.start).cross(axis).length() < .02)
    if (same && joint.motion === 'continuous') continue
    const edge = { a, b, joint, start, axis, other: body => body === a ? b : a }
    a.edges.push(edge)
    b.edges.push(edge)
    edges.push(edge)
  }
  return { byPart, edges }
}

export function turnPose(start, axis, angle, destination = start) {
  const rotation = new Quaternion().setFromAxisAngle(axis, angle)
  return { rotation, translation: destination.clone().sub(start.clone().applyQuaternion(rotation)) }
}

export function movePose(part, transform) {
  return {
    ...part,
    position: vector(part.position).applyQuaternion(transform.rotation).add(transform.translation).toArray(),
    rotation: new Quaternion().fromArray(part.rotation).normalize().premultiply(transform.rotation).normalize().toArray(),
    ...(transform.scale && { previewScale: transform.scale }),
  }
}

export function mechanismPoses(parts, transforms) {
  return parts.flatMap(part => {
    const transform = transforms?.get(part.id)
    return transform ? [movePose(part, transform)] : []
  })
}

export function assignPose(transforms, body, transform) {
  for (const id of body.ids) transforms.set(id, transform)
}

const signedAngle = (a, b, axis) => Math.atan2(a.clone().cross(b).dot(axis), a.dot(b))
const planar = (point, axis) => point.clone().addScaledVector(axis, -point.dot(axis))

function planarLoop(base, crank, coupler, rocker, pinA, pinB, pinC, pinD) {
  const axis = pinA.axis
  const project = edge => planar(edge.start, axis)
  const a = project(pinA)
  const b = project(pinB)
  const c = project(pinC)
  const d = project(pinD)
  const input = b.clone().sub(a)
  const link = c.clone().sub(b)
  const output = c.clone().sub(d)
  const length = link.length()
  const radius = output.length()
  if (Math.min(input.length(), length, radius, a.distanceTo(d)) < .01) return null
  const initial = d.clone().sub(b)
  const branch = Math.sign(initial.clone().cross(link).dot(axis))
  if (!branch) return null

  return { base, crank, coupler, rocker, axis, edges: [pinA, pinB, pinC, pinD],
    solve(angle) {
      const nextB = input.clone().applyAxisAngle(axis, angle).add(a)
      const line = d.clone().sub(nextB)
      const distance = line.length()
      if (distance < .01 || distance > length + radius + 1e-6 || distance < Math.abs(length - radius) - 1e-6) return null
      const along = (length ** 2 - radius ** 2 + distance ** 2) / (2 * distance)
      const height = branch * Math.sqrt(Math.max(0, length ** 2 - along ** 2))
      line.divideScalar(distance)
      const nextC = nextB.clone().addScaledVector(line, along).addScaledVector(axis.clone().cross(line), height)
      const transforms = new Map()
      const pivotA = pinA.start
      const pivotB = pinB.start
      const pivotD = pinD.start
      assignPose(transforms, crank, turnPose(pivotA, axis, angle))
      assignPose(transforms, coupler, turnPose(pivotB, axis, signedAngle(link, nextC.clone().sub(nextB), axis),
        pivotB.clone().add(nextB.clone().sub(b))))
      assignPose(transforms, rocker, turnPose(pivotD, axis, signedAngle(output, nextC.clone().sub(d), axis)))
      return transforms
    },
  }
}

export function fourBars(graph) {
  const bodies = [...new Set(graph.byPart.values())]
  const order = new Map(bodies.map((body, i) => [body, i]))
  const seen = new Set()
  const result = []
  for (const base of bodies) {
    for (const first of base.edges) {
      if (first.joint.motion !== 'continuous') continue
      const crank = first.other(base)
      const parallel = edge => edge.joint.motion === 'continuous' && Math.abs(edge.axis.dot(first.axis)) > .99999
      const linkJoint = edge => edge.joint.motion === 'ball' || parallel(edge)
      for (const second of crank.edges) {
        if (second === first || !linkJoint(second)) continue
        const coupler = second.other(crank)
        if (coupler === base) continue
        for (const third of coupler.edges) {
          if (third === second || !linkJoint(third)) continue
          const rocker = third.other(coupler)
          if (rocker === crank || rocker === base) continue
          const fourth = rocker.edges.find(edge => parallel(edge) && edge.other(rocker) === base)
          if (!fourth) continue
          const key = [base, crank, coupler, rocker].map(body => order.get(body)).sort((a, b) => a - b).join(',')
          // A rigid, larger frame is the natural stationary reference when previewing a loop.
          if (seen.has(key) || [crank, coupler, rocker].some(body => body.ids.length > base.ids.length)) continue
          const loop = planarLoop(base, crank, coupler, rocker, first, second, third, fourth)
          if (loop) {
            result.push(loop)
            seen.add(key)
          }
        }
      }
    }
  }
  return result
}

function extendMoves(graph, transforms, anchors) {
  const queue = [...new Set([...transforms.keys()].map(id => graph.byPart.get(id)))]
  for (const body of queue) {
    const transform = transforms.get(body.ids[0])
    for (const edge of body.edges) {
      const next = edge.other(body)
      if (anchors.has(next) || transforms.has(next.ids[0]) || !['continuous', 'ball'].includes(edge.joint.motion)) continue
      assignPose(transforms, next, transform)
      queue.push(next)
    }
  }
  return transforms
}

// A steering arm may be the output of one linkage and the input of another.
// Re-solve each connected loop using its already-known pivot displacement.
// Never rigidly drag a second coupler through its stationary bearing.
function reverseLoop(loop){
  const [a,b,c,d]=loop.edges
  return planarLoop(loop.base,loop.rocker,loop.coupler,loop.crank,d,c,b,a)
}
function mergeLoopTransforms(target,source,anchors){
  if(!source)return false
  for(const [id,t] of source){
    if(anchors.has(id))return false
    const prior=target.get(id)
    if(prior&&(prior.translation.distanceTo(t.translation)>.0001||
        1-Math.abs(prior.rotation.dot(t.rotation))>1e-8))return false
    if(!prior)target.set(id,t)
  }
  return true
}
function propagateLinkedLoops(loops,transforms,solved,anchors){
  const active=new Set(solved),stationary=new Set([...active].map(loop=>loop.base))
  const fixedIds=new Set([...stationary].flatMap(body=>body.ids))
  // Each successful pass adds at least one loop. Do not iterate indefinitely.
  for(let pass=0;pass<loops.length;pass++){
    let changed=false
    for(const original of loops){
      if(active.has(original))continue
      if(original.base.ids.some(id=>transforms.has(id)))continue
      const crank=transforms.get(original.crank.ids[0])
      const rocker=transforms.get(original.rocker.ids[0])
      const coupler=transforms.get(original.coupler.ids[0])
      if(!crank&&!rocker&&!coupler)continue
      const loop=!crank&&rocker?reverseLoop(original):original
      if(!loop)return false
      const pose=transforms.get(loop.crank.ids[0])??coupler
      if(!pose)return false
      const start=loop.edges[0].start,point=loop.edges[1].start
      const rest=planar(point.clone().sub(start),loop.axis)
      const next=planar(transformedPoint(point,pose).sub(start),loop.axis)
      if(Math.abs(rest.length()-next.length())>.0001)return false
      const angle=signedAngle(rest,next,loop.axis)
      // Both the known transform and every other shared moving body must
      // agree with the new solution. No independent invented steering angle.
      for(const id of original.base.ids)fixedIds.add(id)
      if(!mergeLoopTransforms(transforms,loop.solve(angle),fixedIds))return false
      stationary.add(original.base);anchors.add(original.base)
      active.add(original);changed=true
    }
    if(!changed)break
  }
  return true
}

const maxAngle = Math.PI

function solveAt(loop, sampler, target) {
  if (!target) return loop.solve(0)
  for (const sign of [1, -1]) {
    let previous = 0
    let previousSample = 0
    for (let index = 1; index <= 48; index++) {
      const angle = index * maxAngle / 48 * sign
      const pose = loop.solve(angle)
      if (!pose) break
      const sample = sampler(pose)
      if (!Number.isFinite(sample) || sample * target <= 0 || Math.abs(sample) < Math.abs(previousSample)) break
      if (Math.abs(sample) >= Math.abs(target)) {
        let low = previous
        let high = angle
        for (let step = 0; step < 20; step++) {
          const mid = (low + high) / 2
          const next = sampler(loop.solve(mid))
          if (Math.abs(next) < Math.abs(target)) low = mid
          else high = mid
        }
        return loop.solve((low + high) / 2)
      }
      previous = angle
      previousSample = sample
    }
  }
  return null
}

export function rackMesh(rack, gears) {
  for (const gear of gears) {
    const axis = vector(gear.axis)
    if (Math.abs(axis.dot(rack.axis)) > 1e-4 || Math.abs(axis.dot(rack.normal)) > 1e-4 ||
        Math.abs(2 * Math.PI * gear.radius / gear.teeth - rack.pitch) > .22) continue
    const delta = vector(gear.center).sub(rack.start)
    if (Math.abs(delta.dot(axis)) >= (rack.width + gear.width) / 2 ||
        Math.abs(delta.dot(rack.axis)) >= rack.length / 2 ||
        Math.abs(delta.dot(rack.normal) - gear.radius) > .6) continue
    return { gear, along: delta.dot(rack.axis), direction: Math.sign(axis.cross(rack.normal).negate().dot(rack.axis)) }
  }
  return null
}

// A shared rotary transmission may drive multiple distinct steering loops.
// Solve all directly driven loops at the same input angle, then propagate
// attached bodies once. Conflicting transforms or joint constraints reject
// the whole pose rather than silently steering only the first axle.
function coupledLinkageDrive(selected,graph,loops,racks,gears,rotation){
 if(!rotation?.ok||!rotation.spins)return null
 const deferred=Boolean(rotation.deferredJoints?.length)
 // Cross-joint poses and track translation need their own closed solver.
 if(deferred&&(rotation.cardans?.size||rotation.tracks?.length))return null
 const driven=[]
 for(const loop of loops){
  const rack=racks.find(r=>graph.byPart.get(r.part)===loop.coupler)
  const mesh=rack&&rackMesh(rack,gears)
  const spin=mesh&&rotation.spins.get(mesh.gear.part)
  const travel=rack&& (transforms=>transformedPoint(rack.start,transforms.get(rack.part)).sub(rack.start).dot(rack.axis))
  if(spin){
   const gain=vector(spin.axis).dot(vector(mesh.gear.axis))*mesh.direction*mesh.gear.radius
   driven.push({loop,original:loop,solve:angle=>{
    const distance=gain*(spin.angleAt?spin.angleAt(angle):spin.ratio*angle)
    const transforms=solveAt(loop,travel,distance)
    return transforms&&Math.abs(mesh.along-travel(transforms))<rack.length/2?transforms:null
   }})
   continue
  }
  // Rotary crank is driven directly through a coaxial shaft or gear.
  const findRotor=candidate=>{
    const pivot=candidate.edges[0].start
    return candidate.crank.ids.map(id=>rotation.spins.get(id)).find(s=>s&&
      Math.abs(vector(s.axis).dot(candidate.axis))>.99999&&vector(s.start).sub(pivot).cross(candidate.axis).length()<.02)
  }
  let oriented=loop,rotor=findRotor(loop)
  if(!rotor){const reversed=reverseLoop(loop);if(reversed){oriented=reversed;rotor=findRotor(reversed)}}
  if(!rotor)continue
  const sign=Math.sign(vector(rotor.axis).dot(oriented.axis))
  driven.push({loop:oriented,original:loop,solve:angle=>oriented.solve(sign*(rotor.angleAt?rotor.angleAt(angle):angle*rotor.ratio)),direct:true})
 }
 // Keep the established single-rack path intact. A single remote crank
 // driven by a transmission is also supported.
 if(!driven.length||(!deferred&&driven.length<2&&!(driven[0].direct&&graph.byPart.get(selected)!==driven[0].loop.crank)))return null
 const anchors=new Set([...driven.map(d=>d.loop.base),...[...rotation.spins.keys()].map(id=>graph.byPart.get(id))])
 const bases=new Set(driven.flatMap(d=>d.loop.base.ids))
 return {kind:'linkage',rotation,rotationAngle:angle=>angle,range:[-180,180],coupledLoops:driven.length,
  solve(angle){
   const transforms=new Map()
   for(const d of driven){
    const solved=d.solve(angle);if(!solved)return null
    for(const [id,t] of solved){
     if(bases.has(id))return null
     const previous=transforms.get(id)
     if(previous&&(previous.translation.distanceTo(t.translation)>.0001||1-Math.abs(previous.rotation.dot(t.rotation))>1e-8))return null
     if(!previous)transforms.set(id,t)
    }
   }
   const localAnchors=new Set(anchors)
   if(!propagateLinkedLoops(loops,transforms,driven.map(d=>d.original),localAnchors))return null
   extendMoves(graph,transforms,localAnchors)
   // Do not override another driven body's real rotation by a conflicting
   // four-bar transform. Check the motion at its actual axis/pivot.
   const combined=new Map(transforms)
   for(const [id,s] of rotation.spins){
    const expected=turnPose(vector(s.start),vector(s.axis),s.angleAt?s.angleAt(angle):s.ratio*angle)
    const actual=transforms.get(id)
    if(actual&&(expected.translation.distanceTo(actual.translation)>.02||1-Math.abs(expected.rotation.dot(actual.rotation))>1e-6))return null
    if(deferred&&bases.has(id)&&(expected.translation.length()>.02||1-Math.abs(expected.rotation.w)>1e-6))return null
    if(!actual)combined.set(id,expected)
   }
   // A deferred rotational candidate is accepted ONLY when the actual
   // combined gear/linkage pose preserves the full original joint graph.
   return preservesJoints(graph,deferred?combined:transforms)?transforms:null
  }
 }
}

// A rack may be assembled from several locked pieces, while its two
// steering knuckles are mounted to different pieces of the chassis.
// Hold the connected stationary support component fixed during steering;
// never require both kingpins to be on one rigid catalog part.
function splitFrameRackDrive(selected,graph,racks,gears,rotation,rotateGear){
 for(const rack of racks){
  const mesh=rackMesh(rack,gears)
  if(!mesh)continue
  const coupler=graph.byPart.get(rack.part)
  const selectedBody=graph.byPart.get(selected)
  const spin=rotation?.ok&&rotation.spins?.get(mesh.gear.part)
  const direct=selectedBody===coupler
  if(!spin&&!direct)continue
  const drive=spin?rotation:rotateGear?.(mesh.gear.part)
  const pinion=drive?.ok&&drive.spins?.get(mesh.gear.part)
  if(!pinion||drive.cardans?.size||drive.tracks?.length)continue
  const gain=vector(pinion.axis).dot(vector(mesh.gear.axis))*mesh.direction*mesh.gear.radius
  if(Math.abs(gain)<1e-6||(!spin&&(pinion.angleAt||!pinion.ratio)))continue
  const rotary=new Set([...drive.spins.keys()].map(id=>graph.byPart.get(id)))
  if(rotary.has(coupler))continue
  const hinges=coupler.edges.filter(e=>e.joint.motion==='continuous'&&
    Math.abs(e.axis.dot(rack.axis))<1e-4&&Math.abs(e.axis.dot(rack.normal))>.99999)
  // Two independent wheel arms, not a rack with a single dangling joint.
  if(hinges.length!==2)continue
  const [b,c]=hinges,crank=b.other(coupler),rocker=c.other(coupler)
  if(crank===rocker||rotary.has(crank)||rotary.has(rocker))continue
  const moving=new Set([coupler,crank,rocker,...rotary])
  const supports=(body,hinge)=>body.edges.filter(e=>e!==hinge&&
    e.joint.motion==='continuous'&&!moving.has(e.other(body))&&
    Math.abs(e.axis.dot(hinge.axis))>.99999&&
    e.start.clone().sub(hinge.start).cross(hinge.axis).length()>1)
  const candidates=[]
  for(const a of supports(crank,b))for(const d of supports(rocker,c)){
   if(Math.abs(a.axis.dot(d.axis))<.99999)continue
   const left=a.other(crank),right=d.other(rocker)
   if(left===right)continue // ordinary four-bar already handles this case
   const stationary=new Set([left]),queue=[left]
   for(const body of queue)for(const edge of body.edges){
    const next=edge.other(body)
    if(moving.has(next)||stationary.has(next)||!['continuous','ball'].includes(edge.joint.motion))continue
    stationary.add(next);queue.push(next)
   }
   if(!stationary.has(right))continue
   const gearBody=graph.byPart.get(mesh.gear.part)
   // The driven gear train needs a bearing on the same stationary frame.
   if(![...rotary].some(body=>body.edges.some(e=>e.joint.motion==='continuous'&&stationary.has(e.other(body)))))continue
   if(!gearBody||stationary.has(gearBody))continue
   const loop=planarLoop(left,crank,coupler,rocker,a,b,c,d)
   if(!loop)continue
   if(candidates.some(x=>x.a.start.clone().sub(a.start).cross(a.axis).length()<.02&&
      x.d.start.clone().sub(d.start).cross(d.axis).length()<.02))continue
   candidates.push({a,d,loop,stationary})
  }
  if(candidates.length!==1)continue
  const {loop,stationary}=candidates[0],anchors=new Set([...stationary,...rotary])
  const travel=t=>transformedPoint(rack.start,t.get(rack.part)).sub(rack.start).dot(rack.axis)
  const rotationAngle=(angle,t)=>spin?angle:travel(t)/(gain*pinion.ratio)
  const motion={kind:'linkage',rotation:drive,rotationAngle,unit:spin?undefined:'linear',
   range:spin?[-180,180]:[-rack.length/2,rack.length/2],
   solve(angle){
    const target=spin?gain*(pinion.angleAt?pinion.angleAt(angle):pinion.ratio*angle):angle
    const transforms=solveAt(loop,travel,target)
    if(!transforms)return null
    extendMoves(graph,transforms,anchors)
    const t=transforms.get(rack.part)
    const displaced={...rack,start:transformedPoint(rack.start,t),axis:rack.axis.clone().applyQuaternion(t.rotation),
      normal:rack.normal.clone().applyQuaternion(t.rotation)}
    // Contact must remain on the teeth, including the actual moving rack
    // orientation and axial overlap with the pinion.
    if(!rackMesh(displaced,[mesh.gear]))return null
    const combined=new Map(transforms),input=rotationAngle(angle,transforms)
    for(const [id,s] of drive.spins){
     const expected=turnPose(vector(s.start),vector(s.axis),s.angleAt?s.angleAt(input):s.ratio*input)
     const actual=combined.get(id)
     if(actual&&(expected.translation.distanceTo(actual.translation)>.02||1-Math.abs(expected.rotation.dot(actual.rotation))>1e-6))return null
     combined.set(id,expected)
    }
    return preservesJoints(graph,combined)?transforms:null
   }
  }
  if(motion.solve(0)&&(motion.solve(spin?.ratio? .025:.25)||motion.solve(spin?.ratio?-.025:-.25)))return motion
 }
 return null
}

export function linkageDrive(selected, graph, racks, gears, rotation, rotateGear) {
  const split=splitFrameRackDrive(selected,graph,racks,gears,rotation,rotateGear)
  if(split)return split
  const body = graph.byPart.get(selected),loops=fourBars(graph)
  const coupled=coupledLinkageDrive(selected,graph,loops,racks,gears,rotation)
  if(coupled)return coupled
  if(rotation?.deferredJoints?.length)return null
  for (const loop of loops) {
    const rack = racks.find(entry => graph.byPart.get(entry.part) === loop.coupler)
    const mesh = rack && rackMesh(rack, gears)
    const spin = mesh && rotation?.ok && rotation.spins.get(mesh.gear.part)
    const drivesLoop = [loop.crank, loop.rocker, loop.coupler].includes(body)
    if (!spin && !drivesLoop) continue
    const rackInput = !spin && rack && body === loop.coupler
    const reverse = mesh && !spin && rotateGear?.(mesh.gear.part)
    const drive = spin ? rotation : reverse?.ok ? reverse : null
    const rackTravel = rack && (transforms => transformedPoint(rack.start, transforms.get(rack.part)).sub(rack.start).dot(rack.axis))
    const travelPerRadian = (line, ratio) =>
      vector(line.axis).dot(vector(mesh.gear.axis)) * ratio * mesh.direction * mesh.gear.radius
    let sample
    let input = angle => angle
    if (spin || rackInput) {
      sample = rackTravel
      if (spin) input = angle => travelPerRadian(spin, spin.angleAt ? spin.angleAt(angle) : spin.ratio * angle)
    } else if (body === loop.rocker) {
      const reference = new Vector3(1, 0, 0)
      if (Math.abs(reference.dot(loop.axis)) > .9) reference.set(0, 1, 0)
      reference.copy(planar(reference, loop.axis))
      sample = transforms => signedAngle(reference, reference.clone().applyQuaternion(transforms.get(selected).rotation), loop.axis)
    }
    const span = rackInput ? rack.length / 2 : 180
    const rotationAngle = spin ? angle => angle : drive && ((angle, transforms) => {
      const driver = drive.spins.get(mesh.gear.part)
      return rackTravel(transforms) / travelPerRadian(driver, driver.ratio)
    })
    return { kind: 'linkage', rotation: drive, rotationAngle, unit: rackInput ? 'linear' : undefined, range: [-span, span],
      solve(angle) {
        const target = input(angle)
        const transforms = sample ? solveAt(loop, sample, target) : loop.solve(target)
        if (!transforms || (mesh && Math.abs(mesh.along - rackTravel(transforms)) >= rack.length / 2)) return null
        const anchors=new Set([loop.base,...(drive?[...drive.spins.keys()].map(id=>graph.byPart.get(id)):[])])
        if(!propagateLinkedLoops(loops,transforms,[loop],anchors))return null
        extendMoves(graph,transforms,anchors)
        return preservesJoints(graph, transforms) ? transforms : null
      },
    }
  }
  return null
}

const identity = () => ({ rotation: new Quaternion(), translation: new Vector3() })
const transformedPoint = (point, transform) => transform
  ? point.clone().applyQuaternion(transform.rotation).add(transform.translation) : point.clone()

function damperTransforms(edge, coil, transforms) {
  const { joint } = edge
  const initialRod = vector(joint.shaftLine.start)
  const initialCylinder = vector(joint.socketLine.start)
  const rod = transformedPoint(initialRod, transforms.get(edge.a.ids[0]))
  const cylinder = transformedPoint(initialCylinder, transforms.get(edge.b.ids[0]))
  const before = initialRod.clone().sub(initialCylinder)
  const after = rod.clone().sub(cylinder)
  const separation = after.length()
  const [min, max] = joint.stroke
  if (separation < min - 1e-6 || separation > max + 1e-6) return false
  const rotation = new Quaternion().setFromUnitVectors(before.normalize(), after.normalize())
  const poseFrom = (start, end) => ({ rotation, translation: end.clone().sub(start.clone().applyQuaternion(rotation)) })
  assignPose(transforms, edge.a, poseFrom(initialRod, rod))
  assignPose(transforms, edge.b, poseFrom(initialCylinder, cylinder))
  if (coil) {
    const start = coil.start
    const initialLength = vector(joint.springSeat).sub(start).dot(before)
    const length = initialLength + separation - initialRod.distanceTo(initialCylinder)
    const meshLength = coil.joint.restLength ?? initialLength
    if (meshLength < .01 || length < .01) return false
    const next = transformedPoint(start, transforms.get(edge.b.ids[0]))
    assignPose(transforms, coil.other(edge.b), { ...poseFrom(start, next), scale: [1, length / meshLength, 1] })
  }
  return true
}

function preservesJoints(graph, transforms) {
  for (const edge of graph.edges) {
    const a = transforms.get(edge.a.ids[0])
    const b = transforms.get(edge.b.ids[0])
    if (a === b) continue
    const pointA = transformedPoint(edge.start, a)
    const pointB = transformedPoint(edge.start, b)
    const movedAxis = transform => transform ? edge.axis.clone().applyQuaternion(transform.rotation) : edge.axis
    if (edge.joint.motion === 'slider') {
      const male = transformedPoint(vector(edge.joint.shaftLine.start), a)
      const offset = male.sub(pointB)
      const axis = movedAxis(b)
      const amount = offset.dot(axis)
      if (offset.cross(axis).length() > .02 || amount < edge.joint.stroke[0] - .02 || amount > edge.joint.stroke[1] + .02 ||
          movedAxis(a).dot(axis) < .99999) return false
    } else if (edge.joint.motion === 'spring') {
      if (pointA.distanceTo(pointB) > .02) return false
    } else if (edge.joint.motion === 'ball') {
      if (pointA.distanceTo(pointB) > .02) return false
    } else if (edge.joint.motion === 'continuous') {
      const axis = movedAxis(a)
      if (Math.abs(axis.dot(movedAxis(b))) < .99999 || pointA.clone().sub(pointB).length() > .02) return false
    } else {
      return false
    }
  }
  return true
}

const angularJoint = edge => ['continuous', 'ball'].includes(edge.joint.motion)

function damperMount(body, damper) {
  const edge = body.edges.find(angularJoint)
  if (!edge) return null
  const pin = edge.other(body)
  const support = pin.edges.find(next => next !== edge && angularJoint(next) &&
    Math.abs(next.axis.dot(edge.axis)) > .99999 && next.start.clone().sub(edge.start).cross(edge.axis).length() < .02)
  return { body: support ? support.other(pin) : pin, pin: support ? pin : null, damper }
}

export function suspensionDrive(selected, graph) {
  const driver = graph.byPart.get(selected)
  const dampers = graph.edges.filter(edge => edge.joint.motion === 'slider')
  let best
  for (const damper of dampers) {
    const coil = damper.b.edges.find(edge => edge.joint.motion === 'spring')
    const rod = damperMount(damper.a, damper)
    const cylinder = damperMount(damper.b, damper)
    const internal = [damper.a, damper.b, coil?.other(damper.b)]
    const inside = internal.includes(driver)
    if (!rod && !cylinder && inside) {
      const { joint } = damper
      const original = damper.start.distanceTo(vector(joint.shaftLine.start))
      return { kind: 'suspension', unit: 'linear', exactRange: true, range: [joint.stroke[0] - original, joint.stroke[1] - original],
        solve(distance) {
          const transforms = new Map()
          assignPose(transforms, damper.a, { ...identity(), translation: damper.axis.clone().multiplyScalar(distance) })
          return damperTransforms(damper, coil, transforms) ? transforms : null
        },
      }
    }
    if (!rod || !cylinder || rod.body === cylinder.body) continue
    const sides = [cylinder, rod]
    for (let index = 0; index < sides.length; index++) {
      const movingMount = sides[index]
      const fixedMount = sides[1 - index]
      if (!inside && driver !== movingMount.body) continue
      for (const pivot of movingMount.body.edges) {
        if (pivot.joint.motion !== 'continuous') continue
        const base = pivot.other(movingMount.body)
        const mountBody = movingMount === rod ? damper.a : damper.b
        const mountPoint = vector(movingMount === rod ? damper.joint.shaftLine.start : damper.joint.socketLine.start)
        if (internal.includes(base) || base === movingMount.pin || mountPoint.clone().sub(pivot.start).cross(pivot.axis).length() < 1) continue
        const mountedAxis = mountBody.edges.find(angularJoint).axis
        if (Math.abs(mountedAxis.dot(pivot.axis)) < .99999) continue
        const stationary = new Set([base, fixedMount.body, fixedMount.pin, ...internal])
        const solve = angle => {
          const transforms = new Map()
          const swing = turnPose(pivot.start, pivot.axis, angle)
          assignPose(transforms, movingMount.body, swing)
          if (movingMount.pin) assignPose(transforms, movingMount.pin, swing)
          extendMoves(graph, transforms, stationary)
          const before = transformedPoint(mountPoint, transforms.get(movingMount.body.ids[0]))
          const move = { ...identity(), translation: before.sub(mountPoint) }
          assignPose(transforms, mountBody, move)
          for (const other of dampers) {
            if (other === damper) continue
            const otherCoil = other.b.edges.find(edge => edge.joint.motion === 'spring')
            for (const body of [other.a, other.b]) {
              const mount = damperMount(body, other)
              const support = mount && transforms.get(mount.body.ids[0])
              if (support) assignPose(transforms, body, support)
            }
            if ((transforms.has(other.a.ids[0]) || transforms.has(other.b.ids[0])) &&
                !damperTransforms(other, otherCoil, transforms)) return null
          }
          return damperTransforms(damper, coil, transforms) && preservesJoints(graph, transforms) ? transforms : null
        }
        const sample = solve(.025) ?? solve(-.025)
        if (!sample || (best && best.size <= sample.size)) continue
        best = { kind: 'suspension', range: [-90, 90], solve, size: sample.size }
      }
    }
  }
  return best ?? null
}

export function articulationDrive(selected, graph, sphericalOnly = false) {
  const driver = graph.byPart.get(selected)
  for (const edge of driver.edges) {
    if (!angularJoint(edge) || (sphericalOnly && edge.joint.motion !== 'ball')) continue
    const fixed = edge.other(driver)
    const rotating = new Set([driver])
    const bodies = [driver]
    for (const body of bodies) {
      for (const link of body.edges) {
        const next = link.other(body)
        if (link === edge || rotating.has(next)) continue
        rotating.add(next)
        bodies.push(next)
      }
    }
    if (rotating.has(fixed)) continue
    const spherical = edge.joint.motion === 'ball'
    const axes = spherical ? [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)] : [edge.axis]
    return { kind: 'articulation', range: [-180, 180], exactRange: true, spherical,
      solve(angle, selectedAxis = 1) {
        const axis = axes[spherical ? selectedAxis : 0]
        const transforms = new Map()
        const transform = turnPose(edge.start, axis, angle)
        for (const body of bodies) assignPose(transforms, body, transform)
        return transforms
      },
    }
  }
  return null
}

// Limit preview to the connected interval around the assembled pose.
export function motionRange(motion) {
  if (motion.exactRange || !motion.solve) return motion.range
  const units = motion.unit === 'linear' ? 1 : Math.PI / 180
  return motion.range.map(limit => {
    let valid = 0
    let blocked
    for (let step = 1; step <= 16; step++) {
      const candidate = limit * step / 16
      if (!motion.solve(candidate * units)) {
        blocked = candidate
        break
      }
      valid = candidate
    }
    if (blocked === undefined) return limit
    for (let step = 0; step < 12; step++) {
      const mid = (valid + blocked) / 2
      if (motion.solve(mid * units)) valid = mid
      else blocked = mid
    }
    return Math.trunc(valid * 10) / 10
  })
}
