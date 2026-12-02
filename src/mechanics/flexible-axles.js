// Flexible axle centerline solver. Dimensions for standard parts follow
// LDraw 32580/32199/32200/32201/32202/32235. 72892 uses its asymmetric
// LDraw terminal assemblies at X=-195 and X=145; loaded bounds are required.
// This is a geometric preview, not a measured material stiffness model.
export const flexibleAxleProfiles=Object.freeze({
  "32199": {
    "units": 11,
    "length": 220,
    "ends": [
      40,
      40
    ],
    "radius": 6
  },
  "32200": {
    "units": 12,
    "length": 240,
    "ends": [
      40,
      40
    ],
    "radius": 6
  },
  "32201": {
    "units": 14,
    "length": 280,
    "ends": [
      40,
      40
    ],
    "radius": 6
  },
  "32202": {
    "units": 16,
    "length": 320,
    "ends": [
      40,
      40
    ],
    "radius": 6
  },
  "32235": {
    "units": 19,
    "length": 380,
    "ends": [
      40,
      40
    ],
    "radius": 6
  },
  "32580": {
    "units": 7,
    "length": 140,
    "ends": [
      40,
      40
    ],
    "radius": 6
  },
  "72892": {
    "units": 26,
    "central": [
      -195,
      145
    ],
    "radius": 3.5
  }
});
for(const p of Object.values(flexibleAxleProfiles)){if(p.ends)Object.freeze(p.ends);if(p.central)Object.freeze(p.central);Object.freeze(p)}
export function flexibleAxleProfile(design,bounds){
 if(typeof design!=='string'||!Object.hasOwn(flexibleAxleProfiles,design))return null;
 const p=flexibleAxleProfiles[design];
 if(!p.central)return {...p,ends:[...p.ends],centerLength:p.length-p.ends[0]-p.ends[1],origin:-p.length/2};
 // 72892 has different terminal assemblies. Resolve their extents from
 // the loaded straight LDraw model, not its nominal 26L description.
 const lo=bounds?.min?.x,hi=bounds?.max?.x;
 if(!Number.isFinite(lo)||!Number.isFinite(hi)||Math.abs(lo+255)>.1||hi<245||hi>270)return null;
 return {...p,length:hi-lo,ends:[p.central[0]-lo,hi-p.central[1]],centerLength:p.central[1]-p.central[0],origin:lo};
}
const add=(a,b)=>a.map((x,i)=>x+b[i]),sub=(a,b)=>a.map((x,i)=>x-b[i]),mul=(a,n)=>a.map(x=>x*n),dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0),norm=a=>Math.hypot(...a),unit=a=>norm(a)>1e-10?mul(a,1/norm(a)):null,cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],vec=a=>Array.isArray(a)&&a.length===3&&a.every(Number.isFinite),dist=(a,b)=>norm(sub(a,b)),lerp=(a,b,t)=>add(a,mul(sub(b,a),t));
function bezier(points,t){
 let p=points.map(v=>v.slice());for(let n=p.length-1;n>0;n--)for(let i=0;i<n;i++)p[i]=lerp(p[i],p[i+1],t);return p[0];
}
function derivative(p){return p.slice(1).map((v,i)=>mul(sub(v,p[i]),p.length-1))}
// Reuse Bernstein weights. Interactive hover must not allocate a complete
// de Casteljau triangle for every derivative at every trial length.
const metricWeights=new Map()
function weightsFor(steps){
 if(metricWeights.has(steps))return metricWeights.get(steps)
 const weights=new Float64Array((steps+1)*13),c6=[1,6,15,20,15,6,1],c5=[1,5,10,10,5,1]
 for(let i=0;i<=steps;i++){
  const t=i/steps,u=1-t,at=i*13
  for(let j=0;j<7;j++)weights[at+j]=c6[j]*t**j*u**(6-j)
  for(let j=0;j<6;j++)weights[at+7+j]=c5[j]*t**j*u**(5-j)
 }
 metricWeights.set(steps,weights);return weights
}
function curveMetrics(p,minRadius=0,steps=96){
 const d=derivative(p),dd=derivative(d),weights=weightsFor(steps)
 let length=0,energy=0,maxCurvature=0
 for(let i=0;i<=steps;i++){
  const at=i*13
  let vx=0,vy=0,vz=0,ax=0,ay=0,az=0
  for(let j=0;j<7;j++){const w=weights[at+j],v=d[j];vx+=w*v[0];vy+=w*v[1];vz+=w*v[2]}
  for(let j=0;j<6;j++){const w=weights[at+7+j],v=dd[j];ax+=w*v[0];ay+=w*v[1];az+=w*v[2]}
  const speed=Math.hypot(vx,vy,vz)
  if(speed<1e-5)return null
  const k=Math.hypot(vy*az-vz*ay,vz*ax-vx*az,vx*ay-vy*ax)/(speed**3)
  if(!Number.isFinite(k))return null
  const w=i===0||i===steps?1:i%2?4:2
  length+=w*speed;energy+=w*k*k*speed;maxCurvature=Math.max(maxCurvature,k)
 }
 if(minRadius>0&&maxCurvature>1/minRadius+1e-6)return null
 return {length:length/(3*steps),energy:energy/(3*steps),maxCurvature}
}
function curveSamples(p,steps=128){
 const d=derivative(p),out=[];let s=0,last;
 for(let i=0;i<=steps;i++){const t=i/steps,point=bezier(p,t),tangent=unit(bezier(d,t));if(!tangent)return null;if(last)s+=dist(last,point);out.push({point,tangent,s});last=point}
 return out;
}
export function solveFlexibleAxle(profile,first,second,{bendDirection,minRadius=profile?.radius?profile.radius*1.25:0}={}){
 if(!profile||!Array.isArray(profile.ends)||profile.ends.length!==2||!profile.ends.every(v=>Number.isFinite(v)&&v>0)||!Number.isFinite(profile.centerLength)||profile.centerLength<=0||!Number.isFinite(profile.length)||Math.abs(profile.length-profile.centerLength-profile.ends[0]-profile.ends[1])>1e-6||!Number.isFinite(minRadius)||minRadius<0||!vec(first?.point)||!vec(second?.point)||!vec(first?.inward)||!vec(second?.inward))return {ok:false,reason:'invalid-flex-input'};
 const u=unit(first.inward),v=unit(second.inward);if(!u||!v)return {ok:false,reason:'invalid-flex-direction'};
 const a=add(first.point,mul(u,profile.ends[0])),b=add(second.point,mul(v,profile.ends[1])),L=profile.centerLength,delta=sub(b,a),chord=norm(delta),axis=unit(delta);
 if(chord>L+.005)return {ok:false,reason:'flex-too-short'};
 const straight=axis&&Math.abs(chord-L)<1e-6&&dot(u,axis)>1-1e-10&&dot(v,axis)<-1+1e-10;
 let best;
 if(straight){const controls=Array.from({length:8},(_,i)=>lerp(a,b,i/7));best={controls,...curveMetrics(controls)};}
 else{
  // End derivatives and second derivatives are collinear with the terminal
  // axes. The two middle controls distribute slack through the elastic span.
  const guide=axis??u;
  const perpendicular=w=>unit(sub(w,mul(guide,dot(w,guide))));
  const normals=[];for(const w of [bendDirection,add(u,v),sub(u,v),[0,1,0],[0,0,1],[1,0,0]])if(vec(w)){const n=perpendicular(w);if(n&&!normals.some(x=>Math.abs(dot(x,n))>.999))normals.push(n);}
  if(!normals.length)return {ok:false,reason:'flex-no-bend-plane'};
  const make=(h,n,k)=>[a,add(a,mul(u,h)),add(a,mul(u,2*h)),add(add(a,mul(u,3*h)),mul(n,k)),add(add(b,mul(v,3*h)),mul(n,k)),add(b,mul(v,2*h)),add(b,mul(v,h)),b];
  for(const factor of [.07,.1,.14,.18,.22])for(const n of normals)for(const sign of [1,-1]){
   const h=L*factor;let lo=0,hi,prior=curveMetrics(make(h,n,0),0,32)?.length;
   if(!Number.isFinite(prior)||prior>L+.005)continue;
   if(Math.abs(prior-L)<.005)hi=0;
   else for(let j=1;j<=16;j++){const k=L*j/8,m=curveMetrics(make(h,n,sign*k),0,32);if(m&&m.length>=L){hi=k;lo=L*(j-1)/8;break;}}
   if(hi===undefined)continue;
   // Refine against the same dense quadrature used for final acceptance.
   let high=hi,low=lo;
   if(high>0){for(let j=0;j<20;j++){const mid=(low+high)/2,m=curveMetrics(make(h,n,sign*mid),0,96);if(!m||m.length>=L)high=mid;else low=mid;}}
   const controls=make(h,n,sign*(low+high)/2),m=curveMetrics(controls,minRadius,96);
   if(!m||Math.abs(m.length-L)>.005)continue;
   const score=m.energy+1e-6*Math.abs(sign*(low+high)/2);
   if(!best||score<best.score)best={controls,...m,score};
  }
 }
 if(!best)return {ok:false,reason:'flex-no-feasible-curve'};
 const samples=curveSamples(best.controls);if(!samples||samples.at(-1).s<=0)return {ok:false,reason:'flex-invalid-curve'};
 // Map the arc-length lookup onto the prescribed elastic length; end
 // segments retain their real dimensions and exact attachment directions.
 const scale=L/samples.at(-1).s;
 const points=[{point:first.point.slice(),tangent:u,s:0},...samples.map(p=>({...p,s:profile.ends[0]+p.s*scale})),{point:second.point.slice(),tangent:mul(v,-1),s:profile.length}];
 return {ok:true,straight:Boolean(straight),length:best.length+profile.ends[0]+profile.ends[1],controls:best.controls.map(p=>p.slice()),points,maxCurvature:best.maxCurvature};
}

