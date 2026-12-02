import {Vector3} from 'three'
import {portsFor} from '../mechanics/catalog.js?v=stage2-differential-1'
import {evaluateGearMesh} from '../mechanics/gears.js?v=volvo-actuator-xl-1'
import {worldPort} from './placement.js?v=catch-51149-1'

const vec=a=>new Vector3().fromArray(a)
const rigid=motion=>motion==='locked'||motion==='fixed'
const line=(part,port)=>worldPort(part,port)
const axisProfile={start:[0,0,0],axis:[0,0,1]}
// The LDraw 62821 has a longitudinal axle line and a single transverse
// molded satellite support. Do not treat newer sealed carriers as this part.
const carrierDesigns=new Set(['62821','62821b'])
export const differentialAxisFor=design=>carrierDesigns.has(design)?axisProfile:
 portsFor(design).find(p=>p.crown&&p.carrierAxis)?.carrierAxis
const bevelDesigns=new Set(['6589'])
const internal=(part)=>{
 const port=portsFor(part.design).find(p=>p.role==='gear'&&p.bevelFace)
 if(!port)return null
 const {start,axis}=line(part,port),section=port.sections[0]
 const center=start.addScaledVector(axis,section.length/2)
 return {id:part.id,part,center,axis,mesh:{part:part.id,center:center.toArray(),axis:axis.toArray(),teeth:section.teeth,radius:section.radius,width:section.length,bevelFace:port.bevelFace}}
}

export function recognizeDifferentials(parts,connections){
 const byId=new Map(parts.map(p=>[p.id,p])),incident=new Map()
 for(const l of connections)for(const id of [l.shaft.part,l.socket.part]){
  if(!incident.has(id))incident.set(id,[])
  incident.get(id).push(l)
 }
 const gears=parts.filter(p=>bevelDesigns.has(p.design)).map(internal).filter(Boolean)
 const reports=[]
 for(const carrier of parts.filter(p=>differentialAxisFor(p.design))){
  const {start:origin,axis}=line(carrier,differentialAxisFor(carrier.design))
  const pin=portsFor(carrier.design).find(p=>p.role==='rod'&&p.gender==='M')
  const support=pin&&line(carrier,pin)
  const report={carrier:carrier.id,design:carrier.design,axis:axis.toArray(),center:origin.toArray(),status:'incomplete',reason:null}
  const nearby=gears.filter(g=>g.center.distanceTo(origin)<24)
  const sides=[-1,1].map(sign=>nearby.filter(g=>{
   const d=g.center.clone().sub(origin),along=d.dot(axis)
   return sign*along>13&&sign*along<17&&d.clone().cross(axis).length()<.75&&g.axis.dot(axis)*sign<-.999
  }))
  const satellites=nearby.filter(g=>{
   if(!support||Math.abs(g.axis.dot(axis))>.025)return false
   const d=g.center.clone().sub(origin)
   return Math.abs(d.dot(axis))<.75&&d.length()>13&&d.length()<17&&
     g.axis.dot(d.clone().normalize())<-.999&&Math.abs(g.axis.dot(support.axis))>.999&&
     g.center.clone().sub(support.start).cross(support.axis).length()<.75&&
     d.dot(support.start.clone().sub(origin))>0
  })
  report.candidates={left:sides[0].map(g=>g.id),right:sides[1].map(g=>g.id),satellites:satellites.map(g=>g.id)}
  if(sides.some(s=>s.length!==1)||satellites.length!==1){
   report.reason=sides.some(s=>s.length>1)||satellites.length>1?'ambiguous_internal_gears':'missing_internal_gears';reports.push(report);continue
  }
  const [left,right]=sides.map(s=>s[0]),planet=satellites[0]
  const meshes=[left,right].map(g=>evaluateGearMesh(g.mesh,planet.mesh))
  if(meshes.some(m=>!m.ok)){report.reason='invalid_internal_mesh';reports.push(report);continue}
  const outputs=[left,right].map(g=>(incident.get(g.id)??[]).flatMap(l=>{
   if(l.socket.part!==g.id||!rigid(l.fit?.motion?.rotation))return []
   const shaft=byId.get(l.shaft.part),port=shaft&&portsFor(shaft.design).find(p=>p.id===l.shaft.port)
   if(!port||!['axle','axle-pin','friction-axle-pin'].includes(port.role))return []
   const w=line(shaft,port)
   if(Math.abs(w.axis.dot(axis))<.99999||w.start.clone().sub(origin).cross(axis).length()>.02)return []
   return [shaft.id]
  }))
  if(outputs.some(s=>s.length!==1)||outputs[0][0]===outputs[1][0]){report.reason='missing_or_ambiguous_half_shafts';reports.push(report);continue}
  const bearingIds=['differential-bearing-left','differential-bearing-right']
  if(!outputs.every((ids,i)=>(incident.get(carrier.id)??[]).some(l=>l.socket.part===carrier.id&&l.socket.port===bearingIds[i]&&l.shaft.part===ids[0]&&l.fit?.motion?.rotation==='continuous'))){report.reason='missing_carrier_bearings';reports.push(report);continue}
  if((incident.get(planet.id)??[]).some(l=>(l.shaft.part!==carrier.id&&l.socket.part!==carrier.id)||l.fit?.motion?.rotation!=='continuous')){report.reason='constrained_satellite';reports.push(report);continue}
  report.status='recognized';report.reason=null;report.left={gear:left.id,shaft:outputs[0][0]};report.right={gear:right.id,shaft:outputs[1][0]};report.satellite={gear:planet.id,axis:planet.axis.toArray(),center:planet.center.toArray(),ratio:meshes[0].ratio*Math.sign(left.axis.dot(axis))}
  reports.push(report)
 }
 // A gear or output shaft must never belong to two independent carriers.
 const counts=new Map()
 for(const r of reports.filter(r=>r.status==='recognized'))for(const id of [r.left.gear,r.left.shaft,r.right.gear,r.right.shaft,r.satellite.gear])counts.set(id,(counts.get(id)??0)+1)
 for(const r of reports.filter(r=>r.status==='recognized'))if([r.left.gear,r.left.shaft,r.right.gear,r.right.shaft,r.satellite.gear].some(id=>counts.get(id)>1)){r.status='incomplete';r.reason='shared_internal_parts'}
 return reports
}
