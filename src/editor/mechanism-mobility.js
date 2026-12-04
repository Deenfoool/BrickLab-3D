import {analyzeMobility} from '../mechanics/mobility.js?v=preview-dof-1'
import {worldPort} from './placement.js?v=catch-51149-1'
import {gearPoses,rackPoses} from './model.js?v=rack-contact-1'
import {evaluateGearMesh} from '../mechanics/gears.js?v=volvo-actuator-xl-1'
import {Vector3} from 'three'
import {recognizeDifferentials} from './differential-recognition.js?v=stage2-crown-2'
import {rackMesh} from '../mechanics/linkage.js?v=rack-contact-1'
export function mechanismMobility(parts,assembly,{fixed=new Set()}={}){
 const byId=new Map(parts.map(p=>[p.id,p]))
 const joints=assembly.connections.map(l=>{
  const male=assembly.port(l.shaft.part,l.shaft.port),female=assembly.port(l.socket.part,l.socket.port)
  const port=worldPort(byId.get(l.socket.part),female)
  const travel=l.fit.motion.travel??[0,0]
  const available=assembly.axialTravel(l.shaft,l.socket)??travel
  const sliding=available[1]-available[0]>1e-6
  return {a:l.shaft.part,b:l.socket.part,motion:male.flexible?'flexible':l.fit.motion.torqueLimit?'torque-clutch':l.fit.motion.rotation,
   axis:port.axis.toArray(),point:port.start.toArray(),sliding,atLimit:sliding&&(Math.abs(available[0])<1e-6||Math.abs(available[1])<1e-6)}
 })
 const gears=gearPoses(parts),extraConstraints=[],unsupported=[]
 const differentialReports=recognizeDifferentials(parts,assembly.connections)
 const internalPairs=new Set()
 const pair=(a,b)=>JSON.stringify([a,b].sort())
 let differentialCount=0
 for(const d of differentialReports){
  if(d.status!=='recognized'){unsupported.push({a:d.carrier,kind:'unrecognized-differential',reason:d.reason});continue}
  const {carrier,left,right,satellite,axis}=d
  internalPairs.add(pair(left.gear,satellite.gear));internalPairs.add(pair(right.gear,satellite.gear))
  extraConstraints.push({motion:'differential-average',terms:[{id:left.shaft,angular:axis},{id:right.shaft,angular:axis},{id:carrier,angular:axis,factor:-2}]})
  extraConstraints.push({motion:'differential-satellite',terms:[{id:satellite.gear,angular:satellite.axis},{id:carrier,angular:satellite.axis,factor:-1},{id:left.shaft,angular:axis,factor:-satellite.ratio},{id:carrier,angular:axis,factor:satellite.ratio}]})
  differentialCount++
 }
 // Spur rolling constraint: relative tangential velocity at the pitch point.
 // Unlike an absolute angular-speed ratio this is invariant to carrier motion.
 for(let i=0;i<gears.length;i++)for(let j=i+1;j<gears.length;j++){
  const a=gears[i],b=gears[j],fit=evaluateGearMesh(a,b)
  if(!fit.ok||internalPairs.has(pair(a.part,b.part)))continue
  if(fit.kind){
   // Ordinary bevel contact has intersecting axes and a common pitch point.
   // Crown/double-bevel face offsets need their own verified contact datum.
   if(fit.kind!=='bevel'){unsupported.push({a:a.part,b:b.part,kind:fit.kind});continue}
   const u=new Vector3(...a.axis).normalize(),v=new Vector3(...b.axis).normalize(),A=new Vector3(...a.center),B=new Vector3(...b.center)
   const delta=B.clone().sub(A),uv=u.dot(v),den=1-uv*uv
   if(den<1e-8){unsupported.push({a:a.part,b:b.part,kind:'bevel-frame'});continue}
   const t=(delta.dot(u)-uv*delta.dot(v))/den,q=(uv*delta.dot(u)-delta.dot(v))/den
   const apex=A.clone().addScaledVector(u,t).add(B.clone().addScaledVector(v,q)).multiplyScalar(.5)
   const point=A.clone().add(B).sub(apex)
   extraConstraints.push({a:a.part,b:b.part,motion:'bevel-contact',axis:u.clone().cross(v).normalize().toArray(),point:point.toArray()})
   continue
  }
  const axis=new Vector3(...a.axis).normalize(),delta=new Vector3(...b.center).sub(new Vector3(...a.center))
  const axial=delta.dot(axis),radial=delta.addScaledVector(axis,-axial).normalize()
  const lo=Math.max(-a.width/2,axial-b.width/2),hi=Math.min(a.width/2,axial+b.width/2)
  const point=new Vector3(...a.center).addScaledVector(radial,a.radius).addScaledVector(axis,(lo+hi)/2)
  extraConstraints.push({a:a.part,b:b.part,motion:'spur-contact',axis:axis.clone().cross(radial).toArray(),point:point.toArray()})
 }
 let rackCount=0,beltCount=0
 for(const rack of rackPoses(parts)){
  const mesh=rackMesh(rack,gears)
  if(!mesh){unsupported.push({a:rack.part,kind:'rack-no-confirmed-mesh'});continue}
  const point=new Vector3(...mesh.gear.center).addScaledVector(rack.normal,-mesh.gear.radius)
  extraConstraints.push({a:rack.part,b:mesh.gear.part,motion:'rack-contact',axis:rack.axis.toArray(),point:point.toArray()});rackCount++
 }
 for(const belt of assembly.belts){
  const l=belt.layout
  if(!l?.ok){unsupported.push({a:belt.a,b:belt.b,kind:'belt-layout'});continue}
  const normal=l.along.clone().multiplyScalar(Math.cos(l.tangent)).addScaledVector(l.across,Math.sin(l.tangent))
  const A=l.centerA.clone().addScaledVector(normal,l.radiusA),B=l.centerB.clone().addScaledVector(normal,l.radiusB)
  const tangent=B.clone().sub(A).normalize()
  extraConstraints.push({a:belt.a,b:belt.b,motion:'belt-contact',axis:tangent.toArray(),point:A.toArray(),pointB:B.toArray()});beltCount++
 }
 const result=analyzeMobility(parts,joints,{fixed,extraConstraints})
 const complete=result.degrees!==null&&!unsupported.length
 return {...result,degrees:complete?result.degrees:null,modeledDegrees:result.degrees,scope:'local joint and transmission mobility',spurContacts:extraConstraints.filter(c=>c.motion==='spur-contact').length,bevelContacts:extraConstraints.filter(c=>c.motion==='bevel-contact').length,unsupportedGearMeshes:unsupported,racks:rackCount,belts:beltCount,differentials:differentialCount,
  complete,limitations:[...result.limitations,'Ideal no-slip transmission contacts are local constraints, not tooth-phase, belt elasticity or torque simulation. Crown/double-bevel and unrecognized mechanisms remain incomplete.']}
}
