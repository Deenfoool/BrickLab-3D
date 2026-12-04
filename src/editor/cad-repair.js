import {Quaternion,Vector3} from 'three'
import {solveConstraintBlocks} from '../mechanics/cad-solver.js?v=preview-cad-2'
import {createAssembly,gearPoses,rackPoses} from './model.js?v=preview-cad-1'
import {portsForPart} from '../mechanics/catalog.js?v=stage2-differential-1'
import {connectionMode,evaluateInsertion,portLength} from '../mechanics/axial.js?v=linear-actuator-2'
import {worldPort,connectorRoll,precisionSeatOffset,retainedPlacement} from './placement.js?v=catch-51149-1'
import {auditPrecision,connectionKey,precisionSamePose,precisionLinear,precisionAngle} from './precision.js?v=preview-connectivity-3'
import {evaluateGearMesh} from '../mechanics/gears.js?v=volvo-actuator-xl-1'
import {rackMesh} from '../mechanics/linkage.js?v=rack-contact-1'
const vec=x=>new Vector3().fromArray(x),quat=x=>new Quaternion().fromArray(x).normalize()
const ends=l=>[l.shaft.part,l.socket.part]
const wrap=x=>Math.atan2(Math.sin(x),Math.cos(x))
const protectedRoles=new Set(['gear','coil','coil-seat','piston','damper-cylinder','shift-tip','shift-groove','selector-spline','selector-guide','clutch-driver','clutch-face'])
const protectedPart=p=>p.flexibleAxle||p.electric||portsForPart(p).some(port=>protectedRoles.has(port.role)||port.actuatorInput||port.shift!==undefined)
const angularScale=20
const pose=(p,x,i)=>{
 if(i===undefined)return p
 const delta=new Vector3(x[i+3],x[i+4],x[i+5]).divideScalar(angularScale),angle=delta.length()
 const q=angle>1e-15?new Quaternion().setFromAxisAngle(delta.divideScalar(angle),angle):new Quaternion()
 return {...p,position:vec(p.position).add(new Vector3(x[i],x[i+1],x[i+2])).toArray(),rotation:q.multiply(quat(p.rotation)).normalize().toArray()}
}
function constraint(link,byId){
 const a=byId.get(link.shaft.part),b=byId.get(link.socket.part),saved=link.placement
 if(!a||!b||!saved||![1,-1].includes(saved.direction)||!Number.isFinite(saved.offset))return null
 const male=portsForPart(a).find(p=>p.id===link.shaft.port),female=portsForPart(b).find(p=>p.id===link.socket.port)
 if(!male||!female||male.legacy||female.legacy||male.flexible||female.flexible||!female.openings.includes(saved.side))return null
 const mode=connectionMode(male,female)
 if(!mode||mode.torqueLimit||mode.inputScrew||mode.clutch||mode.tube||mode.followerGuide||!['fixed','locked','continuous','detented','ball'].includes(mode.rotation))return null
 const A=worldPort(a,male),B=worldPort(b,female),sphere=mode.anchor==='sphere'
 const offset=sphere?0:A.start.clone().sub(B.start).dot(B.axis)
 const direction=sphere?1:saved.direction
 const target=precisionSeatOffset(male,female,direction,saved.side,offset)
 const wanted=target!==offset?target:saved.offset
 const roll=sphere?0:connectorRoll(a,male,b,female)
 const fit=evaluateInsertion(male,female,{...saved,offset:wanted,roll},{seated:true})
 if(!fit.ok)return null
 // Preserve installed sliding depth as a repair datum, not a new joint
 // constraint in the kinematic graph. No snapping of free rotation.
 const keyed=Boolean(fit.placement.keyStep||fit.motion.detents?.length)
 const rollTarget=fit.placement.roll
 return {link,a:a.id,b:b.id,male,female,direction,sphere,wanted,keyed,rollTarget,
  residual(get){
   const pa=get(a.id),pb=get(b.id),u=worldPort(pa,male),v=worldPort(pb,female)
   const d=u.start.clone().sub(v.start)
   if(sphere)return d.toArray()
   d.addScaledVector(v.axis,-wanted)
   const axis=u.axis.clone().addScaledVector(v.axis,-direction).multiplyScalar(angularScale)
   const result=[...d.toArray(),...axis.toArray()]
   if(keyed)result.push(wrap(connectorRoll(pa,male,pb,female)-rollTarget)*angularScale)
   return result
  }}
}
function preservesGears(before,after,moving){
 const old=gearPoses(before),next=new Map(gearPoses(after).map(g=>[g.part,g]))
 for(let i=0;i<old.length;i++)for(let j=i+1;j<old.length;j++){
  const a=old[i],b=old[j]
  if(!moving.has(a.part)&&!moving.has(b.part))continue
  const x=evaluateGearMesh(a,b),y=evaluateGearMesh(next.get(a.part),next.get(b.part))
  if(x.ok!==y.ok||x.ok&&Math.abs(x.ratio-y.ratio)>1e-10)return false
 }
 const gears=gearPoses(after),racks=new Map(rackPoses(after).map(r=>[r.part,r]))
 for(const rack of rackPoses(before)){
  const a=rackMesh(rack,old),b=rackMesh(racks.get(rack.part),gears)
  if(Boolean(a)!==Boolean(b)||a&&a.gear.part!==b.gear.part)return false
 }
 return true
}
// Local graph closure: all erroneous neighboring joints are solved jointly,
// plus a bounded halo of exact constraints. Every incident edge, including
// the stationary boundary, participates in the same solve.
export function previewCadRepair(parts,links,{belts=[],fixed=new Set(),hidden=new Set(),selected=[],maxBodies=256,maxGroups=32,maxEvaluations=480000,maxMove=.5,maxTurn=Math.PI/360,validateCollision,signal}={}){
 const before=auditPrecision(parts,links,{hidden}),diagnostics=[]
 let current=parts,currentLinks=links,report=before,evaluations=0,limited=false
 const original=new Map(parts.map(p=>[p.id,p]))
 const anchors=new Set([...fixed,...hidden,...belts.flatMap(b=>[b.a?.part,b.b?.part])])
 if(selected.length){const ids=new Set(selected);for(const p of parts)if(!ids.has(p.id))anchors.add(p.id)}
 for(const p of parts)if(protectedPart(p))anchors.add(p.id)
 const base=createAssembly(parts,links,{belts})
 const baselineKeys=new Set(base.connections.map(connectionKey)),beltIds=new Set(base.belts.map(b=>b.record.id))
 const result=()=>({before,after:report,result:{parts:current,links:currentLinks},moved:current.filter((p,i)=>!precisionSamePose(p,parts[i])),diagnostics,evaluations,limited,applicable:current!==parts})
 // Do not repair a partial or malformed baseline by silently dropping links.
 if(baselineKeys.size!==links.length||beltIds.size!==belts.length){diagnostics.push({reason:'invalid-baseline'});return result()}
 if(!before.issues.length)return result()
 const initial=new Map(parts.map(p=>[p.id,p]))
 for(const l of links)if(!constraint(l,initial))for(const id of ends(l))anchors.add(id)
 const adjacency=new Map(parts.map(p=>[p.id,new Set()]))
 for(const l of links){const [a,b]=ends(l);adjacency.get(a)?.add(b);adjacency.get(b)?.add(a)}
 const seeds=new Set(before.issues.flatMap(ends).filter(id=>!anchors.has(id))),seen=new Set(),groups=[]
 // Use complete connected movable islands whenever feasible. For enormous
 // assemblies, take a two-ring neighborhood of every affected joint,
 // retaining every crossing edge as an explicit boundary constraint.
 for(const id of [...seeds].sort()){
  if(seen.has(id))continue
  const island=[id];seen.add(id)
  for(const a of island)for(const b of adjacency.get(a)??[])if(!anchors.has(b)&&!seen.has(b)){seen.add(b);island.push(b)}
  if(island.length<=Math.min(256,maxBodies)){groups.push(island.sort());continue}
  let zone=new Set(island.filter(id=>seeds.has(id)))
  for(let ring=0;ring<2;ring++){const next=new Set(zone);for(const a of zone)for(const b of adjacency.get(a)??[])if(!anchors.has(b))next.add(b);zone=next}
  const visited=new Set()
  for(const a of [...zone].sort()){
   if(visited.has(a))continue
   const group=[a];visited.add(a)
   for(const x of group)for(const b of adjacency.get(x)??[])if(zone.has(b)&&!visited.has(b)){visited.add(b);group.push(b)}
   groups.push(group.sort())
  }
 }
 for(const ids of groups){
  signal?.throwIfAborted()
  if(diagnostics.length>=maxGroups||evaluations>=maxEvaluations){limited=true;break}
  const group=new Set(ids)
  const incident=currentLinks.filter(l=>ends(l).some(id=>group.has(id)))
  const hasBoundary=incident.some(l=>ends(l).some(id=>!group.has(id)))
  // Remove global gauge only when no stationary boundary is present.
  const movable=ids.filter(id=>hasBoundary||id!==ids[0])
  if(!movable.length){diagnostics.push({ids,reason:'locked'});continue}
  if(movable.length>Math.min(256,maxBodies)){limited=true;diagnostics.push({ids,reason:'body-limit'});continue}
  const byId=new Map(current.map(p=>[p.id,p])),cols=new Map(movable.map((id,i)=>[id,i*6]))
  const records=incident.map(l=>constraint(l,byId))
  if(records.some(c=>!c)){diagnostics.push({ids,reason:'unsupported-boundary'});continue}
  const get=(id,x)=>pose(byId.get(id),x,cols.get(id))
  const blocks=records.map(c=>({columns:[c.a,c.b].flatMap(id=>cols.has(id)?Array.from({length:6},(_,i)=>cols.get(id)+i):[]),residual:x=>c.residual(id=>get(id,x))}))
  const within=x=>movable.every(id=>{
   const p=get(id,x),old=original.get(id)
   if(vec(p.position).distanceTo(vec(old.position))>maxMove+1e-9||quat(p.rotation).angleTo(quat(old.rotation))>maxTurn+1e-9)return false
   // Bound port-tip movement as well as origins (important for long axles).
   return portsForPart(p).every(port=>{
    const a=worldPort(old,port),b=worldPort(p,port),length=portLength(port)
    return a.start.distanceTo(b.start)<=maxMove+1e-9&&a.start.clone().addScaledVector(a.axis,length).distanceTo(b.start.clone().addScaledVector(b.axis,length))<=maxMove+1e-9
   })
  })
  const solve=solveConstraintBlocks(blocks,movable.length*6,{maxEvaluations:Math.min(160000,maxEvaluations-evaluations),tolerance:Math.min(precisionLinear,precisionAngle*angularScale)/4,within,signal})
  evaluations+=solve.evaluations
  if(!solve.ok){limited||=solve.reason.endsWith('limit');diagnostics.push({ids,reason:solve.reason,iterations:solve.iterations});continue}
  if(!within(solve.x)){diagnostics.push({ids,reason:'movement-budget'});continue}
  const next=current.map(p=>cols.has(p.id)?get(p.id,solve.x):p),nextById=new Map(next.map(p=>[p.id,p]))
  const changes=new Map();let invalid=false
  for(const c of records){
   const measured=retainedPlacement(nextById.get(c.a),c.male,nextById.get(c.b),c.female,c.link.placement)
   if(!measured){invalid=true;break}
   const fit=evaluateInsertion(c.male,c.female,{...measured.placement,side:c.link.placement.side},{seated:true})
   if(!fit.ok){invalid=true;break}
   changes.set(connectionKey(c.link),{...c.link,placement:fit.placement})
  }
  if(invalid){diagnostics.push({ids,reason:'native-seat'});continue}
  const nextLinks=currentLinks.map(l=>changes.get(connectionKey(l))??l)
  const checked=createAssembly(next,nextLinks,{belts})
  const keys=new Set(checked.connections.map(connectionKey))
  if(keys.size!==links.length||[...baselineKeys].some(k=>!keys.has(k))||checked.belts.length!==belts.length||checked.belts.some(b=>!beltIds.has(b.record.id))){diagnostics.push({ids,reason:'occupancy-or-link-conflict'});continue}
  const after=auditPrecision(next,nextLinks,{hidden})
  const touched=new Set(incident.map(connectionKey)),oldIssues=new Set(report.issues.map(connectionKey))
  if(after.unknown!==report.unknown||after.skipped!==report.skipped||after.issues.length>=report.issues.length||after.issues.some(i=>touched.has(connectionKey(i))||!oldIssues.has(connectionKey(i)))){diagnostics.push({ids,reason:'precision-validation'});continue}
  if(!preservesGears(current,next,new Set(movable))){diagnostics.push({ids,reason:'transmission-validation'});continue}
  if(validateCollision){
   const native=createAssembly(current,currentLinks,{belts})
   const hit=validateCollision(current,native.connections,next,{hidden,fixed:anchors})
   if(hit){diagnostics.push({ids,reason:'collision-validation',contact:hit});continue}
  }
  current=next;currentLinks=nextLinks;report=after
  diagnostics.push({ids,reason:'solved',iterations:solve.iterations,initialCost:solve.initialCost,cost:solve.cost})
 }
 if(report.issues.length&&!groups.length)diagnostics.push({reason:'all-affected-parts-locked-or-unsupported'})
 return result()
}
