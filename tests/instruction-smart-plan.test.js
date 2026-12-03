import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
const three=new URL('../vendor/three/build/three.module.min.js',import.meta.url).href
registerHooks({resolve(specifier,context,next){return next(specifier==='three'?three:specifier,context)}})
const {Box3,Vector3}=await import('three')
const {chooseInstructionView}=await import('../src/editor/instruction-camera.js')
const {generateSmartInstructions,initialSmartInstructions}=await import('../src/editor/instruction-smart-plan.js')
const {planInstallation}=await import('../src/editor/instruction-trajectories.js?v=smart-order-1')
const box=(x,y,z,half=4)=>new Box3(new Vector3(x-half,y-half,z-half),new Vector3(x+half,y+half,z+half))
const part=(id,position,design='box')=>({id,design,position,rotation:[0,0,0,1]})
test('visibility scoring avoids a large occluder facing the default camera',()=>{
 const boxes=new Map([['new',box(0,0,0)],['blocker',box(13.5,9.2,16,8)]])
 const angle=chooseInstructionView(boxes,['new','blocker'],['new'])
 assert.notEqual(angle,'iso')
 assert.equal(chooseInstructionView(boxes,['new','blocker'],['new'],[],'top',{remaining:0}),'top')
})
test('automatic search is deterministic, includes all IDs, and validates chosen order',()=>{
 const build={parts:[part('a',[0,0,0]),part('b',[20,0,0]),part('c',[0,20,0]),part('d',[0,0,20])],connections:[]},models=new Map([['box',{bounds:box(0,0,0)}]])
 const snapshot=structuredClone(build),result=generateSmartInstructions(build,models,2)
 assert.deepEqual(result,generateSmartInstructions(build,models,2));assert.deepEqual(build,snapshot)
 assert.equal(new Set(result.steps.flatMap(s=>s.ids)).size,4)
 assert.deepEqual(result.tracks,planInstallation(build,result.steps,models,{preserveOrder:true}))
 assert.equal(result.unresolved,0)
})
test('saved step order, notes and camera angles are preserved',()=>{
 const build={parts:[part('a',[0,0,0]),part('b',[20,0,0])],connections:[],customInstructions:[{ids:['b'],note:'keep',angle:'top'},{ids:['a'],note:'',angle:'side'}]}
 const result=initialSmartInstructions(build,new Map([['box',{bounds:box(0,0,0)}]]))
 assert.deepEqual(result.steps,build.customInstructions)
})
test('missing geometry and exhausted collision budget never become certified paths',()=>{
 const build={parts:[part('a',[0,0,0]),part('b',[20,0,0],'missing')],connections:[]}
 const result=generateSmartInstructions(build,new Map([['box',{bounds:box(0,0,0)}]]),1,{maxChecks:0})
 assert.ok(result.unresolved>0);assert.ok(result.tracks.flat().some(t=>t.kind==='manual'))
})
