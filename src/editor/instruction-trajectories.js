// Installation suggestions are derived from final poses and existing connectors.
// Swept AABB rejects non-mating obstacles conservatively. It is not a mesh-level
// collision solver; mating bodies are exempt only for compatible axial directions.
import {Box3,Matrix4,Quaternion,Vector3} from 'three'
import {portsFor} from '../mechanics/catalog.js?v=volvo-spur-gears'
import {connectionMode,evaluateInsertion} from '../mechanics/axial.js?v=torque-clutch'
import {retainedPlacement,worldPort} from './placement.js?v=torque-clutch'
const V=a=>new Vector3(...a),EPS=.15
const axes=[[0,1,0],[1,0,0],[-1,0,0],[0,0,1],[0,0,-1],[0,-1,0]]
const valid=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(Number.isFinite)
export function installationBounds(part,model){
 if(!model?.bounds||!valid(part.position,3)||!valid(part.rotation,4)||!part.rotation.some(Boolean))return null
 const b=new Box3().copy(model.bounds).applyMatrix4(new Matrix4().compose(V(part.position),new Quaternion(...part.rotation).normalize(),new Vector3(part.mirrored?-1:1,1,1)))
 return !b.isEmpty()&&[...b.min.toArray(),...b.max.toArray()].every(Number.isFinite)?b:null
}
// Exact time interval of overlap for translated world AABBs (fixed orientation).
// Ignore contacts of <= EPS LDU; intentional near-touching surfaces are normal.
export function sweptOverlap(moving,fixed,direction,distance){
 let lo=0,hi=distance
 for(const k of ['x','y','z']){
  const a=fixed.min[k]-moving.max[k]+EPS,b=fixed.max[k]-moving.min[k]-EPS,v=direction[k]
  if(a>=b)return false
  if(Math.abs(v)<1e-10){if(a>=0||b<=0)return false;continue}
  lo=Math.max(lo,Math.min(a/v,b/v));hi=Math.min(hi,Math.max(a/v,b/v))
  if(hi-lo<=1e-7)return false
 }
 return hi-lo>1e-7
}
function axialDirections(link,moving,byId){
 const a=byId.get(link.shaft?.part),b=byId.get(link.socket?.part)
 if(!a||!b)return []
 const male=portsFor(a.design).find(p=>p.id===link.shaft.port),female=portsFor(b.design).find(p=>p.id===link.socket.port)
 const mode=connectionMode(male,female)
 // Sphere, pivot, elastomer and special anchors need a separate motion model.
 if(!mode||mode.anchor||mode.rimSeat||mode.tube||mode.clutch||mode.rotation==='detented')return []
 const actual=retainedPlacement(a,male,b,female,link.placement)
 if(!actual||!link.placement||Math.abs(actual.placement.offset-link.placement.offset)>.02)return []
 const directions=[]
 for(const side of female.openings??[]){
  const fit=evaluateInsertion(male,female,{...actual.placement,side})
  if(!fit.ok)continue
  if(fit.placement.keyStep&&Math.abs(Math.sin((fit.placement.roll-actual.placement.roll)/2))>.001)continue
  const sign=(side==='start'?-1:1)*(moving.id===a.id?1:-1)
  const dir=worldPort(b,female).axis.multiplyScalar(sign)
  if(dir.lengthSq()>.99)directions.push(dir)
 }
 return directions
}
function projection(box,dir){
 let min=0,max=0
 for(const k of ['x','y','z']){const a=box.min[k]*dir[k],b=box.max[k]*dir[k];min+=Math.min(a,b);max+=Math.max(a,b)}
 return [min,max]
}
function fallback(part,reason){return {id:part.id,kind:'manual',reason,from:[...part.position],to:[...part.position]}}
export function createInstallationPlanner(build,models,{maxChecks=2500000,externalApproach=false,meshSweep}={}){
 const byId=new Map(build.parts.map(p=>[p.id,p])),boxes=new Map(),edges=new Map(),installed=new Set()
 for(const p of build.parts){boxes.set(p.id,installationBounds(p,models.get(p.design)));edges.set(p.id,[])}
 for(const l of build.connections??[]){const a=l.shaft?.part,b=l.socket?.part;if(a!==b&&edges.has(a)&&edges.has(b)){edges.get(a).push({other:b,link:l});edges.get(b).push({other:a,link:l})}}
 let checks=0,exhausted=false,unknownInstalled=0
 function planPart(p){
  if(!p)throw Error('unknown_part')
  const box=boxes.get(p.id)
  if(!box||unknownInstalled>0)return fallback(p,'missing_geometry')
  if(exhausted)return fallback(p,'budget')
  const mates=edges.get(p.id).filter(e=>installed.has(e.other)),mateIds=new Set(mates.map(e=>e.other))
  const options=mates.map(e=>axialDirections(e.link,p,byId))
  if(options.some(a=>!a.length))return fallback(p,'unsupported_joint')
  let dirs=options.length?options[0].filter(d=>options.every(choices=>choices.some(q=>d.dot(q)>.9999))):axes.map(V)
  dirs=dirs.filter((d,i)=>!dirs.slice(0,i).some(q=>q.dot(d)>.9999))
  if(!dirs.length)return fallback(p,'conflicting_axes')
  let best=null
  for(const dir of dirs){
   const [low,high]=projection(box,dir)
   let distance=Math.max(28,Math.min(90,(high-low)*.65+18))
   // For automatic assembly, begin beyond the installed model's projected envelope.
   // This avoids accepting a short movement that starts inside an enclosed cavity.
   for(const id of (externalApproach?installed:mateIds)){
    if(externalApproach&&++checks>maxChecks){exhausted=true;return best??fallback(p,'budget')}
    const b=boxes.get(id);if(b)distance=Math.max(distance,projection(b,dir)[1]-low+8)
   }
   if(distance>1500)continue
   let blocked=false
   for(const id of installed){
    if(mateIds.has(id))continue
    if(++checks>maxChecks){exhausted=true;return best??fallback(p,'budget')}
    if(sweptOverlap(box,boxes.get(id),dir,distance)&&meshSweep?.(p,byId.get(id),dir.toArray(),distance)!=='clear'){blocked=true;break}
   }
   if(!blocked&&(!best||distance<best.distance)){
    best={id:p.id,kind:mates.length?'axial':'free',reason:null,from:V(p.position).addScaledVector(dir,distance).toArray(),to:[...p.position],distance}
   }
  }
  return best??fallback(p,'blocked')
 }
 function add(id){if(!installed.has(id)&&byId.has(id)){installed.add(id);if(!boxes.get(id))unknownInstalled++}}
 function remove(id){if(installed.delete(id)&&!boxes.get(id))unknownInstalled--}
 return {add,remove,track:id=>planPart(byId.get(id)),neighbors:id=>(edges.get(id)??[]).map(e=>e.other),has:id=>installed.has(id),get exhausted(){return exhausted},get checks(){return checks}}
}
export function planInstallation(build,steps,models,{maxChecks=2500000,preserveOrder=false,externalApproach=false,meshSweep}={}){
 const planner=createInstallationPlanner(build,models,{maxChecks,externalApproach,meshSweep}),valid=new Set(build.parts.map(p=>p.id)),results=[]
 for(const step of steps){
  const pending=new Set(step.ids.filter(id=>valid.has(id)&&!planner.has(id))),tracks=[]
  while(pending.size){
   let id=pending.values().next().value
   if(!preserveOrder)for(const candidate of pending){if(planner.neighbors(candidate).some(n=>planner.has(n))){id=candidate;break}}
   pending.delete(id);tracks.push(planner.track(id));planner.add(id)
  }
  results.push(tracks)
 }
 return results
}
export function sampleInstallation(track,progress){
 const t=Math.max(0,Math.min(1,Number.isFinite(progress)?progress:0)),smooth=t*t*(3-2*t)
 return {visible:track.kind!=='manual'||t>=1,position:t===0?[...track.from]:t===1?[...track.to]:track.from.map((v,i)=>v+(track.to[i]-v)*smooth)}
}


