import {Quaternion,Vector3} from 'three'
import {portsFor} from './catalog.js?v=belt-drive'
import {assignPose,turnPose} from './linkage.js'
import {rotationalDrive} from './rotation.js?v=stage2-crown-2'
import {worldPort} from '../editor/placement.js?v=belt-drive'

const vec=a=>new Vector3().fromArray(a)
const transform=(part,point)=>worldPort(part,{start:point,axis:[1,0,0]}).start
const parallel=(a,b)=>Math.abs(a.dot(b))>.99999
const translate=delta=>({rotation:new Quaternion(),translation:delta})

// In the cam plane, solve the intersection of a fixed follower line
// with the moving eccentric ring. The outer positive branch is retained.
// Pure function also used by the geometry regression tests.
export function eccentricFollowerHeight(along,lateral,radius){
 if(![along,lateral,radius].every(Number.isFinite)||radius<=0||Math.abs(lateral)>=radius)return null
 return along+Math.sqrt(radius*radius-lateral*lateral)
}

const overlap=(a,b,c,d)=>Math.max(0,Math.min(Math.max(a,b),Math.max(c,d))-Math.max(Math.min(a,b),Math.min(c,d)))
function validGuide(guide,stem,port,up,travel){
 const w=worldPort(guide,port)
 if(!parallel(w.axis,up)||stem.start.clone().sub(w.start).cross(w.axis).length()>.01)return false
 const length=port.sections.reduce((n,s)=>n+s.length,0)
 const stemLength=stem.sections.reduce((n,s)=>n+s.length,0)
 const start=stem.start.clone().sub(w.start).dot(w.axis),sign=up.dot(w.axis)
 return travel.every(delta=>overlap(start+delta*sign,start+(stemLength+delta)*sign,0,length)>=10-.001)
}

// The exact verified imported profiles carry the cam-ring and fork datums.
// No inference from a part ID, proximity alone, or decorative cylinder.
export function recognizeCamFollowers(parts,graph){
 const cams=[]
 for(const cam of parts.values()){
  const port=portsFor(cam.design).find(p=>p.camTrack)
  if(!port||cam.mirrored)continue
  const body=graph.byPart.get(cam.id)
  if(!body?.ids.some(id=>id!==cam.id&&portsFor(parts.get(id).design).some(p=>p.role==='axle'&&p.gender==='M')))continue
  const axis=worldPort(cam,port).axis,origin=transform(cam,[0,0,0])
  if(!body.edges.some(edge=>edge.joint.motion==='continuous'&&parallel(axis,edge.axis)&&
       edge.start.clone().sub(origin).cross(axis).length()<.02))continue
  cams.push({cam,port,body,axis,origin,trackCenter:transform(cam,port.camTrack.center),radius:port.camTrack.radius})
 }
 const candidates=[]
 for(const piston of parts.values()){
  const port=portsFor(piston.design).find(p=>p.follower&&p.role==='cam-follower')
  if(!port||piston.mirrored)continue
  const head=graph.byPart.get(piston.id)
  if(head?.edges.length!==1)continue
  const [edge]=head.edges
  if(edge.joint.motion!=='cam-slider'||edge.joint.a!==piston.id)continue
  const guide=parts.get(edge.joint.b),socket=guide&&portsFor(guide.design).find(p=>p.id===edge.joint.socketPort)
  if(!socket)continue
  const stem={...port,...worldPort(piston,port)},up=stem.axis
  const datum=transform(piston,port.follower.datum)
  const fork=worldPort(piston,{start:port.follower.datum,axis:port.follower.forkAxis}).axis
  const nearby=cams.filter(c=>parallel(c.axis,fork)&&Math.abs(c.axis.dot(up))<.001&&
    Math.abs(datum.clone().sub(c.origin).dot(c.axis))<.25&&
    datum.clone().sub(c.origin).dot(up)>0&&datum.clone().sub(c.origin).dot(up)<30&&
    Math.abs(datum.clone().sub(c.origin).dot(c.axis.clone().cross(up).normalize()))<.02)
  if(nearby.length!==1)continue
  const [cam]=nearby,side=cam.axis.clone().cross(up).normalize()
  const offset=cam.trackCenter.clone().sub(datum)
  const initial=eccentricFollowerHeight(offset.dot(up),offset.dot(side),cam.radius)
  if(initial===null||Math.abs(initial)>.6)continue
  const eccentric=cam.trackCenter.clone().sub(cam.origin).length()
  const distance=datum.clone().sub(cam.origin).dot(up)
  const lateral=Math.abs(datum.clone().sub(cam.origin).dot(side))
  // Conservative full-turn bounds including any small imported lateral
  // error. The follower's stem must remain in its actual guide throughout.
  const minimum=Math.sqrt(cam.radius**2-(eccentric+lateral)**2)-eccentric-distance-initial
  const maximum=cam.radius+eccentric-distance-initial
  if(!Number.isFinite(minimum)||!validGuide(guide,stem,socket,up,[minimum,maximum]))continue
  candidates.push({piston,head,guide:edge.other(head),cam,up,side,datum,initial})
 }
 // A cam cannot drive two competing forks at the same axial station.
 const claims=new Map()
 for(const c of candidates)claims.set(c.cam.cam.id,(claims.get(c.cam.cam.id)??0)+1)
 return candidates.filter(c=>claims.get(c.cam.cam.id)===1)
}

