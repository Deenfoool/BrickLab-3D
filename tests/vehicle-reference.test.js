import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import buggy from '../examples/dune-buggy.json' with {type:'json'}
const three=new URL('../vendor/three/build/three.module.min.js',import.meta.url).href
registerHooks({resolve(specifier,context,next){return next(specifier==='three'?three:specifier,context)}})
const {Quaternion,Vector3}=await import('three')
const {jointBodies,linkageDrive}=await import('../src/mechanics/linkage.js')
const {recoverVehicleConnections}=await import('../src/editor/vehicle-recovery.js')
const {groupVehicleAxles}=await import('../src/editor/vehicle-preflight.js')
test('pose-preserving restoration uses native validated links and leaves input unchanged',async()=>{
 const parts=structuredClone(buggy.parts),before=JSON.stringify(parts)
 const result=await recoverVehicleConnections(parts,[],{yieldTask:async()=>{}})
 assert.ok(result.added>0)
 assert.equal(result.assembly.connections.length,result.links.length)
 assert.equal(JSON.stringify(parts),before)
 const next=await recoverVehicleConnections(parts,result.links,{yieldTask:async()=>{}})
 assert.equal(next.added,0)
})
test('recovery refuses a broken saved baseline and honors abort',async()=>{
 const controller=new AbortController();controller.abort()
 await assert.rejects(recoverVehicleConnections(buggy.parts,[],{signal:controller.signal}),{name:'AbortError'})
 await assert.rejects(recoverVehicleConnections(buggy.parts,[{shaft:{part:'missing',port:'x'},socket:{part:'also-missing',port:'y'},placement:{offset:0}}]),/invalid_baseline/)
})
test('four axle geometry keeps paired rear tyres separate but grouped by station',()=>{
 const contacts=[0,200,600,860].flatMap((z,i)=>Array.from({length:i<2?4:2},(_,j)=>({wheel:{id:i+'-'+j},position:new Vector3(j*30,50,z+(j%2)*.1)})))
 const axles=groupVehicleAxles(contacts,new Vector3(0,0,1))
 assert.deepEqual(axles.map(a=>a.wheels.length),[2,2,4,4])
})
test('two four-bar loops driven by the same rotation solve together',()=>{
 const ids=['base','base2','base3','shaft','c0','r0','l0','c1','r1','l1']
 const joint=(a,b,start,motion='continuous')=>({a,b,motion,shaftLine:{start,axis:[0,1,0]},socketLine:{start,axis:[0,1,0]}})
 const joints=[joint('base','base2',[0,0,0],'fixed'),joint('base','base3',[0,0,0],'fixed')]
 const spins=new Map()
 for(const i of [0,1]){
  const z=i*200
  joints.push(joint('base','c'+i,[0,0,z]),joint('c'+i,'l'+i,[0,0,z+20]),joint('l'+i,'r'+i,[80,0,z+20]),joint('r'+i,'base',[80,0,z]))
  spins.set('c'+i,{start:[0,0,z],axis:[0,1,0],ratio:i===0?1:.6})
 }
 const graph=jointBodies(ids,joints),motion=linkageDrive('shaft',graph,[],[],{ok:true,spins})
 assert.equal(motion.coupledLoops,2)
 const result=motion.solve(.15)
 assert.ok(result)
 for(const id of ['c0','r0','l0','c1','r1','l1'])assert.ok(result.has(id),id)
 assert.notEqual(result.get('c0').rotation.y,result.get('c1').rotation.y)
 assert.equal(result.has('base'),false)
})

test('Arocs wheel and tyre seat profile accepts an aligned pair and rejects a displaced source tyre',async()=>{
 const {createAssembly,connectAligned}=await import('../src/editor/model.js')
 const rim={id:'rim',design:'86652',position:[0,0,0],rotation:[0,0,0,1]}
 const tyre={id:'tyre',design:'32019',position:[0,0,0],rotation:[0,0,0,1]}
 const a=createAssembly([rim,tyre],[])
 const links=connectAligned(a,[rim],[tyre])
 assert.equal(links.length,1)
 assert.equal(links[0].placement.offset,2.5)
 const displaced={...tyre,position:[0,.5,0]}
 const b=createAssembly([rim,displaced],[])
 assert.equal(connectAligned(b,[rim],[displaced]).length,0)
})

test('Arocs measured front axle and wheel pair repair uses native fits',async()=>{
 const {alignVehicleWheelSeats}=await import('../src/editor/vehicle-wheel-seats.js')
 const {createAssembly,connectAligned}=await import('../src/editor/model.js')
 const shaft={id:'shaft',design:'87083',position:[-149.997,56.081,185.814],rotation:[0,0,0,1]}
 const rim={id:'rim',design:'86652',position:[-149.997,55.581,185.814],rotation:[Math.SQRT1_2,0,Math.SQRT1_2,0]}
 const tyre={...rim,id:'tyre',design:'32019'}
 const parts=[shaft,rim,tyre],original=JSON.stringify(parts)
 const baseline=createAssembly(parts,[]);const links=connectAligned(baseline,[rim],[tyre])
 assert.equal(links.length,1)
 const result=await alignVehicleWheelSeats(parts,links,{yieldTask:async()=>{}})
 assert.equal(result.repairs.length,1)
 assert.equal(result.links.length,2)
 assert.equal(JSON.stringify(parts),original)
 assert.ok(Math.abs(result.parts[1].position[1]-56.081)<1e-8)
 assert.equal(createAssembly(result.parts,result.links).connections.length,2)
 const locked=await alignVehicleWheelSeats(parts,links,{fixed:new Set(['tyre']),yieldTask:async()=>{}})
 assert.equal(locked.repairs.length,0)
})
test('paired rear wheels on the 32209 axle retain separate keyed engagement intervals',async()=>{
 const {alignVehicleWheelSeats}=await import('../src/editor/vehicle-wheel-seats.js')
 const {createAssembly,connectAligned}=await import('../src/editor/model.js')
 const shaft={id:'shaft',design:'32209',position:[0,0,0],rotation:[0,0,0,1]}
 const rims=[{id:'inner',design:'86652',position:[-3,-.5,0],rotation:[Math.SQRT1_2,0,Math.SQRT1_2,0]},
 {id:'outer',design:'86652',position:[25,-.5,0],rotation:[Math.SQRT1_2,0,-Math.SQRT1_2,0]}]
 const tyres=rims.map(p=>({...p,id:p.id+'-tyre',design:'32019'}))
 const parts=[shaft,...rims,...tyres],baseline=createAssembly(parts,[])
 const links=rims.flatMap((p,i)=>connectAligned(baseline,[p],[tyres[i]]))
 assert.equal(links.length,2)
 const result=await alignVehicleWheelSeats(parts,links,{yieldTask:async()=>{}})
 assert.equal(result.repairs.length,2)
 assert.equal(result.links.length,4)
 assert.equal(createAssembly(result.parts,result.links).connections.length,4)
})

