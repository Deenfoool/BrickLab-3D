import {Vector3} from 'three'
import {portsFor} from '../mechanics/catalog.js?v=linear-actuator-2'
import {connectionMode,evaluateInsertion,portLength} from '../mechanics/axial.js?v=linear-actuator-1'
import {evaluateGearMesh} from '../mechanics/gears.js?v=volvo-actuator-xl-1'
import {worldPort,nominalPinSeat} from './placement.js?v=precision-frame-1'
import {createAssembly,gearPoses} from './model.js?v=precision-final-1'
import {connectionKey,portResidual,precisionSamePose} from './precision.js?v=precision-practical-2'

const linear=1e-4, parallel=1e-8, maxShift=3
const v=a=>new Vector3().fromArray(a)
const axisOf=g=>v(g.axis).normalize()
const port=(p,id)=>p&&portsFor(p.design).find(q=>q.id===id)
const ends=l=>[l.shaft.part,l.socket.part]
const hybrid=p=>['axle-pin','friction-axle-pin'].includes(p.role)
const shaftRole=p=>['axle','axle-pin','friction-axle-pin','pin','friction-pin'].includes(p.role)
const guide=p=>portsFor(p.design).some(q=>q.role==='selector-spline')
const clutchGear=p=>portsFor(p.design).filter(q=>q.role==='clutch-face').length>=2
const sameAxis=(a,b)=>1-Math.abs(a.dot(b))<parallel
const projected=(p,a)=>v(p).dot(a)
function canonical(a){
  const n=a.clone().normalize(),i=[Math.abs(n.x),Math.abs(n.y),Math.abs(n.z)].indexOf(Math.max(Math.abs(n.x),Math.abs(n.y),Math.abs(n.z)))
  return n.getComponent(i)<0?n.negate():n
}
function gearRows(parts,links,hidden){
  const byId=new Map(parts.map(p=>[p.id,p]))
  const mounted=new Set(links.filter(l=>port(byId.get(l.socket.part),l.socket.port)?.role==='bearing').map(l=>l.socket.part))
  const gears=gearPoses(parts).filter(g=>!hidden.has(g.part)&&mounted.has(g.part)&&clutchGear(byId.get(g.part))&&!g.bevelFace)
  const adj=new Map(gears.map(g=>[g.part,[]]))
  const byGear=new Map(gears.map(g=>[g.part,g]))
  for(let i=0;i<gears.length;i++)for(let j=i+1;j<gears.length;j++){
    const a=gears[i],b=gears[j]
    if(byId.get(a.part).design!==byId.get(b.part).design||!sameAxis(axisOf(a),axisOf(b)))continue
    const u=axisOf(a),delta=v(b.center).sub(v(a.center)),axial=delta.dot(u)
    if(Math.abs(axial)>maxShift||Math.abs(delta.addScaledVector(u,-axial).length()-a.radius-b.radius)>linear||
      !evaluateGearMesh(a,b).ok)continue
    adj.get(a.part).push(b.part);adj.get(b.part).push(a.part)
  }
  const seen=new Set(),rows=[]
  for(const g of gears){
    if(seen.has(g.part))continue
    const ids=[g.part];seen.add(g.part)
    for(let i=0;i<ids.length;i++)for(const id of adj.get(ids[i]))if(!seen.has(id)){seen.add(id);ids.push(id)}
    if(ids.length<2)continue
    const axis=canonical(axisOf(g)),members=ids.map(id=>byGear.get(id))
    const depth=members.map(g=>projected(g.center,axis))
    const spread=Math.max(...depth)-Math.min(...depth)
    rows.push({id:JSON.stringify([...ids].sort()),partIds:ids,axis,gears:members,spread,design:byId.get(g.part).design})
  }
  return rows
}
export function auditGearRows(parts,links,{hidden=new Set()}={}){
  const rows=gearRows(parts,links,hidden).map(({axis,gears,...row})=>row)
  return {rows,issues:rows.filter(r=>r.spread>linear),maxSpread:Math.max(0,...rows.map(r=>r.spread))}
}
function supportPart(p,u){
  if(!p||p.electric)return false
  const ports=portsFor(p.design).filter(q=>!q.legacy)
  if(ports.some(q=>q.role==='gear'||q.actuatorInput||q.shift!==undefined))return false
  if(!ports.some(shaftRole)&&!ports.some(q=>['selector-spline','selector-guide','bush'].includes(q.role))&&
      ports.filter(q=>q.role==='blind-key').length<2)return false
  // Only coaxial shaft, coupling and selector assemblies may be moved.
  // A beam with parallel but spatially distinct holes is a stationary anchor.
  const world=ports.map(q=>worldPort(p,q))
  if(!world.length||world.some(q=>!sameAxis(q.axis,u)))return false
  return world.every(q=>q.start.clone().sub(world[0].start).cross(u).length()<=linear)
}
function affectedGroups(parts,links,rows){
  const byId=new Map(parts.map(p=>[p.id,p])),adj=new Map(parts.map(p=>[p.id,[]]))
  const rowByGear=new Map(rows.flatMap(r=>r.partIds.map(id=>[id,r])))
  for(const l of links){const [a,b]=ends(l);adj.get(a)?.push(b);adj.get(b)?.push(a)}
  const done=new Set(),groups=[]
  for(const row of rows){
    if(done.has(row.id))continue
    const group={axis:row.axis,rows:[],ids:new Set()},queue=[...row.partIds]
    for(let i=0;i<queue.length;i++){
      const id=queue[i];if(group.ids.has(id))continue
      const r=rowByGear.get(id)
      if(r){
        if(!sameAxis(r.axis,group.axis))continue
        if(!done.has(r.id)){done.add(r.id);group.rows.push(r);queue.push(...r.partIds)}
      }else if(!supportPart(byId.get(id),group.axis))continue
      group.ids.add(id)
      for(const other of adj.get(id)??[])if(!group.ids.has(other))queue.push(other)
    }
    groups.push(group)
  }
  return groups
}

