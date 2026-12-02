import {loadCatalogJson} from '../catalog/load-json.js?v=1'
import {flexibleAxleProfiles,flexibleAxleEndPorts} from './flexible-axles.js'









import { linearActuators, actuatorMounts } from './actuators.js'
import { studioPorts } from './studio-profiles.js'
import { supplementalPorts,nativeBeamAxle } from './technic-supplement.js'

const [technic, profiles, designs, plates, slopes, remainingSystem, tiles, buggyParts, engineParts] = await Promise.all([
  loadCatalogJson(new URL("../../catalog/technic.json?v=connector-coverage", import.meta.url)),
  loadCatalogJson(new URL("../../catalog/snap-profiles.json?v=technic-seats", import.meta.url)),
  loadCatalogJson(new URL("../../catalog/snap-parts.json?v=half-pin-seats", import.meta.url)),
  loadCatalogJson(new URL("../../catalog/system-plate-connectors.json", import.meta.url)),
  loadCatalogJson(new URL("../../catalog/system-slope-connectors.json", import.meta.url)),
  loadCatalogJson(new URL("../../catalog/system-remaining-connectors.json", import.meta.url)),
  loadCatalogJson(new URL("../../catalog/system-tile-connectors.json", import.meta.url)),
  loadCatalogJson(new URL("../../catalog/dune-buggy-parts.json?v=rotation", import.meta.url)),
  loadCatalogJson(new URL("../../catalog/inline-engine-parts.json", import.meta.url)),
])

export { technic }

const support = { ...engineParts, ...buggyParts }
const noPorts = Object.freeze([])
const openings = [[], ['start'], ['end'], ['start', 'end']]
const unpackTypes = types => types.map(([role, gender, ends, sections, group, slot, pneumatic, legacy]) => ({
  role, gender, openings: openings[ends], ...(group && { group }), ...(slot && { slot }), ...(pneumatic && { pneumatic }), ...(legacy && { legacy }),
  sections: sections.map(([shape, radius, length, teeth]) =>
    teeth === null ? { shape, radius, length } : { shape, radius, length, teeth }),
}))
const unpackLocations = locations => locations.map(([point, reference]) => ({
  start: point.slice(0, 3), axis: point.slice(3), ...(reference && { reference }),
}))
const catalogs = [{ ...profiles, parts: designs }, plates, slopes, tiles, remainingSystem].map(({ parts, types, locations }) => ({
  parts, definitions: unpackTypes(types), locations: unpackLocations(locations),
}))
const catalogFor = design => catalogs.find(catalog => Object.hasOwn(catalog.parts, design))
const imported = new Map()
// Ordinary rectangular System plates have open underside clutch tubes at the
// centers of four adjacent stud seats. Do not infer this geometry for tiles,
// modified plates, panels, or parts whose underside has not been classified.
// Keep the original shadow/support IDs: old saved connections remain valid.
const rectangularTubePlates = new Set([
  '3022','3021','3020','3795','3034','3832','2445','91988','4282',
  '11212','3031','3032','3035','3030','3029','3958','3036','3033','3028','3456','3027','3026',
])
function plateTubeSeats(design, ports) {
  if (!rectangularTubePlates.has(design)) return []
  const ordinarySeat = p => p.gender === 'F' && p.role === 'anti-stud' &&
    !p.legacy && p.openings.includes('start') &&
    p.start[1] === 8 && p.axis[0] === 0 && p.axis[1] === -1 && p.axis[2] === 0 &&
    p.sections.length === 1 && p.sections[0].shape === 'R' &&
    p.sections[0].radius === 6 && p.sections[0].length === 4
  const grid = new Set(ports.filter(ordinarySeat).map(p => `${p.start[0]},${p.start[2]}`))
  const result = []
  for (const p of ports.filter(ordinarySeat)) {
    const [x,,z] = p.start
    // Require all four neighboring seats; no edge, gap, or overhang inference.
    if (![[x+20,z],[x,z+20],[x+20,z+20]].every(([a,b]) => grid.has(`${a},${b}`))) continue
    const center = [x+10,8,z+10]
    if (ports.some(q => q.start.every((v,i) => v === center[i])) ||
        result.some(q => q.start.every((v,i) => v === center[i]))) continue
    result.push({ id: `plate-tube-${center[0]}-${center[2]}`, role:'anti-stud', gender:'F',
      openings:['start'], start:center, axis:[0,-1,0], sections:[{shape:'R',radius:6,length:4}] })
  }
  return result
}

