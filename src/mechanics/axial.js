// Section matching follows Kinebrick fits.ts. The supported motion combinations
// follow Sim Studio's connector modes. See docs/upstream.md.
const EPSILON = 1e-6
const RADIUS_TOLERANCE = 0.05
const MIN_ENGAGEMENT = 1
// Studio's rounded transforms can place a collar a few thousandths of an
// LDU past an exact section boundary. Only validate such existing seats at
// a nearby, independently valid nominal breakpoint. Never relax insertion.
const SEATED_BOUNDARY_TOLERANCE = .005

const MOTION = {
  'axle:bearing': { rotation: 'continuous', translation: true },
  'axle:key': { rotation: 'locked', translation: true },
  'axle:blind-key': { rotation: 'locked', translation: true },
  'axle:bush': { rotation: 'locked', translation: false },
  'pin:bearing': { rotation: 'continuous', translation: false },
  'friction-pin:bearing': { rotation: 'continuous', translation: false, friction: true },
  'hinge-pin:detent-hinge': { rotation: 'detented' },
  'stud:anti-stud': { rotation: 'fixed', seat: true },
  'stud:bearing': { rotation: 'continuous', seat: true },
  'axle-pin:bearing': { rotation: 'continuous' },
  'friction-axle-pin:bearing': { rotation: 'continuous', friction: true },
  'axle-pin:key': { rotation: 'locked' },
  'friction-axle-pin:key': { rotation: 'locked' },
  'axle-pin:blind-key': { rotation: 'locked' },
  'friction-axle-pin:blind-key': { rotation: 'locked' },
  'axle-pin:bush': { rotation: 'locked' },
  'friction-axle-pin:bush': { rotation: 'locked' },
  'duplo-axle:duplo-key': { rotation: 'locked', translation: true },
  'duplo-axle:duplo-bearing': { rotation: 'continuous', translation: true },
  'duplo-pin:duplo-bearing': { rotation: 'continuous' },
  'duplo-stud:duplo-anti-stud': { rotation: 'fixed', seat: true },
  'stud-pin:hollow-stud': { rotation: 'fixed', seat: true },
  'rod:hollow-stud': { rotation: 'continuous', translation: true },
  'wheel-spindle:wheel-bearing': { rotation: 'continuous' },
  'wheel-spindle:rod-bore': { rotation: 'continuous' },
  'rod:wheel-bearing': { rotation: 'continuous' },
  'labeled-pin:labeled-bore': { rotation: 'continuous', group: true },
  'rod:rod-bore': { rotation: 'continuous', translation: true },
  // The central valley and the two adjacent valleys in the ridged guide are spaced 10 LDU apart.
  'selector-spline:selector-guide': { rotation: 'locked', group: true, axialRange: [-10, 10] },
}

