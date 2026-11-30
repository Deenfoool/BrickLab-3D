import {Quaternion,Vector3} from 'three'
import {createAssembly} from './model.js?v=precision-final-1'
import {auditPrecision,connectionKey,precisionSamePose,proposeOrdinaryRepairs,proposePinRepairs} from './precision.js?v=precision-practical-2'
import {snapScene} from './scene-snap.js?v=precision-practical-2'
import {portsFor} from '../mechanics/catalog.js?v=linear-actuator-2'

const ids=l=>[l.shaft.part,l.socket.part]
const vec=v=>new Vector3().fromArray(v)
const rot=v=>new Quaternion().fromArray(v).normalize()
const errorValues=i=>[i.lateral,i.axial,i.seatError,i.angle,i.rollError??0]
const worse=(next,old)=>!old||errorValues(next).some((v,i)=>v>errorValues(old)[i]+(i<3?1e-8:1e-9))||
  (old.directionMatches&&!next.directionMatches)
const protectedPart=p=>p.electric||portsFor(p.design).some(port=>port.role==='gear'||port.actuatorInput||port.shift!==undefined||
  ['coil','coil-seat','piston','damper-cylinder','shift-tip','shift-groove','selector-spline','selector-guide'].includes(port.role))

function validate(parts,links,belts,hidden,before,nextParts,nextLinks,{allowAdded=false}={}){
  const checked=createAssembly(nextParts,nextLinks,{belts})
  const accepted=new Set(checked.connections.map(connectionKey))
  if(checked.connections.length!==nextLinks.length||nextLinks.some(l=>!accepted.has(connectionKey(l)))||
    links.some(l=>!accepted.has(connectionKey(l)))||checked.belts.length!==belts.length||
    (!allowAdded&&nextLinks.length!==links.length))return null
  const after=auditPrecision(nextParts,nextLinks,{hidden})
  const old=new Map(before.issues.map(i=>[connectionKey(i),i]))
  const oldKeys=new Set(links.map(connectionKey))
  if(after.unknown>before.unknown||after.skipped!==before.skipped||after.issues.some(i=>(!allowAdded||oldKeys.has(connectionKey(i)))&&worse(i,old.get(connectionKey(i)))))return null
  return after
}

