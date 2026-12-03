import test from 'node:test'
import assert from 'node:assert/strict'
import {countInstructionPixels,instructionVisibilityScore} from '../src/editor/instruction-visibility.js'
import {instructionPartsLayout} from '../src/editor/instruction-export.js'
import {instructionViews,rankInstructionViews} from '../src/editor/instruction-camera.js'
import {normalizeSteps} from '../src/editor/instruction-steps.js'
test('mesh ID visibility prefers a camera where every new part remains visible',()=>{
 const pixels=Uint8Array.of(0,0,0,255,1,0,0,255,1,0,0,255,2,0,0,255)
 assert.deepEqual([...countInstructionPixels(pixels,2)],[0,2,1])
 assert.ok(instructionVisibilityScore([0,5,5],[0,5,5])>instructionVisibilityScore([0,10,0],[0,10,5]))
})
test('new camera directions survive instruction normalization',()=>{
 assert.ok(Object.keys(instructionViews).length>=18)
 assert.equal(normalizeSteps([{ids:['a'],angle:'iso-left'}],[{id:'a'}])[0].angle,'iso-left')
 assert.equal(normalizeSteps([{ids:['a'],angle:'invalid'}],[{id:'a'}])[0].angle,'iso')
})
test('graphic inventory has room for every cell within its allotted panel',()=>{
 for(const n of [1,4,8,20,50,100]){const l=instructionPartsLayout(n,940,400);assert.ok(l.cols*l.rows>=n);assert.ok(l.height<=400+1e-8);assert.ok(l.cellWidth>0&&l.cellHeight>0)}
})

test('a target entirely absent from the reference pass is penalized',()=>{
 assert.ok(instructionVisibilityScore([0,5,0],[0,5,0])<instructionVisibilityScore([0,5,5],[0,5,5]))
})