test('steering link report measures real ball center spacing and never creates a false joint',async()=>{
 const {auditBallLinks}=await import('../src/editor/vehicle-ball-links.js')
 const link={id:'link',design:'32005',position:[0,0,0],rotation:[0,0,0,1]}
 const left={id:'left',design:'6628',position:[10,0,0],rotation:[0,0,0,1]}
 const right={id:'right',design:'2736',position:[12,0,100.94],rotation:[0,0,0,1]}
 const parts=[link,left,right],before=JSON.stringify(parts)
 const report=auditBallLinks(parts,[])
 assert.equal(report.length,1)
 assert.equal(report[0].status,'length_mismatch')
 assert.equal(report[0].nominalLdu,100)
 assert.equal(report[0].lengthErrorLdu,.94)
 assert.equal(JSON.stringify(parts),before)
 assert.equal(auditBallLinks([link,left,{...right,position:[12,0,100]}],[])[0].status,'exact_candidate')
})

test('rolling fit uses all tyres on one axle and respects opposite signed axes',async()=>{
 const {fitRollingAdvance}=await import('../src/editor/rolling-fit.js')
 const a={spin:{ratio:1},increment:.1,radius:80}
 const b={spin:{ratio:-1},increment:-.2,radius:80}
 const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-7,x+' != '+y)
 close(fitRollingAdvance(2,[a,b]),2.15)
 close(fitRollingAdvance(2,[b,a]),2.15)
 close(fitRollingAdvance(2,[a]),2.1)
 close(fitRollingAdvance(2,[{...a,increment:-.1},{...b,increment:.2}]),1.85)
 close(fitRollingAdvance(2,[]),2)
 close(fitRollingAdvance(0,[{spin:{angleAt:x=>x+.1*Math.sin(x)},increment:.3,radius:80}])+.1*Math.sin(fitRollingAdvance(0,[{spin:{angleAt:x=>x+.1*Math.sin(x)},increment:.3,radius:80}])),.3)
})
test('standard round piston follows a crank through its actual ball joint and cylinder guide',async()=>{
 const {engineDrive,validatedRoundPistons}=await import('../src/mechanics/engine.js')
 const p=(id,design,position)=>({id,design,position,rotation:[0,0,0,1]})
 const parts=new Map([p('crank','2853a',[0,65,0]),p('piston','2851',[0,15,0]),p('rod','2852',[0,55,0]),p('cylinder','2850b',[0,0,0])].map(p=>[p.id,p]))
 const joint=(a,b,start,motion,axis=[0,0,1])=>({a,b,motion,shaftLine:{start,axis},socketLine:{start,axis}})
 const joints=[joint('crank','cylinder',[0,65,0],'continuous'),joint('crank','rod',[0,55,0],'continuous'),joint('rod','piston',[0,15,0],'ball',[0,-1,0])]
 const graph=jointBodies(parts.keys(),joints)
 assert.deepEqual([...validatedRoundPistons(parts,graph)],['piston'])
 const motion=engineDrive('crank',parts,graph,[],joints,[])
 assert.equal(motion?.kind,'engine')
 const neutral=motion.solve(0),turned=motion.solve(Math.PI)
 assert.ok(neutral.get('piston').translation.length()<1e-7)
 assert.ok(turned.get('piston').translation.distanceTo(new Vector3(0,20,0))<1e-7)
 for(const angle of [0,.5,1.57,Math.PI,4,2*Math.PI]){
  const pose=motion.solve(angle)
  const moved=(id,point)=>new Vector3().fromArray(point).applyQuaternion(pose.get(id).rotation).add(pose.get(id).translation)
  assert.ok(moved('rod',[0,55,0]).distanceTo(moved('crank',[0,55,0]))<1e-6)
  assert.ok(moved('rod',[0,15,0]).distanceTo(moved('piston',[0,15,0]))<1e-6)
 }
 const wrong=new Map(parts);wrong.set('cylinder',p('cylinder','2850b',[4,0,0]))
 assert.equal(engineDrive('crank',wrong,graph,[],joints,[]),null)
 assert.equal(validatedRoundPistons(wrong,graph).size,0)
})

test('steering passes through a shared arm into a second closed linkage in both directions',()=>{
 const ids=['base','base2','base3','a','b','c','d','e']
 const joint=(a,b,start,motion='continuous')=>({a,b,motion,shaftLine:{start,axis:[0,1,0]},socketLine:{start,axis:[0,1,0]}})
 const joints=[joint('base','base2',[0,0,0],'fixed'),joint('base','base3',[0,0,0],'fixed'),joint('base','a',[0,0,0]),joint('a','b',[0,0,20]),joint('b','c',[80,0,20],'ball'),joint('c','base',[80,0,0]),joint('c','d',[80,0,-20],'ball'),joint('d','e',[160,0,-20]),joint('e','base',[160,0,0])]
 const graph=jointBodies(ids,joints)
 for(const driver of ['a','e'])for(const angle of [-.35,-.15,0,.15,.35]){
  const pose=linkageDrive(driver,graph,[],[],null).solve(angle)
  assert.ok(pose)
  assert.equal(pose.has('base'),false)
  for(const id of ['a','b','c','d','e'])assert.ok(pose.has(id),id)
  for(const {a,b,socketLine:{start}} of joints){
   const point=id=>{const v=new Vector3().fromArray(start),t=pose.get(id);return t?v.applyQuaternion(t.rotation).add(t.translation):v}
   assert.ok(point(a).distanceTo(point(b))<.02,a+' ↔ '+b)
  }
 }
})

