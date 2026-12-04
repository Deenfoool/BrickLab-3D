import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
registerHooks({resolve(s,c,next){return next(s==='three'?new URL('../vendor/three/build/three.module.min.js',import.meta.url).href:s,c)}})
const {createAssembly,connectAligned}=await import('../src/editor/model.js')
const {runAssemblyLab}=await import('../src/editor/assembly-lab.js')
const brick=(id,y)=>({id,design:'3700',position:[0,y,0],rotation:[0,0,0,1]})
test('lab reconstructs a multi-stud stack from geometry with no saved links',async()=>{
 const parts=[brick('a',0),brick('b',-24),brick('c',-48)]
 const snapshot=JSON.stringify(parts)
 const {result,report}=await runAssemblyLab(parts,[],{rebuild:true,global:false})
 assert.equal(report.validCandidate,true)
 assert.equal(result.links.length,4)
 assert.equal(report.after.components,1)
 assert.equal(report.reconstruction.newLinks.length,4)
 assert.equal(JSON.stringify(parts),snapshot)
})
test('lab compares actual saved endpoint identities and leaves a locked base unchanged',async()=>{
 const parts=[brick('a',0),brick('b',-24),brick('c',-48)]
 const a=createAssembly(parts,[])
 const links=[...connectAligned(a,[parts[1]],[parts[0]]),...connectAligned(a,[parts[2]],[parts[1]])]
 const {result,report}=await runAssemblyLab(parts,links,{rebuild:true,global:false,fixed:new Set(['a'])})
 assert.equal(report.reconstruction.retained,links.length)
 assert.equal(report.reconstruction.missing.length,0)
 assert.equal(report.reconstruction.newLinks.length,0)
 assert.equal(report.moved.length,0)
 assert.equal(result.parts[0],parts[0])
})
