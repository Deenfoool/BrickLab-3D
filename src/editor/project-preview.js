import {instructionViews} from './instruction-camera.js?v=local-1'
import {countInstructionPixels,instructionVisibilityScore} from './instruction-visibility.js?v=local-1'
import * as THREE from 'three'
import { partMesh, parts, loadPartModel, previewActuatorMesh } from './parts.js?v=linear-actuator-2'
import { loadParts } from './model.js?v=linear-actuator-2'
import { expandComponents } from './components.js?v=belt-drive'
import { upgradeInlineEngineFan } from './inline-engine.js'
import { hiddenSceneParts, readSceneLayers } from './scene-layers.js?v=scene-parts'
import { createBeltScene } from './belt-scene.js?v=linear-actuator-2'
import { assembleBelts, promoteLegacyBelts } from '../mechanics/belts.js?v=belt-drive'

const width = 768
const height = 448
const view = new THREE.Vector3(1.35, .92, 1.6).normalize()

// Soft contact shadow rendered into the transparent model thumbnail. Unlike
// card box-shadows, it follows the model and gives it a grounded appearance.
function makeContactShadow() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const context = canvas.getContext('2d')
  const gradient = context.createRadialGradient(64, 64, 4, 64, 64, 62)
  gradient.addColorStop(0, 'rgba(0,0,0,0.64)')
  gradient.addColorStop(.38, 'rgba(0,0,0,0.4)')
  gradient.addColorStop(.76, 'rgba(0,0,0,0.12)')
  gradient.addColorStop(1, 'rgba(0,0,0,0)')
  context.fillStyle = gradient
  context.fillRect(0, 0, 128, 128)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  const geometry = new THREE.PlaneGeometry(1, 1)
  const material = new THREE.MeshBasicMaterial({
    map: texture, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    toneMapped: false,
  })
  return { geometry, material, texture }
}

function fitCamera(camera, bounds, width, height, view, padding=.53) {
  const size = bounds.getSize(new THREE.Vector3())
  const center = bounds.getCenter(new THREE.Vector3())
  camera.position.copy(center).addScaledVector(view, Math.max(1, size.length()) * 2)
  camera.lookAt(center)
  camera.updateMatrixWorld(true)
  const projection = new THREE.Box3()
  for (const x of [bounds.min.x, bounds.max.x]) {
    for (const y of [bounds.min.y, bounds.max.y]) {
      for (const z of [bounds.min.z, bounds.max.z]) {
        projection.expandByPoint(new THREE.Vector3(x, y, z).applyMatrix4(camera.matrixWorldInverse))
      }
    }
  }
  projection.getSize(size)
  const frame = Math.max(1, size.x, size.y * width / height) * padding
  camera.left = -frame
  camera.right = frame
  camera.top = frame * height / width
  camera.bottom = -camera.top
  camera.far = Math.max(10, 1 - projection.min.z)
  camera.updateProjectionMatrix()
}