export function connectionMode(male, female) {
  if (male?.gender !== 'M' || female?.gender !== 'F') return undefined
  if (male.role === 'rim-seat' && female.role === 'tyre-seat') {
    const mate = male.mates?.[female.design]
    return mate && { rotation: 'locked', rimSeat: mate }
  }
  const family = `${male.role}:${female.role}`
  // 89678's stud-side bore also accepts the 4 LDU underside plate pin.
  // Share the existing bore occupancy; never allow insertion at the axle end.
  if(family==='stud-pin:rod-bore'&&female.studEnd==='end'&&male.sections.length===1&&male.sections[0].shape==='R'&&male.sections[0].radius===4&&male.sections[0].length===4)return {rotation:'fixed',seat:true,studEnd:'end'}
  if(family==='axle:rod-bore'&&male.flexible&&male.flexTipRanges&&female.sections.every(s=>s.shape==='R'&&s.radius===4))return {rotation:'continuous',translation:true}
  if(family==='rod:key'&&male.satelliteSupport&&female.satelliteBore)return {rotation:'continuous',satelliteSupport:true}
  if (family === 'cam-follower:bearing' && male.follower && female.openings?.length===2 &&
      female.sections.length===3 && female.sections.every((s,i)=>s.shape==='R'&&s.radius===[8,6,8][i]&&s.length===[2,16,2][i])) {
    return { rotation:'cam-slider', followerGuide:true }
  }
  if (female.actuatorInput && ['axle','axle-pin','friction-axle-pin'].includes(male.role)) return { rotation:'continuous', translation:male.role==='axle', inputScrew:true }
  if (male.group && male.group === female.group) {
    if (family === 'torque-clutch-inner:torque-clutch-outer') {
      // Provisional simulation value in N·m until the physical part is measured.
      return { rotation: 'locked', anchor: 'pivot', orientation: 1, torqueLimit: .09 }
    }
    if (family === 'actuator-housing:actuator-mount') return { rotation:'fixed', anchor:'keyed', orientation:1 }
    if (family === 'turntable-top:turntable-base') return { rotation: 'continuous', anchor: 'pivot', orientation: 1 }
    if (family === 'shift-tip:shift-groove') return { rotation: 'continuous', anchor: 'pivot' }
    if (family === 'piston:damper-cylinder') return { rotation: 'slider', anchor: 'slide', stroke: female.stroke }
    if (family === 'coil:coil-seat') return { rotation: 'spring', anchor: 'pivot' }
  }
  if (family === 'clutch-driver:clutch-face' &&
      (Math.abs(male.sections[0].radius - female.sections[0].radius) <= RADIUS_TOLERANCE ||
        ((male.extension || female.extension) && Math.min(male.sections[0].radius, female.sections[0].radius) === 12 &&
         Math.max(male.sections[0].radius, female.sections[0].radius) === 13))) {
    return { rotation: 'locked', clutch: true }
  }
  if (family === 'rod:tube-end' && male.pneumatic) return { rotation: 'fixed', tube: true }
  if (family === 'ball:ball-socket' && male.group === female.group &&
      Math.abs(male.sections[0].radius - female.sections[0].radius) <= RADIUS_TOLERANCE) {
    return { rotation: 'ball', anchor: 'sphere' }
  }
  if (family === 'pivot:clip' && male.group === female.group &&
      Math.abs(male.sections[0].radius - female.sections[0].radius) <= RADIUS_TOLERANCE &&
      Math.abs(portLength(male) - portLength(female)) <= .05) {
    return { rotation: 'continuous', anchor: 'pivot' }
  }
  if (family === 'plug:receptacle' && male.group && male.group === female.group) {
    if (/^assembly:.*:(?:fake-)?spring-[01]$/.test(male.group)) return { rotation: 'spring', anchor: 'keyed' }
    const coupled = male.group === 'techWhlCon1' || male.group.endsWith(':differential-ring')
    return { rotation: coupled ? 'locked' : 'fixed', anchor: 'keyed' }
  }
  const mode = MOTION[family]
  if (mode?.group && (!male.group || male.group !== female.group)) return undefined
  return mode
}

export const overlap = (a, b) => Math.min(a[1], b[1]) - Math.max(a[0], b[0])

function profile(port, origin = 0, direction = 1) {
  let start = origin
  return port.sections.map(section => {
    const end = start + direction * section.length
    const interval = direction > 0 ? [start, end] : [end, start]
    start = end
    return { ...section, interval }
  })
}

export const portLength = port => port.sections.reduce((sum, section) => sum + section.length, 0)
export const centeredOffset = (male, female, direction) => (portLength(female) - direction * portLength(male)) / 2

function sectionFit(male, female) {
  // A compliant pin lip can deflect through the normal pin bore.
  if (male.shape === 'L' && female.shape === 'R' &&
      male.radius <= female.radius + 0.5) return 'clear'
  // A wider round counterbore may clear a shaft without supporting it.
  const different = male.radius - female.radius
  if (male.shape === 'K' && female.shape === 'K' && Math.abs(different) <= RADIUS_TOLERANCE) return 'contact'
  if (different > RADIUS_TOLERANCE) return 'blocked'
  if (female.shape === 'S' && different < -RADIUS_TOLERANCE) return 'clear'
  if (male.shape === 'R' && female.shape === 'S' && Math.abs(different) <= RADIUS_TOLERANCE) return 'contact'
  if (male.shape === 'R' && female.shape === 'A' && different < -RADIUS_TOLERANCE) return 'clear'
  if (male.shape === 'A' && female.shape === 'A') {
    return Math.abs(different) <= RADIUS_TOLERANCE ? 'contact' : 'clear'
  }
  if (female.shape === 'R' && (male.shape === 'A' || male.shape === 'R')) {
    return Math.abs(different) <= RADIUS_TOLERANCE ? 'contact' : 'clear'
  }
  return 'blocked'
}