// The regular rotary solver still checks all native connections. Cam
// followers are an additional solved translation, never a rigid union.
export function attachCamFollowers(drive,parts,graph,{selected,candidates=recognizeCamFollowers(parts,graph)}={}){
 if(!drive?.ok||!drive.spins?.size||drive.solve)return null
 const reached=candidates.filter(c=>drive.spins.has(c.cam.cam.id))
 if(!reached.length||selected&&!drive.spins.has(selected)&&!reached.some(c=>c.head.ids.includes(selected)))return null
 const moved=id=>drive.spins.has(id)||drive.cardans?.has(id)
 if(reached.some(c=>c.guide.ids.some(moved)||c.head.ids.some(moved)))return null
 for(const c of reached){
  const spin=drive.spins.get(c.cam.cam.id)
  if(!parallel(c.cam.axis,vec(spin.axis))||
      c.cam.origin.clone().sub(vec(spin.start)).cross(vec(spin.axis)).length()>.02)return null
 }
 const periodic=[...drive.spins.values()].every(s=>!s.angleAt&&Number.isInteger(s.ratio))
 return {...drive,kind:'engine',engineCrank:reached[0].cam.cam.id,camFollowers:reached.map(c=>c.piston.id),
  periodic,exactRange:true,playback:90,range:periodic?[-360,360]:[-1080,1080],
  solve(angle){
   if(!Number.isFinite(angle))return null
   const poses=new Map(),turns=new Map()
   for(const [id,spin] of drive.spins){
    if(!turns.has(spin))turns.set(spin,turnPose(vec(spin.start),vec(spin.axis),spin.angleAt?spin.angleAt(angle):angle*spin.ratio))
    poses.set(id,turns.get(spin))
   }
   for(const [id,cross] of drive.cardans??[]){
    const {center,rotation}=cross(angle)
    poses.set(id,{rotation,translation:center.clone().sub(center.clone().applyQuaternion(rotation))})
   }
   for(const c of reached){
    const pose=poses.get(c.cam.cam.id),center=c.cam.trackCenter.clone().applyQuaternion(pose.rotation).add(pose.translation)
    const offset=center.sub(c.datum)
    const height=eccentricFollowerHeight(offset.dot(c.up),offset.dot(c.side),c.cam.radius)
    if(height===null)return null
    assignPose(poses,c.head,translate(c.up.clone().multiplyScalar(height-c.initial)))
   }
   return poses
  }}
}

export function camFollowerDrive(selected,parts,graph,gears,joints,belts,{input,preferred,couplings=[]}={}){
 const candidates=recognizeCamFollowers(parts,graph)
 if(!candidates.length)return null
 const chosen=candidates.find(c=>c.head.ids.includes(selected)||c.cam.body.ids.includes(selected))??candidates[0]
 const source=input??(selected&&!chosen.head.ids.includes(selected)?selected:chosen.cam.cam.id)
 const line={start:chosen.cam.origin.toArray(),axis:chosen.cam.axis.toArray()}
 const drive=rotationalDrive(source,parts.keys(),joints,gears,preferred??(source===chosen.cam.cam.id?line:undefined),couplings,belts)
 const result=attachCamFollowers(drive,parts,graph,{selected,candidates})
 return result&&{...result,driver:source}
}
