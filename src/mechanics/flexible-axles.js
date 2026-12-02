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
 const p=flexibleAxleProfiles[design];if(!p)return null;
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
function curveMetrics(p,minRadius=0,steps=96){
 const d=derivative(p),dd=derivative(d);let length=0,energy=0,maxCurvature=0;
 for(let i=0;i<=steps;i++){
  const t=i/steps,v=bezier(d,t),a=bezier(dd,t),speed=norm(v);if(speed<1e-5)return null;
  const k=norm(cross(v,a))/(speed**3),w=i===0||i===steps?1:i%2?4:2;
  if(!Number.isFinite(k))return null;
  length+=w*speed;energy+=w*k*k*speed;maxCurvature=Math.max(maxCurvature,k);
 }
 if(minRadius>0&&maxCurvature>1/minRadius+1e-6)return null;
 return {length:length/(3*steps),energy:energy/(3*steps),maxCurvature};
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
