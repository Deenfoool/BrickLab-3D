import {subdivideFlexibleMesh} from './flexible-axle-mesh.js'
import {repairVerifiedSurface,surfaceSupplementDesigns} from './studio-surface.js'
import {flexibleAxleShape,flexibleAxleFrames,flexibleAxleFrameAt} from '../mechanics/flexible-axles.js'
import * as THREE from 'three'
import { LDrawLoader } from 'three/addons/loaders/LDrawLoader.js'
import { LDrawConditionalLineMaterial } from 'three/addons/materials/LDrawConditionalLineMaterial.js'
import { linearActuators, actuatorOffset, actuatorPhase } from '../mechanics/actuators.js'
import {splitXL,typeOneRefs,actuatorModelSections} from './actuator-model.js'
import { curated, partOrder, parts, sections } from './parts-data.js?v=system-complete'

export { parts, sections }

const packCache = new Map()
const filesRoot = new URL('../../assets/ldraw/', import.meta.url)

const fileURL = new URL('../../assets/ldraw/technic.mpd?v=connector-coverage', import.meta.url)
const material = new THREE.MeshStandardMaterial({ roughness: .47, metalness: .08, fog: false })
let palette
let fallbackMaterials

export function loadCoreModels() {
  return palette ??= new Promise((resolve, reject) => {
    newLoader().then(loader => loader.load(fileURL.href, group => {
      const models = new Map()
      for (const child of group.children) {
        const design = child.name.toLowerCase().replace(/\.dat$/, '')
        if (!Object.hasOwn(curated, design)) continue
        const model = extractModel(child)
        if (model) models.set(design, model)
      }
      if (models.size !== partOrder.length) reject(Error(`LDraw palette: ${models.size}/${partOrder.length}`))
      else resolve(models)
    }, undefined, reject), reject)
  }).catch(error => {
    palette = undefined
    throw error
  })
}

async function newLoader() {
  const loader = new LDrawLoader().setConditionalLineMaterial(LDrawConditionalLineMaterial)
  fallbackMaterials ??= fetch(new URL('material-fallbacks.ldr?v=full-palette', filesRoot)).then(response => {
    if (!response.ok) throw Error(`LDraw materials: HTTP ${response.status}`)
    return response.text()
  }).catch(error => {
    fallbackMaterials = undefined
    throw error
  })
  loader.parseMaterials(await fallbackMaterials)
  return loader
}

export function extractModel(group, preserveColors = false, preserveMaterials = false) {
  const meshes = []
  const bounds = new THREE.Box3()
  group.updateMatrixWorld(true)
  const inverse = group.matrixWorld.clone().invert()
  group.traverse(node => {
    if (!node.isMesh) return
    const transform = inverse.clone().multiply(node.matrixWorld)
    const geometry = node.geometry.clone().applyMatrix4(transform)
    // Once a reflection is baked, the renderer cannot correct winding using object scale.
    if (transform.determinant() < 0) {
      if (!geometry.index) geometry.setIndex(Array.from({ length: geometry.attributes.position.count }, (_, i) => i))
      const indices = geometry.index.array
      for (let i = 0; i < indices.length; i += 3) {
        const first = indices[i]
        indices[i] = indices[i + 2]
        indices[i + 2] = first
      }
      geometry.index.needsUpdate = true
    }
    if (preserveColors || preserveMaterials) {
      const materials = Array.isArray(node.material) ? node.material : [node.material]
      if (preserveMaterials) {
        geometry.userData.finishes = materials.map(mat => String(mat.userData.code) === '16' ? null : mat)
      } else {
        geometry.userData.codes = materials.map(mat => mat.userData.code)
      }
    }
    geometry.computeBoundingBox()
    bounds.union(geometry.boundingBox)
    meshes.push(geometry)
  })
  if (meshes.length && !bounds.isEmpty()) return { meshes, bounds }
}

function getPack(assetPath, pack, revision) {
  const key = `${assetPath}/${pack}.${assetPath==='technic-supplement'?'json':'json.gz'}?v=${revision}`
  let request = packCache.get(key)
  if (request) packCache.delete(key)
  else {
    request = (async () => {
      const url=new URL(key,filesRoot)
      if(typeof DecompressionStream!=='function'&&url.pathname.endsWith('.json.gz'))url.searchParams.set('decode','gzip')
      const response = await fetch(url)
      if (!response.ok) throw new Error(`LDraw pack ${key}: HTTP ${response.status}`)
      const bytes = new Uint8Array(await response.arrayBuffer())
      if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return JSON.parse(new TextDecoder().decode(bytes))
      if(typeof DecompressionStream!=='function')throw Error('Compressed geometry could not be decoded by this browser or server')
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
      return new Response(stream).json()
    })().catch(error => {
      if (packCache.get(key) === request) packCache.delete(key)
      throw error
    })
  }
  packCache.set(key, request)
  if (packCache.size > 8) packCache.delete(packCache.keys().next().value)
  return request
}

