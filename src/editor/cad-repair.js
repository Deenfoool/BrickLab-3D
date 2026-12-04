import {Quaternion,Vector3} from 'three'
import {solveConstraintBlocks} from '../mechanics/cad-solver.js?v=uce-lab-1'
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
const protectedPart=p=>p.flexibleAxle||p.electric||portsForPart(p).some(port=>port.flexible||protectedRoles.has(port.role)||port.actuatorInput||port.shift!==undefined)
const angularScale=20
// Partial numerical repairs are for import-scale residuals, not for
// deliberately leaving a discrete mechanical seat visibly short of its stop.
const partialSeatCapture=.01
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
 if(!male||!female||male.legacy||female.legacy||!female.openings.includes(saved.side))return null
 const mode=connectionMode(male,female)
 if(!mode||mode.torqueLimit||mode.inputScrew||mode.clutch||mode.tube||mode.followerGuide||!['fixed','locked','continuous','detented','ball'].includes(mode.rotation))return null
 const A=worldPort(a,male),B=worldPort(b,female),sphere=mode.anchor==='sphere'
 const offset=sphere?0:A.start.clone().sub(B.start).dot(B.axis)
 const direction=sphere?1:saved.direction
 const target=precisionSeatOffset(male,female,direction,saved.side,offset)
 const wanted=target!==offset?target:saved.offset
 const sliding=mode.translation===true&&target===offset&&!mode.anchor&&!mode.axialRange
 const requireSeat=Math.abs(target-offset)>partialSeatCapture
 const roll=sphere?0:connectorRoll(a,male,b,female)
 let fit=evaluateInsertion(male,female,{...saved,offset:wanted,roll},{seated:true})
 // Imported seats occasionally record a different valid entrance side.
 // Keep the installed depth; do not turn an alternate side into a new mate.
 if(!fit.ok)for(const side of female.openings){
  fit=evaluateInsertion(male,female,{...saved,offset:wanted,roll,side},{seated:true})
  if(fit.ok)break
 }
 if(!fit.ok)return null
 // A real sliding joint constrains the transverse position and axis, not
 // its axial coordinate. Native fit and occupancy checks still bound travel.
 // No snapping of free rotation.
 const keyed=Boolean(fit.placement.keyStep||fit.motion.detents?.length)
 const rollTarget=fit.placement.roll
 return {link,a:a.id,b:b.id,male,female,direction,sphere,wanted,keyed,rollTarget,sliding,requireSeat,side:fit.placement.side,
  residual(get){
   const pa=get(a.id),pb=get(b.id),u=worldPort(pa,male),v=worldPort(pb,female)
   const d=u.start.clone().sub(v.start)
   if(sphere)return d.toArray()
   const depth=d.dot(v.axis)
   d.addScaledVector(v.axis,sliding?-depth:-wanted)
   const axis=u.axis.clone().addScaledVector(v.axis,-direction).multiplyScalar(angularScale)
   const result=[...d.toArray(),...axis.toArray()]
   // Preserve the installed depth as a soft preference, not a physical lock.
   if(sliding)result.push((depth-offset)*.15)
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
// A special joint that cannot be corrected may still travel rigidly with
// its attached bodies. Preserve the existing relative pose instead of
// recursively freezing its entire neighborhood. Special bodies themselves
// remain explicit anchors; no change to their internal state is inferred.
function preservationConstraint(link,byId){
 const a=byId.get(link.shaft.part),b=byId.get(link.socket.part)
 const qa=quat(a.rotation),qb=quat(b.rotation)
 const position=vec(b.position).sub(vec(a.position)).applyQuaternion(qa.clone().invert())
 const rotation=qa.clone().invert().multiply(qb)
 return {link,a:a.id,b:b.id,preserve:true,residual(get){
  const pa=get(a.id),pb=get(b.id),inverse=quat(pa.rotation).invert()
  const d=vec(pb.position).sub(vec(pa.position)).applyQuaternion(inverse).sub(position)
  const q=inverse.multiply(quat(pb.rotation)).multiply(rotation.clone().invert()).normalize()
  const sign=q.w<0?-1:1
  return [...d.toArray(),q.x*2*angularScale*sign,q.y*2*angularScale*sign,q.z*2*angularScale*sign].map(v=>v*20)
 }}
}
// Build bounded issue-centered windows, NOT the transitive closure of an
// entire car. Prioritize neighboring erroneous joints, then exact neighbors.
// Every incident edge remains a constraint even outside the window.
export function cadRepairWindows(issues,adjacency,anchors,{maxBodies=96,halo=2}={}){
 const cap=Math.max(2,Math.min(256,maxBodies)),problem=new Set(issues.flatMap(ends).filter(id=>!anchors.has(id)))
 const covered=new Set(),windows=[]
 for(const issue of issues){
  const seeds=ends(issue).filter(id=>problem.has(id))
  if(!seeds.length||seeds.every(id=>covered.has(id)))continue
  const group=new Set(seeds)
  const extend=(frontier,predicate)=>{
   const next=[]
   for(const a of frontier)for(const id of [...(adjacency.get(a)??[])].sort()){
    if(group.size>=cap)return next
    if(anchors.has(id)||group.has(id)||!predicate(id))continue
    group.add(id);next.push(id)
   }
   return next
  }
  let front=[...group]
  while(front.length&&group.size<cap)front=extend(front,id=>problem.has(id))
  front=[...group]
  for(let i=0;i<halo&&front.length&&group.size<cap;i++)front=extend(front,()=>true)
  for(const id of group)if(problem.has(id))covered.add(id)
  windows.push([...group].sort())
 }
 return windows
}
const severity=i=>Math.max(i.lateral,i.axial,i.seatError,Math.max(i.angle,i.rollError??0)*precisionLinear/precisionAngle)
const score=report=>report.issues.reduce((n,i)=>n+severity(i)**2,0)
export function globalRepairGroups(parts,links,anchors,issues){
 const adj=new Map(parts.map(p=>[p.id,new Set()]))
 for(const l of links){const [a,b]=ends(l);if(adj.has(a)&&adj.has(b)){adj.get(a).add(b);adj.get(b).add(a)}}
 const problem=new Set(issues.flatMap(ends)),visited=new Set(),groups=[]
 for(const p of parts){
  if(visited.has(p.id)||anchors.has(p.id))continue
  const queue=[p.id];visited.add(p.id)
  for(const a of queue)for(const b of adj.get(a))if(!anchors.has(b)&&!visited.has(b)){visited.add(b);queue.push(b)}
  if(queue.some(id=>problem.has(id)))groups.push(queue.sort())
 }
 return groups.sort((a,b)=>b.length-a.length)
}
function labImproves(before,after){
 // Strict import diagnostics are not hard mechanical constraints. Permit
 // a tiny residual to migrate between neighboring seats only when the
 // total squared error actually decreases; native fitting is still mandatory.
 const old=new Map(before.issues.map(i=>[connectionKey(i),i]))
 return before.unknown===after.unknown&&before.skipped===after.skipped&&
  after.issues.every(i=>i.directionMatches&&severity(i)<=Math.max(.01,severity(old.get(connectionKey(i))??{lateral:0,axial:0,seatError:0,angle:0}))+1e-10)&&
  score(after)<score(before)*(1-1e-6)
}
// Partial loop correction may improve still-imperfect seats, but cannot
// introduce a new deviation, lose coverage or increase the worst error.
function improves(before,after){
 const old=new Map(before.issues.map(i=>[connectionKey(i),i]))
 return after.unknown===before.unknown&&after.skipped===before.skipped&&
  after.issues.length<=before.issues.length&&
  after.issues.every(i=>old.has(connectionKey(i))&&i.directionMatches&&severity(i)<=Math.max(precisionLinear,severity(old.get(connectionKey(i)))*1.25)+1e-10)&&
  Math.max(0,...after.issues.map(severity))<=Math.max(0,...before.issues.map(severity))+1e-10&&
  score(after)<score(before)*(1-1e-6)
}
// Local graph closure with explicit stationary boundaries and bounded work.
export function previewCadRepair(parts,links,{belts=[],fixed=new Set(),hidden=new Set(),selected=[],maxBodies=96,maxGroups=48,maxEvaluations=480000,maxMove=.5,maxTurn=Math.PI/360,global=false,maxLinearWork=30000000,validateCollision,signal}={}){
 const before=auditPrecision(parts,links,{hidden}),diagnostics=[]
 let current=parts,currentLinks=links,report=before,evaluations=0,limited=false
 const original=new Map(parts.map(p=>[p.id,p]))
 const anchors=new Set(),anchorReasons=new Map()
 const anchor=(id,reason)=>{if(!original.has(id))return;anchors.add(id);if(!anchorReasons.has(id))anchorReasons.set(id,[]);anchorReasons.get(id).push(reason)}
 for(const id of fixed)anchor(id,'fixed')
 for(const id of hidden)anchor(id,'hidden')
 for(const b of belts)for(const id of [b.a?.part,b.b?.part])anchor(id,'belt-endpoint')
 if(selected.length){const ids=new Set(selected);for(const p of parts)if(!ids.has(p.id))anchor(p.id,'outside-selection')}
 for(const p of parts)if(protectedPart(p)&&(!global||p.flexibleAxle||p.electric||portsForPart(p).some(q=>q.flexible||q.actuatorInput||q.shift!==undefined||['coil','coil-seat','piston','damper-cylinder','shift-tip','shift-groove','selector-spline','selector-guide','clutch-driver','clutch-face'].includes(q.role))))anchor(p.id,'special-part')
 const blockedParts=()=>[...new Set(report.issues.flatMap(ends))].filter(id=>anchors.has(id)).map(id=>({id,design:original.get(id)?.design,reasons:anchorReasons.get(id)}))
 const base=createAssembly(parts,links,{belts})
 const baselineKeys=new Set(base.connections.map(connectionKey)),beltIds=new Set(base.belts.map(b=>b.record.id))
 const result=()=>({before,after:report,result:{parts:current,links:currentLinks},moved:current.filter((p,i)=>!precisionSamePose(p,parts[i])),diagnostics,evaluations,limited,blockedParts:blockedParts(),scope:{selected:selected.length,anchors:anchors.size},applicable:current!==parts})
 // Do not repair a partial or malformed baseline by silently dropping links.
 if(baselineKeys.size!==links.length||beltIds.size!==belts.length){diagnostics.push({reason:'invalid-baseline'});return result()}
 if(!before.issues.length)return result()
 const adjacency=new Map(parts.map(p=>[p.id,new Set()]))
 for(const l of links){const [a,b]=ends(l);adjacency.get(a)?.add(b);adjacency.get(b)?.add(a)}
 const groups=global?globalRepairGroups(parts,links,anchors,before.issues):cadRepairWindows(before.issues,adjacency,anchors,{maxBodies})
 const attempted=new Set()
 // Wide windows first, then smaller overlapping windows around residual
 // errors. A failed large solve does not prevent independent pin repair.
 const widths=global?[maxBodies,128,32,8]:[maxBodies,Math.max(4,Math.floor(maxBodies/3)),8]
 let attemptedGroups=0
 for(const width of [...new Set(widths)]){
 const windows=width===maxBodies?groups:cadRepairWindows(report.issues,adjacency,anchors,{maxBodies:width,halo:width<=8?1:2})
 for(const ids of windows){
  signal?.throwIfAborted()
  if(attemptedGroups>=maxGroups||evaluations>=maxEvaluations){limited=true;break}
  const group=new Set(ids),signature=JSON.stringify(ids)
  if(attempted.has(signature)||!report.issues.some(i=>ends(i).some(id=>group.has(id))))continue
  attempted.add(signature);attemptedGroups++
  const incident=currentLinks.filter(l=>ends(l).some(id=>group.has(id)))
  const hasBoundary=incident.some(l=>ends(l).some(id=>!group.has(id)))
  // Remove global gauge only when no stationary boundary is present.
  const movable=ids.filter(id=>hasBoundary||id!==ids[0])
  if(!movable.length){diagnostics.push({ids,reason:'locked'});continue}
  if(movable.length>Math.min(global?2000:256,maxBodies)){limited=true;diagnostics.push({ids,reason:'body-limit'});continue}
  const byId=new Map(current.map(p=>[p.id,p])),cols=new Map(movable.map((id,i)=>[id,i*6]))
  const records=incident.map(l=>constraint(l,byId)??preservationConstraint(l,byId))
  const get=(id,x)=>pose(byId.get(id),x,cols.get(id))
  const blocks=records.map(c=>({columns:[c.a,c.b].flatMap(id=>cols.has(id)?Array.from({length:6},(_,i)=>cols.get(id)+i):[]),residual:x=>c.residual(id=>get(id,x))}))
  // Resolve free numerical directions by preferring the original pose.
  // Otherwise least squares can slide a free axle by several LDU while
  // correcting a micron-scale import residual.
  if(global)for(const id of movable){const k=cols.get(id),columns=Array.from({length:6},(_,i)=>k+i);blocks.push({columns,residual:x=>columns.map(i=>x[i]*.05)})}
  const within=x=>movable.every(id=>{
   const p=get(id,x),old=original.get(id)
   if(vec(p.position).distanceTo(vec(old.position))>maxMove+1e-9||quat(p.rotation).angleTo(quat(old.rotation))>maxTurn+1e-9)return false
   // Bound port-tip movement as well as origins (important for long axles).
   return portsForPart(p).every(port=>{
    const a=worldPort(old,port),b=worldPort(p,port),length=portLength(port)
    return a.start.distanceTo(b.start)<=maxMove+1e-9&&a.start.clone().addScaledVector(a.axis,length).distanceTo(b.start.clone().addScaledVector(b.axis,length))<=maxMove+1e-9
   })
  })
  const solve=solveConstraintBlocks(blocks,movable.length*6,{maxVariables:global?12000:1536,maxLinearWork,maxEvaluations:Math.min(global?1200000:160000,maxEvaluations-evaluations),tolerance:Math.min(precisionLinear,precisionAngle*angularScale)/4,within,allowPartial:true,signal})
  evaluations+=solve.evaluations
  if(!solve.ok){limited||=solve.reason.endsWith('limit');diagnostics.push({ids,reason:solve.reason,iterations:solve.iterations,evaluations:solve.evaluations});continue}
  if(solve.partial&&solve.reason?.endsWith('limit'))limited=true
  if(!within(solve.x)){diagnostics.push({ids,reason:'movement-budget'});continue}
  const next=current.map(p=>cols.has(p.id)?get(p.id,solve.x):p),nextById=new Map(next.map(p=>[p.id,p]))
  const changes=new Map();let invalid=false
  for(const c of records){
   if(c.preserve){if(Math.max(...c.residual(id=>nextById.get(id)).map(Math.abs))>precisionLinear/5){invalid=true;break}continue}
   const measured=retainedPlacement(nextById.get(c.a),c.male,nextById.get(c.b),c.female,c.link.placement)
   if(!measured){invalid=true;break}
   // A discrete seat outside the normal imported-pose tolerance must
   // reach its nominal stop or remain unchanged. Do not trade seating
   // against a locked neighbor by accepting a least-squares compromise.
   if(c.requireSeat&&Math.abs(measured.placement.offset-c.wanted)>precisionLinear){invalid=true;break}
   const fit=evaluateInsertion(c.male,c.female,{...measured.placement,side:c.side},{seated:true})
   if(!fit.ok){invalid=true;break}
   changes.set(connectionKey(c.link),{...c.link,placement:fit.placement})
  }
  if(invalid){diagnostics.push({ids,reason:'native-seat'});continue}
  const nextLinks=currentLinks.map(l=>changes.get(connectionKey(l))??l)
  const checked=createAssembly(next,nextLinks,{belts})
  const keys=new Set(checked.connections.map(connectionKey))
  if(keys.size!==links.length||[...baselineKeys].some(k=>!keys.has(k))||checked.belts.length!==belts.length||checked.belts.some(b=>!beltIds.has(b.record.id))){diagnostics.push({ids,reason:'occupancy-or-link-conflict'});continue}
  const after=auditPrecision(next,nextLinks,{hidden})
  if(!(global?labImproves(report,after):improves(report,after))){diagnostics.push({ids,reason:'precision-validation'});continue}
  if(!preservesGears(current,next,new Set(movable))){diagnostics.push({ids,reason:'transmission-validation'});continue}
  if(validateCollision){
   const native=createAssembly(current,currentLinks,{belts})
   const hit=validateCollision(current,native.connections,next,{hidden,fixed:anchors})
   if(hit){diagnostics.push({ids,reason:'collision-validation',contact:hit});continue}
  }
  const beforeCount=report.issues.length,afterCount=after.issues.length
  current=next;currentLinks=nextLinks;report=after
  diagnostics.push({ids,reason:'solved',partial:Boolean(solve.partial),beforeCount,afterCount,iterations:solve.iterations,initialCost:solve.initialCost,cost:solve.cost})
 }
 if(attemptedGroups>=maxGroups||evaluations>=maxEvaluations||!report.issues.length)break
 }
 if(report.issues.length&&!groups.length)diagnostics.push({reason:'all-affected-parts-locked-or-unsupported',blockedParts:blockedParts()})
 return result()
}
