import {createAssembly,gearPoses} from './model.js?v=precision-final-1'
import {connectionKey,precisionSamePose,auditPrecision} from './precision.js?v=precision-practical-2'
import {evaluateGearMesh} from '../mechanics/gears.js?v=volvo-actuator-xl-1'
import {snapScene} from './scene-snap.js?v=precision-practical-2'
import {previewImportRecovery} from './precision-recovery.js?v=precision-final-1'
import {previewPrecisionRepair} from './precision-inspector.js?v=precision-auto-1'
import {auditFrameSeats} from './precision-frame.js?v=precision-frame-1'
import {auditGearRows} from './precision-gears.js?v=precision-frame-1'

const ends=l=>[l.shaft.part,l.socket.part]
const sameSet=(a,b)=>a.size===b.size&&[...a].every(x=>b.has(x))

// Run the same engineering repair as the inspector, not a second divergent
// implementation. Each phase is transactional: a failed discovery must not
// throw away previously validated repairs. The editor commits only once.
export function connectVisibleScene(parts,links,{belts=[],hidden=new Set(),fixed=new Set(),rejected=[]}={}){
  const anchors=new Set([...fixed,...hidden,...belts.flatMap(b=>[b.a?.part,b.b?.part])])
  for(const l of links)if(ends(l).some(id=>hidden.has(id)))for(const id of ends(l))anchors.add(id)
  const original=new Map(parts.map(p=>[p.id,p]))
  let current=parts,currentLinks=links
  let conflict=false,limited=false
  const phases=[]
  const audit=(p,l)=>({ports:auditPrecision(p,l,{hidden}),frame:auditFrameSeats(p,l,{hidden}),gears:auditGearRows(p,l,{hidden})})
  const before=audit(parts,links)
  const baseline=createAssembly(parts,links,{belts})
  const baselineKeys=new Set(baseline.connections.map(connectionKey))
  const beltKeys=new Set(baseline.belts.map(b=>b.record.id))
  const initialKeys=new Set(links.map(connectionKey))
  // Imported unsupported links must not disappear as a side effect of a
  // repair. They can still be inspected explicitly in the diagnostics.
  if(baselineKeys.size!==links.length||baseline.belts.length!==belts.length){
    return {parts,links,added:0,adjusted:0,conflict:true,limited:false,phases:[{name:'baseline',ok:false}],remaining:before.ports.issues.length+before.frame.issues.length+before.gears.issues.length}
  }
  function accept(name,next){
    if(!next||next.parts.length!==parts.length||next.parts.some((p,i)=>p.id!==parts[i].id||
      (anchors.has(p.id)&&!precisionSamePose(p,original.get(p.id))))){conflict=true;phases.push({name,ok:false});return false}
    const previousKeys=new Set(currentLinks.map(connectionKey)),nextKeys=new Set(next.links.map(connectionKey))
    if(nextKeys.size!==next.links.length||[...previousKeys].some(k=>!nextKeys.has(k))||
      next.links.some(l=>!initialKeys.has(connectionKey(l))&&ends(l).some(id=>hidden.has(id)))){
      conflict=true;phases.push({name,ok:false});return false
    }
    const assembly=createAssembly(next.parts,next.links,{belts})
    if(assembly.connections.length!==next.links.length||!sameSet(nextKeys,new Set(assembly.connections.map(connectionKey)))||
      assembly.belts.length!==baseline.belts.length||!sameSet(beltKeys,new Set(assembly.belts.map(b=>b.record.id)))){
      conflict=true;phases.push({name,ok:false});return false
    }
    const oldGears=gearPoses(current),newGears=new Map(gearPoses(next.parts).map(g=>[g.part,g]))
    for(let i=0;i<oldGears.length;i++)for(let j=i+1;j<oldGears.length;j++){
      const a=oldGears[i],b=oldGears[j],old=evaluateGearMesh(a,b)
      if(!old.ok)continue
      const mesh=evaluateGearMesh(newGears.get(a.part),newGears.get(b.part))
      if(!mesh.ok||Math.abs(mesh.ratio-old.ratio)>1e-10){conflict=true;phases.push({name,ok:false});return false}
    }
    const moved=next.parts.filter((p,i)=>!precisionSamePose(p,current[i])).length
    phases.push({name,ok:true,added:next.links.length-currentLinks.length,moved})
    current=next.parts;currentLinks=next.links
    return true
  }
  function repair(name,protectedIds=new Set()){
    const plan=previewPrecisionRepair(current,currentLinks,{belts,hidden,fixed:new Set([...anchors,...protectedIds])})
    limited||=Boolean(plan.limited)
    if(!plan.applicable)return new Set()
    if(!accept(name,plan.result))return new Set()
    return new Set([...plan.moved.map(p=>p.id),...(plan.protectedIds??[])])
  }

  if(rejected.length){
    const recovery=previewImportRecovery(current,currentLinks,rejected,{belts,hidden,fixed:anchors})
    if(recovery.applicable)accept('recovery',recovery.result)
  }
  const corrected=repair('precision')
  // Preserve the corrected supports and rows while discovering additional
  // contacts. A nearby loose component can still move onto an anchored one.
  const snapped=snapScene(current,currentLinks,{belts,hidden,fixed:new Set([...anchors,...corrected])})
  if(snapped.conflict){conflict=true;phases.push({name:'discovery',ok:false})}
  else if(snapped.added||snapped.adjusted){
    if(accept('discovery',snapped))repair('new-contacts',corrected)
  }
  const after=audit(current,currentLinks)
  const adjusted=current.filter((p,i)=>!precisionSamePose(p,parts[i])).length
  return {parts:current,links:currentLinks,added:currentLinks.length-links.length,adjusted,conflict,limited,phases,
    remaining:after.ports.issues.length+after.frame.issues.length+after.gears.issues.length,
    remainingPorts:after.ports.issues.length,remainingFrame:after.frame.issues.length,remainingRows:after.gears.issues.length}
}
