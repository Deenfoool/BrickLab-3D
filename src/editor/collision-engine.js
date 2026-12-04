import {sweptTriangleContact} from './instruction-sweep.js'
// Collision queries use the actual LDraw triangle surfaces, not solid
// bounding boxes. Cache each design's local BVH; transform only candidate
// node bounds/triangles during a narrow-phase query.
import {Box3,Matrix4,Quaternion,Triangle,Vector3} from 'three'
import {worldPort,retainedPlacement} from './placement.js?v=catch-51149-1'
import {portsFor,portsForPart} from '../mechanics/catalog.js?v=stage2-differential-1'
import {rackMesh} from '../mechanics/linkage.js?v=rack-contact-1'
import {gearPoses,rackPoses} from './model.js?v=rack-contact-1'
import {evaluateGearMesh} from '../mechanics/gears.js?v=volvo-actuator-xl-1'
import {actuatorOffset,actuatorPhase,commitActuatorPose} from '../mechanics/actuators.js'
import {connectionMode,evaluateInsertion} from '../mechanics/axial.js?v=linear-actuator-2'

const EPS=1e-7,contactMargin=.15,surfaceTolerance=.001
const vec=a=>new Vector3().fromArray(a)
const quat=a=>new Quaternion().fromArray(a).normalize()
const key=(a,b)=>JSON.stringify([a,b].sort())
const near=(a,b)=>Math.abs(a-b)<EPS
const matrix=(p)=>new Matrix4().compose(vec(p.position),quat(p.rotation),
  vec(p.previewScale??[1,1,1]).multiply(new Vector3(p.mirrored?-1:1,1,1)))
