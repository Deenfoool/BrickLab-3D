import * as THREE from 'three'

// Procedural oak surface: no network image, license or download dependency.
export function createWorkbench(){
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
 const group=new THREE.Group(),geometry=new THREE.BoxGeometry(1800,35,1800)
 const material=new THREE.MeshStandardMaterial({map:texture,roughness:.78,metalness:0})
 const table=new THREE.Mesh(geometry,material);table.position.y=-17.6;table.receiveShadow=true;group.add(table)
 // Soft domestic palette rather than an image that obscures the model.
 const sky=new THREE.Color('#d7d1c5'),fog=new THREE.FogExp2(sky,.0008)
 return {group,sky,fog,dispose(){geometry.dispose();material.dispose();texture.dispose()}}
}