test('remote gear-driven closed steering loops solve without weakening strict rotation',async()=>{
 const {rotationalDrive}=await import('../src/mechanics/rotation.js')
 const ids=['base','base2','base3','a','b','c','d','e','drive']
 const joint=(a,b,start,motion='continuous')=>({a,b,motion,shaftLine:{start,axis:[0,1,0]},socketLine:{start,axis:[0,1,0]}})
 const joints=[joint('base','base2',[0,0,0],'fixed'),joint('base','base3',[0,0,0],'fixed'),joint('base','a',[0,0,0]),joint('a','b',[0,0,20]),joint('b','c',[80,0,20],'ball'),joint('c','base',[80,0,0]),joint('c','d',[80,0,-20],'ball'),joint('d','e',[160,0,-20]),joint('e','base',[160,0,0]),joint('drive','base',[-40,0,0])]
 const gear=(part,center)=>({part,center,axis:[0,1,0],teeth:16,radius:20,width:8})
 const gears=[gear('drive',[-40,0,0]),gear('a',[0,0,0])]
 const preferred={start:[-40,0,0],axis:[0,1,0]}
 assert.equal(rotationalDrive('drive',ids,joints,gears,preferred).reason,'constrained-joint')
 const candidate=rotationalDrive('drive',ids,joints,gears,preferred,[],[],{deferLinkageJoints:true})
 assert.ok(candidate.deferredJoints.length)
 const motion=linkageDrive('drive',jointBodies(ids,joints),[],gears,candidate)
 for(const angle of [-.35,-.15,0,.15,.35]){
  const pose=motion.solve(angle)
  assert.ok(pose)
  assert.equal(pose.has('base'),false)
  for(const id of ['a','b','c','d','e'])assert.ok(pose.has(id),id)
 }
 const jammed=[...joints,joint('a','base',[0,0,20],'ball')]
 const blocked=rotationalDrive('drive',ids,jammed,gears,preferred,[],[],{deferLinkageJoints:true})
 assert.ok(!linkageDrive('drive',jointBodies(ids,jammed),[],gears,blocked)?.solve(.15))
})
test('actual Arocs 20T and 12T bevel gear coordinates are compatible',async()=>{
 const {portsFor,gearAt}=await import('../src/mechanics/catalog.js')
 const {worldPort}=await import('../src/editor/placement.js')
 const {evaluateGearMesh}=await import('../src/mechanics/gears.js')
 const poses=[
  ['large1','32198a',[62.49999,142.9202,341.05178],[.70613752,-.03701085,-.70613752,.03701085]],
  ['small1','6589',[79.53643,170.9175,340.81196],[.39540876,-.58621581,.58621925,.39541109]],
  ['large2','32198a',[17.50052,182.9427,-258.83235],[.69689362,.11974675,.69689362,.11974675]],
  ['small2','6589',[.08136,182.9231,-231.49975],[.99539639,.09584372,.0000005,0]],
  ['small3','6589',[.00076,187.4597,-286.20465],[-.0000005,-.08280837,.99656549,0]]
 ]
 const gears=poses.map(([id,design,position,rotation])=>{
  const port=portsFor(design).find(p=>p.role==='gear'),{start,axis}=worldPort({position,rotation},port)
  return gearAt(id,design,start.addScaledVector(axis,port.sections[0].length/2).toArray(),axis.toArray())
 })
 for(const [a,b] of [[0,1],[2,3],[2,4]]){
  const mesh=evaluateGearMesh(gears[a],gears[b])
  assert.equal(mesh.ok,true)
  assert.equal(mesh.kind,'bevel')
  assert.equal(mesh.ratio,20/12)
 }
 assert.equal(portsFor('32198b').find(p=>p.role==='gear').sections[0].teeth,20)
 assert.equal(evaluateGearMesh(gears[0],{...gears[1],center:[1000,0,0]}).ok,false)
})

test('measured Arocs lever seats restore exact keys without moving the shaft',async()=>{
 const {alignImportedKeyedParts}=await import('../src/editor/vehicle-keyed-seats.js')
 const {createAssembly}=await import('../src/editor/model.js')
 const parts=[
 {id:'shaft',design:'44294',position:[-2e-05,163.4161,200.99935],rotation:[0,5.5e-06,1,0]},
 {id:'left',design:'33299a',position:[-20.00006,163.416,200.74925],rotation:[-3.54e-06,4.24e-06,.70710643,.70710713]},
 {id:'right',design:'33299a',position:[19.99999,163.4159,200.74935],rotation:[3.18e-06,3.89e-06,.70710713,-.70710643]}]
 const before=JSON.stringify(parts)
 const result=await alignImportedKeyedParts(parts,[],{yieldTask:async()=>{}})
 assert.equal(result.repairs.length,2)
 assert.equal(result.links.length,2)
 assert.equal(JSON.stringify(parts),before)
 assert.deepEqual(result.parts[0],parts[0])
 assert.ok(result.repairs.every(r=>Math.abs(r.translationLdu-.25)<.001))
 assert.equal(createAssembly(result.parts,result.links).connections.length,2)
 const locked=await alignImportedKeyedParts(parts,[],{fixed:new Set(['left']),yieldTask:async()=>{}})
 assert.equal(locked.repairs.length,1)
 const repeated=await alignImportedKeyedParts(result.parts,result.links,{yieldTask:async()=>{}})
 assert.equal(repeated.repairs.length,0)
})
test('keyed alignment refuses an occupied shaft and preserves its original link',async()=>{
 const {alignImportedKeyedParts}=await import('../src/editor/vehicle-keyed-seats.js')
 const {createAssembly,connectAligned}=await import('../src/editor/model.js')
 const shaft={id:'shaft',design:'44294',position:[-2e-05,163.4161,200.99935],rotation:[0,5.5e-06,1,0]}
 const lever={id:'lever',design:'33299a',position:[-20.00006,163.416,200.74925],rotation:[-3.54e-06,4.24e-06,.70710643,.70710713]}
 const initial=await alignImportedKeyedParts([shaft,lever],[],{yieldTask:async()=>{}})
 assert.equal(initial.repairs.length,1)
 const duplicate={...lever,id:'duplicate'}
 const result=await alignImportedKeyedParts([...initial.parts,duplicate],initial.links,{yieldTask:async()=>{}})
 assert.equal(result.repairs.length,0)
 assert.equal(result.links.length,1)
 assert.equal(result.skipped[0].reason,'shaft-occupied')
 assert.ok(result.skipped[0].conflicts.some(c=>c.socket.part==='lever'&&c.overlapLdu>0))
 assert.deepEqual(result.parts.at(-1),duplicate)
})

