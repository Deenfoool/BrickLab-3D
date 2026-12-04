// Continuous separating-axis test for two triangles under translation only.
// A moves by delta*t, 0<=t<=1. Touching is conservatively counted as a hit.
// Extra in-plane axes cover coplanar triangles. No angular motion is claimed.
const sub=(a,b)=>a.map((v,i)=>v-b[i])
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0)
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
export function sweptTriangleContact(a,b,delta){
 const ae=a.map((p,i)=>sub(a[(i+1)%3],p)),be=b.map((p,i)=>sub(b[(i+1)%3],p))
 const na=cross(ae[0],ae[1]),nb=cross(be[0],be[1])
 if(Math.hypot(...na)<1e-10||Math.hypot(...nb)<1e-10)return true
 const axes=[na,nb,...ae.flatMap(e=>be.map(f=>cross(e,f))),...ae.map(e=>cross(na,e)),...be.map(e=>cross(nb,e))]
 let start=0,end=1
 for(const raw of axes){
  const n=Math.hypot(...raw);if(n<1e-10)continue
  const axis=raw.map(x=>x/n),p=a.map(v=>dot(v,axis)),q=b.map(v=>dot(v,axis)),v=dot(delta,axis)
  const lo=Math.min(...q)-Math.max(...p)-1e-7,hi=Math.max(...q)-Math.min(...p)+1e-7
  if(Math.abs(v)<1e-10){if(lo>0||hi<0)return false;continue}
  start=Math.max(start,Math.min(lo/v,hi/v));end=Math.min(end,Math.max(lo/v,hi/v))
  if(start>end)return false
 }
 return start<=end
}
