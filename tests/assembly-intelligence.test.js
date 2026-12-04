import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
const three=new URL('../vendor/three/build/three.module.min.js',import.meta.url).href
registerHooks({resolve(specifier,context,next){return next(specifier==='three'?three:specifier,context)}})
const {Box3,Vector3}=await import('three')
const {assemblyGraph,assemblyPartRole}=await import('../src/editor/assembly-graph.js')
const {splitAssemblyOperations,validateAssemblyOperations,generateAssemblyIntelligence,initialAssemblyIntelligence,flattenAssemblyOperations,directAssemblyCameras}=await import('../src/editor/assembly-intelligence.js')
const {createRigidInstallationPlanner}=await import('../src/editor/instruction-trajectories.js?v=assembly-1')
const {portsFor}=await import('../src/mechanics/catalog.js')
const {joinedPose}=await import('../src/editor/placement.js')
const {createAssembly,connectAligned}=await import('../src/editor/model.js')
const part=(id,design='box',position=[0,0,0])=>({id,design,position,rotation:[0,0,0,1]})
const model=(min=[-4,-4,-4],max=[4,4,4])=>({bounds:new Box3(new Vector3(...min),new Vector3(...max))})
const edge=(a,b)=>({shaft:{part:a},socket:{part:b}})
const track=id=>({id,kind:'free',from:[0,28,0],to:[0,0,0],distance:28})
const op=(scopeId,ids,beforeIds=[])=>({kind:'add',scopeId,scopeName:'',ids,beforeIds,tracks:ids.map(track),angle:'iso'})
test('graph proposes connected groups and bridge cuts without inventing joints',()=>{
 const parts=['a','b','c','d','e','f'].map(id=>part(id))
 const build={parts,connections:[edge('a','b'),edge('b','c'),edge('a','c'),edge('c','d'),edge('d','e'),edge('e','f'),edge('d','f')],sceneLayers:{groups:[{name:'Motor',partIds:['d','e','f']},{name:'Invalid',partIds:['a','f']}]}}
 const graph=assemblyGraph(build),candidates=graph.candidates(parts.map(p=>p.id))
 assert.equal(candidates[0].source,'group');assert.equal(candidates[0].name,'Motor')
 assert.deepEqual(candidates[0].ids,['d','e','f']);assert.equal(candidates[0].boundary,1)
 assert.ok(candidates.every(c=>graph.connected(c.ids)&&graph.connected(c.rest)))
 assert.ok(!candidates.some(c=>c.name==='Invalid'))
})
test('new logical operations are independent of legacy 100-step cap',()=>{
 const parts=Array.from({length:2000},(_,i)=>part('p'+i,'d'+i))
 const byId=new Map(parts.map(p=>[p.id,p])),ids=parts.map(p=>p.id)
 const steps=splitAssemblyOperations(ids,byId,ids.map(track),8)
 assert.ok(steps.length>100);assert.ok(steps[0].ids.length<=3);assert.ok(steps.every(s=>s.ids.length<=5))
 assert.deepEqual(steps.flatMap(s=>s.ids),ids)
})
test('validator accounts for each physical part exactly once, including nested attachment',()=>{
 const motion={kind:'rigid',ids:['c','d'],delta:[0,28,0],distance:28,from:[0,28,0],to:[0,0,0]}
 const attach={kind:'attach',scopeId:'root',childScope:'unit-1',ids:['c','d'],beforeIds:['a','b'],tracks:[motion],motion}
 const ops=[op('root',['a','b']),op('unit-1',['c','d']),attach]
 const result=validateAssemblyOperations(ops,['a','b','c','d'])
 assert.equal(result.ok,true);assert.equal(result.partCount,4);assert.equal(result.subassemblies,1)
 assert.deepEqual(flattenAssemblyOperations(ops).flatMap(s=>s.ids),['a','b','c','d'])
 assert.equal(validateAssemblyOperations([ops[0],attach,ops[1]],['a','b','c','d']).ok,false)
 assert.equal(validateAssemblyOperations([...ops,attach],['a','b','c','d']).ok,false)
 assert.equal(validateAssemblyOperations(ops.slice(0,2),['a','b','c','d']).ok,false)
})
test('rigid translation checks real axle/bush connector and rejects an unrelated blocker',()=>{
 const axle=part('axle','3705'),bush=part('bush','3713')
 const male=portsFor(axle.design).find(p=>p.gender==='M'),female=portsFor(bush.design).find(p=>p.gender==='F')
 Object.assign(axle,joinedPose(axle,male,bush,female,{offset:-20,direction:1,roll:0,keyStep:Math.PI/2}))
 const links=connectAligned(createAssembly([bush,axle],[]),[axle],[bush]);assert.ok(links.length)
 const extra=part('extra','box',[100,100,100])
 const models=new Map([['3705',model()],['3713',model()],['box',model()],['block',model([-100,-100,-100],[100,100,100])]])
 const build={parts:[bush,axle,extra],connections:links}
 const motion=createRigidInstallationPlanner(build,models).plan(['axle','extra'],['bush'])
 assert.equal(motion?.kind,'rigid');assert.deepEqual(motion.ids,['axle','extra'])
 assert.ok(motion.delta.every(Number.isFinite));assert.ok(motion.distance>0)
 const blocker=part('blocker','block',axle.position)
 const blocked=createRigidInstallationPlanner({...build,parts:[...build.parts,blocker]},models).plan(['axle','extra'],['bush','blocker'])
 assert.equal(blocked,null)
 assert.equal(createRigidInstallationPlanner(build,models,{maxChecks:0}).plan(['axle','extra'],['bush']),null)
})
test('compiler preserves coverage and saved manual instructions',()=>{
 const parts=[part('a','box',[0,0,0]),part('b','box',[40,0,0]),part('c','box',[80,0,0])]
 const build={parts,connections:[]},models=new Map([['box',model()]])
 const result=generateAssemblyIntelligence(build,models,2)
 assert.equal(result.report.ok,true);assert.equal(result.report.partCount,3);assert.equal(result.report.subassemblies,0)
 assert.deepEqual(result,generateAssemblyIntelligence(build,models,2))
 const saved=[{ids:['c'],note:'keep',angle:'top'},{ids:['a','b'],note:'',angle:'front'}]
 assert.deepEqual(initialAssemblyIntelligence({...build,customInstructions:saved},models).legacy.steps,saved)
})
test('camera director keeps a coherent direction for unchanged visibility',()=>{
 const ops=[op('root',['a']),op('root',['b'],['a']),op('root',['c'],['a','b'])]
 directAssemblyCameras(ops,new Map())
 assert.deepEqual(ops.map(o=>o.angle),['iso','iso','iso'])
})

test('semantic mechanical islands may have two boundary connections',()=>{
 const parts=[part('frame1','beam'),part('frame2','beam'),part('axle','ax'),part('gear','g')]
 const build={parts,connections:[edge('frame1','frame2'),edge('frame1','axle'),edge('axle','gear'),edge('gear','frame2')]}
 const catalog={beam:{group:'beams'},ax:{group:'axles'},g:{group:'gears'}}
 const graph=assemblyGraph(build,catalog)
 assert.equal(assemblyPartRole(parts[2],catalog),'shaft')
 assert.equal(graph.roles.get('gear'),'transmission')
 const candidate=graph.candidates(parts.map(p=>p.id))[0]
 assert.equal(candidate.source,'mechanical');assert.deepEqual(candidate.ids,['axle','gear']);assert.equal(candidate.boundary,2)
})