test('rigid tie rod seats both unique balls without moving supports or stretching',async()=>{
 const {alignImportedBallLinks}=await import('../src/editor/vehicle-ball-links.js')
 const {createAssembly}=await import('../src/editor/model.js')
 const link={id:'link',design:'32005',position:[.4,0,0],rotation:[0,0,0,1]}
 const left={id:'left',design:'6628',position:[10,0,0],rotation:[0,0,0,1]}
 const right={id:'right',design:'2736',position:[12,0,100],rotation:[0,0,0,1]}
 const parts=[link,left,right],before=JSON.stringify(parts),opts={yieldTask:async()=>{}}
 const result=await alignImportedBallLinks(parts,[],opts)
 assert.equal(result.repairs.length,1)
 assert.equal(result.links.length,2)
 assert.equal(createAssembly(result.parts,result.links).connections.length,2)
 assert.equal(JSON.stringify(parts),before)
 assert.deepEqual(result.parts.slice(1),parts.slice(1))
 assert.ok(Math.abs(result.parts[0].position[0])<1e-6)
 const wrong=await alignImportedBallLinks([link,left,{...right,position:[12,0,100.94]}],[],opts)
 assert.equal(wrong.repairs.length,0)
 assert.equal(wrong.links.length,0)
 const locked=await alignImportedBallLinks(parts,[],{...opts,fixed:new Set(['link'])})
 assert.equal(locked.repairs.length,0)
 const competing=await alignImportedBallLinks([...parts,{...link,id:'other'}],[],opts)
 assert.equal(competing.repairs.length,0)
 const repeat=await alignImportedBallLinks(result.parts,result.links,opts)
 assert.equal(repeat.repairs.length,0)
})

test('piston repair refuses a nearby rod without a validated crank and cylinder',async()=>{
 const {alignImportedPistons}=await import('../src/editor/vehicle-piston-seats.js')
 const p=(id,design,position)=>({id,design,position,rotation:[0,0,0,1]})
 const piston=p('piston','2851',[.4,15,0]),rod=p('rod','2852',[0,55,0]),cylinder=p('cylinder','2850b',[0,0,0])
 const parts=[piston,rod,cylinder],before=JSON.stringify(parts),opts={yieldTask:async()=>{}}
 const result=await alignImportedPistons(parts,[],opts)
 assert.equal(result.repairs.length,0)
 assert.equal(result.links.length,0)
 assert.equal(result.skipped[0].reason,'unvalidated_slider_crank')
 assert.equal(JSON.stringify(parts),before)
 assert.deepEqual(result.parts,parts)
 const missing=await alignImportedPistons([piston,rod],[],opts)
 assert.equal(missing.skipped[0].reason,'outside_cylinder_guide')
 const ambiguous=await alignImportedPistons([...parts,{...rod,id:'rod2'}],[],opts)
 assert.equal(ambiguous.skipped[0].reason,'ambiguous_wrist')
 const locked=await alignImportedPistons(parts,[],{...opts,fixed:new Set(['piston'])})
 assert.equal(locked.repairs.length,0)
 const controller=new AbortController();controller.abort()
 await assert.rejects(alignImportedPistons(parts,[],{signal:controller.signal}),{name:'AbortError'})
})

test('competing keyed seats are rejected independent of import order',async()=>{
 const {alignImportedKeyedParts}=await import('../src/editor/vehicle-keyed-seats.js')
 const shaft={id:'shaft',design:'44294',position:[-2e-05,163.4161,200.99935],rotation:[0,5.5e-06,1,0]}
 const lever={id:'lever',design:'33299a',position:[-20.00006,163.4159,200.74925],rotation:[-3.54e-06,4.24e-06,.70710643,.70710713]}
 const duplicate={...lever,id:'duplicate'}
 for(const parts of [[shaft,lever,duplicate],[duplicate,lever,shaft]]){
  const before=JSON.stringify(parts)
  const result=await alignImportedKeyedParts(parts,[],{yieldTask:async()=>{}})
  assert.equal(result.repairs.length,0)
  assert.equal(result.links.length,0)
  assert.deepEqual(result.skipped.map(x=>x.reason),['competing_keyed_seat','competing_keyed_seat'])
  assert.equal(JSON.stringify(parts),before)
 }
})
test('locked competing tie rod prevents an ambiguous repair',async()=>{
 const {alignImportedBallLinks}=await import('../src/editor/vehicle-ball-links.js')
 const link={id:'link',design:'32005',position:[.4,0,0],rotation:[0,0,0,1]}
 const left={id:'left',design:'6628',position:[10,0,0],rotation:[0,0,0,1]}
 const right={id:'right',design:'2736',position:[12,0,100],rotation:[0,0,0,1]}
 const result=await alignImportedBallLinks([link,left,right,{...link,id:'locked'}],[],{fixed:new Set(['locked']),yieldTask:async()=>{}})
 assert.equal(result.repairs.length,0)
 assert.equal(result.skipped[0].reason,'competing_ball_claim')
})

