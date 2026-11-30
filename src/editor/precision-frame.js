import {Vector3} from 'three'
import {portsFor} from '../mechanics/catalog.js?v=linear-actuator-2'
import {connectionMode} from '../mechanics/axial.js?v=linear-actuator-1'
import {worldPort,nominalPinSeat} from './placement.js?v=precision-frame-1'
import {connectionKey,portResidual,precisionSamePose} from './precision.js?v=precision-practical-2'
import {solveAxialGroup} from './precision-gears.js?v=precision-frame-1'

const tolerance=1e-4,capture=.5,maxAttempts=32
const v=a=>new Vector3().fromArray(a)
const nearParallel=(a,b)=>Math.abs(a.dot(b))>=1-1e-10
const port=(p,id)=>p&&portsFor(p.design).find(q=>q.id===id)
const pins=new Set(['pin','friction-pin','axle-pin','friction-axle-pin'])
const excluded=new Set(['gear','clutch-face','clutch-driver','selector-spline','selector-guide','shift-tip','shift-groove','piston','damper-cylinder','coil','coil-seat','actuator-housing','actuator-mount'])
const protectedPart=p=>p.electric||portsFor(p.design).some(q=>excluded.has(q.role)||q.actuatorInput||q.shift!==undefined)
const framePart=p=>{
  if(!p||protectedPart(p))return false
  const ports=portsFor(p.design).filter(q=>!q.legacy)
  if(ports.some(q=>q.gender==='M'))return false
  const holes=ports.filter(q=>['bearing','key','blind-key'].includes(q.role))
  return holes.some((a,i)=>holes.slice(i+1).some(b=>{
    const u=v(a.axis).normalize(),w=v(b.axis).normalize(),d=v(b.start).sub(v(a.start))
    // Opposite blind holes on one coaxial coupling are not a frame.
    return !nearParallel(u,w)||d.cross(u).length()>=19.99
  }))
}
function canonical(axis){
  const u=axis.clone().normalize()
  const i=[Math.abs(u.x),Math.abs(u.y),Math.abs(u.z)].indexOf(Math.max(Math.abs(u.x),Math.abs(u.y),Math.abs(u.z)))
  return u.getComponent(i)<0?u.negate():u
}
function seatRecords(parts,links,hidden){
  const byId=new Map(parts.map(p=>[p.id,p])),frames=new Set(parts.filter(framePart).map(p=>p.id))
  const records=[]
  for(const l of links){
    if(!frames.has(l.socket.part)||hidden.has(l.shaft.part)||hidden.has(l.socket.part))continue
    const a=byId.get(l.shaft.part),b=byId.get(l.socket.part),male=port(a,l.shaft.port),female=port(b,l.socket.port)
    if(!male||!female||!pins.has(male.role)||male.legacy||female.legacy)continue
    const r=portResidual(a,male,b,female,l.placement)
    if(!r.directionMatches||r.lateral>.01||r.angle>1e-6||!Number.isFinite(r.offset))continue
    const nominal=nominalPinSeat(male,female,r.direction,l.placement.side,r.offset,capture)
    if(nominal===null)continue
    records.push({key:connectionKey(l),shaft:l.shaft,socket:l.socket,shaftDesign:a.design,socketDesign:b.design,
      offset:r.offset,nominal,error:Math.abs(r.offset-nominal),axis:canonical(worldPort(b,female).axis).toArray()})
  }
  return records
}
export function auditFrameSeats(parts,links,{hidden=new Set()}={}){
  const seats=seatRecords(parts,links,hidden),issues=seats.filter(r=>r.error>tolerance).sort((a,b)=>b.error-a.error)
  return {checked:seats.length,issues,maxError:Math.max(0,...issues.map(r=>r.error))}
}
// In a translation along u, a transverse connector or an unchanged
// nominal pin seat is a rigid equality. Collapse these equalities into
// components before choosing which side of a frame joint can move.
function rigidComponents(parts,links,u,anchors){
  const byId=new Map(parts.map(p=>[p.id,p])),parent=new Map(parts.map(p=>[p.id,p.id])),size=new Map(parts.map(p=>[p.id,1]))
  const root=id=>{if(!parent.has(id))return null;let x=id;while(parent.get(x)!==x){parent.set(x,parent.get(parent.get(x)));x=parent.get(x)}return x}
  const join=(a,b)=>{let x=root(a),y=root(b);if(x===null||y===null||x===y)return;if(size.get(x)<size.get(y))[x,y]=[y,x];parent.set(y,x);size.set(x,size.get(x)+size.get(y))}
  let firstAnchor
  for(const id of anchors)if(parent.has(id)){if(firstAnchor===undefined)firstAnchor=id;else join(firstAnchor,id)}
  for(const l of links){
    const a=byId.get(l.shaft.part),b=byId.get(l.socket.part),male=port(a,l.shaft.port),female=port(b,l.socket.port)
    if(!male||!female){join(l.shaft.part,l.socket.part);continue}
    const mode=connectionMode(male,female)
    const parallel=nearParallel(worldPort(a,male).axis,u)&&nearParallel(worldPort(b,female).axis,u)
    const canSlide=mode&&!mode.anchor&&!mode.axialRange&&!mode.clutch&&!mode.seat&&!mode.rimSeat&&!mode.tube&&!mode.inputScrew&&
      (mode.translation||pins.has(male.role)&&['bearing','key','blind-key','bush'].includes(female.role))
    const r=portResidual(a,male,b,female,l.placement)
    const nominal=parallel?nominalPinSeat(male,female,r.direction,l.placement.side,r.offset,capture):null
    if(!parallel||!canSlide||nominal!==null&&Math.abs(nominal-r.offset)<=tolerance)join(a.id,b.id)
  }
  const members=new Map()
  for(const p of parts){const r=root(p.id);if(!members.has(r))members.set(r,new Set());members.get(r).add(p.id)}
  return {root,members,fixedRoot:firstAnchor===undefined?null:root(firstAnchor)}
}
function candidateGroups(parts,links,report,anchors){
  const axes=[]
  for(const issue of report.issues){
    const u=v(issue.axis)
    let group=axes.find(a=>nearParallel(a.axis,u))
    if(!group){group={axis:u,issues:[]};axes.push(group)}
    group.issues.push(issue)
  }
  const groups=[]
  for(const {axis,issues} of axes){
    const graph=rigidComponents(parts,links,axis,anchors),pairs=new Map()
    for(const i of issues){
      const a=graph.root(i.shaft.part),b=graph.root(i.socket.part)
      const key=JSON.stringify([a,b].sort())
      if(!pairs.has(key))pairs.set(key,{a,b,issues:[],axis,graph})
      pairs.get(key).issues.push(i)
    }
    groups.push(...pairs.values())
  }
  return groups.sort((a,b)=>b.issues.length-a.issues.length||b.issues[0].error-a.issues[0].error)
}
export function previewFrameAlignment(parts,links,{belts=[],fixed=new Set(),hidden=new Set(),selected=[]}={}){
  const chosen=new Set(selected),anchors=new Set([...fixed,...hidden,...belts.flatMap(b=>[b.a?.part,b.b?.part])])
  for(const p of parts)if(protectedPart(p)||chosen.size&&!chosen.has(p.id))anchors.add(p.id)
  const before=auditFrameSeats(parts,links,{hidden}),diagnostics=[],protectedIds=new Set(),preserveSeats=new Set()
  let current=parts,currentLinks=links,report=before,attempts=0
  const original=new Map(parts.map(p=>[p.id,p]))
  const attempted=new Set()
  while(attempts<maxAttempts){
    const groups=candidateGroups(current,currentLinks,report,anchors)
    const group=groups.find(g=>!attempted.has(JSON.stringify(g.issues.map(i=>i.key).sort())))
    if(!group)break
    const {a,b,axis,graph,issues}=group,key=JSON.stringify(issues.map(i=>i.key).sort())
    attempted.add(key)
    const entry={keys:issues.map(i=>i.key),partIds:[...new Set(issues.flatMap(i=>[i.shaft.part,i.socket.part]))],moved:0,reason:null}
    diagnostics.push(entry);attempts++
    if(a===b){entry.reason='rigid-cycle';continue}
    const sides=[a,b].filter(id=>id!==graph.fixedRoot).map(id=>graph.members.get(id)).filter(Boolean).sort((x,y)=>x.size-y.size)
    if(!sides.length){entry.reason='locked';continue}
    // Prefer the smaller connected side, keeping the large frame stationary.
    // If neither side is anchored, also try a split correction.
    const options=[...sides]
    if(sides.length===2)options.push(new Set([...sides[0],...sides[1]]))
    const targets=new Map(issues.map(i=>[i.key,i.nominal]))
    for(const members of options){
      if(members.size>256){entry.reason='group-limit';continue}
      const plan=solveAxialGroup(current,currentLinks,belts,{axis,ids:members,rows:[]},anchors,
        {cap:capture,frameTargets:targets,preserveSeats,frameMode:true})
      if(!plan.result){entry.reason=plan.reason;continue}
      if(plan.moved.some(p=>v(p.position).distanceTo(v(original.get(p.id).position))>capture+1e-7)){entry.reason='movement-budget';continue}
      const after=auditFrameSeats(plan.result.parts,plan.result.links,{hidden})
      const old=new Map(report.issues.map(i=>[i.key,i]))
      const actual=new Map(plan.result.links.map(l=>[connectionKey(l),l.placement.offset]))
      // No previous structural error may get worse or disappear from the
      // capture range. Nor may a previously exact frame seat become crooked.
      if(after.issues.some(i=>!old.has(i.key)||i.error>old.get(i.key).error+1e-7)||
         report.issues.some(i=>Math.abs(actual.get(i.key)-i.nominal)>i.error+1e-7)||
         issues.some(i=>Math.abs(actual.get(i.key)-i.nominal)>tolerance)){
        entry.reason='frame-validation';continue
      }
      current=plan.result.parts;currentLinks=plan.result.links;report=after
      entry.reason=null;entry.moved=plan.moved.length
      for(const p of plan.moved)protectedIds.add(p.id)
      for(const i of issues){preserveSeats.add(i.key);protectedIds.add(i.shaft.part);protectedIds.add(i.socket.part)}
      attempted.clear()
      break
    }
  }
  const after=auditFrameSeats(current,currentLinks,{hidden}),remaining=new Set(after.issues.map(i=>i.key))
  const resolved=before.issues.filter(i=>!remaining.has(i.key)).length
  const moved=current.filter((p,i)=>!precisionSamePose(p,parts[i]))
  return {before,after,result:{parts:current,links:currentLinks},moved,resolved,diagnostics,protectedIds,preserveSeats,limited:attempts>=maxAttempts,applicable:moved.length>0&&resolved>0}
}
