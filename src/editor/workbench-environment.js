import * as THREE from 'three'
import {roomOption} from './workbench-options.js?v=gallery-1'
import {loadWorkbenchAsset,fitTable,disposeWorkbenchAsset} from './workbench-models.js?v=table-1'

// Procedural oak surface: no network image, license or download dependency.
export function createWorkbench({environment='table',onBackgroundReady=()=>{},width=6000,depth=3500}={}){
 const option=roomOption(environment)
 if(!option)throw new RangeError('Unknown room environment: '+environment)
 const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=1024
 const ctx=canvas.getContext('2d')
 let seed=3819
 const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
 ctx.fillStyle='#bd946b';ctx.fillRect(0,0,1024,1024)
 for(let x=0;x<1024;x+=256){
  const tone=rand()*20-10
  ctx.fillStyle='rgba('+Math.round(155+tone)+',105,62,.13)';ctx.fillRect(x,0,256,1024)
  ctx.fillStyle='rgba(77,42,19,.25)';ctx.fillRect(x,0,1.5,1024)
  for(let i=0;i<190;i++){
   const a=x+rand()*256
   ctx.beginPath();ctx.moveTo(a,0)
   for(let y=32;y<=1024;y+=32)ctx.lineTo(a+Math.sin(y*.015+i)*2+Math.sin(y*.003+i)*5,y)
   ctx.strokeStyle=rand()>.5?'rgba(75,41,20,.055)':'rgba(255,230,182,.11)'
   ctx.lineWidth=.5+rand()*1.7;ctx.stroke()
  }
 }
 const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace
 texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.repeat.set(3,3);texture.anisotropy=4
 const group=new THREE.Group(),geometry=new THREE.BoxGeometry(width,35,depth)
 const material=new THREE.MeshStandardMaterial({map:texture,roughness:.78,metalness:0})
 const table=new THREE.Mesh(geometry,material);table.position.y=-17.6;table.receiveShadow=true;group.add(table)
 // Real CC0 equirectangular room panorama, served from the same origin.
 // The neutral background stays usable while loading or if the asset is unavailable.
 const fallback=new THREE.Color('#d7d1c5')
 let panorama=null,disposed=false,tableSource,tableModel
 loadWorkbenchAsset('wooden_table_02/model.gltf').then(source=>{
  if(disposed){disposeWorkbenchAsset(source);return}
  try{tableModel=fitTable(source,{width,depth,height:1875});tableSource=source;group.add(tableModel);table.visible=false;onBackgroundReady()}
  catch(error){disposeWorkbenchAsset(source);console.warn('BrickLab table unavailable; using fallback',error)}
 }).catch(error=>{if(!disposed)console.warn('BrickLab table unavailable; using fallback',error)})
 const pending=new THREE.TextureLoader().load(
  new URL('../../assets/environments/'+option.file,import.meta.url).href,
  loaded=>{
   if(disposed){loaded.dispose();return}
   loaded.colorSpace=THREE.SRGBColorSpace
   loaded.mapping=THREE.EquirectangularReflectionMapping
   loaded.needsUpdate=true
   panorama=loaded
   onBackgroundReady()
  },
  undefined,
  ()=>{if(!disposed)console.warn('BrickLab room panorama unavailable: '+option.id+'; using neutral background')}
 )
 return {group,get sky(){return panorama??fallback},fog:null,dispose(){
  disposed=true;geometry.dispose();material.dispose();texture.dispose();pending.dispose()
  if(tableModel)tableModel.traverse(o=>o.geometry?.dispose());if(tableSource)disposeWorkbenchAsset(tableSource)
 }}
}