const sameMatrix=(a,b)=>a.elements.every((x,i)=>Math.abs(x-b.elements[i])<EPS)
const modelCache=new WeakMap()
function buildNode(triangles){
  const box=new Box3()
  for(const t of triangles)box.union(t.box)
  if(triangles.length<=8)return {box,triangles}
  const size=box.getSize(new Vector3()),axis=size.x>=size.y&&size.x>=size.z?'x':size.y>=size.z?'y':'z'
  triangles.sort((a,b)=>a.center[axis]-b.center[axis])
  const mid=triangles.length>>1
  return {box,left:buildNode(triangles.slice(0,mid)),right:buildNode(triangles.slice(mid))}
}
function shapeFor(model){
  if(!model)return null
  if(modelCache.has(model))return modelCache.get(model)
  const sections=new Map()
  for(const mesh of model.meshes??[]){
    const position=mesh.getAttribute('position'),index=mesh.index
    if(!position)continue
    const section=mesh.userData?.actuatorSection??'body'
    if(!sections.has(section))sections.set(section,[])
    const list=sections.get(section),count=index?.count??position.count
    for(let i=0;i+2<count;i+=3){
      const vertices=[0,1,2].map(n=>new Vector3().fromBufferAttribute(position,index?index.getX(i+n):i+n))
      const [a,b,c]=vertices
      if(b.clone().sub(a).cross(c.clone().sub(a)).lengthSq()<EPS**2)continue
      const box=new Box3().setFromPoints(vertices)
      list.push({vertices,box,center:box.getCenter(new Vector3())})
    }
  }
  const shape=[...sections].filter(([,ts])=>ts.length).map(([section,ts])=>({section,node:buildNode(ts)}))
  modelCache.set(model,shape)
  return shape
}
function sectionMatrix(p,section){
  const base=matrix(p)
  if(section==='rod')base.multiply(new Matrix4().makeTranslation(0,0,actuatorOffset(p)+(p.previewActuatorRod??0)))
  if(section==='input')base.multiply(new Matrix4().makeRotationZ(actuatorPhase(p)+(p.previewActuatorInput??0)))
  return base
}
function roughBounds(p,model){
  if(!model?.bounds)return null
  const box=model.bounds.clone().applyMatrix4(matrix(p))
  if(p.previewActuatorRod||actuatorOffset(p)){
    box.union(model.bounds.clone().applyMatrix4(sectionMatrix(p,'rod')))
  }
  if(p.previewActuatorInput||p.actuatorInputPhase){
    box.union(model.bounds.clone().applyMatrix4(sectionMatrix(p,'input')))
  }
  return box
}
function overlaps(a,b){
  // A shared face is not penetration. Mesh nodes themselves may be flat,
  // so the narrow phase uses inclusive boxes and strict crossing below.
  return a.max.x>b.min.x+EPS&&b.max.x>a.min.x+EPS&&
    a.max.y>b.min.y+EPS&&b.max.y>a.min.y+EPS&&a.max.z>b.min.z+EPS&&b.max.z>a.min.z+EPS
}
function edgeCross(a,b,triangle,normal){
  const [x,y,z]=triangle
  const da=a.clone().sub(x).dot(normal),db=b.clone().sub(x).dot(normal)
  if(da*db>=0||Math.min(Math.abs(da),Math.abs(db))<surfaceTolerance)return null
  const point=a.clone().lerp(b,da/(da-db))
  for(const [u,v] of [[x,y],[y,z],[z,x]]){
    const edge=v.clone().sub(u)
    if(edge.cross(point.clone().sub(u)).dot(normal)<-EPS)return null
  }
  return point
}
function crossing(a,b,ignored){
  const normal=t=>t[1].clone().sub(t[0]).cross(t[2].clone().sub(t[0])).normalize()
  const na=normal(a),nb=normal(b)
  if(Math.abs(na.dot(nb))>1-EPS)return null
  for(const [edges,face,n] of [[a,b,nb],[b,a,na]])for(let i=0;i<3;i++){
    const p=edgeCross(edges[i],edges[(i+1)%3],face,n)
    if(p&&!ignored(p))return {point:p,normal:n,otherNormal:n===na?nb:na}
  }
  return null
}
// Closed mesh containment is needed when a thin object passes entirely
// inside another. This is a conservative parity test, only after no
// transverse surface crossing and for a vertex inside the other bounds.
// Non-watertight meshes may be ambiguous: require agreement of two rays.
function rayCount(node,origin,dir,budget){
  if(--budget.left<0)return null
  const inv=[1/dir.x,1/dir.y,1/dir.z],o=origin.toArray(),lo=node.box.min.toArray(),hi=node.box.max.toArray()
  let t0=0,t1=Infinity
  for(let i=0;i<3;i++){const a=(lo[i]-o[i])*inv[i],b=(hi[i]-o[i])*inv[i];t0=Math.max(t0,Math.min(a,b));t1=Math.min(t1,Math.max(a,b))}
  if(t1<t0)return []
  if(!node.triangles){const a=rayCount(node.left,origin,dir,budget),b=rayCount(node.right,origin,dir,budget);return a&&b?[...a,...b]:null}
  const hits=[]
  for(const t of node.triangles){
    const [a,b,c]=t.vertices,e1=b.clone().sub(a),e2=c.clone().sub(a)
    const p=dir.clone().cross(e2),det=e1.dot(p)
    if(Math.abs(det)<EPS)continue
    const d=origin.clone().sub(a),u=d.dot(p)/det,q=d.clone().cross(e1),v=dir.dot(q)/det,dist=e2.dot(q)/det
    if(u>=-EPS&&v>=-EPS&&u+v<=1+EPS&&dist>EPS)hits.push(dist)
  }
  return hits
}
function onSurface(node,point,budget){
  if(--budget.left<0)return true
  if(node.box.distanceToPoint(point)>surfaceTolerance)return false
  if(!node.triangles)return onSurface(node.left,point,budget)||onSurface(node.right,point,budget)
  const closest=new Vector3()
  for(const t of node.triangles){
    if(--budget.left<0)return true
    if(t.box.distanceToPoint(point)>surfaceTolerance)continue
    new Triangle(...t.vertices).closestPointToPoint(point,closest)
    if(closest.distanceToSquared(point)<=surfaceTolerance**2)return true
  }
  return false
}
function interior(node,point,budget){
  if(!node.box.containsPoint(point))return false
  if(['x','y','z'].some(k=>point[k]<=node.box.min[k]+EPS||point[k]>=node.box.max[k]-EPS))return false
  if(onSurface(node,point,budget))return false
  for(const ray of [new Vector3(1,.371,.217),new Vector3(.173,1,.419)]){
    const hits=rayCount(node,point,ray,budget)
    if(!hits)return false
    hits.sort((a,b)=>a-b)
    const unique=hits.filter((t,i)=>!i||Math.abs(t-hits[i-1])>EPS)
    if(unique.length%2===0)return false
  }
  return true
}
function representative(node){
  while(!node.triangles)node=node.left
  return node.triangles[0].vertices[0]
}
function intersectNodes(a,b,relative,toWorld,allow,budget){
  const boxes=new WeakMap(),triangles=new WeakMap()
  const boxB=n=>{if(!boxes.has(n))boxes.set(n,n.box.clone().applyMatrix4(relative));return boxes.get(n)}
  const transformed=t=>{if(!triangles.has(t))triangles.set(t,t.vertices.map(p=>p.clone().applyMatrix4(relative)));return triangles.get(t)}
  const ignore=p=>allow(p.clone().applyMatrix4(toWorld))
  const pending=[[a,b]]
  while(pending.length){
    if(--budget.left<0)return {limited:true}
    const [x,y]=pending.pop()
    if(!x.box.intersectsBox(boxB(y)))continue
    if(x.triangles&&y.triangles){
      for(const ta of x.triangles)for(const tb of y.triangles){
        if(--budget.left<0)return {limited:true}
        if(!ta.box.intersectsBox(boxB(tb)))continue
        const hit=crossing(ta.vertices,transformed(tb),ignore)
        if(hit)return {point:hit.point.applyMatrix4(toWorld),normal:hit.normal.transformDirection(toWorld),otherNormal:hit.otherNormal.transformDirection(toWorld)}
      }
    }else if(!x.triangles&&(y.triangles||x.box.getSize(new Vector3()).lengthSq()>=y.box.getSize(new Vector3()).lengthSq())){
      pending.push([x.left,y],[x.right,y])
    }else pending.push([x,y.left],[x,y.right])
  }
  // Completely nested closed shells have no crossing edges. Only run
  // containment for strictly interior representative vertices; ordinary
  // coplanar contact remains legal.
  const bp=representative(b).clone().applyMatrix4(relative)
  if(!ignore(bp)&&interior(a,bp,budget))return {point:bp.applyMatrix4(toWorld)}
  const inverse=relative.clone().invert(),ap=representative(a).clone(),inB=ap.clone().applyMatrix4(inverse)
  if(!ignore(ap)&&interior(b,inB,budget))return {point:ap.applyMatrix4(toWorld)}
  // Coincident edges of two parallel faces can avoid transverse crossings.
  // Probe a bounded set of face interiors on either side of the surface.
  // A probe is valid only when both parity tests agree that it is solid.
  function probes(node,other,transform,world){
    const stack=[node];let tested=0
    while(stack.length&&tested<24){
      if(--budget.left<0)return null
      const n=stack.pop()
      if(!n.box.clone().applyMatrix4(transform).intersectsBox(other.box))continue
      if(!n.triangles){stack.push(n.left,n.right);continue}
      for(const t of n.triangles){
        if(tested++>=24)break
        const [x,y,z]=t.vertices,center=x.clone().add(y).add(z).multiplyScalar(1/3)
        const normal=y.clone().sub(x).cross(z.clone().sub(x)).normalize()
        for(const sign of [-1,1]){
          const local=center.clone().addScaledVector(normal,sign*.002)
          const target=local.clone().applyMatrix4(transform)
          if(!other.box.containsPoint(target)||allow(world(local))||
             !interior(node,local,budget)||!interior(other,target,budget))continue
          return world(local)
        }
      }
    }
    return null
  }
  const pa=probes(a,b,inverse,p=>p.clone().applyMatrix4(toWorld))
  const pb=pa??probes(b,a,relative,p=>p.clone().applyMatrix4(relative).applyMatrix4(toWorld))
  if(pb)return {point:pb}
  return budget.left<0?{limited:true}:null
}
function regionForLink(link,a,b){
  const male=portsForPart(a).find(p=>p.id===link.shaft.port),female=portsForPart(b).find(p=>p.id===link.socket.port)
  if(!male||!female||!connectionMode(male,female))return null
  // An old link is not permission to ignore intersecting parts after they
  // have separated. Verify current insertion geometry for regular joints.
  if(link.fit&&!male.flexible&&male.role!=='shift-tip'&&female.role!=='shift-groove'){
    const measured=retainedPlacement(a.previewActuatorRod?commitActuatorPose(a):a,male,b.previewActuatorRod?commitActuatorPose(b):b,female)
    if(!measured||!female.openings.some(side=>evaluateInsertion(male,female,{...measured.placement,side},{seated:true}).ok))return null
  }
  // Only ignore the actual occupied connector region, not the two entire
  // parts. Thus a mounted lever can still strike the surrounding beam.
  const socket=worldPort(b.previewActuatorRod?commitActuatorPose(b):b,female),shaft=worldPort(a.previewActuatorRod?commitActuatorPose(a):a,male)
  const length=female.sections.reduce((n,s)=>n+s.length,0)
  const radius=Math.max(...female.sections.map(s=>s.radius),...male.sections.map(s=>s.radius))+contactMargin
  const anchor=link.fit?.motion?.rotation
  if(anchor==='ball'||male.role==='shift-tip'||female.role==='shift-groove'){
    return p=>p.distanceTo(socket.start)<=radius+contactMargin&&p.distanceTo(shaft.start)<=radius+contactMargin
  }
  const span=male.sections.reduce((n,s)=>n+s.length,0),offset=shaft.start.clone().sub(socket.start).dot(socket.axis)
  const direction=Math.sign(shaft.axis.dot(socket.axis))||1
  if(Math.abs(shaft.axis.dot(socket.axis))<.9999)return null
  const lo=Math.max(0,Math.min(offset,offset+span*direction))-contactMargin
  const hi=Math.min(length,Math.max(offset,offset+span*direction))+contactMargin
  return p=>{
    const d=p.clone().sub(socket.start),t=d.dot(socket.axis)
    return t>=lo&&t<=hi&&d.addScaledVector(socket.axis,-t).length()<=radius
  }
}
// A driving ring may engage a previously unconnected clutch face during
// the motion. Recognize only geometrically admissible, coaxial dog contacts.
function clutchRegions(a,b){
  const result=[]
  for(const [driver,face] of [[a,b],[b,a]])for(const male of portsFor(driver.design)){
    if(male.role!=='clutch-driver')continue
    for(const female of portsFor(face.design)){
      if(female.role!=='clutch-face'||!connectionMode(male,female)?.clutch)continue
      const measured=retainedPlacement(driver,male,face,female)
      if(!measured)continue
      const s=worldPort(face,female),m=worldPort(driver,male)
      const length=female.sections.reduce((n,x)=>n+x.length,0),span=male.sections.reduce((n,x)=>n+x.length,0)
      const offset=m.start.clone().sub(s.start).dot(s.axis),direction=measured.placement.direction
      // Partial engagement must be allowed up to the physical seat. Never
      // exempt the hub or the opposite side of the clutch.
      if(direction!==-1||offset<-.001||offset>Math.min(length,span)+contactMargin)continue
      const fit=evaluateInsertion(male,female,{...measured.placement,side:'start',offset:Math.min(length,span)},{seated:true})
      if(!fit.ok)continue
      const region=regionForLink({shaft:{port:male.id},socket:{port:female.id}},driver,face)
      if(region)result.push(region)
    }
  }
  return result
}
function toothBand(gear,p){
  const d=p.clone().sub(vec(gear.center)),axis=vec(gear.axis).normalize(),t=d.dot(axis),r=d.addScaledVector(axis,-t).length()
  const module=2*gear.radius/gear.teeth
  return Math.abs(t)<=gear.width/2+contactMargin&&r>=gear.radius-1.6*module&&r<=gear.radius+1.6*module
}
function poseChanged(a,b){
  return !sameMatrix(matrix(a),matrix(b))||
    !near(a.previewActuatorRod??0,b.previewActuatorRod??0)||!near(a.previewActuatorInput??0,b.previewActuatorInput??0)
}
// Conservative overlap proxy in both bodies' local frames. It is used ONLY
// for a confirmed, pre-existing mesh intersection while stepping out of it.
// A new contact always requires the full narrow-phase check.
function overlapMeasure(a,b,relative){
  const bb=b.clone().applyMatrix4(relative)
  const size=['x','y','z'].map(k=>Math.max(0,Math.min(a.max[k],bb.max[k])-Math.max(a.min[k],bb.min[k])))
  return {depth:Math.min(...size),volume:size[0]*size[1]*size[2]}
}
function separatingOverlap(a,b,old,next){
  const pairs=[
    [overlapMeasure(a,b,old),overlapMeasure(a,b,next)],
    [overlapMeasure(b,a,old.clone().invert()),overlapMeasure(b,a,next.clone().invert())]
  ]
  // Both frames must show non-increasing overlap, and at least one must
  // show a real reduction. A stationary or tangential contact is not a pass.
  return pairs.every(([p,n])=>n.depth<=p.depth+1e-6&&n.volume<=p.volume+Math.max(1e-6,p.volume*1e-7))&&
    pairs.some(([p,n])=>n.depth<p.depth-1e-6||n.volume<p.volume-Math.max(1e-6,p.volume*1e-7))
}
export function createCollisionScene(parts,links,models,{hidden=new Set(),fixed=new Set(),modelFor=p=>models.get(p.design),workBudget=160000,allowEscape=true}={}){
  const visible=parts.filter(p=>!hidden.has(p.id)),original=new Map(visible.map(p=>[p.id,p]))
  const geometry=new Map(visible.map(p=>[p.id,modelFor(p)]))
  const joined=new Map()
  for(const l of links){const k=key(l.shaft.part,l.socket.part);if(!joined.has(k))joined.set(k,[]);joined.get(k).push(l)}
  const gears=new Map(gearPoses(visible).map(g=>[g.part,g])),meshes=new Set()
  const gearList=[...gears.values()]
  for(let i=0;i<gearList.length;i++)for(let j=i+1;j<gearList.length;j++){
    const a=gearList[i],b=gearList[j];if(evaluateGearMesh(a,b).ok)meshes.add(key(a.part,b.part))
  }
  const racks=new Map(rackPoses(visible).map(r=>[r.part,r]))
  const rackPairs=new Set()
  for(const rack of racks.values())for(const gear of gearList){
    if(rackMesh(rack,[gear]))rackPairs.add(key(rack.part,gear.part))
  }
  const staticBoxes=new Map(visible.map(p=>[p.id,roughBounds(p,geometry.get(p.id))]))
  const missing=visible.filter(p=>!staticBoxes.get(p.id)).map(p=>p.id)
  function check(poses,{audit=false,contacts=[],maxContacts=32,reference}={}){
    const changes=new Map(poses.filter(p=>original.has(p.id)).map(p=>[p.id,p]))
    const previous=new Map((reference??[]).filter(p=>original.has(p.id)).map(p=>[p.id,p]))
    const getOld=id=>previous.get(id)??original.get(id)
    const get=id=>changes.get(id)??original.get(id)
    const moving=new Set([...new Set([...changes.keys(),...previous.keys()])].filter(id=>poseChanged(get(id),getOld(id))))
    const displaced=new Set([...changes].filter(([id,p])=>poseChanged(p,original.get(id))).map(([id])=>id))
    if(!audit&&!moving.size)return null
    if(!audit&&missing.length)return {kind:'missing-geometry',ids:missing.slice(0,2)}
    if(!audit)for(const id of moving)if(fixed.has(id))return {kind:'locked',ids:[id]}
    const entries=visible.map(p=>({p:get(p.id),box:displaced.has(p.id)?roughBounds(get(p.id),geometry.get(p.id)):staticBoxes.get(p.id)}))
      .filter(e=>e.box).sort((a,b)=>a.box.min.x-b.box.min.x)
    const budget={left:workBudget},currentGears=new Map(gearPoses([...changes.values()]).map(g=>[g.part,g]))
    const previousGears=new Map(gearPoses([...previous.values()]).map(g=>[g.part,g]))
    for(let i=0;i<entries.length;i++)pairLoop: for(let j=i+1;j<entries.length;j++){
      const a=entries[i],b=entries[j]
      if(b.box.min.x>=a.box.max.x-EPS)break
      // Static pairs cannot change contact. Never spend the narrow-phase
      // budget on the hundreds of thousands of chassis/chassis candidates.
      if((!audit&&!moving.has(a.p.id)&&!moving.has(b.p.id))||!overlaps(a.box,b.box))continue
      const pa=a.p,pb=b.p,ids=[pa.id,pb.id],pair=key(...ids)
      const oa=getOld(pa.id),ob=getOld(pb.id)
      const sa=shapeFor(geometry.get(pa.id)),sb=shapeFor(geometry.get(pb.id))
      if(!sa?.length||!sb?.length)return {kind:'missing-geometry',ids}
      const connections=joined.get(pair)??[]
      // A seated actuator bracket is designed to clear the spinning input.
      // Its catalog port denotes the mounting datum, not the bearing radius.
      const actuatorMount=connections.find(l=>l.shaft.port==='actuator-housing-seat'&&l.socket.port==='actuator-bracket-seat')
      const seated=actuatorMount && sameMatrix(matrix(pa).invert().multiply(matrix(pb)),matrix(oa).invert().multiply(matrix(ob)))
      const allowFor=(pa,pb,get,gearMap)=>{
        const regions=connections.map(l=>regionForLink(l,get(l.shaft.part),get(l.socket.part))).filter(Boolean)
        if(meshes.has(pair)){
          const ga=gearMap.get(pa.id)??gears.get(pa.id),gb=gearMap.get(pb.id)??gears.get(pb.id)
          if(ga&&gb&&evaluateGearMesh(ga,gb).ok)regions.push(p=>toothBand(ga,p)&&toothBand(gb,p))
        }
        if(rackPairs.has(pair)){
          const rackPart=racks.has(pa.id)?pa:pb
          const gearId=rackPart===pa?pb.id:pa.id
          const rack=rackPoses([rackPart])[0]
          const gear=gearMap.get(gearId)??gears.get(gearId)
          if(rackMesh(rack,[gear]))regions.push(point=>{
            const offset=point.clone().sub(rack.start)
            return Math.abs(offset.dot(rack.axis))<=rack.length/2+contactMargin &&
              Math.abs(offset.dot(rack.normal))<=3.2*gear.radius/gear.teeth+contactMargin &&
              Math.abs(offset.dot(vec(gear.axis)))<=rack.width/2+contactMargin && toothBand(gear,point)
          })
        }
        regions.push(...clutchRegions(pa,pb))
        return p=>regions.some(fn=>fn(p))
  
      }
      const allow=allowFor(pa,pb,get,currentGears)
      let oldAllow
      for(const x of sa)for(const y of sb){
        if(seated && (actuatorMount.shaft.part===pa.id?x:y).section==='input')continue
        const ma=sectionMatrix(pa,x.section),mb=sectionMatrix(pb,y.section)
        const relative=ma.clone().invert().multiply(mb)
        const old=sectionMatrix(oa,x.section).invert().multiply(sectionMatrix(ob,y.section))
        if(!audit&&sameMatrix(relative,old))continue // rigid co-motion never creates a new contact
        if(!overlaps(x.node.box.clone().applyMatrix4(ma),y.node.box.clone().applyMatrix4(mb)))continue
        if(--budget.left<0)return {kind:'budget',ids}
        const hit=intersectNodes(x.node,y.node,relative,ma,allow,budget)
        if(hit?.limited)return {kind:'budget',ids}
        if(hit?.point){
          if(!audit&&allowEscape&&reference&&separatingOverlap(x.node.box,y.node.box,old,relative)){
            oldAllow??=allowFor(oa,ob,getOld,previousGears)
            const prior=intersectNodes(x.node,y.node,old,sectionMatrix(oa,x.section),oldAllow,budget)
            if(prior?.limited)return {kind:'budget',ids}
            if(prior?.point)continue
          }
          const contact={kind:'contact',ids,sections:[x.section,y.section],point:hit.point.toArray(),normal:hit.normal?.toArray(),otherNormal:hit.otherNormal?.toArray()}
          if(!audit)return contact
          contacts.push(contact)
          if(contacts.length>=maxContacts)return {kind:'contact-limit',ids}
          continue pairLoop
        }
      }
    }
    return null
  }
  // Static overlap audit is opt-in; regular motion still ignores unchanged
  // relative poses. Missing meshes or a work limit are never a clean result.
  function audit({maxContacts=32}={}){
    const contacts=[]
    const unavailable=visible.filter(p=>!staticBoxes.get(p.id)||!shapeFor(geometry.get(p.id))?.length).map(p=>p.id)
    const stop=check([],{audit:true,contacts,maxContacts:Math.max(1,Math.min(128,maxContacts))})
    return {contacts,missing:unavailable,complete:!stop&&!unavailable.length,stop:stop??null}
  }
  // Radius in LDU about the model origin, used to estimate swept travel.
  function travel(a,b){
    let max=0,second=0
    const byId=new Map(a.map(p=>[p.id,p]))
    for(const end of b){
      const start=byId.get(end.id)??original.get(end.id)
      if(!start)continue
      const bounds=geometry.get(end.id)?.bounds
      const radius=bounds?Math.hypot(...['x','y','z'].map(k=>Math.max(Math.abs(bounds.min[k]),Math.abs(bounds.max[k])))):0
      const d=vec(start.position).distanceTo(vec(end.position))+radius*quat(start.rotation).angleTo(quat(end.rotation))+
        Math.abs((actuatorOffset(end)+(end.previewActuatorRod??0))-(actuatorOffset(start)+(start.previewActuatorRod??0)))+
        radius*Math.abs((actuatorPhase(end)+(end.previewActuatorInput??0))-(actuatorPhase(start)+(start.previewActuatorInput??0)))+
        radius*vec(start.previewScale??[1,1,1]).distanceTo(vec(end.previewScale??[1,1,1]))
      if(d>=max){second=max;max=d}else if(d>second)second=d
    }
    // Two bodies may move towards each other; bound relative surface travel.
    return max+second
  }
  function contactTravel(contact,a,b){
    if(!contact?.point||!contact.ids?.length)return null
    const before=new Map(a.map(p=>[p.id,p])),after=new Map(b.map(p=>[p.id,p]))
    const shifts=contact.ids.map((id,index)=>{
      const start=before.get(id)??original.get(id),end=after.get(id)??original.get(id)
      if(!start||!end)return new Vector3()
      const section=contact.sections?.[index]
      const local=vec(contact.point).applyMatrix4(sectionMatrix(end,section).invert())
      return vec(contact.point).sub(local.applyMatrix4(sectionMatrix(start,section)))
    })
    const d=shifts[0].sub(shifts[1]??new Vector3())
    if (!contact.normal) return d.length()
    // Crossing edges can report a tangent side face at a flat end stop.
    return Math.max(Math.abs(d.dot(vec(contact.normal))),
      contact.otherNormal ? Math.abs(d.dot(vec(contact.otherNormal))) : 0)
  }
  return {check,audit,travel,missing,contactTravel}
}

