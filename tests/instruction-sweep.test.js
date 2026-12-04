import test from 'node:test'
import assert from 'node:assert/strict'
import {sweptTriangleContact} from '../src/editor/instruction-sweep.js'
const tri=[[0,0,0],[2,0,0],[0,2,0]]
test('continuous translation detects a thin surface between two nonintersecting poses',()=>{
 const other=[[0,0,3],[2,0,3],[0,2,3]]
 assert.equal(sweptTriangleContact(tri,other,[0,0,6]),true)
 assert.equal(sweptTriangleContact(tri,other,[0,0,2]),false)
})
test('coplanar separated triangles remain clear until swept into contact',()=>{
 const other=[[4,0,0],[6,0,0],[4,2,0]]
 assert.equal(sweptTriangleContact(tri,other,[0,0,10]),false)
 assert.equal(sweptTriangleContact(tri,other,[4,0,0]),true)
})
test('overlapping swept bounds do not imply actual triangle contact',()=>{
 const other=[[1.5,1.5,1],[3,1.5,1],[1.5,3,1]]
 assert.equal(sweptTriangleContact(tri,other,[0,0,2]),false)
})
