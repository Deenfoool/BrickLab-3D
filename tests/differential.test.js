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

test('28 tooth crown meshes only with a correctly installed bevel pinion',async()=>{
 const {evaluateGearMesh}=await import('../src/mechanics/gears.js')
 const crown={part:'crown',center:[0,0,25],axis:[0,0,1],teeth:28,radius:35,width:8,bevelFace:-1,crown:true}
 const pinion={part:'pinion',center:[40,0,10],axis:[1,0,0],teeth:12,radius:15,width:20,doubleBevel:true}
 const forward=evaluateGearMesh(crown,pinion),reverse=evaluateGearMesh(pinion,crown)
 assert.equal(forward.ok,true);assert.equal(reverse.ok,true)
 near(Math.abs(forward.ratio),7/3);near(forward.ratio*reverse.ratio,1)
 const other=evaluateGearMesh(crown,{...pinion,center:[-40,0,10]})
 assert.equal(other.ok,true);near(other.ratio,-forward.ratio)
 assert.equal(evaluateGearMesh(crown,{...pinion,center:[40,2,10]}).ok,false)
 assert.equal(evaluateGearMesh(crown,{...pinion,center:[40,0,40]}).ok,false)
 assert.equal(evaluateGearMesh(crown,{...pinion,axis:[0,0,1]}).ok,false)
 const spur={...pinion,doubleBevel:false}
 assert.equal(evaluateGearMesh(crown,spur).ok,false)
 const large={...pinion,center:[40,0,0],radius:25,teeth:20}
 near(Math.abs(evaluateGearMesh(crown,large).ratio),28/20)
})
test('native rotation graph links two crowns to one shaft without forcing their output speeds equal',async()=>{
 const {rotationalDrive}=await import('../src/mechanics/rotation.js')
 const line={start:[60,0,10],axis:[1,0,0]}
 const crown=(part,x)=>({part,center:[x,0,25],axis:[0,0,1],teeth:28,radius:35,width:8,bevelFace:-1,crown:true})
 const pinion=(part,x)=>({part,center:[x,0,10],axis:[1,0,0],teeth:12,radius:15,width:20,doubleBevel:true})
 const joints=['p1','p2'].map(b=>({a:'input',b,motion:'locked',shaftLine:line,socketLine:line}))
 const result=rotationalDrive('input',['input','p1','p2','c1','c2'],joints,[pinion('p1',40),pinion('p2',80),crown('c1',0),crown('c2',120)],line)
 assert.equal(result.ok,true)
 near(Math.abs(result.spins.get('c1').ratio),3/7)
 near(result.spins.get('c1').ratio,-result.spins.get('c2').ratio)
 assert.equal(result.meshes.length,2)
})
