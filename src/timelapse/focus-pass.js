import * as THREE from 'three'
// Lightweight screen-space depth of field, deliberately optional at high
// export resolutions. Depth is sampled from the actual scene, not a CSS blur.
export function createFocusPass(renderer){
 const camera=new THREE.OrthographicCamera(-1,1,1,-1,0,1),scene=new THREE.Scene()
 const geometry=new THREE.PlaneGeometry(2,2)
 const material=new THREE.ShaderMaterial({
  uniforms:{image:{value:null},depthMap:{value:null},texel:{value:new THREE.Vector2(1,1)},nearPlane:{value:1},farPlane:{value:30000},focus:{value:100},strength:{value:0}},
  vertexShader:'varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
  fragmentShader:`
   varying vec2 vUv;
   uniform sampler2D image,depthMap;
   uniform vec2 texel;
   uniform float nearPlane,farPlane,focus,strength;
   float viewDistance(vec2 uv){float d=texture2D(depthMap,uv).r;return nearPlane*farPlane/max(.0001,farPlane-d*(farPlane-nearPlane));}
   void main(){
    float z=viewDistance(vUv);
    float blur=clamp(abs(z-focus)/max(focus*.48,1.),0.,1.)*strength*7.;
    vec4 c=texture2D(image,vUv);float w=1.;
    for(int i=0;i<8;i++){
     float a=6.2831853*float(i)/8.;
     vec2 uv=clamp(vUv+vec2(cos(a),sin(a))*texel*blur,vec2(0.),vec2(1.));
     float other=viewDistance(uv);
     float weight=1.-.75*step(max(2.,focus*.12),abs(other-z));
     c+=texture2D(image,uv)*weight;w+=weight;
    }
    gl_FragColor=c/w;
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
   }`,depthTest:false,depthWrite:false,toneMapped:true
 })
 const quad=new THREE.Mesh(geometry,material);quad.frustumCulled=false;scene.add(quad)
 let target
 function disposeTarget(){if(target){target.depthTexture?.dispose();target.dispose();target=null}}
 function render(world,view,focus,strength,width,height){
  if(strength<=.001){renderer.render(world,view);return}
  if(!target||target.width!==width||target.height!==height){
   disposeTarget()
   target=new THREE.WebGLRenderTarget(width,height,{minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,depthBuffer:true,stencilBuffer:false})
   target.depthTexture=new THREE.DepthTexture(width,height,THREE.UnsignedIntType)
   material.uniforms.image.value=target.texture;material.uniforms.depthMap.value=target.depthTexture
   material.uniforms.texel.value.set(1/width,1/height)
  }
  material.uniforms.nearPlane.value=view.near;material.uniforms.farPlane.value=view.far
  material.uniforms.focus.value=focus;material.uniforms.strength.value=strength
  renderer.setRenderTarget(target)
  try{renderer.render(world,view)}finally{renderer.setRenderTarget(null)}
  renderer.render(scene,camera)
 }
 return {render,dispose(){disposeTarget();geometry.dispose();material.dispose()}}
}
