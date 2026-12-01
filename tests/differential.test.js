import test from 'node:test'
import assert from 'node:assert/strict'
import {differentialAngles,fitDifferentialAdvance,differentialBranches} from '../src/mechanics/differential.js'
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10)
const demand=(side,increment,radius=1,direction=1)=>({side,increment,radius,direction})
test('carrier equals mean of both signed output angles',()=>{
 for(const [carrier,split] of [[1,0],[1,.5],[1,1],[0,2],[-1,-.4]]){
  const a=differentialAngles(carrier,split)
  near((a.left+a.right)/2,carrier)
  near(a.left-carrier,split)
  near(a.right-carrier,-split)
 }
 assert.equal(differentialAngles(Infinity),null)
})
test('open differential follows different turning radii and reversed axes',()=>{
 const a=fitDifferentialAdvance([demand('left',.8),demand('right',-1.2,1,-1)])
 near(a.carrier,1);near(a.left,.8);near(a.right,1.2)
 const reverse=fitDifferentialAdvance([demand('left',-.8),demand('right',-1.2)])
 near(reverse.carrier,-1)
})
test('one blocked output with driven carrier doubles the other speed',()=>{
 const a=fitDifferentialAdvance([demand('left',0)],{carrier:1})
 near(a.left,0);near(a.right,2)
 assert.equal(fitDifferentialAdvance([demand('left',0)]),null)
})
test('paired tyres share one weighted output speed',()=>{
 const a=fitDifferentialAdvance([demand('left',1),demand('left',2,2),demand('right',3)])
 near(a.left,1.8);near(a.right,3);near(a.carrier,2.4)
})
test('overlapping or unsupported branches are rejected',()=>{
 const p=id=>({ok:true,spins:new Map([[id,{}]])})
 assert.ok(differentialBranches(p('c'),p('l'),p('r')))
 assert.equal(differentialBranches(p('c'),p('l'),p('l')),null)
 assert.equal(differentialBranches(p('c'),p('l'),{...p('r'),solve(){}}),null)
})