// Compute a continuous physically valid offset interval from the current seat.
// Between section boundaries the profile and engagement are piecewise linear.
// Never jump across an obstructed interval to another valid seating position.
function offsetRange(male,female,placement){
  const o=placement.offset,dir=placement.direction
  const valid=offset=>evaluateInsertion(male,female,{...placement,offset},{seated:true}).ok
  if(!valid(o))return null
  const points=p=>{let total=0;return [0,...p.sections.map(s=>total+=s.length)]}
  const min=o-2*maxShift,max=o+2*maxShift
  const knots=[...new Set([min,o,max,...points(female).flatMap(f=>points(male).map(m=>f-dir*m)).filter(t=>t>min&&t<max)])].sort((a,b)=>a-b)
  const start=knots.indexOf(o)
  const bound=(good,bad)=>{
    for(let k=0;k<36;k++){const mid=(good+bad)/2;if(valid(mid))good=mid;else bad=mid}
    // Prefer exact profile boundaries to positions exploiting fit tolerance.
    return good
  }
  const sweep=step=>{
    let last=o
    for(let i=start+step;i>=0&&i<knots.length;i+=step){
      const end=knots[i],middle=(last+end)/2
      if(!valid(middle)){const limit=bound(last,middle);return Math.abs(limit-last)<1e-5?last:limit}
      if(!valid(end)){const limit=bound(middle,end);return Math.abs(limit-last)<1e-5?last:limit}
      last=end
    }
    return last
  }
  return [sweep(-1),sweep(1)]
}
function canAdjustDepth(male,female){
  const mode=connectionMode(male,female)
  return mode&&!mode.anchor&&!mode.axialRange&&!mode.clutch&&!mode.seat&&!mode.rimSeat&&!mode.tube&&!mode.inputScrew&&
    (mode.translation||hybrid(male)&&['bearing','key','blind-key','bush'].includes(female.role)||
     ['pin','friction-pin'].includes(male.role)&&female.role==='bearing')
}

