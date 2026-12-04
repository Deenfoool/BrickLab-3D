import {analyzeMobility} from '../mechanics/mobility.js?v=preview-dof-1'
import {worldPort} from './placement.js?v=catch-51149-1'
import {gearPoses,rackPoses} from './model.js?v=rack-contact-1'
import {evaluateGearMesh} from '../mechanics/gears.js?v=volvo-actuator-xl-1'
import {Vector3} from 'three'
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
 // Spur rolling constraint: relative tangential velocity at the pitch point.
 // Unlike an absolute angular-speed ratio this is invariant to carrier motion.
 for(let i=0;i<gears.length;i++)for(let j=i+1;j<gears.length;j++){
  const a=gears[i],b=gears[j],fit=evaluateGearMesh(a,b)
  if(!fit.ok)continue
  if(fit.kind){unsupported.push({a:a.part,b:b.part,kind:fit.kind});continue}
  const axis=new Vector3(...a.axis).normalize(),delta=new Vector3(...b.center).sub(new Vector3(...a.center))
  const axial=delta.dot(axis),radial=delta.addScaledVector(axis,-axial).normalize()
  const lo=Math.max(-a.width/2,axial-b.width/2),hi=Math.min(a.width/2,axial+b.width/2)
  const point=new Vector3(...a.center).addScaledVector(radial,a.radius).addScaledVector(axis,(lo+hi)/2)
  extraConstraints.push({a:a.part,b:b.part,motion:'spur-contact',axis:axis.clone().cross(radial).toArray(),point:point.toArray()})
 }
 const result=analyzeMobility(parts,joints,{fixed,extraConstraints})
 const racks=rackPoses(parts).length,belts=assembly.belts.length
 return {...result,scope:'local joint and spur-contact mobility',spurContacts:extraConstraints.length,unsupportedGearMeshes:unsupported,racks,belts,
  complete:result.degrees!==null&&!unsupported.length&&!racks&&!belts,
  limitations:[...result.limitations,'Bevel, crown, differential, belt and rack coupling mobility is not included; use the existing transmission solver for those mechanisms.']}
}