test('conflicting wheel repairs are skipped without losing tyre links or moving rims',async()=>{
 const {alignVehicleWheelSeats}=await import('../src/editor/vehicle-wheel-seats.js')
 const {createAssembly,connectAligned}=await import('../src/editor/model.js')
 const shaft={id:'shaft',design:'87083',position:[-149.997,56.081,185.814],rotation:[0,0,0,1]}
 const rim={id:'rim',design:'86652',position:[-149.997,55.581,185.814],rotation:[Math.SQRT1_2,0,Math.SQRT1_2,0]}
 const other={...rim,id:'other'}
 const tyre={...rim,id:'tyre',design:'32019'},otherTyre={...other,id:'other-tyre',design:'32019'}
 const parts=[shaft,rim,other,tyre,otherTyre],a=createAssembly(parts,[])
 const links=[...connectAligned(a,[rim],[tyre]),...connectAligned(a,[other],[otherTyre])]
 assert.equal(links.length,2)
 const result=await alignVehicleWheelSeats(parts,links,{yieldTask:async()=>{}})
 assert.equal(result.repairs.length,0)
 assert.deepEqual(result.parts,parts)
 assert.deepEqual(result.links,links)
 assert.equal(result.skipped.filter(r=>r.reason==='competing_wheel_seat').length,2)
})

for (const design of ['62821','62821b']) test(`${design} differential requires real side gears, two supported shafts and one satellite`,async()=>{
 const {recognizeDifferentials}=await import('../src/editor/differential-recognition.js')
 const {createAssembly,connectAligned,rotationMotion,rotationPoses}=await import('../src/editor/model.js')
 const part=(id,design,position,rotation=[0,0,0,1])=>({id,design,position,rotation})
 const {portsFor,hasConnectors}=await import('../src/mechanics/catalog.js')
 assert.ok(hasConnectors(design))
 assert.deepEqual(portsFor(design),portsFor('62821'))
 const housing=part('housing',design,[0,0,0])
 const sideA=part('side-a','6589',[0,0,-17])
 const sideB=part('side-b','6589',[0,0,17],[0,1,0,0])
 const planet=part('satellite','6589',[0,-17,0],[-Math.SQRT1_2,0,0,Math.SQRT1_2])
 const a=part('shaft-a','4519',[0,0,-40],[0,-Math.SQRT1_2,0,Math.SQRT1_2])
 const b=part('shaft-b','4519',[0,0,40],[0,-Math.SQRT1_2,0,Math.SQRT1_2])
 const parts=[housing,sideA,sideB,planet,a,b],before=JSON.stringify(parts)
 const assembly=createAssembly(parts,[])
 for(const [shaft,socket] of [[a,sideA],[b,sideB],[a,housing],[b,housing]])assert.equal(connectAligned(assembly,[shaft],[socket]).length,1)
 const units=recognizeDifferentials(parts,assembly.connections)
 assert.equal(units.length,1)
 assert.equal(units[0].status,'recognized',JSON.stringify(units[0]))
 assert.equal(units[0].design,design)
 assert.equal(units[0].left.shaft,a.id)
 assert.equal(units[0].right.shaft,b.id)
 const plan=rotationMotion(housing.id,parts,assembly)
 assert.ok(plan?.ok&&plan.differential)
 const poses=new Map(rotationPoses(parts,plan,.5,undefined,.5).map(p=>[p.id,p]))
 const q=p=>new Quaternion(...p.rotation)
 assert.ok(q(poses.get(a.id)).angleTo(q(a))> .9)
 assert.ok(q(poses.get(b.id)).angleTo(q(b))<1e-6)
 assert.ok(q(poses.get(planet.id)).angleTo(q(planet))>.1)
 assert.equal(JSON.stringify(parts),before)
 const missing=recognizeDifferentials(parts,assembly.connections.filter(l=>l.socket.part!==housing.id))
 assert.equal(missing[0].reason,'missing_carrier_bearings')
 const ambiguous=recognizeDifferentials([...parts,{...planet,id:'duplicate'}],assembly.connections)
 assert.equal(ambiguous[0].reason,'ambiguous_internal_gears')
 assert.equal(recognizeDifferentials(parts.filter(p=>p.id!==planet.id),assembly.connections)[0].reason,'missing_internal_gears')
})

test('two 62821 differentials share a real 12-tooth crown-pinion input shaft',async()=>{
 const {recognizeDifferentials}=await import('../src/editor/differential-recognition.js')
 const {createAssembly,connectAligned,rotationMotion,rotationPoses}=await import('../src/editor/model.js')
 const {advanceDriveGroup}=await import('../src/editor/vehicle-drive.js')
 const s=Math.SQRT1_2
 const part=(id,design,position,rotation=[0,0,0,1])=>({id,design,position,rotation})
 function axle(id,x){
  const housing=part(id,'62821',[x,0,0])
  const a=part(id+'-left','4519',[x,0,-40],[0,-s,0,s])
  const b=part(id+'-right','4519',[x,0,40],[0,-s,0,s])
  const l=part(id+'-side-l','6589',[x,0,-17])
  const r=part(id+'-side-r','6589',[x,0,17],[0,1,0,0])
  const planet=part(id+'-planet','6589',[x,-17,0],[-s,0,0,s])
  return {parts:[housing,a,b,l,r,planet],pairs:[[a,l],[b,r],[a,housing],[b,housing]]}
 }
 const first=axle('rear1',0),second=axle('rear2',120)
 const pin1=part('pinion1','32270',[40,0,10],[0,s,0,s])
 const pin2=part('pinion2','32270',[80,0,10],[0,s,0,s])
 const shaft=part('input','3705',[60,0,10])
 const parts=[...first.parts,...second.parts,pin1,pin2,shaft]
 const assembly=createAssembly(parts,[])
 for(const [a,b] of [...first.pairs,...second.pairs,[shaft,pin1],[shaft,pin2]])assert.equal(connectAligned(assembly,[a],[b]).length,1,a.id+' -> '+b.id)
 assert.equal(recognizeDifferentials(parts,assembly.connections).filter(r=>r.status==='recognized').length,2)
 const plan=rotationMotion(shaft.id,parts,assembly)
 assert.ok(plan?.ok&&plan.differential,plan?.reason)
 assert.equal(plan.differential.axles.length,2)
 assert.equal(plan.meshes.filter(m=>[m.a,m.b].includes('rear1')).length,1)
 assert.equal(plan.meshes.filter(m=>[m.a,m.b].includes('rear2')).length,1)
 for(const axle of plan.differential.axles)assert.ok(Math.abs(Math.abs(axle.ratio)-3/7)<1e-10)
 const before=JSON.stringify(parts)
 const input=.7
 const demands=plan.differential.axles.flatMap((a,i)=>['left','right'].map(side=>{
  const id=a.unit[side].shaft,spin=a[side].spins.get(id),carrier=a.carrierAt(input)
  const split=i===0?.1:-.2
  return {id,spin,radius:20,increment:(carrier+(side==='left'?split:-split))*spin.ratio}
 }))
 const fit=advanceDriveGroup(plan,0,{},demands)
 assert.ok(Math.abs(fit.turn-input)<1e-10)
 assert.ok(Math.abs(fit.split.rear1-.1)<1e-10)
 assert.ok(Math.abs(fit.split.rear2+.2)<1e-10)
 const poses=rotationPoses(parts,plan,fit.turn,undefined,fit.split)
 assert.equal(new Set(poses.map(p=>p.id)).size,poses.length)
 for(const a of plan.differential.axles)for(const id of [a.unit.carrier,a.unit.left.shaft,a.unit.right.shaft,a.unit.satellite.gear])assert.ok(poses.some(p=>p.id===id),id)
 assert.equal(JSON.stringify(parts),before)
})