// Difference constraints: each edge means x[to] <= x[from] + weight.
// A zero reference node makes locked/outside parts immovable. Feasibility
// is exact up to floating arithmetic; it is not an unconstrained pose average.
function solveDifference(count,edges,cap,extra=[]){
  const all=[...edges,...extra]
  for(let i=1;i<count;i++)all.push([0,i,cap],[i,0,cap])
  const d=Array(count).fill(0)
  for(let pass=0;pass<count;pass++){
    let changed=false
    for(const [a,b,c] of all)if(d[b]>d[a]+c+1e-10){d[b]=d[a]+c;changed=true}
    if(!changed)return d.map(x=>x-d[0])
    if(pass===count-1)return null
  }
  return null
}
export function solveAxialGroup(parts,links,belts,group,anchors,{cap=maxShift,frameTargets=new Map(),preserveSeats=new Set(),frameMode=false}={}){
  const u=group.axis,byId=new Map(parts.map(p=>[p.id,p]))
  const members=[...group.ids].filter(id=>!anchors.has(id))
  if(!members.length)return {reason:'locked'}
  if(members.length>(frameMode?256:96))return {reason:'group-limit'}
  const index=new Map(members.map((id,i)=>[id,i+1])),idx=id=>index.get(id)??0
  const edges=[],le=(a,b,c)=>edges.push([idx(b),idx(a),c]),eq=(a,b,c)=>{le(a,b,c);le(b,a,-c)}
  const interval=(a,b,s,lo,hi)=>s>0?(le(a,b,hi),le(b,a,-lo)):(le(b,a,hi),le(a,b,-lo))
  const baseline=createAssembly(parts,links,{belts})
  const accepted=new Map(baseline.connections.map(l=>[connectionKey(l),l]))
  if(accepted.size!==links.length||baseline.belts.length!==belts.length)return {reason:'existing-invalid-links'}
  const occupied=new Map(),gearMounts=new Map(),guideMounts=new Map()
  const pushOccupancy=(key,data)=>{if(!occupied.has(key))occupied.set(key,[]);occupied.get(key).push(data)}
  const rowIds=new Set(group.rows.flatMap(r=>r.partIds))
  const attach=(map,key,data)=>{if(!map.has(key))map.set(key,[]);map.get(key).push(data)}
  const incident=links.filter(l=>ends(l).some(id=>group.ids.has(id)))
  const physicalKey=(ep,p)=>JSON.stringify([ep.part,p?.slot?['slot',p.slot]:['port',ep.port]])
  const occupiedKeys=new Set(incident.flatMap(l=>[physicalKey(l.shaft,port(byId.get(l.shaft.part),l.shaft.port)),physicalKey(l.socket,port(byId.get(l.socket.part),l.socket.port))]))
  // Include every neighbour occupying a touched port, even when both of
  // its endpoints are stationary. Otherwise a shared shaft may be overfilled.
  const incidentKeys=new Set(incident.map(connectionKey))
  for(const l of links)if(!incidentKeys.has(connectionKey(l))&&(occupiedKeys.has(physicalKey(l.shaft,port(byId.get(l.shaft.part),l.shaft.port)))||occupiedKeys.has(physicalKey(l.socket,port(byId.get(l.socket.part),l.socket.port)))))incident.push(l)
  for(const link of incident){
    const a=byId.get(link.shaft.part),b=byId.get(link.socket.part)
    const male=port(a,link.shaft.port),female=port(b,link.socket.port)
    if(!male||!female)return {reason:'unknown-port'}
    const m=worldPort(a,male),f=worldPort(b,female)
    const residual=portResidual(a,male,b,female,link.placement),mode=connectionMode(male,female)
    if(!mode||!residual.directionMatches)return {reason:'invalid-placement'}
    const s=f.axis.dot(u),t=m.axis.dot(u),shaftKey=physicalKey(link.shaft,male)
    const placement={...link.placement,offset:residual.offset}
    // An angled link or special mechanism travels rigidly with its mate.
    // Preserve the selector's present detent and every engaged clutch.
    const key=connectionKey(link),target=frameTargets.get(key)
    const parallelLink=sameAxis(f.axis,u)&&sameAxis(m.axis,u)
    const exactSeat=frameMode&&parallelLink?nominalPinSeat(male,female,residual.direction,placement.side,residual.offset,.5):null
    if(!parallelLink||!canAdjustDepth(male,female)||preserveSeats.has(key)||
       (target===undefined&&exactSeat!==null&&Math.abs(exactSeat-residual.offset)<=linear))eq(a.id,b.id,0)
    else{
      const range=offsetRange(male,female,placement)
      if(!range)return {reason:'invalid-seat'}
      interval(a.id,b.id,Math.sign(s),range[0]-residual.offset,range[1]-residual.offset)
      if(target!==undefined){
        if(target<range[0]-1e-8||target>range[1]+1e-8)return {reason:'incompatible-seats'}
        eq(a.id,b.id,(target-residual.offset)*Math.sign(s))
      }
    }
    if(!mode.anchor&&!mode.axialRange&&!mode.clutch&&!mode.rimSeat&&!mode.seat&&sameAxis(f.axis,u)&&sameAxis(m.axis,u)){
      const fit=accepted.get(connectionKey(link)).fit
      pushOccupancy('shaft:'+shaftKey,{other:b.id,range:fit.occupancy.shaft,sign:Math.sign(t)})
      pushOccupancy('socket:'+physicalKey(link.socket,female),{other:a.id,range:fit.occupancy.socket,sign:Math.sign(s)})
    }
    if(rowIds.has(b.id)&&female.role==='bearing')attach(gearMounts,shaftKey,{part:b,port:female})
    if(guide(b)&&female.role==='blind-key')attach(guideMounts,shaftKey,{part:b,port:female,side:link.placement.side})
  }
  // Existing neighbours on the same physical shaft cannot overlap after
  // movement. A common shaft translation cancels out of these inequalities.
  for(const items of occupied.values()){
    items.sort((a,b)=>a.range[0]-b.range[0])
    for(let i=1;i<items.length;i++){
      const a=items[i-1],b=items[i]
      if(a.sign!==b.sign)return {reason:'occupancy-axis'}
      const gap=Math.max(0,b.range[0]-a.range[1])
      if(a.sign>0)le(a.other,b.other,gap)
      else le(b.other,a.other,gap)
    }
  }
  for(const row of group.rows){
    const first=row.gears[0],depth=projected(first.center,u)
    for(const g of row.gears.slice(1))eq(g.part,first.part,depth-projected(g.center,u))
  }
  // The driving-ring guide's blind axle opening is a real mechanical
  // shoulder. Where a clutch gear and this guide share the same shaft and
  // their faces are near one another, seat the gear against that datum.
  let guideConstraints=0
  for(const [key,mounts] of gearMounts)for(const gear of mounts)for(const mate of guideMounts.get(key)??[]){
    const g=worldPort(gear.part,gear.port),f=worldPort(mate.part,mate.port)
    if(!sameAxis(g.axis,u)||!sameAxis(f.axis,u))continue
    const opening=f.start.clone().addScaledVector(f.axis,mate.side==='end'?portLength(mate.port):0)
    const points=[g.start,g.start.clone().addScaledVector(g.axis,portLength(gear.port))]
    const face=points.sort((a,b)=>Math.abs(a.clone().sub(opening).dot(u))-Math.abs(b.clone().sub(opening).dot(u)))[0]
    const delta=opening.clone().sub(face)
    if(delta.clone().cross(u).length()>linear||Math.abs(delta.dot(u))>maxShift)continue
    eq(gear.part.id,mate.part.id,delta.dot(u));guideConstraints++
  }
  let solution=solveDifference(members.length+1,edges,cap)
  if(!solution)return {reason:'incompatible-seats'}
  let lo=0,hi=cap
  for(let i=0;i<24;i++){
    const mid=(lo+hi)/2,trial=solveDifference(members.length+1,edges,mid)
    if(trial){hi=mid;solution=trial}else lo=mid
  }
  // Preserve stationary supports wherever feasible, then solve with the
  // smallest common displacement budget. No world-grid rounding.
  const held=[]
  for(const id of (frameMode?[]:members.filter(id=>!rowIds.has(id)))){
    const i=idx(id),trial=solveDifference(members.length+1,edges,hi+1e-7,[...held,[0,i,0],[i,0,0]])
    if(trial){held.push([0,i,0],[i,0,0]);solution=trial}
  }
  const delta=id=>solution[idx(id)]
  const nextParts=parts.map(p=>Math.abs(delta(p.id))<=1e-8?p:{...p,position:v(p.position).addScaledVector(u,delta(p.id)).toArray()})
  const nextById=new Map(nextParts.map(p=>[p.id,p]))
  const nextLinks=links.map(l=>{
    if(Math.abs(delta(l.shaft.part)-delta(l.socket.part))<=1e-8)return l
    const a=nextById.get(l.shaft.part),b=nextById.get(l.socket.part)
    const male=port(a,l.shaft.port),female=port(b,l.socket.port)
    const r=portResidual(a,male,b,female,l.placement)
    const fit=evaluateInsertion(male,female,{...l.placement,offset:r.offset},{seated:true})
    return fit.ok?{...l,placement:fit.placement}:l
  })
  // A translation-only repair must not introduce new lateral or angular
  // error even when legacy assembly tolerances would accept the result.
  for(let i=0;i<links.length;i++){
    const l=links[i]
    if(Math.abs(delta(l.shaft.part)-delta(l.socket.part))<=1e-8)continue
    const a=byId.get(l.shaft.part),b=byId.get(l.socket.part),male=port(a,l.shaft.port),female=port(b,l.socket.port)
    if(!male||!female)return {reason:'unknown-port'}
    const old=portResidual(a,male,b,female,l.placement)
    const next=portResidual(nextById.get(a.id),male,nextById.get(b.id),female,nextLinks[i].placement)
    if(!next.directionMatches||next.lateral>Math.max(old.lateral,linear)+1e-9||
      next.angle>Math.max(old.angle,1e-6)+1e-9||next.axial>linear)return {reason:'connection-validation'}
  }
  const check=createAssembly(nextParts,nextLinks,{belts})
  const resultMap=new Map(check.connections.map(l=>[connectionKey(l),l]))
  if(resultMap.size!==links.length||check.belts.length!==belts.length||
    [...accepted].some(([key,old])=>{
      const next=resultMap.get(key)
      return !next||old.fit.motion.rotation!==next.fit.motion.rotation||
        old.fit.placement.direction!==next.fit.placement.direction||
        Math.abs(Math.sin((old.fit.placement.roll-next.fit.placement.roll)/2))>1e-6
    }))return {reason:'connection-validation'}
  const oldGears=gearPoses(parts),newGears=new Map(gearPoses(nextParts).map(g=>[g.part,g]))
  // No existing gear mesh may disappear, and no new mesh may be introduced.
  for(let i=0;i<oldGears.length;i++)for(let j=i+1;j<oldGears.length;j++){
    const a=oldGears[i],b=oldGears[j]
    if(Math.abs(delta(a.part))+Math.abs(delta(b.part))<=1e-8)continue
    const old=evaluateGearMesh(a,b),next=evaluateGearMesh(newGears.get(a.part),newGears.get(b.part))
    if(old.ok!==next.ok||old.ok&&old.ratio!==next.ratio)return {reason:'mesh-validation'}
  }
  for(const row of group.rows){
    const depths=row.partIds.map(id=>projected(newGears.get(id).center,u))
    if(Math.max(...depths)-Math.min(...depths)>linear)return {reason:'row-validation'}
  }
  for(const [key,target] of frameTargets){
    const link=nextLinks.find(l=>connectionKey(l)===key)
    if(!link||Math.abs(link.placement.offset-target)>linear)return {reason:'frame-validation'}
  }
  const moved=nextParts.filter((p,i)=>!precisionSamePose(p,parts[i]))
  return {result:{parts:nextParts,links:nextLinks},moved,guideConstraints}
}
export function previewGearAlignment(parts,links,{belts=[],fixed=new Set(),hidden=new Set(),selected=[],preserveSeats=new Set()}={}){
  const anchors=new Set([...fixed,...hidden,...belts.flatMap(b=>[b.a?.part,b.b?.part])]),chosen=new Set(selected)
  if(chosen.size)for(const p of parts)if(!chosen.has(p.id))anchors.add(p.id)
  const before=auditGearRows(parts,links,{hidden})
  const rows=gearRows(parts,links,hidden),groups=affectedGroups(parts,links,rows)
  let current=parts,currentLinks=links
  const diagnostics=[],protectedIds=new Set()
  for(const group of groups){
    if(!group.rows.some(r=>r.spread>linear)||chosen.size&&![...group.ids].some(id=>chosen.has(id)))continue
    // Re-read row geometry after any independent accepted group.
    const byRow=new Map(gearRows(current,currentLinks,hidden).map(r=>[r.id,r]))
    const refreshed={...group,rows:group.rows.map(r=>byRow.get(r.id))}
    if(refreshed.rows.some(r=>!r))continue
    const plan=solveAxialGroup(current,currentLinks,belts,refreshed,anchors,{preserveSeats})
    diagnostics.push({rows:group.rows.map(r=>r.id),partIds:group.rows.flatMap(r=>r.partIds),
      reason:plan.reason??null,moved:plan.moved?.length??0,guideConstraints:plan.guideConstraints??0})
    if(plan.result){current=plan.result.parts;currentLinks=plan.result.links;for(const id of group.ids)protectedIds.add(id)}
  }
  const after=auditGearRows(current,currentLinks,{hidden})
  const moved=current.filter((p,i)=>!precisionSamePose(p,parts[i]))
  const remaining=new Set(after.issues.map(r=>r.id))
  const resolved=before.issues.filter(r=>!remaining.has(r.id)).length
  return {before,after,result:{parts:current,links:currentLinks},moved,resolved,diagnostics,protectedIds,applicable:moved.length>0&&resolved>0}
}
