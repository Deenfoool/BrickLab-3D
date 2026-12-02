import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
const three=new URL('../vendor/three/build/three.module.min.js',import.meta.url).href
registerHooks({resolve(specifier,context,next){return next(specifier==='three'?three:specifier,context)}})
const THREE=await import('three')
const {createPowerFlowXray,visibleFlowParts,clampFlowOpacity}=await import('../src/editor/power-flow-xray.js')
const {transmissionMap,transmissionColors}=await import('../src/editor/transmission-map.js')
function fixture(){
 const geometry=new THREE.BoxGeometry(1,1,1),original=new THREE.MeshBasicMaterial({color:0x123456})
 const body=new THREE.Group(),source=new THREE.Mesh(geometry,original);body.add(source);body.position.set(1,2,3);body.scale.x=-1;body.updateMatrixWorld(true)
 const objects=new Map([['shaft',body],['hidden',new THREE.Group()]]);objects.get('hidden').visible=false
 let target=null,alpha=1,color=new THREE.Color(0x16191f)
 const calls=[],renderer={autoClear:true,getDrawingBufferSize:v=>v.set(640,480),getRenderTarget:()=>target,setRenderTarget:v=>target=v,getClearAlpha:()=>alpha,getClearColor:v=>v.copy(color),setClearColor:(c,a)=>{color.set(c);alpha=a},render(scene){calls.push({scene,target,alpha,autoClear:this.autoClear})}}
 return {objects,source,body,geometry,original,calls,renderer,get target(){return target},get alpha(){return alpha},color}
}
test('Power Flow shows only visible solver categories and retains existing ratio classification',()=>{
 const f=fixture(),categories=new Map([['shaft','positive'],['hidden','moving'],['missing','driver'],['invalid','bogus']])
 assert.deepEqual(visibleFlowParts(categories,f.objects),[['shaft','positive']])
 assert.equal(clampFlowOpacity(0),.35);assert.equal(clampFlowOpacity(3),.95);assert.equal(clampFlowOpacity(NaN),.78)
 assert.deepEqual([...transmissionMap({ok:true,spins:new Map([['driver',{ratio:1}],['shaft',{ratio:-.8}]])},'driver')],[['shaft','negative']])
})
test('X-ray uses independent depth target, shared live transforms and restores renderer state',()=>{
 const f=fixture(),camera=new THREE.PerspectiveCamera(),flow=createPowerFlowXray(f.renderer,f.objects)
 const categories=new Map([['shaft','driver'],['hidden','moving']])
 assert.equal(flow.render(camera,{categories,opacity:.8}),true)
 assert.equal(f.calls.length,2)
 const [pass,overlay]=f.calls
 assert.ok(pass.target?.depthBuffer);assert.equal(pass.alpha,0);assert.equal(pass.target.width,640)
 assert.equal(overlay.target,null);assert.equal(overlay.autoClear,false)
 const [mesh]=pass.scene.children.filter(c=>c.isMesh)
 assert.equal(mesh.geometry,f.geometry);assert.equal(mesh.matrixWorld,f.source.matrixWorld)
 assert.equal(mesh.material.color.getHex(),transmissionColors.driver)
 assert.equal(f.source.material,f.original);assert.equal(f.body.visible,true)
 assert.equal(overlay.scene.children[0].material.uniforms.opacity.value,.8)
 f.body.position.x=42;f.body.updateMatrixWorld(true)
 assert.equal(mesh.matrixWorld.elements[12],42)
 assert.equal(f.target,null);assert.equal(f.alpha,1);assert.equal(f.renderer.autoClear,true)
 f.body.visible=false;assert.equal(flow.render(camera,{categories,opacity:.8}),false)
 assert.equal(pass.scene.children.filter(c=>c.isMesh).length,0)
 flow.dispose()
})
test('X-ray cleanup does not dispose shared model geometry or original material',()=>{
 const f=fixture(),flow=createPowerFlowXray(f.renderer,f.objects)
 let disposed=0;f.geometry.addEventListener('dispose',()=>disposed++);f.original.addEventListener('dispose',()=>disposed++)
 flow.render(new THREE.PerspectiveCamera(),{categories:new Map([['shaft','negative']]),opacity:.78})
 flow.remove('shaft');flow.dispose();assert.equal(disposed,0)
})