const roundPlateAxleHole = {
  id: 'axle-hole', role: 'key', gender: 'F', openings: ['start', 'end'],
  start: [0, 0, 0], axis: [0, 1, 0], reference: [1, 0, 0],
  sections: [{ shape: 'A', radius: 6, length: 8 }],
}

// The ridged exterior and the driving ring bore share the Z axis in the LDraw models.
// Both LDraw changeover variants share the transverse pivot and fork datum.
// 51149 has a two-tooth pivot opening and a 17 LDU blind longitudinal hole.
export const changeoverCatches = new Set(['6641','51149'])
export const changeoverPivotId = 'shadow-8864316f677f'

const selectorGuides = {
  18948: { id: 'selector-spline', role: 'selector-spline', gender: 'M', length: 60 },
  18947: { id: 'selector-guide', role: 'selector-guide', gender: 'F', length: 56 },
}

const turntables = {
  18938: [60, 'M'], 88738: [60, 'M'], 18939: [60, 'F'],
  99010: [28, 'M'], 99009: [28, 'F'],
}

const shockPort = (id, role, gender, start, axis, extra) => ({
  id, role, gender, start, axis, openings: ['start'], reference: [0, 0, 1],
  sections: [{ shape: 'Q', radius: 1, length: 1 }], ...extra,
})

// Eye spacing and spring seats from the extended and compressed LDraw assemblies.
const shockFamilies = [
  { group: 'shock-6.5', rod: '4254', cylinder: '4255', eye: 0, stroke: [84, 105],
    coilSeat: 56, rodSeat: -10, coils: ['8845-spring'] },
  { group: 'shock-9', rod: '2910', cylinder: '2909', eye: -50, stroke: [130, 170],
    coilSeat: -10, rodSeat: -30, coils: ['41355-f1', '41355-f2', 'u9409-f1', 'u9409-f2', 'u9410-f1', 'u9410-f2', 'u9411-f1', 'u9411-f2'] },
  { group: 'shock-9-thick', rod: '80021', cylinder: '80022', eye: 0, stroke: [140, 160],
    coilSeat: 41, rodSeat: -19, coils: ['u9562-f1', 'u9562-f2'] },
  { group: 'shock-10-damped', rod: '32183c02', cylinder: '32181c05', eye: 0, stroke: [120, 180],
    coilSeat: 84, rodSeat: -10, coils: ['22020-f1', '22020-f2'] },
]

const suspensionPorts = Object.fromEntries(shockFamilies.flatMap(({ group, rod, cylinder, eye, stroke, coilSeat, rodSeat, coils }) => [
  [rod, [shockPort('piston-guide', 'piston', 'M', [0, 0, 0], [0, 1, 0], { group, springSeat: [0, rodSeat, 0] })]],
  [cylinder, [
    shockPort('cylinder-guide', 'damper-cylinder', 'F', [0, eye, 0], [0, 1, 0], { group, stroke }),
    shockPort('coil-seat', 'coil-seat', 'F', [0, coilSeat, 0], [0, 1, 0], { group, slot: 'coil' }),
  ]],
  ...coils.map(design => [design, [shockPort('coil-base', 'coil', 'M', [0, 0, 0], [0, 1, 0],
    { group, slot: 'coil', restLength: design === '8845-spring' ? 38 : stroke[design.endsWith('-f2') ? 0 : 1] - (coilSeat - eye) + rodSeat })]]),
]))

export function hasConnectors(design) {
  if (studioPorts(design)?.length || Object.hasOwn(supplementalPorts,design)) return true
  // LDraw 62821.dat is the BrickLink/Rebrickable 62821b design.
  if (design === '62821b') return hasConnectors('62821')
  return Object.hasOwn(technic, design) || Object.hasOwn(turntables, design) ||
    Boolean(catalogFor(design) || support[design]?.ports?.length || suspensionPorts[design])
}