test('native cardan graph drives both crown gears with continuous angle mapping',async()=>{
 const {cardanCoupling}=await import('../src/mechanics/cardan.js')
 const {rotationalDrive}=await import('../src/mechanics/rotation.js')
 const {advanceDriveGroup}=await import('../src/editor/vehicle-drive.js')
 const u=[1,0,0],v=[Math.cos(Math.PI/6),Math.sin(Math.PI/6),0],origin=[0,0,0]
 const A={start:origin,axis:u},B={start:origin,axis:v}
 const coupling=cardanCoupling('cross',{part:'input',shaftLine:A,pinLine:{start:origin,axis:[0,0,1]}},{part:'output',shaftLine:B,pinLine:{start:origin,axis:[-v[1],v[0],0]}})
 assert.ok(coupling)
 const pin=(part,axis,d)=>({part,axis,center:axis.map(x=>d*x),teeth:12,radius:15,width:20,doubleBevel:true})
 const crown=(part,axis,d)=>({part,axis:[0,0,1],center:[axis[0]*d,axis[1]*d,15],teeth:28,radius:35,width:8,bevelFace:-1,crown:true})
 const joints=[{a:'input',b:'pin1',motion:'locked',shaftLine:A,socketLine:A},{a:'output',b:'pin2',motion:'locked',shaftLine:B,socketLine:B}]
 const motion=rotationalDrive('input',['input','output','pin1','pin2','rear1','rear2','cross'],joints,[pin('pin1',u,-80),pin('pin2',v,80),crown('rear1',u,-120),crown('rear2',v,120)],A,[coupling])
 assert.ok(motion?.ok,motion?.reason)
 assert.equal(motion.cardans.size,1)
 const first=motion.spins.get('rear1'),second=motion.spins.get('rear2')
 assert.ok(first&&second?.angleAt)
 for(const x of [.2,.7,1.3,2.4,6.8]){
  assert.ok(Math.abs(Math.abs(first.ratio)-3/7)<1e-10)
  assert.ok(Math.abs(Math.abs(second.angleAt(x))-Math.abs(coupling.forward(x))*3/7)<1e-8)
 }
 const branches=id=>({spins:new Map([[id,{ratio:1}]])})
 const axles=[{unit:{carrier:'rear1'},left:branches('l1'),right:branches('r1'),ratio:first.ratio,carrierAt:x=>first.ratio*x},{unit:{carrier:'rear2'},left:branches('l2'),right:branches('r2'),carrierAt:second.angleAt}]
 const plan={differential:{axles}}
 const turn=.9,step=.001
 const demands=axles.flatMap((a,i)=>['left','right'].map(side=>({id:(side==='left'?'l':'r')+(i+1),spin:{ratio:1},radius:20,increment:a.carrierAt(turn+step)-a.carrierAt(turn)})))
 const next=advanceDriveGroup(plan,turn,{},demands)
 assert.ok(Math.abs(next.turn-turn-step)<1e-6)
})

test('validated slider crank can follow an external shaft rather than forcing a second input',async()=>{
 const {engineDrive}=await import('../src/mechanics/engine.js')
 const p=(id,design,position)=>({id,design,position,rotation:[0,0,0,1]})
 const parts=new Map([p('crank','2853a',[0,65,0]),p('piston','2851',[0,15,0]),p('rod','2852',[0,55,0]),p('cylinder','2850b',[0,0,0]),p('input','32270',[30,65,0])].map(p=>[p.id,p]))
 const joint=(a,b,start,motion,axis=[0,0,1])=>({a,b,motion,shaftLine:{start,axis},socketLine:{start,axis}})
 const joints=[joint('crank','cylinder',[0,65,0],'continuous'),joint('crank','rod',[0,55,0],'continuous'),joint('rod','piston',[0,15,0],'ball',[0,-1,0])]
 const graph=jointBodies(parts.keys(),joints)
 const gear=(part,x)=>({part,center:[x,65,0],axis:[0,0,1],teeth:12,radius:15,width:20})
 const motion=engineDrive('input',parts,graph,[gear('input',30),gear('crank',0)],joints,[],{input:'input',preferred:{start:[30,65,0],axis:[0,0,1]}})
 assert.ok(motion?.ok)
 assert.equal(motion.driver,'input')
 assert.equal(motion.engineCrank,'crank')
 assert.equal(motion.spins.get('crank').ratio,-1)
 assert.ok(motion.solve(Math.PI).get('piston').translation.distanceTo(new Vector3(0,20,0))<1e-7)
})

