import test from 'node:test'
import assert from 'node:assert/strict'
import {inspectConnectivity} from '../src/editor/connectivity-graph.js'
const p=id=>({id}),l=(a,b,port='x')=>({shaft:{part:a,port},socket:{part:b,port}})
test('components include isolated pieces and independent cycles',()=>{
 const r=inspectConnectivity(['a','b','c','d'].map(p),[l('a','b'),l('b','c'),l('c','a'),l('a','b','y')])
 assert.deepEqual(r.components.map(c=>c.size),[3,1]);assert.equal(r.components[0].loops,2)
 assert.deepEqual(r.isolated,['d'])
})
test('rejects duplicate and dangling references and respects hidden isolation',()=>{
 const r=inspectConnectivity(['a','b','c'].map(p),[l('a','b'),l('a','b'),l('a','missing'),l('a','a')],{hidden:new Set(['c'])})
 assert.equal(r.invalid.length,3);assert.equal(r.connections,1);assert.deepEqual(r.isolated,[])
})
test('belts connect components without claiming rigid attachment',()=>{
 const r=inspectConnectivity(['a','b'].map(p),[],{belts:[{id:'belt',a:{part:'a'},b:{part:'b'}}]})
 assert.equal(r.components.length,1);assert.equal(r.components[0].loops,0)
})
test('component report independent of order',()=>{
 const a=['a','b','c','d'].map(p),links=[l('a','b'),l('c','d')]
 assert.deepEqual(inspectConnectivity(a,links),inspectConnectivity([...a].reverse(),[...links].reverse()))
})