export function portsFor(design) {
  const local = studioPorts(design)
  if (local) return local
  if (Object.hasOwn(supplementalPorts,design)) return supplementalPorts[design]
  // Keep the imported design ID; use the canonical geometry and stable port IDs.
  if (design === '62821b') return portsFor('62821')
  if (Object.hasOwn(technic, design)) return technic[design]
  if (!imported.has(design)) {
    // BrickLab's 88738 body uses the same hole datums and pitch circle as 18938.
    const profileDesign = design === '88738' && !catalogFor(design) ? '18938' : design
    const catalog = catalogFor(profileDesign)
    const base = catalog?.parts[profileDesign].map(([key, type, point]) => ({
      id: `shadow-${key}`, ...catalog.definitions[type], ...catalog.locations[point],
      ...(catalog.definitions[type].role === 'rim-seat' && { mates: design==='56904'?{...profiles.rimMates[design],30699:[-2,1]}:profiles.rimMates[design] }),
      ...(catalog.definitions[type].role === 'tyre-seat' && { design }),
      ...(suspensionPorts[design] && /:(?:fake-)?spring-[01]$/.test(catalog.definitions[type].group ?? '') && { legacy: true }),
    })) ?? support[design]?.ports ?? noPorts
    const supported = [...base, ...(suspensionPorts[design] ?? [])]
    supported.push(...plateTubeSeats(design, supported))
    if (design==='7244') supported.push(nativeBeamAxle())
    if(design==='89678')for(const port of supported)if(port.id==='shadow-f823d7560dec'&&port.role==='rod-bore'&&port.sections.length===1&&port.sections[0].radius===4&&port.sections[0].length===24)port.studEnd='end'
    // Verified against 6141.dat, 3062bs01.dat and 2819.dat.
    if(design==='6141'&&!supported.some(port=>port.role==='stud'))supported.push({
      id:'6141-top-stud',role:'stud',gender:'M',openings:['end'],start:[0,0,0],axis:[0,-1,0],
      sections:[{shape:'R',radius:6,length:4}]})
    if(design==='3062b'&&!supported.some(port=>port.role==='anti-stud'))supported.push({
      id:'3062b-bottom-seat',role:'anti-stud',gender:'F',openings:['end'],start:[0,20,0],axis:[0,1,0],
      sections:[{shape:'R',radius:6,length:4}]})
    if(design==='2819'&&!supported.some(port=>port.role==='blind-key'||port.role==='key'))supported.push({
      id:'2819-steering-axle',role:'blind-key',gender:'F',openings:['end'],start:[0,4,0],axis:[0,1,0],reference:[1,0,0],
      sections:[{shape:'A',radius:6,length:12},{shape:'R',radius:6,length:3}]})
    if(Object.hasOwn(flexibleAxleProfiles,design))for(const port of supported){
      port.flexible=true
      const length=flexibleAxleProfiles[design].length
      if(port.role==='axle'&&length)port.flexTipRanges=[[0,20],[length-20,length]]
    }
    if(design==='62821')for(const port of supported)if(port.role==='rod'&&port.gender==='M')port.satelliteSupport=true
    if(design==='6589')for(const port of supported)if(port.role==='key'&&port.gender==='F')port.satelliteBore=true
    if (linearActuators[design]) {
      const input=supported.find(port=>port.id===linearActuators[design].inputPort)
      if(input)input.actuatorInput=true
      supported.push(shockPort('actuator-housing-seat','actuator-housing','M',[0,0,0],[0,0,1],
        {group:'large-actuator-mount',reference:[0,1,0]}))
    }
    if (actuatorMounts.has(design)) supported.push(shockPort('actuator-bracket-seat','actuator-mount','F',[0,0,0],[0,0,1],
      {group:'large-actuator-mount',reference:[0,1,0]}))
    if (design === '88738' && profileDesign === '18938') {
      const gear = supported.find(port => port.role === 'gear')
      gear.sections = gear.sections.map(section => ({ ...section, length: 15 }))
    }
    // 62821.dat: cylindrical bearing bores at both ends, Z=22..30
    // and Z=-30..-22. These are round guides, never keyed to the carrier.
    // The external crown mesh needs its own validated pitch geometry.
    if(design==='62821')for(const [id,z] of [['differential-bearing-left',-30],['differential-bearing-right',22]]){
      supported.push({id,role:'bearing',gender:'F',openings:['start','end'],start:[0,0,z],axis:[0,0,1],sections:[{shape:'R',radius:6,length:8}]})
    }
    // 62821: crown tooth datum Z=26 in LDraw, working pitch plane
    // approximated at Z=25. Only perpendicular bevel engagement is allowed.
    if(design==='62821')supported.push({id:'differential-crown-28',role:'gear',gender:'M',openings:[],
      start:[0,0,21],axis:[0,0,1],sections:[{shape:'G',radius:35,length:8,teeth:28}],bevelFace:-1,crown:true})
    // Single bevel pitch datums, measured from the LDraw tapered tooth bands.
    if (['6589','87407','32198a','32198b'].includes(design)) {
      const small=design==='6589', teeth=small?12:20
      // 32198a/b share 32198s01.dat: tapered tooth band Z=-7…0.
      const center=small?2:design==='87407'?-4.5:-3.5
      supported.push({id:'bevel-teeth',role:'gear',gender:'M',openings:[],
        start:[0,0,center-3.5],axis:[0,0,1],
        sections:[{shape:'G',radius:1.25*teeth,length:7,teeth}],
        bevelFace:small?1:-1})
    }
    if (design === '69778' || design === '69779') {
      // Both LDraw tooth subparts span Z=-4.75…4.75 around the existing axle bore.
      const teeth = design === '69778' ? 12 : 20
      supported.push({ id: 'spur-teeth', role: 'gear', gender: 'M', openings: [],
        start: [0, 0, -4.75], axis: [0, 0, 1], sections: [{ shape: 'G', radius: 1.25 * teeth, length: 9.5, teeth }] })
    }
    if (Object.hasOwn(turntables, design)) {
      const [teeth, gender] = turntables[design]
      supported.push({
        id: 'turntable-bearing', role: gender === 'M' ? 'turntable-top' : 'turntable-base',
        group: `turntable-${teeth}`, gender, openings: ['start'],
        start: [0, 0, 0], axis: [0, -1, 0], sections: [{ shape: 'Q', radius: 1, length: 1 }],
      })
    }
    if (['u9479c01', '40940', '10089c01', '10095'].includes(design)) supported.push({
      id: 'control-plus-output', role: ['40940', '10095'].includes(design) ? 'clip' : 'pivot',
      gender: ['40940', '10095'].includes(design) ? 'F' : 'M', group: ['10095', '10089c01'].includes(design) ? 'pf-l-output' : 'control-plus-l-output',
      start: [0, 0, design === 'u9479c01' ? -10 : 0], axis: [0, 0, 1],
      openings: ['start', 'end'], reference: [1, 0, 0],
      sections: [{ shape: 'Q', radius: 1, length: 1 }],
    })
    if (design === '46834' || design === '46835') {
      const inner = design === '46835'
      const bore = supported.find(port => port.role === 'key')
      // The inner walls close the axle bores at Z=6 and Z=-7 in the two LDraw files.
      Object.assign(bore, { role: 'blind-key', openings: [inner ? 'end' : 'start'] })
      supported.push({ id: 'torque-clutch-seat', role: inner ? 'torque-clutch-inner' : 'torque-clutch-outer',
        gender: inner ? 'M' : 'F', group: 'torque-limiter-46835', openings: ['start'],
        start: [0, 0, 0], axis: [0, 0, 1], sections: [{ shape: 'Q', radius: 1, length: 1 }] })
    }
    if (design === '2909') supported.push({
      id: 'damper-eye', role: 'bearing', gender: 'F', openings: ['start', 'end'],
      start: [0, -50, -10], axis: [0, 0, 1], sections: [{ shape: 'R', radius: 8, length: 2 },
        { shape: 'R', radius: 6, length: 16 }, { shape: 'R', radius: 8, length: 2 }],
    })
    if (Object.hasOwn(selectorGuides, design)) {
      const { length, ...guide } = selectorGuides[design]
      supported.push({ ...guide, group: 'selector-3l-ridged', openings: ['start', 'end'],
        start: [0, 0, -length / 2], axis: [0, 0, 1], reference: [1, 0, 0],
        sections: [{ shape: 'K', radius: 9.5, length }] })
    }
    if (design === '32187') {
      // The four dogs also mate with the 3L ring and its two-sided clutch gear.
      for (const port of supported) port.extension = true
      supported.push({ id: 'extension-bore', role: 'bearing', gender: 'F', openings: ['start', 'end'],
        start: [0, 0, -10], axis: [0, 0, 1], sections: [{ shape: 'R', radius: 6, length: 20 }] })
    }
    if (design === '18947') supported.push(shockPort('shift-groove', 'shift-groove', 'F',
      [0, 0, 0], [0, 0, 1], { group: 'changeover', slot: 'shift-groove', reference: [1, 0, 0] }))
    if (design === '51149') {
      // Preserve the imported longitudinal port ID and axis for saved files.
      // LDraw 51149: bore from z=-11 (closed) to z=6 (open).
      const bore=supported.find(port=>port.id==='shadow-bd9238322ea4')
      if(bore)Object.assign(bore,{role:'blind-key',openings:['end'],bottomSeat:'start'})
      // The transverse two-tooth axle opening runs X=-10..10 at Z=-20.
      supported.push({id:changeoverPivotId,role:'key',gender:'F',
        openings:['start','end'],start:[-10,0,-20],axis:[1,0,0],reference:[0,-1,0],
        sections:[{shape:'A',radius:6,length:20}]})
    }
    if (changeoverCatches.has(design)) {
      // Local X pivot at Z=-20. The rounded selector tip is 22 LDU from the pivot.
      for (const shift of [0, -6, 6, -8, 8, -10, 10]) {
        const angle = Math.asin(shift / 22)
        const c = Math.cos(angle), s = Math.sin(angle)
        supported.push(shockPort('shift-tip-' + shift, 'shift-tip', 'M',
          [0, shift * c - 40 * s, -20 - shift * s - 40 * c], [0, c, -s],
          { group: 'changeover', slot: 'shift-tip', shift, reference: [1, 0, 0] }))
      }
    }
    if (/^(57518|88323)(c\d+)?$/.test(design)) {
      // Both clips capture the same crossbar, forming one hinge across the tread.
      for (const [role, gender, z] of [['pivot', 'M', 0], ['clip', 'F', -30]]) {
        supported.push({ id: 'tread-' + role, role, gender, group: 'tread-5-wide',
          openings: ['start'], start: [0, 0, z], axis: [1, 0, 0], reference: [0, 1, 0],
          sections: [{ shape: 'R', radius: 4, length: 28 }] })
      }
    }
    imported.set(design, design === '4032a' ? [...supported, roundPlateAxleHole] : supported)
  }
  return imported.get(design)
}

