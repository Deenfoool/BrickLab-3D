// Sample the actual steering mechanism along its travel, once at startup.
// A confirmed collision limits both kinematic and physical drive. An
// incomplete mesh query is explicitly reported, never called a real stop.
import {createCollisionScene,limitMotion} from './collision-engine.js?v=motion-native-2'
export async function calibrateSteering(vehicle,assembly,models,{modelFor,valid=()=>true,yieldTask=()=>new Promise(r=>setTimeout(r,0)),maxPasses=8}={}){
 const limits={left:-1,right:1},checks=[]
 if(!vehicle.steered.length)return {limits,checks,complete:true}
 const original=vehicle.steeringParts
 const scene=createCollisionScene(vehicle.parts,assembly.connections,models,{modelFor,workBudget:320000})
 const solve=x=>[...original(x).values()]
 for(const side of ['left','right']){
  const goal=limits[side];let value=0,result
  for(let pass=0;pass<maxPasses;pass++){
   await yieldTask();if(!valid())return null
   result=limitMotion(scene,solve,value,goal,{maxStep:.08,maxTravel:.75,maxSamples:192,timeBudgetMs:100})
   if(!result.blocked||result.contact?.kind==='contact'||!result.resumable||Math.abs(result.value-value)<1e-8)break
   value=result.value
  }
  if(!result)continue
  const reason=result.contact?.kind??'clear'
  if(reason==='contact')limits[side]=result.value
  checks.push({side,reason,checked:result.value})
 }
 const complete=checks.length===2&&checks.every(c=>['clear','contact'].includes(c.reason))
 if(!valid())return null
 vehicle.steeringParts=x=>original(Math.min(limits.right,Math.max(limits.left,x)))
 return {limits,checks,complete}
}