test('thin 6632 beam reports the exact occupied seat without changing saved links or geometry',async()=>{
 const {portsFor}=await import('../src/mechanics/catalog.js')
 const {createAssembly,connectAligned}=await import('../src/editor/model.js')
 const {auditVehicleConflicts}=await import('../src/editor/vehicle-conflict-audit.js')
 const beam={id:'beam',design:'6632',position:[0,0,0],rotation:[0,0,0,1]}
 const rotation=[0,0,Math.SQRT1_2,Math.SQRT1_2]
 const axle={id:'mounted',design:'3705',position:[0,0,0],rotation}
 const extra={...axle,id:'competing'}
 const parts=[beam,axle,extra],before=JSON.stringify(parts)
 const ports=portsFor('6632')
 assert.deepEqual(ports.map(p=>[p.role,p.start]),[
  ['key',[0,-5,0]],['key',[0,-5,40]],['bearing',[0,-5,20]]])
 const assembly=createAssembly(parts,[])
 const added=connectAligned(assembly,[axle],[beam])
 assert.equal(added.length,1)
 const baseline=JSON.stringify(assembly.connections)
 const report=auditVehicleConflicts(parts,assembly,{designs:['6632']})
 assert.equal(report.limited,false)
 assert.deepEqual(report.isolated.map(p=>p.id),['competing'])
 assert.equal(report.conflicts.length,1)
 const [conflict]=report.conflicts
 assert.equal(conflict.reason,'socket-occupied')
 assert.equal(conflict.shaft.part,'competing')
 assert.equal(conflict.socket.part,'beam')
 assert.equal(conflict.blockers[0].shaft.part,'mounted')
 assert.equal(conflict.blockers[0].overlapLdu,10)
 assert.equal(JSON.stringify(assembly.connections),baseline)
 assert.equal(JSON.stringify(parts),before)
})

test('thin beam restores two independent seats with a tiny axial correction, not a wider tolerance',async()=>{
 const {createAssembly,connectAligned}=await import('../src/editor/model.js')
 const {alignImportedThinBeamSeats}=await import('../src/editor/vehicle-thin-beam-seats.js')
 const p=(id,design,position,rotation)=>({id,design,position,rotation})
 const q=[.5,-.5,-.5,.5],shaftQ=[Math.SQRT1_2,0,-Math.SQRT1_2,0]
 const a=p('a','32073',[0,0,30],shaftQ),b=p('b','32073',[-40,0,30],shaftQ)
 const first=p('first','6632',[0,0,25],q),second=p('second','6632',[0,0,34.98003],q)
 const parts=[a,b,first,second],before=JSON.stringify(parts)
 const baseline=createAssembly(parts,[]),links=connectAligned(baseline,[a,b],[first])
 assert.equal(links.length,2)
 assert.equal(connectAligned(baseline,[a,b],[second]).length,0)
 const result=await alignImportedThinBeamSeats(parts,links,{yieldTask:async()=>{}})
 assert.equal(result.repairs.length,1,JSON.stringify(result))
 assert.equal(result.links.length,4)
 assert.ok(Math.abs(result.parts[3].position[2]-35)<1e-8)
 assert.equal(JSON.stringify(parts),before)
 assert.equal(createAssembly(result.parts,result.links).connections.length,4)
 const again=await alignImportedThinBeamSeats(result.parts,result.links,{yieldTask:async()=>{}})
 assert.equal(again.repairs.length,0)
 const locked=await alignImportedThinBeamSeats(parts,links,{fixed:new Set(['second']),yieldTask:async()=>{}})
 assert.equal(locked.repairs.length,0)
 const one=await alignImportedThinBeamSeats([a,first,second],links.filter(l=>l.shaft.part==='a'),{yieldTask:async()=>{}})
 assert.equal(one.repairs.length,0)
 const far={...second,position:[0,0,34.8]}
 const large=await alignImportedThinBeamSeats([a,b,first,far],links,{yieldTask:async()=>{}})
 assert.equal(large.repairs.length,0)
})

test('87761 and the actual Supra pinion have matching pitch, direction and distance',async()=>{
 const {gearRacks}=await import('../src/mechanics/catalog.js')
 const {gearPoses}=await import('../src/editor/model.js')
 const {worldPort}=await import('../src/editor/placement.js')
 const rackPart={id:'rack',design:'87761',position:[-370,74.00214999631004,-9.998629999879979],rotation:[-.7071067811857522,.000001060655398840785,-.707106781185752,.000001060655398605272]}
 const profile=gearRacks[rackPart.design]
 assert.ok(profile)
 const rack={...profile,...worldPort(rackPart,profile),normal:new Vector3(...profile.normal).applyQuaternion(new Quaternion(...rackPart.rotation))}
 const pinion={id:'pinion',design:'32270',position:new Vector3(0,-20,0).applyQuaternion(new Quaternion(...rackPart.rotation)).add(new Vector3(...rackPart.position)).toArray(),rotation:rackPart.rotation}
 const [gear]=gearPoses([pinion]),delta=new Vector3(...gear.center).sub(rack.start)
 assert.equal(gear.teeth,12)
 assert.ok(Math.abs(delta.dot(rack.normal)-gear.radius)<.005)
 assert.ok(Math.abs(new Vector3(...gear.axis).dot(rack.axis))<1e-5)
 assert.ok(Math.abs(2*Math.PI*gear.radius/gear.teeth-profile.pitch)<.22)
})
test('rack steering closes both kingpins on separate connected chassis supports',async()=>{
 const {gearRacks}=await import('../src/mechanics/catalog.js')
 const {rotationalDrive}=await import('../src/mechanics/rotation.js')
 // Steering geometry in rack-local coordinates: pivots 200 LDU apart,
 // arms 40 LDU long. The right end uses a rigid rack extension.
 const ids=['baseL','baseR','rack','extension','left','right','wheelL','wheelR','pinion']
 const joint=(a,b,start,motion='continuous',axis=[0,1,0])=>({a,b,motion,shaftLine:{start,axis},socketLine:{start,axis}})
 const joints=[
  joint('baseL','baseR',[40,0,60]),
  joint('rack','extension',[40,0,0],'locked'),
  joint('baseL','left',[-60,0,40]),joint('left','rack',[-60,0,0]),
  joint('extension','right',[140,0,0]),joint('right','baseR',[140,0,40]),
  joint('left','wheelL',[-90,0,40],'continuous',[1,0,0]),
  joint('right','wheelR',[170,0,40],'continuous',[1,0,0]),
  joint('pinion','baseL',[0,-20,0],'continuous',[0,0,1]),
 ]
 const profile=gearRacks['87761']
 const rack={...profile,part:'rack',start:new Vector3(...profile.start),axis:new Vector3(...profile.axis),normal:new Vector3(...profile.normal)}
 const gear={part:'pinion',center:[0,-20,0],axis:[0,0,1],teeth:12,radius:15,width:20}
 const drive=rotationalDrive('pinion',ids,joints,[gear],{start:gear.center,axis:gear.axis})
 assert.ok(drive.ok)
 const graph=jointBodies(ids,joints)
 const motion=linkageDrive('pinion',graph,[rack],[gear],drive)
 assert.ok(motion)
 const point=(t,id,p)=>{const v=new Vector3(...p),x=t.get(id);return x?v.applyQuaternion(x.rotation).add(x.translation):v}
 for(const angle of [-.4,-.15,0,.15,.4]){
  const pose=motion.solve(angle)
  assert.ok(pose,'angle '+angle)
  assert.ok(!pose.has('baseL')&&!pose.has('baseR'))
  for(const id of ['left','right','wheelL','wheelR','rack','extension'])assert.ok(pose.has(id),id)
  assert.ok(Math.abs(pose.get('rack').translation.x+15*angle)<1e-4)
  assert.ok(Math.abs(pose.get('left').rotation.y-pose.get('right').rotation.y)<1e-6)
  for(const j of joints.filter(j=>j.a!=='pinion')){
   assert.ok(point(pose,j.a,j.socketLine.start).distanceTo(point(pose,j.b,j.socketLine.start))<.02,j.a+' / '+j.b)
  }
 }
 const reverse=linkageDrive('rack',graph,[rack],[gear],null,()=>drive)
 assert.equal(reverse?.unit,'linear')
 const pose=reverse.solve(3)
 assert.ok(pose)
 assert.ok(Math.abs(reverse.rotationAngle(3,pose)+.2)<1e-5)
 const displaced={...gear,center:[0,-22,0]}
 assert.equal(linkageDrive('pinion',graph,[rack],[displaced],drive),null)
 const disconnected=jointBodies(ids,joints.filter(j=>!(j.a==='baseL'&&j.b==='baseR')))
 assert.equal(linkageDrive('pinion',disconnected,[rack],[gear],drive),null)
})

