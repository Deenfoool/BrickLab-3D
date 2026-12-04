import test from 'node:test'
import assert from 'node:assert/strict'
import {readInstructionSource} from '../src/editor/instruction-source.js'
const p=(id,x,design='3705')=>({id,design,position:[x,0,0],rotation:[1,0,0,0]})
const line=(x,ref)=>'1 16 '+x+' 0 0 1 0 0 0 1 0 0 0 1 '+ref
test('MPD submodel transforms and STEP boundaries match physical part IDs',()=>{
 const source=['0 FILE main.ldr',line(0,'3705.dat'),'0 STEP',line(40,'unit.ldr'),'0 FILE unit.ldr',line(0,'3713.dat'),'0 STEP',line(20,'3705.dat')].join('\n')
 const build={parts:[p('a',0),p('b',40,'3713'),p('c',60)]}
 const result=readInstructionSource(source,build)
 assert.deepEqual(result.steps,[['a'],['b'],['c']]);assert.deepEqual(result.groups[0].partIds,['b','c'])
 assert.throws(()=>readInstructionSource(source,{parts:build.parts.slice(0,2)}),/source_model_mismatch/)
})
test('ambiguity, cycles and incorrect pose are rejected rather than guessed',()=>{
 const source=line(0,'3705.dat')
 assert.throws(()=>readInstructionSource(source,{parts:[p('a',0),p('b',0)]}),/ambiguous_source_part/)
 assert.throws(()=>readInstructionSource(['0 FILE x.ldr',line(0,'x.ldr')].join('\n'),{parts:[p('a',0)]}),/source_cycle/)
 assert.throws(()=>readInstructionSource(source,{parts:[{...p('a',0),rotation:[0,0,0,1]}]}),/source_model_mismatch/)
})
