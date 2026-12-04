// Preview-only independent assembly reconstruction and global correction.
// Never mutates the input. A candidate is experimental, not a certified
// physically valid build. Saved topology is evidence, not ground truth.
import {createAssembly} from './model.js?v=catch-51149-1'
import {snapSceneAsync} from './scene-snap.js?v=preview-connectivity-3'
import {previewCadRepair} from './cad-repair.js?v=motion-native-2'
import {auditPrecision,connectionKey,precisionSamePose,precisionLinear,precisionAngle} from './precision.js?v=catch-51149-1'
import {inspectConnectivity} from './connectivity-graph.js?v=preview-connectivity-2'
import {portsForPart} from '../mechanics/catalog.js?v=catch-51149-1'

const ends=l=>[l.shaft.part,l.socket.part]
const score=r=>r.issues.reduce((n,i)=>n+Math.max(i.lateral,i.axial,i.seatError,i.angle*precisionLinear/precisionAngle,(i.rollError??0)*precisionLinear/precisionAngle)**2,0)
const records=a=>a.connections.map(({shaft,socket,fit})=>({shaft,socket,placement:fit.placement}))
const keySet=ls=>new Set(ls.map(connectionKey))
const summarize=(parts,links,belts,hidden)=>{
 const p=auditPrecision(parts,links,{hidden}),g=inspectConnectivity(parts,links,{belts,hidden})
 return {parts:parts.length,links:links.length,checked:p.checked,unknown:p.unknown,issues:p.issues.length,score:score(p),maxLateral:p.maxLateral,maxAxial:p.maxAxial,maxAngle:p.maxAngle,maxRoll:p.maxRoll,components:g.components.length,largestComponent:g.components[0]?.size??0,isolated:g.isolated}
}
export async function runAssemblyLab(parts,links,{belts=[],hidden=new Set(),fixed=new Set(),rebuild=false,global=true,collisionCheck,signal,progress=()=>{},yieldTask=()=>new Promise(r=>setTimeout(r,0))}={}){
 const tick=async phase=>{signal?.throwIfAborted();progress(phase);await yieldTask();signal?.throwIfAborted()}
 const start=performance.now(),originalKeys=keySet(links),byId=new Map(parts.map(p=>[p.id,p]))
 if(byId.size!==parts.length)throw Error('duplicate-part-id')
 if(parts.length>2000)throw Error('lab-body-limit')
 const before=summarize(parts,links,belts,hidden)
 await tick('topology')
 const native=createAssembly(parts,links,{belts}),valid=records(native),validKeys=keySet(valid)
 // Stateful selector contacts and hidden connections cannot be inferred
 // from static geometry alone. Preserve them in the reconstruction.
 const special=l=>ends(l).some(id=>hidden.has(id))||[[l.shaft,byId.get(l.shaft.part)],[l.socket,byId.get(l.socket.part)]].some(([e,p])=>p&&portsForPart(p).find(q=>q.id===e.port)?.shift!==undefined)
 const seed=rebuild?valid.filter(special):valid
 const discovery=await snapSceneAsync(parts,seed,{belts,hidden,fixed:new Set(parts.map(p=>p.id)),maxPairs:1200000,signal,yieldTask})
 const topology=discovery.conflict?seed:discovery.links
 const inferred=keySet(topology)
 const reconstruction={retained:links.filter(l=>inferred.has(connectionKey(l))).length,missing:links.filter(l=>!inferred.has(connectionKey(l))),newLinks:topology.filter(l=>!originalKeys.has(connectionKey(l))),invalidSaved:links.filter(l=>!validKeys.has(connectionKey(l))),ambiguous:discovery.ambiguous??0,limited:!!discovery.limited,conflict:!!discovery.conflict,stats:discovery.stats}
 await tick('global-solve')
 const plan=global?previewCadRepair(parts,topology,{belts,hidden,fixed,global:true,maxBodies:2000,maxGroups:32,maxEvaluations:1200000,maxLinearWork:120000000,maxMove:2,maxTurn:Math.PI/90,signal}):null
 const result=plan?.result??{parts,links:topology}
 await tick('validation')
 const afterNative=createAssembly(result.parts,result.links,{belts}),afterKeys=keySet(records(afterNative))
 const validCandidate=afterKeys.size===result.links.length&&afterNative.belts.length===belts.length&&result.links.every(l=>afterKeys.has(connectionKey(l)))
 const moved=result.parts.filter((p,i)=>!precisionSamePose(p,parts[i]))
 const anchored=moved.filter(p=>fixed.has(p.id)||hidden.has(p.id))
 let collision={status:'not-checked'}
 if(collisionCheck&&moved.length){
  try{const hit=collisionCheck(parts,createAssembly(parts,topology,{belts}).connections,result.parts,{hidden,fixed})
   collision=hit?{status:'not-cleared',hit}:{status:'no-new-contact-detected'}
  }catch(e){collision={status:'check-error',error:String(e)}}
 }
 const report={format:'bricklab-uce-lab',version:1,rebuild,global,before,after:summarize(result.parts,result.links,belts,hidden),reconstruction,validCandidate:validCandidate&&!anchored.length,anchoredMoved:anchored.map(p=>p.id),moved:moved.map(p=>({id:p.id,design:p.design,delta:p.position.map((v,i)=>v-byId.get(p.id).position[i]),beforeRotation:byId.get(p.id).rotation,afterRotation:p.rotation})),collision,solver:plan?{evaluations:plan.evaluations,limited:plan.limited,scope:plan.scope,blockedParts:plan.blockedParts,groups:plan.diagnostics}:null,elapsedMs:performance.now()-start}
 return {result,report}
}