test('Supra 20T pinion, 28T carrier and three 12T bevel gears recover as one differential',async()=>{
 const {alignImportedKeyedParts}=await import('../src/editor/vehicle-keyed-seats.js')
 const {recognizeDifferentials}=await import('../src/editor/differential-recognition.js')
 const {createAssembly,connectAligned,rotationMotion,rotationPoses}=await import('../src/editor/model.js')
 const s=Math.SQRT1_2
 const p=(id,design,position,rotation=[0,0,0,1])=>({id,design,position,rotation})
 // Exact source layout, in the equivalent native housing coordinate system.
 // The embedded mesh has a 36.25 LDU origin offset, not a different axle layout.
 const housing=p('housing','62821b',[70.00002,53.95,29.99998],[s,-s,0,0])
 const frame=p('frame','64179',[70,54,29.99998],[s,0,s,0])
 const a=p('left','4519',[70.00002,54,69.99998],[s,0,s,0])
 const b=p('right','4519',[70.00002,54,-10.00002],[s,0,s,0])
 const l=p('side-left','6589',[70.00002,54,47.49998],[1,0,0,0])
 const r=p('side-right','6589',[70.00002,54,12.49998],[0,0,1,0])
 const satellite=p('satellite','6589',[87.50003,54,29.99998],[-.7010574838578635,-.09229520207942309,.7010574838578635,.09229520207942306])
 const input=p('input','4519',[10.00002,54,29.99999],[.9961947934165472,0,0,.08715465317332699])
 const pinion=p('pinion','32269',[30.00002,54,30],[.7044160938075725,.06162764627082118,.7044160938075723,.061627646270821186])
 const parts=[housing,frame,a,b,l,r,satellite,input,pinion],before=JSON.stringify(parts)
 const baseline=createAssembly(parts,[])
 for(const [shaft,socket] of [[a,frame],[b,frame],[a,l],[b,r],[input,frame],[input,pinion]])assert.equal(connectAligned(baseline,[shaft],[socket]).length,1,shaft.id+' -> '+socket.id)
 const links=baseline.connections.map(({shaft,socket,fit})=>({shaft,socket,placement:fit.placement}))
 const opts={onlyCarriers:true,yieldTask:async()=>{}}
 const result=await alignImportedKeyedParts(parts,links,opts)
 assert.equal(result.repairs.length,1,JSON.stringify(result.skipped))
 assert.equal(result.links.length,links.length+3)
 assert.ok(Math.abs(result.parts[0].position[1]-54)<1e-8)
 assert.equal(JSON.stringify(parts),before)
 const assembly=createAssembly(result.parts,result.links)
 const [unit]=recognizeDifferentials(result.parts,assembly.connections)
 assert.equal(unit.status,'recognized',JSON.stringify(unit))
 assert.ok(assembly.connections.some(c=>c.shaft.part===housing.id&&c.socket.part===satellite.id&&c.fit.motion.rotation==='continuous'))
 for(const selected of [input.id,pinion.id,housing.id]){
  const motion=rotationMotion(selected,result.parts,assembly)
  assert.ok(motion?.ok&&motion.differential,selected+' '+motion?.reason)
  assert.equal(motion.differential.axles.length,1)
  if(selected!==housing.id)assert.ok(Math.abs(Math.abs(motion.differential.axles[0].ratio)-5/7)<1e-8)
  for(const angle of [-.4,.4]){
   const poses=rotationPoses(result.parts,motion,angle)
   assert.ok(poses)
   for(const id of [housing.id,pinion.id,a.id,b.id,l.id,r.id,satellite.id])assert.ok(poses.some(p=>p.id===id),id)
   assert.ok(!poses.some(p=>p.id===frame.id))
  }
 }
 const again=await alignImportedKeyedParts(result.parts,result.links,opts)
 assert.equal(again.repairs.length,0)
 const protectedResult=await alignImportedKeyedParts(parts,links,{...opts,fixed:new Set([housing.id])})
 assert.equal(protectedResult.repairs.length,0)
 const missing=await alignImportedKeyedParts(parts.filter(p=>p!==satellite),links,opts)
 assert.equal(missing.repairs.length,0)
 assert.equal(missing.links.length,links.length)
})
