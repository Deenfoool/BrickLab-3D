import * as THREE from 'three'
import {LDrawLoader} from 'three/addons/loaders/LDrawLoader.js'
import {LDrawConditionalLineMaterial} from 'three/addons/materials/LDrawConditionalLineMaterial.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {showcasePose} from './auth-vehicle-motion.js?v=1'

const source=new URL('../../assets/startup/42099-hero.mpd?v=1',import.meta.url)
const palette=new URL('../../assets/ldraw/material-fallbacks.ldr?v=full-palette',import.meta.url)
const nameOf=o=>String(o?.name??'').toLowerCase().replaceAll('\\','/')
const gearFiles=new Set(['32270.dat','6589.dat'])
const wheelFiles=new Set(['15038.dat','23798.dat'])
const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z)
function ancestor(object,test){
 for(let o=object;o;o=o.parent)if(test(o))return o
 return null
}
function geometrySlice(source,start,count,matrix){
 const geom=new THREE.BufferGeometry()
 for(const name of ['position','normal']){
  const attr=source.getAttribute(name);if(!attr)continue
  const data=new Float32Array(count*3)
  for(let i=0;i<count;i++){data[i*3]=attr.getX(start+i);data[i*3+1]=attr.getY(start+i);data[i*3+2]=attr.getZ(start+i)}
  geom.setAttribute(name,new THREE.BufferAttribute(data,3))
 }
 geom.applyMatrix4(matrix)
 // Mirrored parts need corrected triangle winding once baked into a batch.
 if(matrix.determinant()<0)for(const attr of Object.values(geom.attributes))for(let i=0;i+2<attr.count;i+=3)for(let k=0;k<3;k++){
  const a=i*3+k,b=(i+2)*3+k,tmp=attr.array[a];attr.array[a]=attr.array[b];attr.array[b]=tmp
 }
 if(!geom.getAttribute('normal'))geom.computeVertexNormals()
 return geom
}
// Batch surfaces by animated unit and original material; no editor/physics
// runtime, no thousands of independently drawn pins or primitive meshes.
export function makeAssembly(raw,resources){
 raw.updateMatrixWorld(true)
 const root=new THREE.Group(),units=[],byKey=new Map()
 function create(key,kind,pivot,parent=null,axis=V(1,0,0)){
  if(byKey.has(key))return byKey.get(key)
  const group=new THREE.Group(),base=pivot.clone().sub(parent?.pivot??V())
  group.position.copy(base);(parent?.group??root).add(group)
  const u={group,pivot,base,kind,axis,buckets:new Map()}
  units.push(u);byKey.set(key,u);return u
 }
 const main=create('main','main',V())
 function assemblyUnit(o){
  const body=ancestor(o,x=>nameOf(x)==='42099 - bodywork.ldr')
  if(body)return create(body,'body',body.getWorldPosition(V()))
  const front=ancestor(o,x=>nameOf(x)==='42099 - frontaxle.ldr')
  if(front)return create(front,'front',front.getWorldPosition(V()))
  const rear=ancestor(o,x=>nameOf(x)==='42099 - rearaxle.ldr')
  if(rear)return create(rear,'rear',rear.getWorldPosition(V()))
  return main
 }
 try{
  raw.traverse(o=>{
   if(!o.isMesh)return
   const wheel=ancestor(o,x=>wheelFiles.has(nameOf(x))&&x.parent===raw)
   let target
   if(wheel){
    const p=wheel.getWorldPosition(V()),key='wheel-'+(p.x>0?'right':'left')+'-'+(p.z>0?'rear':'front')
    // Wheel and tyre references have the same Y/Z centre in the source;
    // their axial offsets are preserved relative to the common X-axis pivot.
    target=create(key,p.x>0?'wheelRight':'wheelLeft',V(Math.sign(p.x)*228,p.y,p.z))
   }else{
    const parent=assemblyUnit(o),gear=ancestor(o,x=>gearFiles.has(nameOf(x)))
    if(gear&&(parent.kind==='front'||parent.kind==='rear')){
     let u=byKey.get(gear)
     if(!u){
      const size=new THREE.Box3().setFromObject(gear).getSize(V()),dims=[size.x,size.y,size.z]
      const axis=V();axis.setComponent(dims.indexOf(Math.min(...dims)),1)
      u=create(gear,'gear',gear.getWorldPosition(V()),parent,axis)
     }
     target=u
    }else target=parent
   }
   let source=o.geometry,copy
   if(source.index){copy=source.toNonIndexed();source=copy}
   const mats=Array.isArray(o.material)?o.material:[o.material]
   const groups=source.groups.length?source.groups:[{start:0,count:source.attributes.position.count,materialIndex:0}]
   const matrix=new THREE.Matrix4().makeTranslation(-target.pivot.x,-target.pivot.y,-target.pivot.z).multiply(o.matrixWorld)
   for(const g of groups){
    const mat=mats[g.materialIndex??0],count=Math.min(g.count,source.attributes.position.count-g.start)
    if(!mat||count<=0||count%3!==0)continue
    const part=geometrySlice(source,g.start,count,matrix)
    if(!target.buckets.has(mat))target.buckets.set(mat,[])
    target.buckets.get(mat).push(part)
   }
   copy?.dispose()
  })
  for(const u of units)for(const [material,geometries] of u.buckets){
   const merged=mergeGeometries(geometries,false)
   if(!merged)throw Error('Cannot batch LDraw surfaces')
   resources.geometries.add(merged);u.group.add(new THREE.Mesh(merged,material))
  }
 }finally{for(const u of units){for(const geometries of u.buckets.values())for(const g of geometries)g.dispose();u.buckets.clear()}}
 if(!units.some(u=>u.kind==='body')||units.filter(u=>u.kind.startsWith('wheel')).length!==4||!units.some(u=>u.kind==='front')||!units.some(u=>u.kind==='rear'))throw Error('Incomplete showcase structure')
 return {root,units}
}
function move(units,pose){
 const e=pose.separation
 for(const u of units){
  u.group.position.copy(u.base);u.group.quaternion.identity()
  if(u.kind==='body')u.group.position.y-=210*e
  if(u.kind==='front'){u.group.position.z-=95*e;u.group.position.y+=65*e;u.group.rotation.z=pose.axle}
  if(u.kind==='rear'){u.group.position.z+=95*e;u.group.position.y+=65*e;u.group.rotation.z=-pose.axle}
  if(u.kind==='wheelRight'||u.kind==='wheelLeft'){
   u.group.position.x+=(u.kind==='wheelRight'?1:-1)*145*e;u.group.position.y+=24*e
   u.group.quaternion.setFromAxisAngle(u.axis,pose.wheel)
  }
  if(u.kind==='gear')u.group.quaternion.setFromAxisAngle(u.axis,pose.gear)
 }
}
async function fetchText(url,signal){
 const res=await fetch(url,{signal})
 if(!res.ok)throw Error('Showcase asset: HTTP '+res.status)
 return res.text()
}
export async function mountAuthVehicle(host,fallback,signal){
 if(signal.aborted)return
 let renderer,raf=0,observer,visibility,disposed=false,active=true,ready=false,slowFrames=0,lastDraw=0,lastTick=0,elapsed=0
 const resources={geometries:new Set(),materials:new Set()},pointer=V(),target=V()
 const world=new THREE.Scene(),camera=new THREE.OrthographicCamera(-1,1,1,-1,.1,100),spin=new THREE.Group()
 let units=[],radius=1,aspect=1
 world.add(spin,new THREE.HemisphereLight(0xe4efff,0x53504a,2.1))
 for(const [color,power,pos] of [[0xffe6c6,2.5,[3,5,4]],[0xffaa35,1.9,[-3,2,-3]],[0xa8c6ff,1.4,[0,3,-4]]]){
  const light=new THREE.DirectionalLight(color,power);light.position.fromArray(pos);world.add(light)
 }
 function dispose(){
  if(disposed)return;disposed=true
  signal.removeEventListener('abort',dispose)
  cancelAnimationFrame(raf);observer?.disconnect();visibility?.disconnect()
  document.removeEventListener('visibilitychange',wake);window.removeEventListener('resize',resize)
  host.removeEventListener('pointermove',onPointer);host.removeEventListener('pointerleave',onLeave)
  if(renderer){renderer.domElement.removeEventListener('webglcontextlost',contextLost);renderer.domElement.remove();renderer.dispose();renderer.forceContextLoss?.()}
  for(const g of resources.geometries)g.dispose()
  for(const m of resources.materials)m.dispose()
  fallback.hidden=false;host.removeAttribute('data-live')
 }
 function frameCamera(separation=0){
  const frame=radius*(1.02+.26*separation)
  camera.left=-frame*Math.max(1,aspect);camera.right=-camera.left;camera.top=frame*Math.max(1,1/aspect);camera.bottom=-camera.top
  camera.updateProjectionMatrix()
 }
 function resize(){
  if(!renderer||disposed)return
  const w=host.clientWidth,h=host.clientHeight
  if(w<2||h<2)return
  renderer.setSize(w,h,false);aspect=w/h;frameCamera(showcasePose(elapsed).separation)
  if(ready)renderer.render(world,camera)
 }
 function onPointer(event){
  const rect=host.getBoundingClientRect()
  if(rect.width&&rect.height)target.set((event.clientX-rect.left)/rect.width-.5,(event.clientY-rect.top)/rect.height-.5,0)
 }
 function onLeave(){target.set(0,0,0)}
 function contextLost(event){event.preventDefault();dispose()}
 function wake(){
  if(disposed||!ready)return
  cancelAnimationFrame(raf);raf=0;lastTick=0;lastDraw=0
  if(!document.hidden&&active)raf=requestAnimationFrame(tick)
 }
 function tick(now){
  if(disposed||document.hidden||!active)return
  if(lastDraw&&now-lastDraw<1000/30-1){raf=requestAnimationFrame(tick);return}
  if(lastTick){
   const delta=now-lastTick
   if(delta>85)slowFrames++;else slowFrames=Math.max(0,slowFrames-1)
   if(slowFrames>12){dispose();return}
   elapsed+=Math.min(delta,100)/1000
  }
  lastTick=now;lastDraw=now
  const pose=showcasePose(elapsed)
  pointer.lerp(target,.08);move(units,pose);spin.rotation.y=pose.orbit+.43
  camera.position.set((.95+pointer.x*.18)*radius,(.7-pointer.y*.12)*radius,1.35*radius).setLength(radius*3)
  camera.lookAt(0,0,0);frameCamera(pose.separation)
  try{renderer.render(world,camera)}catch{dispose();return}
  raf=requestAnimationFrame(tick)
 }
 signal.addEventListener('abort',dispose,{once:true})
 try{
  const [data,colors]=await Promise.all([fetchText(source,signal),fetchText(palette,signal)])
  if(disposed||signal.aborted)return
  // Embedded dependency closure is proven at build time. Never allow the
  // loader to fetch unknown individual parts from the network.
  const manager=new THREE.LoadingManager()
  manager.setURLModifier(()=>{throw Error('Unexpected external showcase dependency')})
  const loader=new LDrawLoader(manager).setConditionalLineMaterial(LDrawConditionalLineMaterial)
  loader.parseMaterials(colors);loader.addDefaultMaterials();loader.smoothNormals=true
  const raw=await new Promise((resolve,reject)=>loader.parse(data,resolve,reject))
  const originalGeometries=new Set()
  raw.traverse(o=>{if(o.geometry)originalGeometries.add(o.geometry);for(const mat of Array.isArray(o.material)?o.material:[o.material])if(mat)resources.materials.add(mat)})
  if(disposed||signal.aborted){for(const g of originalGeometries)g.dispose();for(const m of resources.materials)m.dispose();return}
  let assembly
  try{assembly=makeAssembly(raw,resources)}finally{for(const g of originalGeometries)g.dispose()}
  units=assembly.units
  assembly.root.rotation.x=Math.PI;spin.add(assembly.root);spin.updateMatrixWorld(true)
  const bounds=new THREE.Box3().setFromObject(assembly.root),size=bounds.getSize(V()),center=bounds.getCenter(V())
  if(bounds.isEmpty()||!Number.isFinite(size.length())||size.length()<1)throw Error('Invalid showcase bounds')
  const scale=2/Math.max(size.x,size.y,size.z)
  assembly.root.scale.setScalar(scale);assembly.root.position.copy(center).multiplyScalar(-scale)
  radius=Math.max(1,size.length()*scale/2)
  const grid=new THREE.GridHelper(3.2,16,0xba884d,0x7d8592)
  grid.position.y=-size.y*scale/2-.23
  grid.material.transparent=true;grid.material.opacity=.14;grid.material.depthWrite=false
  resources.geometries.add(grid.geometry);resources.materials.add(grid.material);world.add(grid)
  renderer=new THREE.WebGLRenderer({alpha:true,antialias:true,powerPreference:'low-power'})
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.25));renderer.setClearColor(0,0)
  renderer.outputColorSpace=THREE.SRGBColorSpace
  renderer.domElement.className='account-vehicle-canvas';renderer.domElement.setAttribute('aria-hidden','true')
  renderer.domElement.addEventListener('webglcontextlost',contextLost)
  host.append(renderer.domElement)
  camera.position.set(radius,radius*.7,radius*1.35);camera.lookAt(0,0,0)
  resize();move(units,showcasePose(0));spin.rotation.y=.43;renderer.render(world,camera)
  ready=true;fallback.hidden=true;host.dataset.live='true'
  if(typeof ResizeObserver==='function'){observer=new ResizeObserver(resize);observer.observe(host)}else window.addEventListener('resize',resize)
  if(typeof IntersectionObserver==='function'){visibility=new IntersectionObserver(entries=>{active=entries[0]?.isIntersecting??true;wake()});visibility.observe(host)}
  document.addEventListener('visibilitychange',wake)
  host.addEventListener('pointermove',onPointer);host.addEventListener('pointerleave',onLeave)
  wake()
 }catch(error){dispose();if(!signal.aborted)console.warn('BrickLab auth showcase:',error.message)}
}