// Load the original shortcut's direct children from its existing packs.
// No duplicate catalogue entries or external asset downloads are needed.
export async function loadServiceComponents(part){
  if(part.design!=='85825'||!part.pack)throw Error('Unsupported service model')
  const commonName=part.commonPack??'common'
  const commonRequest=getPack(part.assetPath,commonName,part.revision)
  const [common,pack]=await Promise.all([commonRequest,part.pack===commonName?commonRequest:getPack(part.assetPath,part.pack,part.revision)])
  const source=pack['85825.dat']??common['85825.dat']
  if(!source)throw Error('Missing 85825 shortcut')
  const refs=typeOneRefs(source),roles={'24852c02.dat':'housing','24849.dat':'tray','24854.dat':'switch','80737.dat':'lid','69702.dat':'screw'}
  const expected={housing:1,tray:1,switch:2,lid:1,screw:4},count={}
  const result=[]
  for(const ref of refs){
    const file=ref.file.toLowerCase(),role=roles[file]
    if(!role)throw Error('Unexpected service component: '+file)
    const index=count[role]??0;count[role]=index+1
    // Keep the original child orientation but move the root reference to
    // zero so its physical translation can be animated independently.
    const line=ref.line.trim().split(/\s+/)
    line.splice(2,3,'0','0','0')
    const pending=[file],seen=new Set(),fileMap=Object.create(null),embedded=[]
    while(pending.length){
      const name=pending.pop()
      if(seen.has(name))continue
      seen.add(name)
      const content=pack[name]??common[name]
      if(!content)throw Error('Missing service geometry: '+name)
      embedded.push('0 FILE '+name+'\n'+content+'\n')
      for(const row of content.split('\n')){
        const match=/^\s*1(?:\s+\S+){13}\s+(.+?)\s*$/.exec(row)
        if(!match)continue
        const original=match[1].replaceAll('\\','/'),lower=original.toLowerCase()
        const resolved=lower.startsWith('s/')?'parts/'+lower:lower.startsWith('48/')?'p/'+lower:lower
        fileMap[original]=resolved;pending.push(resolved)
      }
    }
    const colors=Object.entries(electricColors).map(([code,color])=>'0 !COLOUR Electric_'+code+' CODE '+code+' VALUE '+color+' EDGE #333333').join('\n')
    const loader=(await newLoader()).setFileMap(fileMap);loader.addDefaultMaterials()
    const content='0 FILE bricklab-service.ldr\n'+colors+'\n'+line.join(' ')+'\n'+embedded.join('')
    const group=await new Promise((resolve,reject)=>loader.parse(content,resolve,reject))
    const model=extractModel(group,true,false)
    if(!model)throw Error('Empty service geometry: '+file)
    result.push({id:role+'-'+index,role,index,design:file.slice(0,-4),position:ref.values.slice(0,3),model})
  }
  if(Object.keys(expected).some(role=>count[role]!==expected[role]))throw Error('Incomplete 85825 service geometry')
  return result
}

