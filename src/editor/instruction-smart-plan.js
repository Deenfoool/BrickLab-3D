import {createInstallationPlanner,installationBounds,planInstallation} from './instruction-trajectories.js?v=assembly-2'
import {generateInstructionSteps,initialInstructionSteps,MAX_INSTRUCTION_STEPS} from './instruction-steps.js?v=assembly-1'
import {chooseInstructionView} from './instruction-camera.js?v=local-1'


// Spatial locality must win between equally feasible plans. Work from actual
// bounds centers (a part's LDraw origin need not be its physical center).
export function assemblyLocality(build,models){
 const centers=new Map(),edges=new Map()
 for(const p of build.parts){const b=installationBounds(p,models.get(p.design));centers.set(p.id,b?['x','y','z'].map(k=>(b.min[k]+b.max[k])/2):p.position);edges.set(p.id,new Set())}
 for(const l of build.connections??[]){const a=l.shaft?.part,b=l.socket?.part;if(a!==b&&edges.has(a)&&edges.has(b)){edges.get(a).add(b);edges.get(b).add(a)}}
 const distance=(a,b)=>{if(!a||!b)return 0;const p=centers.get(a),q=centers.get(b);return p&&q?Math.hypot(...p.map((x,i)=>x-q[i])):0}
 const neighbor=id=>edges.get(id)??new Set()
 const scale=20
 function cost(order){let score=0;for(let i=1;i<order.length;i++){const a=order[i-1],b=order[i];score+=Math.log1p(distance(a,b)/scale)*(neighbor(a).has(b)?.55:1)}return score}
 return {distance,neighbor,cost,scale}
}
export function localAssemblyOrder(order,locality){
 const pending=new Set(order),installed=new Set(),out=[]
 const rank=new Map(order.map((id,i)=>[id,i]))
 let last=null
 while(pending.size){
  let best=null,score=Infinity
  for(const id of pending){
   const connected=[...locality.neighbor(id)].some(n=>installed.has(n))
   const value=last?Math.log1p(locality.distance(last,id)/locality.scale)+(connected?0:1.6)-(locality.neighbor(last).has(id)?.8:0):rank.get(id)
   if(value<score){score=value;best=id}
  }
  pending.delete(best);installed.add(best);out.push(best);last=best
 }
 return out
}

