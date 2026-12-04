import {readAssemblyEdits,applyAssemblyEdits} from './assembly-edits.js?v=assembly-5'
import {assemblyGraph} from './assembly-graph.js'
import {createRigidInstallationPlanner,installationBounds,planInstallation} from './instruction-trajectories.js?v=assembly-2'
import {generateSmartInstructions,initialSmartInstructions,hasSavedInstructionSteps} from './instruction-smart-plan.js?v=assembly-2'
import {rankInstructionViews,instructionViews} from './instruction-camera.js?v=local-1'

export const MAX_ASSEMBLY_PARTS=2000
export const MAX_ASSEMBLY_PAGES=4096
const manual=tracks=>tracks.filter(t=>t.kind==='manual').length
const key=p=>JSON.stringify([p.design,p.color??'',!!p.mirrored])
// The old 100-page budget is NOT a constraint on logical operations.
export function splitAssemblyOperations(order,byId,tracks,requested=4){
 const cap=Math.min(10,Math.max(1,Math.floor(Number(requested)||4))),out=[]
 let ids=[],types=new Set(),ts=[]
 const flush=()=>{if(ids.length){out.push({ids,tracks:ts});ids=[];types=new Set();ts=[]}}
 for(const [i,id] of order.entries()){
  const type=key(byId.get(id)),t=tracks[i],last=byId.get(ids.at(-1)),current=byId.get(id),jump=last?.position&&current?.position&&Math.hypot(...current.position.map((v,j)=>v-last.position[j]))>80
  if(ids.length&&(jump||ids.length>=cap||!types.has(type)&&types.size>=5||t?.kind==='manual'||ts.some(x=>x?.kind==='manual')))flush()
  ids.push(id);types.add(type);ts.push(t)
  if(out.length===0&&ids.length>=Math.min(3,cap))flush()
 }
 flush()
 if(out.length===1&&order.length>1){const first=out[0];out.unshift({ids:[first.ids.shift()],tracks:[first.tracks.shift()]})}
 return out
}
function subset(build,ids){
 const set=new Set(ids)
 return {...build,parts:build.parts.filter(p=>set.has(p.id)),connections:(build.connections??[]).filter(l=>set.has(l.shaft?.part)&&set.has(l.socket?.part)),belts:(build.belts??[]).filter(l=>set.has(l.a?.part)&&set.has(l.b?.part)),sceneLayers:{groups:[],hiddenPartIds:[]},customInstructions:undefined}
}
function normalize(v){const n=Math.hypot(...v)||1;return v.map(x=>x/n)}
function viewDistance(a,b){const x=normalize(instructionViews[a]??instructionViews.iso),y=normalize(instructionViews[b]??instructionViews.iso);return Math.acos(Math.max(-1,Math.min(1,x.reduce((s,v,i)=>s+v*y[i],0))))}
// Viterbi-style sequence selection on bounded candidate lists. The rank is a
// heuristic visibility preference; angular continuity is scored globally per scope.
export function directAssemblyCameras(operations,boxes){
 const scopes=new Map(),budget={remaining:8000000}
 for(const op of operations){if(!scopes.has(op.scopeId))scopes.set(op.scopeId,[]);scopes.get(op.scopeId).push(op)}
 for(const sequence of scopes.values()){
  const stages=[];let prior=[{angle:'iso',cost:0,parent:-1}]
  for(const op of sequence){
   const ranked=rankInstructionViews(boxes,[...op.beforeIds,...op.ids],op.ids,op.tracks,prior[0]?.angle??'iso',budget)
   const options=[...new Set([...ranked.slice(0,5),...prior.map(p=>p.angle)])].slice(0,12)
   const next=options.map(angle=>{
    let cost=Infinity,parent=0
    const rank=ranked.indexOf(angle),visibility=(rank<0?6:Math.min(rank,8))*.28
    for(const [i,p] of prior.entries()){const v=p.cost+visibility+viewDistance(p.angle,angle)*.9;if(v<cost){cost=v;parent=i}}
    return {angle,cost,parent}
   })
   stages.push(next);prior=next
  }
  let index=prior.reduce((best,p,i)=>p.cost<prior[best].cost?i:best,0)
  for(let i=sequence.length-1;i>=0;i--){const state=stages[i][index];sequence[i].angle=state.angle;index=state.parent}
 }
 return operations
}
// Independent validator: a physical part is introduced once globally; an
// attachment consumes a completed child scope, not a second copy of its parts.
export function validateAssemblyOperations(operations,expectedIds){
 const expected=new Set(expectedIds),introduced=new Set(),scopes=new Map(),consumed=new Set(),errors=[]
 for(const [i,op] of operations.entries()){
  if(!scopes.has(op.scopeId))scopes.set(op.scopeId,new Set())
  const scope=scopes.get(op.scopeId),ids=new Set(op.ids)
  if(consumed.has(op.scopeId)||ids.size!==op.ids.length||!ids.size||op.beforeIds.length!==scope.size||new Set(op.beforeIds).size!==scope.size||op.beforeIds.some(id=>!scope.has(id)))errors.push({i,reason:'invalid_scope'})
  if(op.kind==='add'){
   if(op.tracks.length!==op.ids.length||op.tracks.some((t,j)=>t?.id!==op.ids[j]))errors.push({i,reason:'invalid_tracks'})
   for(const id of ids){if(!expected.has(id)||introduced.has(id))errors.push({i,reason:'duplicate_or_unknown',id});introduced.add(id)}
  }else if(op.kind==='attach'){
   const child=scopes.get(op.childScope)
   if(op.childScope==='root'||op.childScope===op.scopeId||!child||consumed.has(op.childScope)||child.size!==ids.size||[...ids].some(id=>!child.has(id))||op.motion?.kind!=='rigid'||op.motion.ids?.length!==ids.size||new Set(op.motion.ids).size!==ids.size||op.motion.ids.some(id=>!ids.has(id))||!Array.isArray(op.motion.delta)||op.motion.delta.length!==3||!op.motion.delta.every(Number.isFinite)||!(op.motion.distance>0))errors.push({i,reason:'invalid_attachment'})
   consumed.add(op.childScope)
  }else errors.push({i,reason:'unknown_operation'})
  for(const id of ids){if(scope.has(id))errors.push({i,reason:'duplicate_scope_part',id});scope.add(id)}
 }
 const root=scopes.get('root')??new Set()
 if(introduced.size!==expected.size||root.size!==expected.size||[...expected].some(id=>!introduced.has(id)||!root.has(id)))errors.push({reason:'incomplete_model'})
 for(const scope of scopes.keys())if(scope!=='root'&&!consumed.has(scope))errors.push({reason:'unattached_scope',scope})
 return {ok:!errors.length,errors,partCount:introduced.size,unresolved:operations.reduce((n,op)=>n+manual(op.tracks),0),subassemblies:operations.filter(o=>o.kind==='attach').length}
}
export function generateAssemblyIntelligence(build,models,requested=4,options={}){
 const ids=build.parts.map(p=>p.id),source=options.source,graph=assemblyGraph(source?{...build,sceneLayers:{...build.sceneLayers,groups:[...(source.groups??[]),...(build.sceneLayers?.groups??[])]}}:build,options.catalog)
 if(!ids.length||ids.length>MAX_ASSEMBLY_PARTS||graph.parts.size!==ids.length)throw Error('instruction_limit')
 const baseline=generateSmartInstructions(build,models,requested,{meshSweep:options.meshSweep})
 let order=baseline.steps.flatMap(s=>s.ids),tracks=baseline.tracks.flat(),sourceUsed=false
 if(Array.isArray(source?.steps)){
  const proposed=source.steps.flat(),valid=new Set(ids)
  if(proposed.length===ids.length&&new Set(proposed).size===ids.length&&proposed.every(id=>valid.has(id))){
   const checked=planInstallation(build,source.steps.map(ids=>({ids})),models,{preserveOrder:true,externalApproach:true,meshSweep:options.meshSweep}).flat()
   if(manual(checked)<=manual(tracks)){order=proposed;tracks=checked;sourceUsed=true}
  }
 }
 const trackById=new Map(tracks.map(t=>[t.id,t]))
 const rigid=createRigidInstallationPlanner(build,models,{maxChecks:options.maxGroupChecks??2000000,meshSweep:options.meshSweep})
 const state={next:0,attempts:0},maxDepth=options.maxDepth??4,maxNodes=options.maxNodes??24
 function leaf(list,scopeId,scopeName){
  const set=new Set(list),ordered=order.filter(id=>set.has(id))
  const localTracks=list.length===ids.length?ordered.map(id=>trackById.get(id)):planInstallation(subset(build,list),[{ids:ordered}],models,{preserveOrder:true,externalApproach:true,maxChecks:600000,meshSweep:options.meshSweep}).flat()
  const groups=sourceUsed?source.steps.map(ids=>ids.filter(id=>set.has(id))).filter(ids=>ids.length).flatMap(ids=>splitAssemblyOperations(ids,graph.parts,ids.map(id=>localTracks[ordered.indexOf(id)]),requested)):splitAssemblyOperations(ordered,graph.parts,localTracks,requested)
  const before=[];return groups.map(group=>{
   const op={kind:'add',scopeId,scopeName,beforeIds:[...before],ids:group.ids,tracks:group.tracks,note:'',angle:'iso'}
   before.push(...group.ids);return op
  })
 }
 function compile(list,scopeId,scopeName,depth,initial){
  let best=initial??leaf(list,scopeId,scopeName)
  const score=ops=>ops.reduce((n,op)=>n+manual(op.tracks),0)
  let unresolved=score(best),units=best.filter(o=>o.kind==='attach').length
  if(depth>=maxDepth||state.next>=maxNodes||rigid.exhausted||sourceUsed&&!source.groups?.length)return best
  let alternatives=0
  for(const candidate of graph.candidates(list)){
   if(++state.attempts>72||rigid.exhausted||state.next>=maxNodes||alternatives>=3)break
   const motion=rigid.plan(candidate.ids,candidate.rest);if(!motion)continue
   alternatives++
   const childScope='unit-'+(++state.next),childName=String(candidate.name??'').slice(0,80)
   const base=compile(candidate.rest,scopeId,scopeName,depth+1)
   const child=compile(candidate.ids,childScope,childName,depth+1)
   const proposal=[...base,...child,{kind:'attach',scopeId,scopeName,childScope,childName,beforeIds:candidate.rest,ids:candidate.ids,tracks:[motion],motion,note:'',angle:'iso'}]
   const n=score(proposal),count=proposal.filter(o=>o.kind==='attach').length
   if(n<unresolved||n===unresolved&&count>units){best=proposal;unresolved=n;units=count}
   if(unresolved===0&&units>0)break
  }
  return best
 }
 const flat=leaf(ids,'root',''),hierarchy=compile(ids,'root','',0,flat)
 const flatReport=validateAssemblyOperations(flat,ids),report=validateAssemblyOperations(hierarchy,ids)
 const operations=report.ok&&report.unresolved<=flatReport.unresolved?hierarchy:flat
 const verified=validateAssemblyOperations(operations,ids);if(!verified.ok)throw Error('invalid_assembly_plan')
 directAssemblyCameras(operations,new Map(build.parts.map(p=>[p.id,installationBounds(p,models.get(p.design))])))
 return {version:1,operations,report:verified,sourceUsed,strategy:operations===hierarchy&&verified.subassemblies?'hierarchical':'adaptive-flat'}
}
export function initialAssemblyIntelligence(build,models,options={}){
 if(hasSavedInstructionSteps(build))return {legacy:initialSmartInstructions(build,models)}
 const edits=readAssemblyEdits(build)
 const plan=generateAssemblyIntelligence(build,models,edits?.requested??4,{...options,source:edits?.source??options.source})
 return applyAssemblyEdits(plan,edits)
}
// Compatibility with the existing manual editor. Explicitly flattening is a
// lossy conversion: an attached unit is not introduced for a second time.
export function flattenAssemblyOperations(operations){return operations.filter(op=>op.kind==='add').map(op=>({ids:[...op.ids],note:op.note??'',angle:op.angle??'iso'}))}
