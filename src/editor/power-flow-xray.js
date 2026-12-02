import {
 Color, DirectionalLight, HemisphereLight, Mesh, MeshStandardMaterial, OrthographicCamera,
 PlaneGeometry, Scene, ShaderMaterial, Vector2, WebGLRenderTarget, LinearFilter,
} from 'three'
import {transmissionColors} from './transmission-map.js?v=power-xray-1'

// Render only solver-confirmed moving parts in a separate depth buffer.
// Composite their shaded surfaces once: no order-dependent transparent
// triangles, no depth conflicts with the opaque bodywork.
export const clampFlowOpacity=value=>Number.isFinite(value)?Math.max(.35,Math.min(.95,value)):.78
export function visibleFlowParts(categories,objects){
 return [...categories].filter(([id,category])=>Object.hasOwn(transmissionColors,category)&&objects.get(id)?.visible)
}
export function createPowerFlowXray(renderer,objects){
 const scene=new Scene()
 scene.add(new HemisphereLight(0xf0f6ff,0x59607c,2.1))
 for(const [color,power,position] of [[0xfff0de,2.25,[100,190,95]],[0xd5e5ff,1.4,[-110,80,-155]]]){
  const light=new DirectionalLight(color,power);light.position.fromArray(position);scene.add(light)
 }
 const materials=new Map(Object.entries(transmissionColors).map(([key,color])=>[key,new MeshStandardMaterial({
  color,roughness:.48,metalness:.03,emissive:color,emissiveIntensity:.13,toneMapped:false,
 })]))
 const cache=new Map(),size=new Vector2(),savedColor=new Color()
 const target=new WebGLRenderTarget(1,1,{minFilter:LinearFilter,magFilter:LinearFilter,depthBuffer:true,stencilBuffer:false})
 const composite=new Scene(),camera2D=new OrthographicCamera(-1,1,1,-1,0,1)
 const material=new ShaderMaterial({
  uniforms:{image:{value:target.texture},opacity:{value:.78}},
  vertexShader:'varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
  fragmentShader:`
   varying vec2 vUv;
   uniform sampler2D image;
   uniform float opacity;
   void main(){
    vec4 c=texture2D(image,vUv);
    if(c.a<=.001)discard;
    gl_FragColor=vec4(c.rgb/max(c.a,.001),c.a*opacity);
    #include <colorspace_fragment>
   }`,
  transparent:true,depthTest:false,depthWrite:false,toneMapped:false,
 })
 const quad=new Mesh(new PlaneGeometry(2,2),material);quad.frustumCulled=false;composite.add(quad)
 function remove(id){const entry=cache.get(id);if(!entry)return;scene.remove(...entry.meshes.map(m=>m.copy));cache.delete(id)}
 function clear(){for(const id of cache.keys())remove(id)}
 function render(camera,flow){
  if(!flow){clear();return false}
  const visible=visibleFlowParts(flow.categories,objects),wanted=new Set(visible.map(([id])=>id))
  for(const id of cache.keys())if(!wanted.has(id)||cache.get(id).object!==objects.get(id))remove(id)
  if(!visible.length)return false
  for(const [id,category] of visible){
   const object=objects.get(id)
   let entry=cache.get(id)
   if(!entry){
    const meshes=object.children.filter(source=>source.isMesh).map(source=>{
     const copy=new Mesh(source.geometry,materials.get(category))
     copy.matrixAutoUpdate=false;copy.matrixWorldAutoUpdate=false
     copy.matrixWorld=source.matrixWorld
     scene.add(copy);return {source,copy}
    })
    entry={object,meshes};cache.set(id,entry)
   }
   for(const {source,copy} of entry.meshes){copy.visible=source.visible;copy.material=materials.get(category)}
  }
  renderer.getDrawingBufferSize(size)
  if(size.x<1||size.y<1)return false
  if(target.width!==size.x||target.height!==size.y)target.setSize(size.x,size.y)
  const previous=renderer.getRenderTarget(),autoClear=renderer.autoClear,alpha=renderer.getClearAlpha()
  renderer.getClearColor(savedColor)
  material.uniforms.opacity.value=clampFlowOpacity(flow.opacity)
  try{
   renderer.setRenderTarget(target);renderer.setClearColor(0,0);renderer.autoClear=true
   renderer.render(scene,camera)
   renderer.setRenderTarget(previous);renderer.setClearColor(savedColor,alpha);renderer.autoClear=false
   renderer.render(composite,camera2D)
  }finally{renderer.setRenderTarget(previous);renderer.setClearColor(savedColor,alpha);renderer.autoClear=autoClear}
  return true
 }
 function dispose(){clear();for(const m of materials.values())m.dispose();target.dispose();material.dispose();quad.geometry.dispose()}
 return {render,remove,dispose}
}