export function createProjectPreviewRenderer(options={}) {
  const width=Number.isInteger(options.width)?Math.max(256,Math.min(2048,options.width)):768
  const height=Number.isInteger(options.height)?Math.max(256,Math.min(2048,options.height)):448
  const directionFor=angle=>new THREE.Vector3(...(instructionViews[angle]??instructionViews.iso)).normalize()
  const format=options.format==='png'?'image/png':'image/webp'
  const lightPreset=options.lighting==='cool'?[[0xd5e9ff,2.8,[1,2.7,1.6]],[0xb3caff,1.6,[-2,1.3,-1.5]]]:options.lighting==='warm'?[[0xffcf99,3,[1,2.7,1.6]],[0xffe5ca,1.2,[-2,1.3,-1.5]]]:[[0xffe5ca,2.6,[1,2.7,1.6]],[0xaacbff,1.8,[-2,1.3,-1.5]]]
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true })
  renderer.setSize(width, height, false)
  renderer.setClearColor(0, 0)
  const world = new THREE.Scene()
  world.add(new THREE.HemisphereLight(0xe3efff, 0x4c5260, 2.15))
  for (const [color, intensity, position] of lightPreset) {
    const light = new THREE.DirectionalLight(color, intensity)
    light.position.fromArray(position)
    world.add(light)
  }
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .01, 100)
  const contactShadow = makeContactShadow()
  const models = new Map(options.models??[]),ownedModels=new Set(),edgeCache=new Map()
  const outlineMaterial=new THREE.LineBasicMaterial({color:0x26303b,transparent:true,opacity:.8,depthTest:true,depthWrite:false,toneMapped:false})


  function surfaceView(solids,bounds,shot){
    const preferred=shot.angle??'iso',targets=solids.children.filter(o=>o.userData.instructionTarget)
    if(!shot.autoView||!targets.length)return preferred
    // Keep this bounded even on large assemblies. Check the planned direction
    // and its alternatives, using actual mesh occlusion rather than part boxes.
    const candidates=[...new Set([preferred,...(shot.viewCandidates??[]),'iso','iso-left','rear','iso-back-right','high-front','high-back','low-front','low-back','side','left','top','bottom'])].filter(v=>Object.hasOwn(instructionViews,v))
    const limit=solids.children.length>500?6:solids.children.length>180?9:14
    const w=192,h=136,target=new THREE.WebGLRenderTarget(w,h,{depthBuffer:true,stencilBuffer:false})
    target.texture.colorSpace=THREE.NoColorSpace
    const pixels=new Uint8Array(w*h*4),originalTarget=renderer.getRenderTarget(),originalClear=renderer.getClearColor(new THREE.Color()),originalAlpha=renderer.getClearAlpha(),originalAuto=renderer.autoClear
    const materials=[],saved=[],hidden=[],targetSet=new Set(targets)
    let result=preferred,best=-Infinity
    try{
      const black=new THREE.MeshBasicMaterial({color:0,side:THREE.DoubleSide,toneMapped:false})
      materials.push(black)
      for(const object of solids.children){
        const index=targets.indexOf(object)+1
        const mat=index?new THREE.MeshBasicMaterial({color:new THREE.Color().setRGB((index&255)/255,((index>>8)&255)/255,((index>>16)&255)/255),side:THREE.DoubleSide,toneMapped:false}):black
        if(index)materials.push(mat)
        object.traverse(mesh=>{if(mesh.isMesh){saved.push([mesh,mesh.material]);mesh.material=mat}})
        if(!targetSet.has(object))hidden.push([object,object.visible])
      }
      renderer.setRenderTarget(target);renderer.setClearColor(0,0);renderer.autoClear=true
      for(const angle of candidates.slice(0,limit)){
        const dir=directionFor(angle)
        fitCamera(camera,bounds,w,h,dir,.54)
        renderer.render(world,camera);renderer.readRenderTargetPixels(target,0,0,w,h,pixels)
        const visible=countInstructionPixels(pixels,targets.length)
        for(const [object] of hidden)object.visible=false
        let isolated
        try{
          renderer.render(world,camera);renderer.readRenderTargetPixels(target,0,0,w,h,pixels)
          isolated=countInstructionPixels(pixels,targets.length)
        }finally{for(const [object,value] of hidden)object.visible=value}
        let score=instructionVisibilityScore(visible,isolated)
        // The visibility ratio is primary; keep a readable insertion arrow.
        let arrow=0,n=0
        for(const t of shot.installationTracks??[]){if(t.kind==='manual')continue;const d=new THREE.Vector3(...t.from).sub(new THREE.Vector3(...t.to)).normalize();arrow+=Math.sqrt(Math.max(0,1-d.dot(dir)**2));n++}
        score+=(n?.35*arrow/n:0)+(angle===preferred?(shot.viewContinuity??.13):0)
        if(score>best){result=angle;best=score}
      }
    }catch(error){console.warn('Instruction surface view:',error.message);result=preferred}
    finally{
      for(const [mesh,material] of saved)mesh.material=material
      for(const [object,value] of hidden)object.visible=value
      renderer.setRenderTarget(originalTarget);renderer.setClearColor(originalClear,originalAlpha);renderer.autoClear=originalAuto
      for(const material of materials)material.dispose()
      target.dispose()
    }
    return result
  }

  return {
    async render(document, signal, shot={}) {
      const source = upgradeInlineEngineFan(promoteLegacyBelts(expandComponents(document, parts)))
      const designs = [...new Set(source.parts.map(part => String(part?.design ?? '')))]
        .filter(design => !models.has(design) && Object.hasOwn(parts, design))
      for (let start = 0; start < designs.length; start += 4) {
        signal.throwIfAborted()
        await Promise.allSettled(designs.slice(start, start + 4).map(async design => {
          const model = await loadPartModel(parts[design])
          if (model){models.set(design, model);ownedModels.add(design)}
        }))
      }
      signal.throwIfAborted()
      const poses = loadParts(source, models)
      if(options.requireAll===true&&poses.length!==source.parts.length)throw Error('incomplete_model_geometry')
      const layers = readSceneLayers(source.sceneLayers, new Set(poses.map(part => part.id)))
      const hidden = hiddenSceneParts(layers, poses)
      const visible = poses.filter(part => !hidden.has(part.id))
      if (!visible.length) return null

      const solids = new THREE.Group()
      world.add(solids)
      const emphasized=Array.isArray(shot.highlightIds)?new Set(shot.highlightIds):null
      for (const part of visible) {
        const object = partMesh(models.get(part.design), part.color ?? parts[part.design].color)
        if(emphasized&&!shot.keepColors&&!emphasized.has(part.id))object.userData.finish.color.lerp(new THREE.Color('#a5adb7'),.75)
        previewActuatorMesh(object,part)
        object.position.fromArray(part.position)
        object.quaternion.fromArray(part.rotation)
        object.scale.x = part.mirrored ? -1 : 1
        object.userData.instructionTarget=!!emphasized?.has(part.id)
        solids.add(object)
      }
      const byId = new Map(visible.map(part => [part.id, part]))
      const belts = createBeltScene(world, id => byId.get(id), () => {})
      const arrows=[]
      try {
        belts.set(assembleBelts(byId, source.belts).map(({ record }) => record))
        const bounds = new THREE.Box3().setFromObject(solids)
        if (bounds.isEmpty()) return null
        const chosenView=surfaceView(solids,bounds,shot)
        if(typeof shot.onView==='function')shot.onView(chosenView)
        if(shot.outlines){
          for(const object of solids.children){
            // Avoid retaining deformed or parameterized instance geometry in the edge cache.
            if(object.userData.flexBounds)continue
            for(const mesh of object.children.filter(m=>m.isMesh&&m.geometry?.getAttribute('position'))){
              if(!edgeCache.has(mesh.geometry))edgeCache.set(mesh.geometry,new THREE.EdgesGeometry(mesh.geometry,28))
              const edge=new THREE.LineSegments(edgeCache.get(mesh.geometry),outlineMaterial);edge.renderOrder=1;mesh.add(edge)
            }
          }
        }
        for(const track of (shot.installationTracks??[]).filter(t=>t.kind!=='manual').slice(0,12)){const end=new THREE.Vector3(...track.to),start=new THREE.Vector3(...track.from),delta=end.clone().sub(start),length=Math.min(36,delta.length());if(length<2)continue;const dir=delta.normalize(),origin=end.clone().addScaledVector(dir,-length);const arrow=new THREE.ArrowHelper(dir,origin,length,0xe68a12,Math.min(8,length*.35),Math.min(5,length*.24));arrow.line.material.depthTest=false;arrow.cone.material.depthTest=false;arrow.line.renderOrder=10;arrow.cone.renderOrder=10;world.add(arrow);arrows.push(arrow);bounds.expandByPoint(origin)}
        fitCamera(camera, bounds, width, height, directionFor(shot.autoView?chosenView:(shot.angle??options.angle)),options.framing==='wide'?.63:options.framing==='close'?.51:.53)
        const size = bounds.getSize(new THREE.Vector3())
        const center = bounds.getCenter(new THREE.Vector3())
        const shadow = new THREE.Mesh(contactShadow.geometry, contactShadow.material)
        shadow.rotation.x = -Math.PI / 2
        shadow.scale.set(Math.max(size.x, size.z, .5) * 1.24, Math.max(size.z, size.x * .55, .5) * 1.16, 1)
        shadow.position.set(center.x, bounds.min.y - Math.max(size.y, .5) * .035, center.z)
        shadow.renderOrder = -1
        shadow.name = 'preview-contact-shadow'
        if(options.shadow!==false)world.add(shadow)
        try {
          renderer.render(world, camera)
          return await new Promise(resolve => renderer.domElement.toBlob(resolve, format, .87))
        } finally {
          world.remove(shadow)
        }
      } finally {
        for(const arrow of arrows){world.remove(arrow);arrow.line.material.dispose();arrow.cone.material.dispose()}
        belts.dispose()
        for (const object of solids.children) object.userData.finish.dispose()
        world.remove(solids)
      }
    },
    dispose() {
      for (const [design, model] of models) {
        if (ownedModels.has(design)&&parts[design].pack) {
          for (const geometry of model.meshes) geometry.dispose()
        }
      }
      for(const edges of edgeCache.values())edges.dispose()
      edgeCache.clear();outlineMaterial.dispose()
      contactShadow.geometry.dispose()
      contactShadow.material.dispose()
      contactShadow.texture.dispose()
      renderer.dispose()
    },
  }
}
