import { dot, isVector, length, scale, subtract, unit } from './vector.js'

const AXIS_TOLERANCE = 0.01
const DISTANCE_TOLERANCE = 0.5
const MODULE_TOLERANCE = 0.001

// Kinebrick and Sim Studio both detect spur meshes from axis, width and pitch geometry.
// The ratio here is signed in the two supplied local axis conventions.
export function evaluateSpurMesh(a, b) {
  if(a.bevelFace||b.bevelFace)return {ok:false,reason:'single-bevel-profile'}
  const axisA = unit(a.axis)
  const axisB = unit(b.axis)
  if (!axisA || !axisB || !isVector(a.center) || !isVector(b.center)) {
    return { ok: false, reason: 'invalid-gear-pose' }
  }
  if (![a, b].every(gear => Number.isSafeInteger(gear.teeth) && gear.teeth > 0 &&
      Number.isFinite(gear.radius) && gear.radius > 0 && Number.isFinite(gear.width) && gear.width > 0)) {
    return { ok: false, reason: 'invalid-gear-profile' }
  }
  if (Math.abs(2 * a.radius / a.teeth - 2 * b.radius / b.teeth) > MODULE_TOLERANCE) {
    return { ok: false, reason: 'tooth-pitch' }
  }
  const alignment = dot(axisA, axisB)
  if (1 - Math.abs(alignment) > AXIS_TOLERANCE ** 2 / 2) {
    return { ok: false, reason: 'non-parallel-axes' }
  }
  const centerDelta = subtract(b.center, a.center)
  const axial = dot(centerDelta, axisA)
  const widthOverlap = Math.min(a.width / 2, axial + b.width / 2) -
    Math.max(-a.width / 2, axial - b.width / 2)
  if (widthOverlap <= 0) return { ok: false, reason: 'no-tooth-overlap' }
  const distance = length(subtract(centerDelta, scale(axisA, axial)))
  const clearance = distance - a.radius - b.radius
  if (clearance < -DISTANCE_TOLERANCE) return { ok: false, reason: 'pitch-distance' }
  if (clearance > DISTANCE_TOLERANCE) {
    if (!a.pressureAngle || a.pressureAngle !== b.pressureAngle) return { ok: false, reason: 'pitch-distance' }
    // Approximate standard full-depth involute teeth. Require at least one pair in contact throughout a turn.
    const module = 2 * a.radius / a.teeth
    const cosine = Math.cos(a.pressureAngle)
    const flank = gear => Math.sqrt((gear.radius + module) ** 2 - (gear.radius * cosine) ** 2)
    const tangent = Math.sqrt(distance ** 2 - ((a.radius + b.radius) * cosine) ** 2)
    if (flank(a) + flank(b) - tangent < Math.PI * module * cosine) return { ok: false, reason: 'pitch-distance' }
  }
  return { ok: true, ratio: -Math.sign(alignment) * a.teeth / b.teeth }
}

// Orthogonal, intersecting axes with two opposed conical pitch surfaces.
export function evaluateBevelMesh(a,b){
  const u=unit(a.axis),v=unit(b.axis)
  if(!u||!v||!isVector(a.center)||!isVector(b.center))return {ok:false,reason:'invalid-gear-pose'}
  if(![a,b].every(g=>[1,-1].includes(g.bevelFace)&&Number.isSafeInteger(g.teeth)&&g.teeth>0&&Number.isFinite(g.radius)&&g.radius>0))return {ok:false,reason:'unsupported-bevel-profile'}
  if(Math.abs(2*a.radius/a.teeth-2*b.radius/b.teeth)>MODULE_TOLERANCE)return {ok:false,reason:'tooth-pitch'}
  const alignment=dot(u,v)
  if(Math.abs(alignment)>.025)return {ok:false,reason:'non-orthogonal-bevel-axes'}
  const d=subtract(b.center,a.center),du=dot(d,u),dv=dot(d,v),den=1-alignment*alignment
  const t=(du-alignment*dv)/den, q=(alignment*du-dv)/den
  const gap=length(subtract(subtract(d,scale(u,t)),scale(v,-q)))
  if(gap>.75)return {ok:false,reason:'skew-bevel-axes'}
  if(t*a.bevelFace<=0||q*b.bevelFace<=0)return {ok:false,reason:'opposed-bevel-faces'}
  if(Math.abs(Math.abs(t)-b.radius)>1.75||Math.abs(Math.abs(q)-a.radius)>1.75)return {ok:false,reason:'bevel-pitch-distance'}
  return {ok:true,ratio:-a.bevelFace*b.bevelFace*a.teeth/b.teeth,kind:'bevel'}
}
// A double bevel pinion offers two tooth faces. The working face datum is
// 5 LDU toward the common axis intersection, rather than its mid-plane.
// Retain ordinary parallel spur engagement for the same pinion.
export function evaluateCrownMesh(crown,pinion){
 if(!crown.crown)return {ok:false,reason:'unsupported-crown-pinion'}
 if(!pinion.doubleBevel){
  if(pinion.bevelFace&&pinion.teeth===12){const result=evaluateBevelMesh(crown,pinion);return result.ok?{...result,kind:'crown-bevel'}:result}
  return {ok:false,reason:'unsupported-crown-pinion'}
 }
 const u=unit(crown.axis),v=unit(pinion.axis)
 if(!u||!v||!isVector(crown.center)||!isVector(pinion.center))return {ok:false,reason:'invalid-gear-pose'}
 const alignment=dot(u,v),d=subtract(pinion.center,crown.center)
 if(Math.abs(alignment)>.025)return {ok:false,reason:'non-orthogonal-bevel-axes'}
 const face=Math.sign(alignment*dot(d,u)-dot(d,v))
 if(!face)return {ok:false,reason:'ambiguous-pinion-face'}
 const center=pinion.center.map((x,i)=>x+5*face*v[i])
 const result=evaluateBevelMesh(crown,{...pinion,center,bevelFace:face})
 return result.ok?{...result,kind:'crown-bevel'}:result
}
export function evaluateGearMesh(a,b){
  if(a.crown||b.crown){
    if(a.crown&&b.crown)return {ok:false,reason:'unsupported-crown-pinion'}
    if(a.crown)return evaluateCrownMesh(a,b)
    const result=evaluateCrownMesh(b,a)
    return result.ok?{...result,ratio:1/result.ratio}:result
  }
  return a.bevelFace||b.bevelFace?evaluateBevelMesh(a,b):evaluateSpurMesh(a,b)
}
