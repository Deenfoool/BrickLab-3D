import {instructionViews} from './instruction-camera.js?v=local-1'
const canonical=v=>v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(canonical).join(',')+']':'{'+Object.keys(v).filter(k=>v[k]!==undefined).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}'
// A fingerprint avoids applying saved source scopes to a changed model.
// This is an ordinary non-cryptographic identity check, not authorization.
export function assemblyFingerprint(build){
 const text=canonical({parts:build.parts.map(p=>({id:p.id,design:p.design,position:p.position,rotation:p.rotation,color:p.color,mirrored:!!p.mirrored,flexibleAxle:p.flexibleAxle,actuatorExtension:p.actuatorExtension,actuatorInputPhase:p.actuatorInputPhase})).sort((a,b)=>a.id.localeCompare(b.id)),connections:(build.connections??[]).map(canonical).sort(),belts:(build.belts??[]).map(canonical).sort(),groups:build.sceneLayers?.groups??[]})
 let a=2166136261,b=0x9e3779b9
 for(let i=0;i<text.length;i++){a=Math.imul(a^text.charCodeAt(i),16777619);b=Math.imul(b^text.charCodeAt(i),1597334677)}
 return (a>>>0).toString(16)+':'+(b>>>0).toString(16)+':'+text.length
}
export const assemblyOperationKey=op=>JSON.stringify([op.kind,[...op.ids].sort()])
export function readAssemblyEdits(build){
 const value=build.customInstructions
 if(value?.format!=='bricklab-assembly-edits'||value.version!==1||value.fingerprint!==assemblyFingerprint(build))return null
 const ids=new Set(build.parts.map(p=>p.id)),source=value.source
 let safeSource=null
 if(source&&Array.isArray(source.steps)&&source.steps.length<=2000&&source.steps.every(s=>Array.isArray(s)&&s.length&&s.length<=2000)){
  const order=source.steps.flat()
  if(order.length===ids.size&&new Set(order).size===ids.size&&order.every(id=>ids.has(id)))safeSource={steps:source.steps,groups:(Array.isArray(source.groups)?source.groups:[]).slice(0,2000).filter(g=>Array.isArray(g?.partIds)&&g.partIds.length>=2&&g.partIds.length<=ids.size&&g.partIds.every(id=>ids.has(id))).map((g,i)=>({id:'source-'+i,name:String(g.name??'').slice(0,80),partIds:[...new Set(g.partIds)]}))}
 }
 const overrides=(Array.isArray(value.overrides)?value.overrides:[]).slice(0,4096).filter(o=>typeof o?.key==='string'&&o.key.length<=500000&&Object.hasOwn(instructionViews,o.angle)).map(o=>({key:o.key,angle:o.angle,note:String(o.note??'').slice(0,400)}))
 return {source:safeSource,requested:Math.max(1,Math.min(10,Number(value.requested)||4)),overrides}
}
export function applyAssemblyEdits(plan,edits){
 const map=new Map((edits?.overrides??[]).map(o=>[o.key,o]))
 for(const op of plan.operations){const saved=map.get(assemblyOperationKey(op));if(saved&&Object.hasOwn(instructionViews,saved.angle)){op.angle=saved.angle;op.note=String(saved.note??'').slice(0,400);op.lockedView=true}}
 return plan
}
export function serializeAssemblyEdits(build,plan,source,requested=4){
 return {format:'bricklab-assembly-edits',version:1,fingerprint:assemblyFingerprint(build),requested,source:plan.sourceUsed?source:null,overrides:plan.operations.filter(op=>op.lockedView||op.note).map(op=>({key:assemblyOperationKey(op),angle:op.angle,note:op.note??''}))}
}
