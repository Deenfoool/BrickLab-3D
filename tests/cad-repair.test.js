import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
registerHooks({resolve(s,c,next){return next(s==='three'?new URL('../vendor/three/build/three.module.min.js',import.meta.url).href:s,c)}})
const {createAssembly,connectAligned}=await import('../src/editor/model.js')
const {previewCadRepair,cadRepairWindows,globalRepairGroups}=await import('../src/editor/cad-repair.js')
const {auditPrecision}=await import('../src/editor/precision.js')
const piece=(id,position)=>({id,design:'3700',position,rotation:[0,0,0,1]})
function fixture(){
 const parts=[piece('base',[0,0,0]),piece('middle',[0,-24,0]),piece('top',[0,-48,0])]
 const a=createAssembly(parts,[])
 const links=[...connectAligned(a,[parts[1]],[parts[0]]),...connectAligned(a,[parts[2]],[parts[1]])]
 const displaced=parts.map(p=>p.id==='middle'?{...p,position:[.002,-24,0]}:p.id==='top'?{...p,position:[.004,-48,0]}:p)
 return {parts,links,displaced}
}
test('CAD solves a coupled multistud stack while preserving the locked base',()=>{
 const {links,displaced}=fixture()
 assert.equal(links.length,4)
 assert.equal(createAssembly(displaced,links).connections.length,4)
 assert.ok(auditPrecision(displaced,links).issues.length>0)
 const before=JSON.stringify(displaced)
 const r=previewCadRepair(displaced,links,{fixed:new Set(['base'])})
 assert.equal(r.applicable,true,JSON.stringify(r.diagnostics))
 assert.equal(r.after.issues.length,0);assert.equal(r.result.parts[0],displaced[0])
 assert.equal(createAssembly(r.result.parts,r.result.links).connections.length,4)
 assert.equal(JSON.stringify(displaced),before)
 assert.equal(previewCadRepair(r.result.parts,r.result.links).applicable,false)
})
test('CAD collision veto and contradictory fixed constraints leave input unchanged',()=>{
 const {links,displaced}=fixture()
 const blocked=previewCadRepair(displaced,links,{fixed:new Set(['base']),validateCollision:()=>({kind:'contact',ids:['middle','wall']})})
 assert.equal(blocked.applicable,false);assert.equal(blocked.result.parts,displaced)
 const locked=previewCadRepair(displaced,links,{fixed:new Set(displaced.map(p=>p.id))})
 assert.equal(locked.applicable,false)
})

test('large connected assemblies generate bounded windows around actual deviations',()=>{
 const adjacency=new Map(Array.from({length:808},(_,i)=>[String(i),new Set([String(i-1),String(i+1)].filter(x=>+x>=0&&+x<808))]))
 const issues=[20,200,600].map(i=>({shaft:{part:String(i)},socket:{part:String(i+1)}}))
 const windows=cadRepairWindows(issues,adjacency,new Set(['19']),{maxBodies:16})
 assert.equal(windows.length,3);assert.ok(windows.every(w=>w.length<=16&&!w.includes('19')))
 assert.ok(issues.every(i=>windows.some(w=>w.includes(i.shaft.part)&&w.includes(i.socket.part))))
})
test('explicit selection and fixed anchors have actionable diagnostics',()=>{
 const {links,displaced}=fixture()
 const r=previewCadRepair(displaced,links,{fixed:new Set(displaced.map(p=>p.id))})
 assert.equal(r.applicable,false);assert.equal(r.evaluations,0);assert.ok(r.blockedParts.length>0)
 assert.ok(r.blockedParts.every(p=>p.reasons.includes('fixed')))
})

test('global solve does not partition a connected 808-body assembly into local windows',()=>{
 const parts=Array.from({length:808},(_,i)=>({id:String(i)}))
 const links=parts.slice(1).map((p,i)=>({shaft:{part:String(i)},socket:{part:p.id}}))
 const groups=globalRepairGroups(parts,links,new Set(['0']),[links[400]])
 assert.equal(groups.length,1);assert.equal(groups[0].length,807)
 assert.ok(groups[0].includes('1')&&groups[0].includes('807'))
})
test('experimental global repair preserves the locked base and every native link',()=>{
 const {links,displaced}=fixture()
 const r=previewCadRepair(displaced,links,{global:true,maxBodies:2000,fixed:new Set(['base'])})
 assert.ok(r.applicable,JSON.stringify(r.diagnostics))
 assert.equal(r.result.parts[0],displaced[0])
 assert.equal(createAssembly(r.result.parts,r.result.links).connections.length,links.length)
})
