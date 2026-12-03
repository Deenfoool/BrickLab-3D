import {createInstallationPlanner,installationBounds,planInstallation} from './instruction-trajectories.js?v=smart-order-1'
import {generateInstructionSteps,initialInstructionSteps,MAX_INSTRUCTION_STEPS} from './instruction-steps.js?v=context-pages-1'
import {chooseInstructionView} from './instruction-camera.js?v=smart-order-1'

const manualCount=tracks=>tracks.flat().filter(t=>t.kind==='manual').length
function group(order,size){
 const steps=[]
 for(let i=0;i<order.length;i+=size)steps.push({ids:order.slice(i,i+size),note:'',angle:'iso'})
 if(steps.length===1&&order.length>1)steps.unshift({ids:[steps[0].ids.shift()],note:'',angle:'iso'})
 return steps
}
// Try both construction and reversible disassembly. In both searches use the
// existing connector directions and swept world-AABB checks, not invented links.
// Bounded greedy search can fail; retain warnings and never certify those paths.
export function generateSmartInstructions(build,models,requested=4,{maxChecks=2500000,candidateLimit=16}={}){
 const seed=generateInstructionSteps(build,requested),order=seed.flatMap(s=>s.ids)
 if(!order.length)return {steps:[],tracks:[],unresolved:0,strategy:'empty'}
 const size=Math.max(Math.ceil(order.length/MAX_INSTRUCTION_STEPS),Math.min(20,Math.max(1,Math.floor(Number(requested)||4))))
 const limit=Math.max(1,Math.min(32,Math.floor(candidateLimit)||16)),budget=Math.max(0,Math.floor(maxChecks)||0)
 // Each complete validation has its own bounded collision budget. Searches
 // are additionally capped; the original order is always a valid candidate.
 const validationBudget=budget,searchBudget=Math.floor(budget*.5)
 let best={steps:seed,tracks:planInstallation(build,seed,models,{maxChecks:validationBudget,preserveOrder:true,externalApproach:true}),strategy:'spatial'}
 const rank=new Map(order.map((id,i)=>[id,i]))
 function search(reverse){
  const planner=createInstallationPlanner(build,models,{maxChecks:searchBudget,externalApproach:true}),remaining=new Set(order),result=[]
  if(reverse)for(const id of order)planner.add(id)
  const baseOrder=reverse?[...order].reverse():order
  while(remaining.size){
   // Try connected candidates before detached components during assembly.
   const ranked=baseOrder.filter(id=>remaining.has(id))
   const attached=reverse?ranked:ranked.filter(id=>planner.neighbors(id).some(n=>planner.has(n)))
   const detached=reverse?[]:ranked.filter(id=>!planner.neighbors(id).some(n=>planner.has(n)))
   const candidates=(reverse?ranked:[...attached,...detached]).slice(0,limit)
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
    const score=(reverse?-mates:mates)*1000-(t.distance??0)-(reverse?-rank.get(id):rank.get(id))*.0001
    if(score>bestScore){choice=id;bestScore=score}
   }
   remaining.delete(choice);result.push(choice)
   if(reverse)planner.remove(choice);else planner.add(choice)
  }
  return reverse?result.reverse():result
 }
 for(const reverse of [false,true]){
  if(!manualCount(best.tracks))break
  const steps=group(search(reverse),size)
  if(steps.every((s,i)=>s.ids.join('|')===best.steps[i]?.ids.join('|'))&&steps.length===best.steps.length)continue
  const tracks=planInstallation(build,steps,models,{maxChecks:validationBudget,preserveOrder:true,externalApproach:true})
  if(manualCount(tracks)<manualCount(best.tracks))best={steps,tracks,strategy:reverse?'reverse':'forward'}
  if(!manualCount(best.tracks))break
 }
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