function fitAt(male, female, offset, direction) {
  const size = portLength(female)
  const maleSections = profile(male, offset, direction)
  const low = Math.min(...maleSections.map(section => section.interval[0]))
  const high = Math.max(...maleSections.map(section => section.interval[1]))
  if ((!female.openings.includes('start') && low < -EPSILON) ||
      (!female.openings.includes('end') && high > size + EPSILON)) {
    return { reason: 'closed-end' }
  }

  let engagement = 0
  const femaleSections = profile(female)
  for (const m of maleSections) {
    for (const f of femaleSections) {
      const amount = overlap(m.interval, f.interval)
      if (amount <= EPSILON) continue
      const fit = sectionFit(m, f)
      if (fit === 'blocked') return { reason: 'profile-interference' }
      if (fit === 'contact') engagement += amount
    }
  }
  return { engagement, interval: [Math.max(0, low), Math.min(size, high)] }
}

function breakpoints(male, female, direction) {
  const ends = sections => [...new Set(sections.flatMap(section => section.interval))]
  return [...new Set(ends(profile(female)).flatMap(f =>
    ends(profile(male, 0, direction)).map(m => f - m)))].sort((a, b) => a - b)
}

function sweep(male, female, offset, direction, side, events) {
  // Between consecutive section crossings the set of overlapping sections is constant.
  const intervals = [...events.filter(point => side === 'start' ? point < offset : point > offset), offset]
    .sort((a, b) => side === 'start' ? a - b : b - a)
  for (let i = 1; i < intervals.length; i++) {
    const middle = (intervals[i - 1] + intervals[i]) / 2
    const fit = fitAt(male, female, middle, direction)
    if (fit.reason) return fit.reason
  }
  return null
}

function travelLimit(male, female, offset, direction, events, sign) {
  const stops = events.filter(point => sign * (point - offset) > EPSILON)
  if (sign < 0) stops.reverse()
  let current = offset
  let currentEngagement = fitAt(male, female, current, direction).engagement
  for (const next of stops) {
    const atMiddle = fitAt(male, female, (current + next) / 2, direction)
    if (atMiddle.reason) break
    const atNext = fitAt(male, female, next, direction)
    if (atNext.reason) break
    if (atNext.engagement < MIN_ENGAGEMENT) {
      return current + (next - current) * (currentEngagement - MIN_ENGAGEMENT) /
        (currentEngagement - atNext.engagement)
    }
    current = next
    currentEngagement = atNext.engagement
  }
  return current
}

export function nearestDetent(detents, angle) {
  const distance = detent => Math.abs(Math.sin((angle - detent) / 2))
  return detents.reduce((best, candidate) => distance(candidate) < distance(best) ? candidate : best)
}

