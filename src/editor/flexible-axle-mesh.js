import {BufferAttribute,BufferGeometry} from 'three'

// Native LDraw axles may have a single long quad along the shaft. Warping
// its four corners alone leaves a straight chord. Slice at arc-length
// intervals first, preserving the original cross-section and material.
export function subdivideFlexibleMesh(source,profile,step=5){
 const position=source.getAttribute('position'),normal=source.getAttribute('normal'),index=source.index
 const count=index?.count??position.count
 const start=profile.origin+profile.ends[0],end=start+profile.centerLength
 const n=Math.max(1,Math.ceil(profile.centerLength/step))
 const planes=Array.from({length:n+1},(_,i)=>start+(end-start)*i/n)
 const pos=[],norm=[],geometry=new BufferGeometry()
 const groups=source.groups.length?source.groups:[{start:0,count,materialIndex:0}]
 const read=i=>{const k=index?index.getX(i):i;return [position.getX(k),position.getY(k),position.getZ(k),normal?.getX(k)??0,normal?.getY(k)??0,normal?.getZ(k)??0]}
 const clip=(poly,x,above)=>{
  const out=[]
  for(let i=0;i<poly.length;i++){
   const a=poly[i],b=poly[(i+1)%poly.length],aa=above?a[0]>=x-1e-8:a[0]<=x+1e-8,bb=above?b[0]>=x-1e-8:b[0]<=x+1e-8
   if(aa)out.push(a)
   if(aa!==bb&&Math.abs(b[0]-a[0])>1e-12){const t=(x-a[0])/(b[0]-a[0]);out.push(a.map((v,k)=>v+(b[k]-v)*t))}
  }
  return out
 }
 function emit(poly){
  for(let i=1;i+1<poly.length;i++){
   const a=poly[0],b=poly[i],c=poly[i+1],u=b.slice(0,3).map((v,j)=>v-a[j]),v=c.slice(0,3).map((x,j)=>x-a[j])
   if(Math.hypot(u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0])<1e-9)continue
   for(const p of [a,b,c]){pos.push(...p.slice(0,3));if(normal){const len=Math.hypot(...p.slice(3));norm.push(...p.slice(3).map(x=>len?x/len:0))}}
  }
 }
 for(const group of groups){
  const first=pos.length/3
  for(let i=group.start;i<Math.min(count,group.start+group.count);i+=3){
   const tri=[read(i),read(i+1),read(i+2)]
   let rest=tri
   const lo=Math.min(...tri.map(v=>v[0])),hi=Math.max(...tri.map(v=>v[0]))
   for(const x of planes){
    if(x<=lo+1e-8||x>=hi-1e-8)continue
    emit(clip(rest,x,false));rest=clip(rest,x,true)
   }
   emit(rest)
  }
  geometry.addGroup(first,pos.length/3-first,group.materialIndex)
 }
 geometry.setAttribute('position',new BufferAttribute(new Float32Array(pos),3))
 if(normal)geometry.setAttribute('normal',new BufferAttribute(new Float32Array(norm),3))
 else geometry.computeVertexNormals()
 geometry.userData={...source.userData}
 return geometry
}
