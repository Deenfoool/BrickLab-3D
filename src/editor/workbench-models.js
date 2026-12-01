import * as THREE from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'

const assetRoot=new URL('../../assets/workbench/',import.meta.url)
export async function loadWorkbenchAsset(file){
 const gltf=await new GLTFLoader().loadAsync(new URL(file,assetRoot).href)
 return gltf.scene
}
export function disposeWorkbenchAsset(root){
 const geometries=new Set(),materials=new Set(),textures=new Set(),images=new Set()
 root.traverse(o=>{
  if(o.geometry)geometries.add(o.geometry)
  for(const m of Array.isArray(o.material)?o.material:o.material?[o.material]:[]){
   materials.add(m)
   for(const v of Object.values(m))if(v?.isTexture){textures.add(v);if(v.source?.data?.close)images.add(v.source.data)}
  }
 })
 for(const g of geometries)g.dispose()
 for(const m of materials)m.dispose()
 for(const t of textures)t.dispose()
 for(const image of images)image.close()
}
// Stretch the central span while preserving the original corner/leg widths.
// Edge bands scale with the height, not the much larger tabletop span.
function stretch(value,min,max,target,scale){
 const length=max-min,edge=Math.min(length*.16,target/(2*scale)*.85)
 const corner=edge*scale,offset=value-min
 if(offset<edge)return -target/2+offset*scale
 if(offset>length-edge)return target/2-(length-offset)*scale
 return -target/2+corner+(offset-edge)*(target-2*corner)/(length-2*edge)
}
export function fitTable(model,{width=6000,depth=3500,height=1875}={}){
 model.updateMatrixWorld(true)
 const initial=new THREE.Box3().setFromObject(model)
 const initialSize=initial.getSize(new THREE.Vector3())
 if(initialSize.z>initialSize.x)model.rotation.y+=Math.PI/2
 model.updateMatrixWorld(true)
 const box=new THREE.Box3().setFromObject(model),size=box.getSize(new THREE.Vector3())
 if(Math.min(size.x,size.y,size.z)<=0)throw Error('Invalid table bounds')
 const result=new THREE.Group(),scale=height/size.y,point=new THREE.Vector3()
 model.traverse(o=>{
  if(!o.isMesh)return
  const g=o.geometry.clone()
  g.applyMatrix4(o.matrixWorld)
  const p=g.attributes.position
  for(let i=0;i<p.count;i++){
   point.fromBufferAttribute(p,i)
   p.setXYZ(i,stretch(point.x,box.min.x,box.max.x,width,scale),(point.y-box.max.y)*scale-.1,stretch(point.z,box.min.z,box.max.z,depth,scale))
  }
  p.needsUpdate=true;g.computeBoundingBox();g.computeBoundingSphere()
  const mesh=new THREE.Mesh(g,o.material);mesh.receiveShadow=true;result.add(mesh)
 })
 if(!result.children.length)throw Error('No table meshes')
 return result
}
function axialData(root,endFraction=.045){
 root.updateMatrixWorld(true)
 const box=new THREE.Box3().setFromObject(root),size=box.getSize(new THREE.Vector3()),center=box.getCenter(new THREE.Vector3())
 const axis=['x','y','z'].sort((a,b)=>size[b]-size[a])[0]
 if(!Number.isFinite(size[axis])||size[axis]<=0)throw Error('Invalid tool bounds')
 const transverse=['x','y','z'].filter(a=>a!==axis),point=new THREE.Vector3()
 const ends=[{min:[Infinity,Infinity],max:[-Infinity,-Infinity]},{min:[Infinity,Infinity],max:[-Infinity,-Infinity]}]
 root.traverse(o=>{
  if(!o.isMesh)return
  const p=o.geometry.attributes.position
  for(let i=0;i<p.count;i++){
   point.fromBufferAttribute(p,i).applyMatrix4(o.matrixWorld)
   const t=(point[axis]-box.min[axis])/size[axis]
   const k=t<endFraction?0:t>1-endFraction?1:-1
   if(k<0)continue
   transverse.forEach((a,j)=>{ends[k].min[j]=Math.min(ends[k].min[j],point[a]);ends[k].max[j]=Math.max(ends[k].max[j],point[a])})
  }
 })
 const spans=ends.map(e=>e.max.map((v,i)=>Math.max(0,v-e.min[i])))
 const area=spans.map(s=>s[0]*s[1])
 return {axis,size,center,box,spans,area,narrow:area[0]<area[1]?0:1}
}
function normalizeAxial(root,direction,length,tipAtOrigin=false,data=axialData(root)){
 const axis=new THREE.Vector3()
 // Positive battery terminal points +X. Screwdriver tip points -Y.
 axis[data.axis]=data.narrow===1?1:-1
 const group=new THREE.Group(),oriented=new THREE.Group(),holder=new THREE.Group()
 oriented.add(root);oriented.position.copy(data.center).negate()
 holder.add(oriented);holder.quaternion.setFromUnitVectors(axis,direction)
 holder.scale.setScalar(length/data.size[data.axis]);group.add(holder)
 if(tipAtOrigin){group.updateMatrixWorld(true);holder.position.y-=new THREE.Box3().setFromObject(group).min.y}
 return group
}
export function prepareBattery(model){
 const data=axialData(model,.012)
 const broad=Math.max(...data.area),narrow=Math.min(...data.area)
 if(!Number.isFinite(broad)||broad<=0||narrow/broad>.75)throw Error('AA terminal direction is ambiguous')
 return normalizeAxial(model,new THREE.Vector3(1,0,0),127,false,data)
}
function screwdriverCandidate(model){
 let named
 model.traverse(o=>{if(!named&&/phillips|cross.?head|kreuz|pozidriv/i.test(o.name)&&!new THREE.Box3().setFromObject(o).isEmpty())named=o})
 if(named)return named
 // The source is a pair. Only choose an isolated elongated mesh if both
 // tools can be distinguished by the transverse shape of their narrow tips.
 const candidates=[]
 model.traverse(o=>{
  if(!o.isMesh)return
  const d=axialData(o),dims=Object.values({x:d.size.x,y:d.size.y,z:d.size.z}).sort((a,b)=>b-a)
  if(dims[0]<3*dims[1])return
  const s=d.spans[d.narrow],ratio=Math.min(...s)/Math.max(...s)
  if(Number.isFinite(ratio))candidates.push({object:o,ratio})
 })
 if(candidates.length!==2)return null
 candidates.sort((a,b)=>b.ratio-a.ratio)
 return candidates[0].ratio>.6&&candidates[1].ratio<.45?candidates[0].object:null
}
export function prepareScrewdriver(model){
 model.updateMatrixWorld(true)
 const candidate=screwdriverCandidate(model)
 if(!candidate)return null
 const copy=candidate.clone(true),transform=new THREE.Group()
 if(candidate.parent){transform.matrix.copy(candidate.parent.matrixWorld);transform.matrixAutoUpdate=false}
 transform.add(copy);transform.updateMatrixWorld(true)
 return normalizeAxial(transform,new THREE.Vector3(0,-1,0),110,true)
}
