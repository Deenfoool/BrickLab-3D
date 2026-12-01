import test from 'node:test'
import assert from 'node:assert/strict'
import {differentialAngles,fitDifferentialAdvance,differentialBranches,fitCoupledDifferentials,allocateOpenDifferentialTorque} from '../src/mechanics/differential.js'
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

test('two driven axles share signed input with independent wheel speed splits',()=>{
 const result=fitCoupledDifferentials([
  {id:'rear1',ratio:1,demands:[demand('left',.8),demand('right',1.2)]},
  {id:'rear2',ratio:-2,demands:[demand('left',-1.6),demand('right',-2.4)]}
 ])
 near(result.input,1)
 near(result.outputs.get('rear1').left,.8)
 near(result.outputs.get('rear2').carrier,-2)
 near(result.outputs.get('rear2').right,-2.4)
})
test('unloaded axle cannot determine shared input but follows the grounded axle',()=>{
 const axle={id:'a',ratio:1,demands:[demand('left',0)]}
 assert.equal(fitCoupledDifferentials([axle]),null)
 const b={id:'b',ratio:2,demands:[demand('left',1),demand('right',3)]}
 const result=fitCoupledDifferentials([axle,b])
 near(result.input,1)
 near(result.outputs.get('a').left,0)
 near(result.outputs.get('a').right,2)
 assert.equal(fitCoupledDifferentials([axle,{...b,id:'a'}]),null)
})
test('common shaft compromise minimizes contact error without breaking the carrier ratio',()=>{
 const result=fitCoupledDifferentials([
  {id:'a',ratio:1,demands:[demand('left',1),demand('right',1)]},
  {id:'b',ratio:1,demands:[demand('left',2),demand('right',2)]}
 ])
 near(result.input,1.5)
 for(const a of result.outputs.values())near((a.left+a.right)/2,1.5)
})

const tyre=(id,side,capacity,request=10,ratio=1)=>({id,side,capacity,request,ratio})
test('open differential torque is limited by the weaker half-shaft',()=>{
 const result=allocateOpenDifferentialTorque([{id:'rear',ratio:3/7,wheels:[tyre('l','left',2),tyre('r','right',20)]}],100)
 near(result.outputs.get('rear').left,2);near(result.outputs.get('rear').right,2)
 near(result.wheels.get('l'),2);near(result.wheels.get('r'),2)
 near(result.unused,100-4*3/7)
})
test('one unloaded side loses traction without disabling a separate rigidly driven axle',()=>{
 const a={id:'a',ratio:1,wheels:[tyre('al','left',0),tyre('ar','right',20)]}
 const b={id:'b',ratio:-1,wheels:[tyre('bl','left',20),tyre('br','right',20)]}
 const result=allocateOpenDifferentialTorque([a,b],20)
 near(result.outputs.get('a').left,0);near(result.outputs.get('a').right,0)
 near(result.outputs.get('b').left,10);near(result.outputs.get('b').right,10)
 near(result.unused,0)
})
test('paired tires share a half-shaft torque according to available traction',()=>{
 const result=allocateOpenDifferentialTorque([{id:'a',ratio:.5,wheels:[tyre('l1','left',2),tyre('l2','left',6),tyre('r1','right',4),tyre('r2','right',4)]}],8)
 near(result.outputs.get('a').left,8);near(result.outputs.get('a').right,8)
 near(result.wheels.get('l1'),2);near(result.wheels.get('l2'),6)
 near(result.wheels.get('r1'),4);near(result.wheels.get('r2'),4)
})
test('output gearing reflects torque and conserves ideal input power',()=>{
 const result=allocateOpenDifferentialTorque([{id:'a',ratio:2,wheels:[tyre('l','left',100,10,2),tyre('r','right',100,10,.5)]}],40)
 near(result.outputs.get('a').left,10);near(result.outputs.get('a').right,10)
 near(result.wheels.get('l'),5);near(result.wheels.get('r'),20)
 near(result.outputs.get('a').input,40)
 assert.equal(allocateOpenDifferentialTorque([{id:'bad',ratio:0,wheels:[]}],10),null)
})
test('shared torque budget redistributes capacity without exceeding tire or input limits',()=>{
 const a={id:'a',ratio:.5,wheels:[tyre('al','left',1),tyre('ar','right',10)]}
 const b={id:'b',ratio:-1,wheels:[tyre('bl','left',20),tyre('br','right',20)]}
 const result=allocateOpenDifferentialTorque([a,b],11)
 near(result.outputs.get('a').input,1)
 near(result.outputs.get('b').input,10)
 near(result.outputs.get('b').left,5)
 near(result.unused,0)
})