export function evaluateInsertion(male, female, { offset, direction = 1, side = 'start', roll = 0 } = {}, { seated = false } = {}) {
  if (male?.gender !== 'M' || female?.gender !== 'F') return { ok: false, reason: 'connector-role' }
  const mode = connectionMode(male, female)
  if (!mode) return { ok: false, reason: 'incompatible-family' }
  if (!Number.isFinite(offset) || !Number.isFinite(roll) || ![1, -1].includes(direction) ||
      !['start', 'end'].includes(side)) return { ok: false, reason: 'invalid-placement' }
  if (mode.rotation === 'detented' &&
      (!Array.isArray(female.detents) || !female.detents.length || !female.detents.every(Number.isFinite))) {
    return { ok: false, reason: 'missing-detents' }
  }
  if (!female.openings.includes(side)) return { ok: false, reason: 'closed-entry' }
  if (mode.anchor === 'slide') {
    const [min, max] = mode.stroke
    if (direction !== 1 || offset < min - EPSILON || offset > max + EPSILON) {
      return { ok: false, reason: 'stroke-limit' }
    }
    return {
      ok: true,
      occupancy: { shaft: [0, portLength(male)], socket: [0, portLength(female)] },
      motion: { rotation: 'slider', friction: false, detents: [], travel: [min - offset, max - offset] },
      placement: { offset, direction, side, roll: Math.round(roll / Math.PI) * Math.PI, keyStep: Math.PI, anchor: 'slide' },
    }
  }
  if (mode.anchor || mode.rimSeat) {
    const [seat, orientation] = mode.rimSeat ?? [0, mode.orientation ??
      (mode.anchor === 'pivot' && mode.rotation !== 'spring' ? direction : 1)]
    if (orientation !== direction || Math.abs(offset - seat) > .01) return { ok: false, reason: 'seat-alignment' }
    const keyStep = mode.anchor === 'keyed' ? Math.PI * 2 : null
    return {
      ok: true,
      occupancy: { shaft: [0, portLength(male)], socket: [0, portLength(female)] },
      motion: { rotation: mode.rotation, friction: false, detents: [], travel: [0, 0],
        ...(mode.torqueLimit && { torqueLimit: mode.torqueLimit }) },
      placement: { offset, direction, side, roll: keyStep ? 0 : roll, keyStep, ...(mode.anchor && { anchor: mode.anchor }) },
    }
  }
  if (mode.clutch && (direction !== -1 || side !== 'start' ||
      Math.abs(offset - Math.min(portLength(male), portLength(female))) > .01)) {
    return { ok: false, reason: 'clutch-seat' }
  }
  if (mode.clutch && (male.extension || female.extension)) male = { ...male, sections: male.sections.map(section => ({ ...section, radius: female.sections[0].radius })) }
  if (mode.tube) {
    if (side !== 'start' || direction !== 1 || Math.abs(offset) > EPSILON) return { ok: false, reason: 'tube-seat' }
    // The rubber tube's 3 LDU opening expands over the nominal 4 LDU pneumatic nipple.
    female = { ...female, sections: female.sections.map(section => ({ ...section, radius: 4 })) }
  }
  if (!mode.seat && mode.rotation !== 'detented' && !male.openings.includes((side === 'start') === (direction > 0) ? 'end' : 'start')) {
    return { ok: false, reason: 'closed-tip' }
  }
  if (mode.seat) {
    if(mode.studEnd&&side!==mode.studEnd)return {ok:false,reason:'stud-seat-side'}
    const face = side === 'start' ? 0 : portLength(female)
    const tolerance = seated ? .01 : EPSILON
    if (direction !== (side === 'start' ? 1 : -1) || Math.abs(offset - face) > tolerance) {
      return { ok: false, reason: 'stud-seat' }
    }
    offset = face
  }
  if (mode.rotation === 'detented' && female.seat !== undefined && Math.abs(offset - female.seat) > EPSILON) {
    return { ok: false, reason: 'hinge-seat' }
  }

  const shift = mode.axialRange && offset - centeredOffset(male, female, direction)
  if (mode.axialRange && (shift < mode.axialRange[0] - EPSILON || shift > mode.axialRange[1] + EPSILON)) {
    return { ok: false, reason: 'stroke-limit' }
  }

  if (mode.followerGuide) {
    // Recognize a previously assembled loose follower only. The physical
    // head and fork cannot be pushed through this bore by rigid insertion.
    if (!seated) return {ok:false,reason:'follower-seat-only'}
    const end=offset+direction*portLength(male)
    const lo=Math.max(0,Math.min(offset,end)),hi=Math.min(portLength(female),Math.max(offset,end))
    if(hi-lo<10-EPSILON)return {ok:false,reason:'insufficient-guide-engagement'}
    const shaft=[(lo-offset)*direction,(hi-offset)*direction].sort((a,b)=>a-b)
    return {ok:true,occupancy:{shaft,socket:[0,portLength(female)]},
      motion:{rotation:'cam-slider',friction:false,detents:[],travel:[0,0]},
      placement:{offset,direction,side,roll,keyStep:null}}
  }
  let fit = fitAt(male, female, offset, direction)
  const events = breakpoints(male, female, direction)
  let fitOffset = offset
  if (seated && !mode.seat && !mode.tube && !mode.clutch && !mode.axialRange &&
      mode.rotation !== 'detented' && ['profile-interference','closed-end'].includes(fit.reason)) {
    const near = events.filter(point => Math.abs(point - offset) <= SEATED_BOUNDARY_TOLERANCE)
      .sort((a,b) => Math.abs(a-offset) - Math.abs(b-offset))
    for (const point of near) {
      const nominal = fitAt(male, female, point, direction)
      if (nominal.reason || nominal.engagement + EPSILON < MIN_ENGAGEMENT) continue
      fit = nominal
      fitOffset = point
      break
    }
  }
  // A verified soft axle's skinny round end fits the central opening of a
  // cross bore or is guided loosely in a round hole. It is not a torque joint.
  // The carrier's molded satellite pin similarly runs in the bevel bore.
  // Both cases require a real seated interval and preserve normal interference.
  if(seated&&!fit.reason&&fit.engagement+EPSILON<MIN_ENGAGEMENT&&
     (mode.satelliteSupport||male.flexible&&male.flexTipRanges&&['key','bearing'].includes(female.role))){
    const ranges=mode.satelliteSupport?[[0,portLength(male)]]:male.flexTipRanges
    const cores=profile(female).filter(s=>s.radius===6&&['A','R'].includes(s.shape))
    const engagement=ranges.reduce((n,[a,b])=>{
      const interval=[offset+direction*a,offset+direction*b].sort((x,y)=>x-y)
      return n+cores.reduce((m,s)=>m+Math.max(0,overlap(interval,s.interval)),0)
    },0)
    if(engagement>=(mode.satelliteSupport?4:8)-EPSILON){
      // Canonicalize signed zero without rounding any nonzero coordinate.
      const shaft=fit.interval.map(p=>{const x=(p-offset)*direction;return x===0?0:x}).sort((a,b)=>a-b)
      return {ok:true,occupancy:{shaft,socket:fit.interval},motion:{rotation:mode.satelliteSupport?'continuous':'flexible',friction:false,detents:[],travel:[0,0]},placement:{offset,direction,side,roll,keyStep:null}}
    }
  }
  if (fit.reason || fit.engagement + EPSILON < MIN_ENGAGEMENT) {
    return { ok: false, reason: fit.reason ?? 'insufficient-engagement' }
  }
  const pathBlocked = !seated && sweep(male, female, offset, direction, side, events)
  if (pathBlocked) return { ok: false, reason: pathBlocked }

  const detents = mode.rotation === 'detented' ? [...female.detents] : []
  // A seated dog clutch carries the relative angular phase at engagement.
  const keyStep = mode.inputScrew || (!(mode.clutch && seated) && !mode.tube && ['locked', 'fixed'].includes(mode.rotation)) ? Math.PI / 2 : null
  const snappedRoll = detents.length ? nearestDetent(detents, roll)
    : keyStep === null ? roll : Math.round(roll / keyStep) * keyStep
  const [low, high] = fit.interval.map(point => (point - fitOffset) * direction).sort((a, b) => a - b)
  return {
    ok: true,
    occupancy: { shaft: [low, high], socket: fit.interval },
    motion: {
      rotation: mode.rotation,
      friction: mode.friction ?? false,
      detents,
      travel: mode.axialRange ? mode.axialRange.map(limit => limit - shift) : mode.translation
        ? [-1, 1].map(sign => travelLimit(male, female, fitOffset, direction, events, sign) - fitOffset)
        : [0, 0],
    },
    placement: { offset, direction, side, roll: snappedRoll, keyStep, ...(detents.length ? { detents } : {}) },
  }
}