// A rigid subassembly translates as a unit. All crossing recorded joints must
// admit the same axial direction; collision tests are swept per member, not
// against the group's enclosing box (which would incorrectly fill cavities).
// Same conservative mating-pair exemption as the single-part planner.
// No claim of rotational, flexible or mesh-level motion validation.
export function createRigidInstallationPlanner(build,models,{maxChecks=2000000,meshSweep}={}){
 const byId=new Map(build.parts.map(p=>[p.id,p])),boxes=new Map(build.parts.map(p=>[p.id,installationBounds(p,models.get(p.design))]))
 let checks=0
 function plan(movingIds,fixedIds){
  const moving=new Set(movingIds),fixed=new Set(fixedIds)
  if(!moving.size||!fixed.size||moving.size!==movingIds.length||fixed.size!==fixedIds.length||movingIds.some(id=>fixed.has(id)))return null
  for(const id of [...moving,...fixed]){const p=byId.get(id);if(!p||!boxes.get(id)||p.flexibleAxle||p.actuatorExtension!==undefined)return null}
  const boundary=[],mates=new Map(movingIds.map(id=>[id,new Set()]))
  for(const link of build.connections??[]){
   const a=link.shaft?.part,b=link.socket?.part
   if(moving.has(a)&&fixed.has(b)){boundary.push(axialDirections(link,byId.get(a),byId));mates.get(a).add(b)}
   else if(moving.has(b)&&fixed.has(a)){boundary.push(axialDirections(link,byId.get(b),byId));mates.get(b).add(a)}
  }
  if(!boundary.length||boundary.some(d=>!d.length))return null
  const dirs=boundary[0].filter(d=>boundary.every(options=>options.some(q=>d.dot(q)>.9999)))
  let best=null
  for(const dir of dirs){
   let low=Infinity,high=-Infinity
   for(const id of moving){const [a,b]=projection(boxes.get(id),dir);low=Math.min(low,a);high=Math.max(high,b)}
   let distance=Math.max(28,Math.min(90,(high-low)*.65+18))
   for(const id of fixed){if(++checks>maxChecks)return best;distance=Math.max(distance,projection(boxes.get(id),dir)[1]-low+8)}
   if(distance>1500)continue
   let blocked=false
   for(const a of moving){for(const b of fixed){
    if(mates.get(a).has(b))continue
    if(++checks>maxChecks)return best
    if(sweptOverlap(boxes.get(a),boxes.get(b),dir,distance)&&meshSweep?.(byId.get(a),byId.get(b),dir.toArray(),distance)!=='clear'){blocked=true;break}
   }if(blocked)break}
   if(!blocked&&(!best||distance<best.distance)){
    const center=[0,0,0];for(const id of moving){const b=boxes.get(id);for(const [i,k] of ['x','y','z'].entries())center[i]+=(b.min[k]+b.max[k])/2/moving.size}
    const delta=dir.toArray().map(v=>v*distance)
    best={kind:'rigid',ids:[...moving],distance,delta,from:center.map((v,i)=>v+delta[i]),to:center}
   }
  }
  return best
 }
 return {plan,get checks(){return checks},get exhausted(){return checks>maxChecks}}
}
