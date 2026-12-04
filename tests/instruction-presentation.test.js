import test from 'node:test'
import assert from 'node:assert/strict'
import {assemblyPageDescriptors,repeatedAssemblyUnits,instructionSizeGuides,guidePixels} from '../src/editor/instruction-presentation.js'
const p=(id,x,design='3705')=>({id,design,position:[x,0,0],rotation:[0,0,0,1]})
const add=(scopeId,id,beforeIds=[])=>({kind:'add',scopeId,ids:[id],beforeIds,tracks:[{id,kind:'free',from:[0,28,0],to:[0,0,0]}]})
const attach=childScope=>({kind:'attach',scopeId:'root',childScope,ids:[],tracks:[]})
test('identical translated leaf scopes share illustrations, not attachments',()=>{
 const ops=[add('unit-1','a'),add('unit-1','b',['a']),attach('unit-1'),add('unit-2','c'),add('unit-2','d',['c']),attach('unit-2')]
 const build={parts:[p('a',0),p('b',20),p('c',100),p('d',120)],connections:[]}
 const r=repeatedAssemblyUnits(ops,build);assert.deepEqual([...r.skip],[3,4]);assert.equal(r.repeats.get(0).count,2)
 const pages=assemblyPageDescriptors(ops,build)
 assert.deepEqual(pages.map(e=>e.step),[0,1,2,5])
 ops[3].lockedView=true;assert.equal(repeatedAssemblyUnits(ops,build).skip.size,0);ops[3].lockedView=false
 build.parts[3].mirrored=true;assert.equal(repeatedAssemblyUnits(ops,build).skip.size,0)
})
test('simple neighboring steps share a sheet, but attachments and warnings do not',()=>{
 const ops=[add('root','a'),add('root','b',['a']),add('root','c',['a','b']),attach('unit-1')]
 const pages=assemblyPageDescriptors(ops,{parts:[]})
 assert.equal(pages[0].kind,'panels');assert.deepEqual(pages[0].panels.map(p=>p.step),[0,1]);assert.equal(pages[2].step,3)
 ops[1].tracks[0].kind='manual';assert.equal(assemblyPageDescriptors(ops,{parts:[]})[0].kind,'step')
})
test('size guides are deduplicated and physical scale is correct',()=>{
 assert.deepEqual(instructionSizeGuides([p('a',0),p('b',20),p('c',40,'3706'),p('d',60,'unknown')]).map(r=>r.mm),[32,48])
 const scale=Math.min(595.28/1240,841.89/1754),pixels=guidePixels(40,1240,1754,595.28,841.89)
 assert.ok(Math.abs(pixels*scale*25.4/72-40)<1e-8)
})