const shaftRoles = new Set(['axle', 'axle-pin', 'friction-axle-pin', 'duplo-axle', 'clutch-driver', 'selector-spline'])
const socketRoles = new Set(['key', 'blind-key', 'duplo-key', 'bush'])
export const rotationPort = ports => (ports.some(port=>port.role==='shift-tip')?ports.find(port=>port.id===changeoverPivotId):undefined) ??
  ports.find(port => port.role === 'gear') ??
  ports.find(port => shaftRoles.has(port.role)) ?? ports.find(port => socketRoles.has(port.role)) ??
  ports.find(port => port.role === 'rim-seat' || port.role === 'tyre-seat') ?? ports[0]

export function gearAt(part, design, center, axis) {
  const port = portsFor(design).find(port => port.role === 'gear')
  const section=port?.sections[0]
  if (!section) throw new Error(`Design has no supported spur gear: ${design}`)
  return { part, center, axis, teeth: section.teeth, radius: section.radius, width: section.length,
    ...(port.bevelFace&&{bevelFace:port.bevelFace}),
    ...(port.crown&&{crown:true}),
    ...(['32270','32269'].includes(design)&&{doubleBevel: true}),
    ...(['94925', '18946', '69778', '69779'].includes(design) && { pressureAngle: Math.PI / 9 }) }
}

// Local engagement datum and tooth span of the original Technic rack.
export const gearRacks = {
  3743: { start: [0, 4, 0], axis: [1, 0, 0], normal: [0, -1, 0], length: 80, width: 20, pitch: 8 },
  // 87761: central toothed section only; the mounting holes at ±60 are not teeth.
  // Pitch plane confirmed by the installed 12T pinion (center Y=-20, radius 15).
  87761: { start: [0, -5, 0], axis: [1, 0, 0], normal: [0, -1, 0], length: 64, width: 20, pitch: 8 },
}

// Parametric axles expose two instance-specific terminals, not a fictional straight shaft through the curved body.
export function portsForPart(part){return part?.flexibleAxle?flexibleAxleEndPorts(part.design,part.flexibleAxle):portsFor(part?.design)}
