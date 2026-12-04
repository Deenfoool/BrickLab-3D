import test from 'node:test'
import assert from 'node:assert/strict'
import {solveConstraintBlocks} from '../src/mechanics/cad-solver.js'
test('simultaneous equations move two variables to satisfy a closed set',()=>{
 const r=solveConstraintBlocks([{columns:[0,1],residual:x=>[x[0]+x[1]-2]},{columns:[0,1],residual:x=>[x[0]-x[1]]},{columns:[0,1],residual:x=>[2*x[0]+2*x[1]-4]}],2)
 assert.equal(r.ok,true);assert.ok(Math.abs(r.x[0]-1)<1e-6);assert.ok(Math.abs(r.x[1]-1)<1e-6)
})
test('nonlinear angle constraint and free coordinate',()=>{
 const r=solveConstraintBlocks([{columns:[0],residual:x=>[Math.sin(x[0])-.1]}],2)
 assert.equal(r.ok,true);assert.ok(Math.abs(Math.sin(r.x[0])-.1)<1e-6);assert.equal(r.x[1],0)
})
test('contradictory constraints and bounded motion are never accepted',()=>{
 const blocks=[{columns:[0],residual:x=>[x[0]-1]},{columns:[0],residual:x=>[x[0]+1]}]
 assert.equal(solveConstraintBlocks(blocks,1).ok,false)
 assert.equal(solveConstraintBlocks([blocks[0]],1,{within:x=>Math.abs(x[0])<.1}).ok,false)
})
test('evaluation limit fails without publishing a partial estimate',()=>{
 const r=solveConstraintBlocks([{columns:[0],residual:x=>[x[0]-1]}],1,{maxEvaluations:1})
 assert.equal(r.ok,false);assert.equal(r.reason,'evaluation-limit');assert.equal(r.x,undefined)
})
test('abort propagates before an estimate is published',()=>{
 const ac=new AbortController();ac.abort()
 assert.throws(()=>solveConstraintBlocks([{columns:[0],residual:x=>[x[0]]}],1,{signal:ac.signal}),{name:'AbortError'})
})

test('sparse path solves a large coupled chain with a stationary boundary',()=>{
 const n=180,blocks=[{columns:[0],residual:x=>[x[0]-.01]}]
 for(let i=1;i<n;i++)blocks.push({columns:[i-1,i],residual:x=>[x[i]-x[i-1]]})
 const r=solveConstraintBlocks(blocks,n,{maxIterations:32,maxEvaluations:160000})
 assert.equal(r.ok,true,JSON.stringify(r))
 assert.ok(Math.abs(r.x[n-1]-.01)<.0002)
})

test('partial least-squares proposals are explicitly opt-in',()=>{
 const blocks=[{columns:[0],residual:x=>[x[0]-1]},{columns:[0],residual:x=>[x[0]-3]}]
 assert.equal(solveConstraintBlocks(blocks,1).ok,false)
 const r=solveConstraintBlocks(blocks,1,{allowPartial:true})
 assert.equal(r.ok,true);assert.equal(r.partial,true);assert.ok(r.cost<r.initialCost);assert.ok(Math.abs(r.x[0]-2)<1e-5)
})