export async function loadPartModel(part, { smoothNormals = part.group !== 'baseplates' } = {}) {
  if (!part.pack) return (await loadCoreModels()).get(part.design)
  const commonPack = part.commonPack ?? 'common'
  const commonRequest = getPack(part.assetPath, commonPack, part.revision)
  const [common, pack] = await Promise.all([commonRequest,
    part.pack === commonPack ? commonRequest : getPack(part.assetPath, part.pack, part.revision)])
  const fileMap = Object.create(null)
  const modelFile = `${part.design}.dat`
  const files = new Set()
  const embedded = []
  const pending = [modelFile]
  while (pending.length) {
    const name = pending.pop()
    if (files.has(name)) continue
    files.add(name)
    const text = pack[name] ?? common[name]
    if (!text) throw new Error(`LDraw file missing from pack: ${name}`)
    const renderText=part.assetPath==='technic-supplement'&&part.pack==='supra'&&surfaceSupplementDesigns.has(part.design)?repairVerifiedSurface(text):text
    embedded.push(`0 FILE ${name}\n${renderText}\n`)
    for (const line of text.split('\n')) {
      const match = /^\s*1(?:\s+\S+){13}\s+(.+?)\s*$/.exec(line)
      if (!match) continue
      const ref = match[1].replaceAll('\\', '/')
      const lower = ref.toLowerCase()
      const resolved = lower.startsWith('s/') ? `parts/${lower}` : lower.startsWith('48/') ? `p/${lower}` : lower
      fileMap[ref] = resolved
      if (!files.has(resolved)) pending.push(resolved)
    }
  }
  const loader = (await newLoader()).setFileMap(fileMap)
  // Repeated baseplate studs make edge smoothing expensive; flat faces keep their normals.
  loader.smoothNormals = smoothNormals
  loader.addDefaultMaterials()
  const preserveColors = !!linearActuators[part.design] || ['99499', '99499c01', '10089c01', '10095', '58124c01', '23816a',
    '58119', '64228c01', '84599', '22127', '85824', '85825'].includes(part.design)
  const system = part.assetPath === 'system'
  const palette = system ? common['ldconfig.ldr'].split('\n').filter(line => line.startsWith('0 !COLOUR ')).join('\n')
    : preserveColors ? Object.entries(electricColors).map(([code, color]) =>
    `0 !COLOUR Electric_${code} CODE ${code} VALUE ${color} EDGE #333333`).join('\n') : ''
  if (linearActuators[part.design]) {
    const source=pack[modelFile]??common[modelFile]
    let sections
    if(part.design.startsWith('40918')){
      const otherDesign=part.design.replace(/-f[12]$/,'-f'+(part.design.endsWith('f1')?2:1))
      const otherPart=parts[otherDesign],otherFile=otherDesign+'.dat'
      if(!otherPart)throw Error('Missing other XL actuator pose: '+otherDesign)
      const other=pack[otherFile]??common[otherFile]??
        (await getPack(otherPart.assetPath,otherPart.pack,otherPart.revision))[otherFile]
      if(!other)throw Error('Missing XL actuator variant: '+otherFile)
      sections=splitXL(source,other,linearActuators[part.design].stroke,part.design.endsWith('f1')?1:-1)
    }else{
      const refs=typeOneRefs(source)
      const rotor=refs.find(r=>/47157\.dat$/i.test(r.file)),rod=refs.find(r=>/62274c01\.dat$/i.test(r.file))
      if(refs.length!==3||!rotor||!rod)throw Error('Unexpected LDraw actuator structure: '+part.design)
      sections=refs.map(ref=>({...ref,section:ref===rotor?'input':ref===rod?'rod':'housing'}))
    }
    actuatorModelSections.set(part.design,sections)
    const model={meshes:[],bounds:new THREE.Box3()}
    for(const section of ['housing','input','rod']){
      const lines=sections.filter(r=>r.section===section).map(r=>r.line)
      if(!lines.length)continue
      const content=`0 FILE bricklab-actuator-${section}.ldr\n${palette}\n${lines.join('\n')}\n${embedded.join('')}`
      const sectionLoader=(await newLoader()).setFileMap(fileMap);sectionLoader.smoothNormals=smoothNormals;sectionLoader.addDefaultMaterials()
      const group=await new Promise((resolve,reject)=>sectionLoader.parse(content,resolve,reject))
      const segment=extractModel(group,preserveColors,system)
      if(!segment)throw Error(`Missing actuator ${section}: ${part.design}`)
      for(const mesh of segment.meshes)mesh.userData.actuatorSection=section
      model.meshes.push(...segment.meshes);model.bounds.union(segment.bounds)
    }
    return model
  }
  const content = `0 FILE bricklab-part.ldr\n${palette}\n1 16 0 0 0 1 0 0 0 1 0 0 0 1 ${modelFile}\n${embedded.join('')}`
  const group = await new Promise((resolve, reject) => loader.parse(content, resolve, reject))
  const model = extractModel(group, preserveColors, system)
  if (!model) throw new Error(`LDraw part has no geometry: ${part.design}`)
  return model
}

const electricColors = { 0: '#202124', 1: '#16509c', 4: '#ba3028', 7: '#a6a7a1', 14: '#f3c52b',
  25: '#ed861d', 34: '#55a353', 334: '#d5ae62', 47: '#c4c7c4', 71: '#aaaead', 72: '#60615e', 79: '#777974', 256: '#262626',
  494: '#acada7', 383: '#aaaead' }
