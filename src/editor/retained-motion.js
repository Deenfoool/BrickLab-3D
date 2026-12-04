// Kinematic previews are overlays on the actual current build pose.
// Retaining one mechanism must not restore any other mechanism to rest.
import {commitActuatorPose} from '../mechanics/actuators.js'
import {samePose} from './placement.js?v=catch-51149-1'
import {createAssembly,connectPlaced} from './model.js?v=rack-contact-1'
const key=l=>JSON.stringify([l.shaft.part,l.shaft.port,l.socket.part,l.socket.port])
export function retainMotionPose(parts,links,poses,{belts=[],fixed=new Set()}={}){
 const byPose=new Map((poses??[]).map(p=>[p.id,commitActuatorPose(p)]))
 const changed=new Set()
 const next=parts.map(p=>{
  const n=byPose.get(p.id)
  if(!n||samePose(p,n)&&p.actuatorExtension===n.actuatorExtension&&p.actuatorInputPhase===n.actuatorInputPhase)return p
  changed.add(p.id);return n
 })
 if(!changed.size)return {ok:true,changed,parts,links}
 if([...changed].some(id=>fixed.has(id)))return {ok:false,reason:'locked'}
 const attached=l=>changed.has(l.shaft.part)||changed.has(l.socket.part)
 const retained=links.filter(l=>!attached(l)),a=createAssembly(next,retained),byId=new Map(next.map(p=>[p.id,p])),updates=new Map()
 for(const l of links.filter(attached)){
  const fit=connectPlaced(a,byId.get(l.shaft.part),byId.get(l.socket.part),l)
  if(!fit.ok)return {ok:false,reason:fit.reason??'native-fit'}
  updates.set(l,{...l,placement:fit.placement})
 }
 const nextLinks=links.map(l=>updates.get(l)??l),checked=createAssembly(next,nextLinks,{belts})
 const expected=new Set(links.map(key))
 if(checked.connections.length!==links.length||checked.belts.length!==belts.length||checked.connections.some(l=>!expected.has(key(l))))return {ok:false,reason:'topology'}
 return {ok:true,changed,parts:next,links:nextLinks}
}