// Bounded, sampled swept-motion validation. Evaluate the ORIGINAL
// kinematic solver at each sample, not a lerp of the parts. Subdivide by
// surface travel and parameter distance; if the budget is exhausted stop
// at the last verified pose instead of jumping through the obstacle.
export function limitMotion(scene,solve,from,to,{maxStep=2,maxTravel=.5,maxSamples=192,timeBudgetMs=120}={}){
  const start=solve(from)
  if(!start)return {value:from,poses:null,blocked:true,contact:{kind:'solver',ids:[]}}
  let value=from,poses=start,samples=0,contact=null,step=maxStep
  const started=typeof performance!=='undefined'?performance.now():null
  const sample=x=>{
    if(samples>=maxSamples||(samples>0&&started!==null&&performance.now()-started>timeBudgetMs))return {kind:'budget',ids:[],resumable:true}
    samples++
    const p=solve(x)
    return p?{poses:p}:{kind:'solver',ids:[]}
  }
  if(![from,to,maxStep,maxTravel,maxSamples].every(Number.isFinite)||maxStep<=0||maxTravel<=0||maxSamples<1)return {value:from,poses:start,blocked:true,contact:{kind:'budget',ids:[]}}
  const direction=Math.sign(to-from)
  if(!direction)return {value,poses,blocked:false,contact:null,samples}
  while(Math.abs(to-value)>1e-8){
    let next=value+direction*Math.min(step,Math.abs(to-value)),s=sample(next)
    let distance=s.poses?scene.travel(poses,s.poses):0
    while(s.poses&&distance>maxTravel&&Math.abs(next-value)>1e-6){
      next=value+(next-value)*Math.min(.5,.99*maxTravel/distance);s=sample(next)
      distance=s.poses?scene.travel(poses,s.poses):0
    }
    if(!s.poses){contact=s;break}
    if(distance>maxTravel){contact={kind:'budget',ids:[]};break}
    const hit=scene.check(s.poses,{reference:poses})
    if(!hit){
      const delta=Math.abs(next-value)
      step=Math.min(maxStep,delta*Math.max(1,Math.min(2,maxTravel/Math.max(distance,1e-8))))
      value=next;poses=s.poses;continue
    }
    contact=hit
    let blockedValue=next,blockedPoses=s.poses
    if(hit.kind==='contact'||hit.kind==='locked'){
      let low=value,high=next
      for(let i=0;i<14&&Math.abs(high-low)>1e-5;i++){
        const mid=(low+high)/2,t=sample(mid)
        if(!t.poses)break
        const h=scene.check(t.poses,{reference:poses})
        if(h){high=mid;if(h.kind==='contact'){contact=h;blockedValue=mid;blockedPoses=t.poses}}
        else {low=mid;value=mid;poses=t.poses}
      }
    }
    if(contact.kind==='contact'&&Math.abs(blockedValue-value)>1e-8){
      const travel=scene.contactTravel?.(contact,poses,blockedPoses)
      if(Number.isFinite(travel))contact={...contact,lduPerUnit:travel/Math.abs(blockedValue-value)}
    }
    break
  }
  return {value,poses,blocked:!!contact,contact,samples,resumable:contact?.resumable===true}
}