// A conservative explicit repair planner. Try a batch first; if that fails,
// accept independent repairs one at a time instead of discarding the batch.
// Keep a fixed original movement budget to avoid iterative drift.
export function planLocalPrecision(parts,links,{belts=[],fixed=new Set(),hidden=new Set(),selected=[]}={}){
  const fixedIds=new Set([...fixed,...hidden,...belts.flatMap(b=>[b.a?.part,b.b?.part])])
  if(selected.length){const chosen=new Set(selected);for(const p of parts)if(!chosen.has(p.id))fixedIds.add(p.id)}
  for(const p of parts)if(protectedPart(p))fixedIds.add(p.id)
  const original=new Map(parts.map(p=>[p.id,p]))
  let current=parts,currentLinks=links,report=auditPrecision(parts,links,{hidden}),attempts=0,bridgeChecks=0
  const before=report
  const withinBudget=p=>vec(p.position).distanceTo(vec(original.get(p.id).position))<=.5+1e-9&&
    rot(p.rotation).angleTo(rot(original.get(p.id).rotation))<=Math.PI/360+1e-9
  function accept(p,l){
    if(p.some(part=>!withinBudget(part)))return false
    const next=validate(current,currentLinks,belts,hidden,report,p,l)
    if(!next||next.issues.length>=report.issues.length)return false
    current=p;currentLinks=l;report=next
    return true
  }
  // When neither single part can move, a bridge between two subassemblies
  // can be corrected by moving a whole side rigidly. Parallel contacts
  // between the same endpoints are solved together; cycles are not cut.
  function tryBridge(issue){
    const a=issue.shaft.part,b=issue.socket.part
    const adjacency=new Map(current.map(p=>[p.id,[]])),crossing=[]
    for(const l of currentLinks){
      const [x,y]=ids(l)
      if((x===a&&y===b)||(x===b&&y===a)){crossing.push(l);continue}
      adjacency.get(x)?.push(y);adjacency.get(y)?.push(x)
    }
    const walk=start=>{
      const seen=new Set([start]),queue=[start]
      for(let i=0;i<queue.length;i++)for(const n of adjacency.get(queue[i])??[])
        if(!seen.has(n)){seen.add(n);queue.push(n)}
      return seen
    }
    const left=walk(a)
    if(left.has(b))return false
    const right=walk(b)
    const byId=new Map(current.map(p=>[p.id,p]))
    const pair=[byId.get(a),byId.get(b)]
    if(pair.some(p=>!p))return false
    const sides=[{members:left,id:a,anchor:b},{members:right,id:b,anchor:a}]
      .sort((x,y)=>x.members.size-y.members.size)
    for(const {members,id,anchor} of sides){
      if(attempts>=128||members.size<2||[...members].some(n=>fixedIds.has(n)))continue
      const local=proposeOrdinaryRepairs(pair,crossing,[],new Set([anchor]),hidden,{mixed:true,allowPinSocket:true})
      const pose=local.replacements.get(id)
      if(!pose)continue
      const old=byId.get(id)
      const q=rot(pose.rotation).multiply(rot(old.rotation).invert()).normalize()
      const delta=vec(pose.position).sub(vec(old.position).applyQuaternion(q))
      const next=current.map(p=>members.has(p.id)?{...p,position:vec(p.position).applyQuaternion(q).add(delta).toArray(),
        rotation:q.clone().multiply(rot(p.rotation)).normalize().toArray()}:p)
      const nextLinks=currentLinks.map(l=>local.updated.get(connectionKey(l))??l)
      attempts++
      if(accept(next,nextLinks))return true
    }
    return false
  }
  for(let pass=0;pass<3&&report.issues.length&&attempts<128;pass++){
    let changed=false
    for(const propose of [proposePinRepairs,(...args)=>proposeOrdinaryRepairs(...args,{mixed:true,allowPinSocket:selected.length>0})]){
      const proposal=propose(current,currentLinks,belts,fixedIds,hidden)
      if(!proposal.replacements.size)continue
      attempts++
      if(accept(proposal.parts,proposal.links)){changed=true;continue}
      // Neighbouring sockets on one shaft may have to move together:
      // applying either correction alone can overlap their occupied intervals.
      // Keep coupled candidates atomic, even if an unrelated batch failed.
      const moving=new Set(proposal.replacements.keys()),parent=new Map([...moving].map(id=>[id,id]))
      const root=id=>{while(parent.get(id)!==id){parent.set(id,parent.get(parent.get(id)));id=parent.get(id)}return id}
      const join=(a,b)=>{const x=root(a),y=root(b);if(x!==y)parent.set(y,x)}
      const byId=new Map(current.map(p=>[p.id,p])),sharedPorts=new Map()
      for(const l of currentLinks){
        const [a,b]=ids(l)
        if(moving.has(a)&&moving.has(b)){join(a,b);continue}
        const endpoint=moving.has(a)?l.socket:moving.has(b)?l.shaft:null
        if(!endpoint)continue
        const movingId=moving.has(a)?a:b
        const port=portsFor(byId.get(endpoint.part)?.design).find(p=>p.id===endpoint.port)
        const key=JSON.stringify([endpoint.part,port?.slot?['slot',port.slot]:['port',endpoint.port]])
        if(sharedPorts.has(key))join(movingId,sharedPorts.get(key))
        else sharedPorts.set(key,movingId)
      }
      const groups=new Map()
      for(const id of moving){const key=root(id);if(!groups.has(key))groups.set(key,new Set());groups.get(key).add(id)}
      // Recalculate against the current geometry after every accepted group.
      for(const members of groups.values()){
        if(attempts>=128)break
        const localFixed=new Set([...fixedIds,...current.filter(p=>!members.has(p.id)).map(p=>p.id)])
        const local=propose(current,currentLinks,belts,localFixed,hidden)
        if(!local.replacements.size)continue
        attempts++
        if(accept(local.parts,local.links)){changed=true;continue}
        if(members.size===1)continue
        // A shared port is a potential dependency, not proof of one.
        // If a group conflicts, still try its independently valid members.
        for(const id of members){
          if(attempts>=128)break
          const oneFixed=new Set([...fixedIds,...current.filter(p=>p.id!==id).map(p=>p.id)])
          const one=propose(current,currentLinks,belts,oneFixed,hidden)
          if(!one.replacements.size)continue
          attempts++
          if(accept(one.parts,one.links))changed=true
        }
      }
    }
    // Try independent graph bridges after direct local proposals settle.
    const seen=new Set()
    for(const issue of report.issues){
      if(attempts>=128||bridgeChecks>=128)break
      const k=JSON.stringify(ids(issue).sort())
      if(seen.has(k))continue
      seen.add(k);bridgeChecks++
      if(tryBridge(issue))changed=true
    }
    if(!changed)break
  }
  const remaining=new Set(report.issues.map(connectionKey))
  const resolved=new Set(before.issues.filter(i=>!remaining.has(connectionKey(i))).map(connectionKey))
  const moved=current.filter((p,i)=>!precisionSamePose(p,parts[i]))
  return {before,after:report,result:{parts:current,links:currentLinks},moved,resolved,safe:true,
    applicable:moved.length>0&&resolved.size>0,attempts,limited:attempts>=128||bridgeChecks>=128}
}

// Explicit separate operation: discover nearby connections, including parts
// absent from the saved graph. In selected mode all other parts are anchors.
export function previewGeometryAlignment(parts,links,{belts=[],fixed=new Set(),hidden=new Set(),selected=[]}={}){
  const anchors=new Set(fixed)
  if(selected.length){const chosen=new Set(selected);for(const p of parts)if(!chosen.has(p.id))anchors.add(p.id)}
  const before=auditPrecision(parts,links,{hidden})
  const snapped=snapScene(parts,links,{belts,fixed:anchors,hidden})
  if(snapped.conflict)return {applicable:false,reason:'conflict',result:{parts,links},added:0,moved:[],before,after:before}
  const existing=new Set(links.map(connectionKey)),chosen=new Set(selected)
  const nextLinks=selected.length?snapped.links.filter(l=>existing.has(connectionKey(l))||ids(l).some(id=>chosen.has(id))):snapped.links
  const after=validate(parts,links,belts,hidden,before,snapped.parts,nextLinks,{allowAdded:true})
  const moved=snapped.parts.filter((p,i)=>!precisionSamePose(p,parts[i]))
  if(!after||moved.some(p=>anchors.has(p.id)))return {applicable:false,reason:'validation',result:{parts,links},added:0,moved:[],before,after:before}
  const added=nextLinks.length-links.length
  return {applicable:Boolean(added||moved.length),result:{parts:snapped.parts,links:nextLinks},
    added,moved,before,after}
}
