import {auditBallLinks} from './vehicle-ball-links.js'
import {recognizeDifferentials} from './differential-recognition.js'
import {Vector3} from 'three'
import {portsFor,gearRacks} from '../mechanics/catalog.js?v=stage2-differential-1'
import {rotationMotion,rotationPoses} from './model.js?v=stage2-differential-1'
import {forwardVector,wheelContact,wheelsIn,turnValue} from './vehicle-drive.js?v=stage2-differential-1'
const pause=()=>new Promise(resolve=>setTimeout(resolve,0))
const up=new Vector3(0,1,0)
const vec=a=>new Vector3().fromArray(a)
export function groupVehicleAxles(contacts,forward,tolerance=12){
 const sorted=contacts.map(c=>({id:c.wheel.id,station:c.position.dot(forward)})).sort((a,b)=>b.station-a.station)
 const rows=[]
 for(const item of sorted){
  const last=rows.at(-1)
  if(last&&Math.abs(last.station-item.station)<=tolerance){last.station=(last.station*last.wheels.length+item.station)/(last.wheels.length+1);last.wheels.push(item.id)}
  else rows.push({station:item.station,wheels:[item.id]})
 }
 return rows
}
function response(motion,parts,contacts,forward){
 if(!motion?.ok)return []
 const sample=sign=>{
  const angle=turnValue(motion,sign*.6)
  return new Map((rotationPoses(parts,motion,angle)??[]).map(p=>[p.id,p]))
 }
 const left=sample(-1),right=sample(1)
 return contacts.flatMap(c=>{
  const a=left.get(c.wheel.id),b=right.get(c.wheel.id)
  if(!a||!b)return []
  const delta=p=>Math.atan2(c.heading.clone().cross(wheelContact(c.wheel,p,forward).heading).dot(up),c.heading.dot(wheelContact(c.wheel,p,forward).heading))
  const l=delta(a),r=delta(b)
  return Math.abs(l)>.01&&Math.abs(r)>.01&&l*r<0?[{id:c.wheel.id,left:Math.round(l*180/Math.PI*100)/100,right:Math.round(r*180/Math.PI*100)/100}]:[]
 })
}
export async function auditVehicle(parts,assembly,models,catalog,{heading=0,selected=[],signal,progress=()=>{},maxCandidates=32,yieldTask=pause}={}){
 const byId=new Map(parts.map(p=>[p.id,p])),links=assembly.connections
 const forward=forwardVector(heading)
 const wheels=wheelsIn(parts,links,models,catalog)
 const contacts=wheels.map(w=>wheelContact(w,byId.get(w.id),forward))
 const axles=groupVehicleAxles(contacts,forward)
 const mountedRims=new Set(wheels.map(w=>w.rim))
 const tyreIds=new Set(wheels.map(w=>w.id))
 const unmatched=parts.filter(p=>{const ports=portsFor(p.design);return (ports.some(x=>x.role==='rim-seat')&&!mountedRims.has(p.id))||(ports.some(x=>x.role==='tyre-seat')&&!tyreIds.has(p.id))}).map(p=>({id:p.id,design:p.design,position:p.position}))
 const report={format:'bricklab-vehicle-audit',version:1,parts:parts.length,links:links.length,heading,axles,wheels:contacts.map(c=>({id:c.wheel.id,rim:c.wheel.rim,position:c.position.toArray(),radius:c.wheel.radius,aligned:Math.abs(c.heading.dot(forward))>.65})),unmatched,ballLinks:auditBallLinks(parts,links),differentials:recognizeDifferentials(parts,links),rolling:[],candidates:[],checked:0,totalCandidates:0,solverErrors:[],limited:false}
 if(!contacts.length)return report
 const connected=new Set(links.flatMap(l=>[l.shaft.part,l.socket.part]))
 const front=Math.max(...contacts.map(c=>c.position.dot(forward))),rear=Math.min(...contacts.map(c=>c.position.dot(forward))),span=Math.max(1,front-rear)
 const explicit=new Set(selected)
 const candidates=parts.flatMap(p=>{
  const ports=portsFor(p.design),name=catalog[p.design]?.en??''
  const rack=Boolean(gearRacks[p.design]),steer=/steering (?:wheel|link)|steering arm/i.test(name),gear=ports.some(x=>x.role==='gear'),shaft=ports.some(x=>['axle','axle-pin','friction-axle-pin'].includes(x.role))
  if(!explicit.has(p.id)&&(!connected.has(p.id)||!rack&&!steer&&!gear&&!shaft))return []
  const location=vec(p.position).dot(forward)
  const score=explicit.has(p.id)?1000:steer?300:rack?200:gear?100:0
  return [{p,score:score-Math.abs(front-location)/span*30}]
 }).sort((a,b)=>b.score-a.score)
 report.totalCandidates=candidates.length
 report.limited=candidates.length>maxCandidates
 const seen=new Set()
 for(const unit of report.differentials){
  if(signal?.aborted)throw new DOMException('Cancelled','AbortError')
  if(unit.status!=='recognized')continue
  let motion
  try{motion=rotationMotion(unit.carrier,parts,assembly)}catch(error){report.solverErrors.push({id:unit.carrier,phase:'differential',reason:String(error.message??error).slice(0,200)})}
  unit.kinematics=Boolean(motion?.ok&&motion.differential)
  const own=unit.kinematics?motion.differential.axles.find(a=>a.unit.carrier===unit.carrier):null
  unit.wheels=own?contacts.filter(c=>[own.left,own.right].some(b=>b.spins.has(c.wheel.id))&&Math.abs(vec(motion.spins.get(c.wheel.id).axis).dot(c.axis))>.99).map(c=>c.wheel.id):[]
  unit.sharedCarriers=unit.kinematics?motion.differential.axles.map(a=>a.unit.carrier):[]
  unit.crownMeshes=unit.kinematics?motion.meshes.filter(m=>m.a===unit.carrier||m.b===unit.carrier):[]
  if(unit.kinematics&&unit.wheels.length&&!unit.wheels.every(id=>seen.has(id))){
   const wheels=contacts.filter(c=>motion.spins.has(c.wheel.id)&&Math.abs(vec(motion.spins.get(c.wheel.id).axis).dot(c.axis))>.99).map(c=>c.wheel.id)
   wheels.forEach(id=>seen.add(id))
   report.rolling.push({source:unit.carrier,wheels,reason:null,movingParts:motion.spins.size+motion.differential.axles.length+motion.cardans.size,differential:true,carriers:unit.sharedCarriers})
  }
  await yieldTask()
 }
 for(const wheel of wheels){
  if(seen.has(wheel.id))continue
  if(signal?.aborted)throw new DOMException('Cancelled','AbortError')
  let motion
  try{motion=rotationMotion(wheel.rim,parts,assembly)}catch(error){report.solverErrors.push({id:wheel.rim,phase:'rolling',reason:String(error.message??error).slice(0,200)})}
  const ids=contacts.filter(c=>{const spin=motion?.ok&&motion.spins?.get(c.wheel.id);return spin&&Math.abs(vec(spin.axis).dot(c.axis))>.99}).map(c=>c.wheel.id)
  ids.forEach(id=>seen.add(id));seen.add(wheel.id)
  report.rolling.push({source:wheel.rim,wheels:ids,reason:motion?.ok?null:motion?.reason??'no-motion',movingParts:motion?.ok?motion.spins?.size??0:0})
  progress({phase:'rolling',done:seen.size,total:wheels.length});await yieldTask()
 }
 for(const {p} of candidates.slice(0,maxCandidates)){
  if(signal?.aborted)throw new DOMException('Cancelled','AbortError')
  let result=[]
  try{result=response(rotationMotion(p.id,parts,assembly),parts,contacts,forward)}catch(error){report.solverErrors.push({id:p.id,phase:'steering',reason:String(error.message??error).slice(0,200)})}
  if(result.length){
   // A valid source must turn both ways, and all responding wheels must
   // steer in a common direction on the same input (no counter-steer guess).
   const direction=Math.sign(result[0].right)
   if(result.every(w=>Math.sign(w.right)===direction))report.candidates.push({id:p.id,design:p.design,wheels:result,axles:axles.filter(a=>a.wheels.some(id=>result.some(w=>w.id===id))).length})
  }
  progress({phase:'steering',done:++report.checked,total:Math.min(candidates.length,maxCandidates)});await yieldTask()
 }
 report.candidates.sort((a,b)=>b.axles-a.axles||b.wheels.length-a.wheels.length)
 return report
}