// Persist only a bounded control polygon and endpoint cross-section frames.
// Re-derive length and endpoint positions; never trust stored sample arrays.
export function flexibleAxleRecord(profile,solution,referenceA,referenceB){
 if(!profile||!solution?.ok||!vec(referenceA)||!vec(referenceB))return null;
 const origin=solution.points[0].point;
 return {version:1,controls:solution.controls.map(p=>sub(p,origin)),references:[referenceA.slice(),referenceB.slice()],
  ...(profile.units===26&&{extents:[profile.origin,profile.origin+profile.length]})};
}
const shapeCache=new WeakMap();
export function flexibleAxleShape(design,record){
 if(!record||typeof record!=='object')return null;
 const cached=shapeCache.get(record);if(cached?.design===design)return cached.value;
 const profile=flexibleAxleProfile(design,Array.isArray(record.extents)&&record.extents.length===2?
  {min:{x:record.extents[0]},max:{x:record.extents[1]}}:undefined);
 const p=record.controls,refs=record.references;
 if(!profile||record.version!==1||!Array.isArray(p)||p.length!==8||p.some(x=>!vec(x)||norm(x)>profile.length*3)||
  !Array.isArray(refs)||refs.length!==2||refs.some(x=>!vec(x)||Math.abs(norm(x)-1)>1e-4))return null;
 const first=unit(sub(p[1],p[0])),last=unit(sub(p[7],p[6]));
 if(!first||!last||Math.abs(dot(first,refs[0]))>1e-4||Math.abs(dot(last,refs[1]))>1e-4)return null;
 // The rigid terminal frames are tangent to the central span. Enforce
 // C2 geometric continuity at each shoulder, not a sharp central hinge.
 if(norm(cross(sub(p[2],p[1]),first))>1e-5||dot(sub(p[2],p[1]),first)<=0||
  norm(cross(sub(p[6],p[5]),last))>1e-5||dot(sub(p[6],p[5]),last)<=0)return null;
 const m=curveMetrics(p,profile.radius*1.25,96);
 if(!m||Math.abs(m.length-profile.centerLength)>.005)return null;
 const samples=curveSamples(p);if(!samples||samples.at(-1).s<=0)return null;
 const tipA=sub(p[0],mul(first,profile.ends[0])),tipB=add(p[7],mul(last,profile.ends[1]));
 if(norm(tipA)>1e-5)return null;
 const scale=profile.centerLength/samples.at(-1).s;
 const points=[{point:tipA,tangent:first,s:0},...samples.map(x=>({...x,s:profile.ends[0]+x.s*scale})),
  {point:tipB,tangent:last,s:profile.length}];
 const value={profile,points,references:refs.map(x=>x.slice()),maxCurvature:m.maxCurvature,length:m.length+profile.ends[0]+profile.ends[1]};
 shapeCache.set(record,{design,value});return value;
}
export function flexibleAxleTerminal(profile,index){
 if(!profile||![0,1].includes(index))return null;
 const ordinary=profile.units!==26;
 // The terminal socket seat is not the central deformable cross-section.
 // For the 26L assembly, keep the collar out of the insertable axle.
 const sections=ordinary?[{shape:'R',radius:4,length:20},{shape:'A',radius:6,length:20}]:
  [{shape:'A',radius:6,length:profile.ends[index]-20}];
 return {id:'flex-end-'+index,role:'axle',gender:'M',openings:['start','end'],flexible:true,
  ...(ordinary&&{flexTipRanges:[[0,20]]}),sections};
}
export function flexibleAxleEndPorts(design,record){
 const shape=flexibleAxleShape(design,record);if(!shape)return [];
 return [0,1].map(i=>{
  const sample=i?shape.points.at(-1):shape.points[0];
  return {...flexibleAxleTerminal(shape.profile,i),start:sample.point.slice(),axis:mul(sample.tangent,i?-1:1),reference:shape.references[i].slice()};
 });
}
// Parallel transport of a cross-section frame avoids the arbitrary roll
// flips of a Frenet frame at straight sections and S-curve inflections.
function rotateVector(v,axis,angle){
 const c=Math.cos(angle),s=Math.sin(angle);
 return add(add(mul(v,c),mul(cross(axis,v),s)),mul(axis,dot(axis,v)*(1-c)));
}
export function flexibleAxleFrames(shape){
 if(!shape?.points?.length)return null;
 let n=unit(shape.references[0]),prev=shape.points[0].tangent;
 if(!n)return null;
 const transported=shape.points.map(p=>{
  const axis=cross(prev,p.tangent),s=norm(axis),c=Math.max(-1,Math.min(1,dot(prev,p.tangent)));
  if(s>1e-10)n=rotateVector(n,mul(axis,1/s),Math.atan2(s,c));
  else if(c<0)n=rotateVector(n,unit(cross(prev,n)),Math.PI);
  n=unit(sub(n,mul(p.tangent,dot(n,p.tangent))));prev=p.tangent;
  return {...p,normal:n};
 });
 const final=transported.at(-1),target=unit(shape.references[1]);
 const twist=Math.atan2(dot(cross(final.normal,target),final.tangent),dot(final.normal,target));
 return transported.map(p=>{
  const t=Math.max(0,Math.min(1,(p.s-shape.profile.ends[0])/shape.profile.centerLength));
  const normal=rotateVector(p.normal,p.tangent,twist*t*t*(3-2*t));
  return {...p,normal,binormal:unit(cross(p.tangent,normal))};
 });
}
// Map native longitudinal X to arc length without altering source Y/Z
// cross-section dimensions. Rigid tips are preserved on straight frames.
export function flexibleAxleFrameAt(frames,s){
 if(!frames?.length||!Number.isFinite(s))return null;
 s=Math.max(0,Math.min(frames.at(-1).s,s));let lo=0,hi=frames.length-1;
 while(hi-lo>1){const mid=(lo+hi)>>1;if(frames[mid].s<=s)lo=mid;else hi=mid;}
 const a=frames[lo],b=frames[hi],t=(s-a.s)/(b.s-a.s);
 const tangent=unit(lerp(a.tangent,b.tangent,t));
 if(!tangent)return null;
 const n=lerp(a.normal,b.normal,t),normal=unit(sub(n,mul(tangent,dot(n,tangent))));
 if(!normal)return null;
 return {point:lerp(a.point,b.point,t),tangent,normal,binormal:unit(cross(tangent,normal))};
}
export function deformFlexibleAxleVertex(shape,frames,vertex){
 if(!vec(vertex))return null;
 const frame=flexibleAxleFrameAt(frames,vertex[0]-shape.profile.origin);
 return frame&&add(add(frame.point,mul(frame.normal,vertex[1])),mul(frame.binormal,vertex[2]));
}