// Virtual work estimate, not a material stress solver. Input torque is
// reflected to the contact using the local motion Jacobian. The assumed
// spring stiffness is deliberately user-configurable; no mesh deformation
// or measured ABS properties are claimed.
export function estimateContactLoad(contact,{torqueNm,stiffnessNPerMm=100,linearForceN,unit='degrees'}={}){
  const jac=contact?.lduPerUnit
  if(!Number.isFinite(jac)||jac<=1e-8||!Number.isFinite(stiffnessNPerMm)||stiffnessNPerMm<=0)return null
  const metersPerUnit=jac*.0004
  const force=unit==='linear'
    ? Number.isFinite(linearForceN)&&linearForceN>=0?linearForceN*.0004/metersPerUnit:null
    : Number.isFinite(torqueNm)&&torqueNm>=0?torqueNm/(metersPerUnit*180/Math.PI):null
  if(force===null||!Number.isFinite(force)||force>1e6)return null
  return {forceN:force,deflectionMm:force/stiffnessNPerMm,stiffnessNPerMm,torqueNm:unit==='linear'?null:torqueNm}
}


// Optional narrow phase for instruction planning. Returns unknown for missing
// meshes, dynamic sections or exhausted budget. The caller must retain the
// conservative AABB rejection in those cases. Only unrelated rigid pairs use
// this query; connector exemptions remain the planner's responsibility.
export function createInstructionSweepQuery(models,{maxWork=180000}={}){
 const budget={left:maxWork}
 return function query(moving,fixed,direction,distance){
  if(budget.left<=0||moving.flexibleAxle||fixed.flexibleAxle||moving.actuatorExtension!==undefined||fixed.actuatorExtension!==undefined)return 'unknown'
  const ma=matrix(fixed),mb=matrix(moving),inverse=ma.clone().invert(),relative=inverse.clone().multiply(mb)
  const shift=vec(direction).multiplyScalar(distance)
  const localShift=shift.clone().applyMatrix4(inverse).sub(new Vector3().applyMatrix4(inverse))
  const a=shapeFor(models.get(fixed.design)),b=shapeFor(models.get(moving.design))
  if(!a?.length||!b?.length||a.some(x=>x.section!=='body')||b.some(x=>x.section!=='body'))return 'unknown'
  const sweptBox=box=>{const start=box.clone().applyMatrix4(relative);return start.clone().union(start.clone().translate(localShift))}
  for(const x of a)for(const y of b){
   const pending=[[x.node,y.node]],boxes=new WeakMap(),triangles=new WeakMap()
   const bounds=n=>{if(!boxes.has(n))boxes.set(n,sweptBox(n.box));return boxes.get(n)}
   const vertices=t=>{if(!triangles.has(t))triangles.set(t,t.vertices.map(v=>v.clone().applyMatrix4(relative).toArray()));return triangles.get(t)}
   while(pending.length){
    if(--budget.left<0)return 'unknown'
    const [f,m]=pending.pop();if(!f.box.intersectsBox(bounds(m)))continue
    if(f.triangles&&m.triangles){
     for(const ft of f.triangles)for(const mt of m.triangles){
      if(--budget.left<0)return 'unknown'
      if(!ft.box.intersectsBox(bounds(mt)))continue
      if(sweptTriangleContact(vertices(mt),ft.vertices.map(v=>v.toArray()),localShift.toArray()))return 'blocked'
     }
    }else if(!f.triangles&&(m.triangles||f.box.getSize(new Vector3()).lengthSq()>=m.box.getSize(new Vector3()).lengthSq()))pending.push([f.left,m],[f.right,m])
    else pending.push([f,m.left],[f,m.right])
   }
   // A closed shell can contain an entire part without surface crossing.
   // Use the existing containment check at the final and external poses.
   for(const transform of [relative,new Matrix4().makeTranslation(...localShift.toArray()).multiply(relative)]){
    if(!x.node.box.intersectsBox(y.node.box.clone().applyMatrix4(transform)))continue
    const hit=intersectNodes(x.node,y.node,transform,ma,()=>false,budget)
    if(hit?.limited||budget.left<0)return 'unknown'
    if(hit?.point)return 'blocked'
    // If one enclosing box contains the other, parity on non-watertight
    // LDraw geometry may be ambiguous. Do not clear that candidate.
    const box=y.node.box.clone().applyMatrix4(transform)
    if(x.node.box.containsBox(box)||box.containsBox(x.node.box))return 'unknown'
   }
  }
  return 'clear'
 }
}