const fixedFinishes = new Map(Object.entries(electricColors).map(([code, color]) =>
  [code, new THREE.MeshStandardMaterial({ color, roughness: .52 })]))

export function partMesh(model, color, ghost = false) {
  const group = new THREE.Group()
  const finish = material.clone()
  finish.color.set(color)
  if (ghost) {
    finish.transparent = true
    finish.opacity = .46
    finish.depthWrite = false
  }
  for (const mesh of model.meshes) {
    const colors = !ghost && (mesh.userData.finishes?.map(material => material ?? finish) ??
      mesh.userData.codes?.map(code => fixedFinishes.get(String(code)) ?? finish))
    group.add(new THREE.Mesh(mesh, colors ? (colors.length === 1 ? colors[0] : colors) : finish))
  }
  group.userData.finish = finish
  finish.addEventListener('dispose',()=>releaseFlexibleMesh(group))
  return group
}

// Each instance owns only its deformed clones. Never change the catalog
// geometry used by another straight or differently curved axle.
const flexMeshes=new WeakMap()
function releaseFlexibleMesh(group){
 const prior=flexMeshes.get(group)
 if(!prior)return
 for(const {mesh,source,geometry} of prior.items){mesh.geometry=source;geometry.dispose()}
 delete group.userData.flexBounds
 flexMeshes.delete(group)
}
export function previewFlexibleAxleMesh(group,part){
 const previous=flexMeshes.get(group)
 if(previous?.record===part.flexibleAxle&&previous?.design===part.design)return
 if(previous)releaseFlexibleMesh(group)
 if(!part.flexibleAxle)return
 const shape=flexibleAxleShape(part.design,part.flexibleAxle)
 if(!shape)throw Error('invalid_flexible_axle_shape')
 const frames=flexibleAxleFrames(shape),items=[],bounds=new THREE.Box3(),cache=new Map()
 for(const mesh of group.children){
  if(!mesh.isMesh)continue
  const source=mesh.geometry,geometry=subdivideFlexibleMesh(source,shape.profile),pos=geometry.getAttribute('position'),normal=geometry.getAttribute('normal')
  for(let i=0;i<pos.count;i++){
   const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i)
   let frame=cache.get(x)
   if(!frame){frame=flexibleAxleFrameAt(frames,x-shape.profile.origin);cache.set(x,frame)}
   const {point:p,tangent:t,normal:n,binormal:b}=frame
   pos.setXYZ(i,p[0]+y*n[0]+z*b[0],p[1]+y*n[1]+z*b[1],p[2]+y*n[2]+z*b[2])
   if(normal){
    const u=normal.getX(i),v=normal.getY(i),w=normal.getZ(i)
    normal.setXYZ(i,u*t[0]+v*n[0]+w*b[0],u*t[1]+v*n[1]+w*b[1],u*t[2]+v*n[2]+w*b[2])
   }
  }
  pos.needsUpdate=true
  if(normal)normal.needsUpdate=true
  geometry.computeBoundingBox();geometry.computeBoundingSphere()
  bounds.union(geometry.boundingBox)
  mesh.geometry=geometry;items.push({mesh,source,geometry})
 }
 group.userData.flexBounds=bounds
 flexMeshes.set(group,{record:part.flexibleAxle,design:part.design,items})
}

// Actuator parts retain their original mesh positions; only the screw input and rod move in preview.
export function previewActuatorMesh(group,part){
  previewFlexibleAxleMesh(group,part)
  const rod=actuatorOffset(part)+(part.previewActuatorRod??0),phase=actuatorPhase(part)+(part.previewActuatorInput??0)
  group.userData.actuatorRodOffset=rod
  for(const mesh of group.children){
    const section=mesh.geometry?.userData?.actuatorSection
    if(section==='rod')mesh.position.z=rod
    if(section==='input')mesh.rotation.z=phase
  }
}

export async function loadStudioGeometryModel(content) {
  const fileMap=Object.create(null)
  for(const match of content.matchAll(/^0 FILE (.+\.dat)$/gm))fileMap[match[1]]=match[1]
  const loader=(await newLoader()).setFileMap(fileMap);loader.addDefaultMaterials();loader.smoothNormals=false
  const group=await new Promise((resolve,reject)=>loader.parse(content,resolve,reject))
  const model=extractModel(group)
  if(!model)throw Error('empty_studio_geometry')
  return model
}