const manualCount=tracks=>tracks.flat().filter(t=>t.kind==='manual').length
function group(order,size,locality){
 const steps=[];let ids=[]
 for(let i=0;i<order.length;i++){
  const id=order[i],last=ids.at(-1),jump=last&&locality&&locality.distance(last,id)>locality.scale*4&&!locality.neighbor(last).has(id)
  if(ids.length&&(ids.length>=size||jump&&steps.length+1+Math.ceil((order.length-i)/size)<=MAX_INSTRUCTION_STEPS)){
   steps.push({ids,note:'',angle:'iso'});ids=[]
  }
  ids.push(id)
 }
 if(ids.length)steps.push({ids,note:'',angle:'iso'})
 if(steps.length===1&&order.length>1)steps.unshift({ids:[steps[0].ids.shift()],note:'',angle:'iso'})
 return steps
}
// Try both construction and reversible disassembly. In both searches use the
// existing connector directions and swept world-AABB checks, not invented links.
// Bounded greedy search can fail; retain warnings and never certify those paths.
export function generateSmartInstructions(build,models,requested=4,{maxChecks=2500000,candidateLimit=16,meshSweep}={}){
 const seed=generateInstructionSteps(build,requested),order=seed.flatMap(s=>s.ids)
 if(!order.length)return {steps:[],tracks:[],unresolved:0,strategy:'empty'}
 const size=Math.max(Math.ceil(order.length/MAX_INSTRUCTION_STEPS),Math.min(20,Math.max(1,Math.floor(Number(requested)||4))))
 const limit=Math.max(1,Math.min(32,Math.floor(candidateLimit)||16)),budget=Math.max(0,Math.floor(maxChecks)||0)
 // Each complete validation has its own bounded collision budget. Searches
 // are additionally capped; the original order is always a valid candidate.
 const validationBudget=budget,searchBudget=Math.floor(budget*.5),locality=assemblyLocality(build,models)
 let best={steps:seed,tracks:planInstallation(build,seed,models,{maxChecks:validationBudget,preserveOrder:true,externalApproach:true,meshSweep}),strategy:'spatial'}
 const rank=new Map(order.map((id,i)=>[id,i]))
 function consider(steps,strategy){
  if(steps.length===best.steps.length&&steps.every((s,i)=>s.ids.join('|')===best.steps[i]?.ids.join('|')))return
  const tracks=planInstallation(build,steps,models,{maxChecks:validationBudget,preserveOrder:true,externalApproach:true,meshSweep})
  const unresolved=manualCount(tracks),current=manualCount(best.tracks)
  if(unresolved<current||unresolved===current&&locality.cost(steps.flatMap(s=>s.ids))+1e-8<locality.cost(best.steps.flatMap(s=>s.ids)))best={steps,tracks,strategy}
 }
 consider(group(localAssemblyOrder(order,locality),size,locality),'local')
 function search(reverse){
  const planner=createInstallationPlanner(build,models,{maxChecks:searchBudget,externalApproach:true,meshSweep}),remaining=new Set(order),result=[]
  if(reverse)for(const id of order)planner.add(id)
  const baseOrder=reverse?[...order].reverse():order
  let last=null
  while(remaining.size){
   // Try connected candidates before detached components during assembly.
   const ranked=baseOrder.filter(id=>remaining.has(id))
   const attached=reverse?ranked:ranked.filter(id=>planner.neighbors(id).some(n=>planner.has(n))),attachedSet=new Set(attached)
   const detached=reverse?[]:ranked.filter(id=>!attachedSet.has(id))
   const eligible=reverse?ranked:[...attached,...detached]
   const priority=id=>(reverse||attachedSet.has(id)?0:1.6)+(last?Math.log1p(locality.distance(last,id)/locality.scale)-(locality.neighbor(last).has(id)?.8:0):0)
   const candidates=eligible.map((id,i)=>({id,i,priority:priority(id)})).sort((a,b)=>a.priority-b.priority||a.i-b.i).slice(0,limit).map(x=>x.id)
   let choice=candidates[0],bestScore=-Infinity
   for(const id of candidates){
    if(planner.exhausted)break
    if(reverse)planner.remove(id)
    const t=planner.track(id)
    const mates=planner.neighbors(id).filter(n=>planner.has(n)).length
    if(reverse)planner.add(id)
    if(t.kind==='manual')continue
    // Forward: prefer linked pieces; reverse: prefer exposed leaves so that
    // the base remains as long as possible. Stable seed order breaks ties.
    const score=(reverse?-Math.min(mates,3):Math.min(mates,3))*.45-2*priority(id)-Math.log1p((t.distance??0)/20)*.15-(reverse?-rank.get(id):rank.get(id))*.00001
    if(score>bestScore){choice=id;bestScore=score}
   }
   remaining.delete(choice);result.push(choice);last=choice
   if(reverse)planner.remove(choice);else planner.add(choice)
  }
  return reverse?result.reverse():result
 }
 for(const reverse of [false,true]){
  if(!manualCount(best.tracks))break
  consider(group(search(reverse),size,locality),reverse?'reverse':'forward')
 }
 // Respect the validated sequence while separating distant work zones into pages.
 const regrouped=group(best.steps.flatMap(s=>s.ids),size,locality)
 if(regrouped.length<=MAX_INSTRUCTION_STEPS){const flat=best.tracks.flat();let cursor=0;best={...best,steps:regrouped,tracks:regrouped.map(s=>{const result=flat.slice(cursor,cursor+s.ids.length);cursor+=s.ids.length;return result})}}
 const boxes=new Map(build.parts.map(p=>[p.id,installationBounds(p,models.get(p.design))]))
 const visible=[],cameraBudget={remaining:2000000};let previous='iso'
 for(const [i,step] of best.steps.entries()){
  visible.push(...step.ids);step.angle=chooseInstructionView(boxes,visible,step.ids,best.tracks[i],previous,cameraBudget);previous=step.angle
 }
 return {...best,unresolved:manualCount(best.tracks)}
}
export function hasSavedInstructionSteps(build){
 const stored=build.customInstructions
 return Array.isArray(stored)&&stored.length>0&&!(stored.length===1&&stored[0]?.ids?.length===build.parts.length&&!stored[0].note&&stored[0].angle==='iso')
}
export function initialSmartInstructions(build,models){
 if(hasSavedInstructionSteps(build)){
  const steps=initialInstructionSteps(build);return {steps,tracks:planInstallation(build,steps,models,{preserveOrder:true,externalApproach:true}),strategy:'saved'}
 }
 return generateSmartInstructions(build,models)
}
