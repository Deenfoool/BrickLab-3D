import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import buggy from '../examples/dune-buggy.json' with { type: 'json' }

const three = new URL('../vendor/three/build/three.module.min.js', import.meta.url).href
registerHooks({ resolve(specifier, context, next) {
  return next(specifier === 'three' ? three : specifier, context)
} })

const { Quaternion, Vector3 } = await import('three')
const { portsFor } = await import('../src/mechanics/catalog.js')
const { connectAligned, createAssembly, rotationMotion } = await import('../src/editor/model.js')
const { joinedPose, preferredPinOffset, retainedPlacement, samePose, worldPort } = await import('../src/editor/placement.js')
const { snapScene } = await import('../src/editor/scene-snap.js')
const { previewCadRepair } = await import('../src/editor/cad-repair.js')

const brick = (id, position) => ({ id, design: '3700', position, rotation: [0, 0, 0, 1] })
const axisTurn = (axis, angle) =>
  new Quaternion().setFromAxisAngle(new Vector3().fromArray(axis), angle * Math.PI / 180)

test('scene snap closes both studs of a slightly displaced and tilted brick', () => {
  const base = brick('base', [0, 0, 0])
  const target = brick('top', [0, -24, 0])
  const crooked = { ...target, position: [1, -26, 1], rotation: axisTurn([1, 0, 0], 5).toArray() }
  const incoming = [base, crooked]
  const result = snapScene(incoming, [])
  assert.equal(result.added, 2)
  assert.equal(result.adjusted, 1)
  assert.equal(result.parts[0], base)
  assert.ok(samePose(result.parts[1], target))
  assert.equal(incoming[1], crooked)
  assert.equal(createAssembly(result.parts, result.links).connections.length, 2)
  assert.equal(snapScene(result.parts, result.links).added, 0)
})

test('scene snap corrects the roll of an axle in a keyed bore', () => {
  const bush = { ...brick('bush', [0, 0, 0]), design: '3713' }
  const axle = { ...brick('axle', [0, 0, 0]), design: '3705' }
  const male = portsFor(axle.design).find(port => port.gender === 'M')
  const female = portsFor(bush.design).find(port => port.gender === 'F')
  const installed = {
    ...axle, ...joinedPose(axle, male, bush, female, {
      offset: -20, direction: 1, roll: 0, keyStep: Math.PI / 2,
    }),
  }
  const skew = axisTurn(female.axis, 6).multiply(new Quaternion().fromArray(installed.rotation))
  const result = snapScene([bush, { ...installed, rotation: skew.toArray() }], [])
  assert.equal(result.added, 1)
  assert.ok(samePose(result.parts[1], installed))
  assert.equal(createAssembly(result.parts, result.links).connections.length, 1)
})

test('scene snap moves a joined group together and leaves hidden anchors in place', () => {
  const a = brick('a', [0, 0, 0])
  const b = brick('b', [0, -24, 0])
  const c = brick('c', [1, -50, 0])
  const d = brick('d', [1, -74, 0])
  const parts = [a, b, c, d]
  const assembly = createAssembly(parts, [])
  const links = [...connectAligned(assembly, [b], [a]), ...connectAligned(assembly, [d], [c])]
  const result = snapScene(parts, links)
  assert.equal(result.added, 2)
  assert.equal(result.adjusted, 2)
  assert.deepEqual(result.parts.map(part => part.position), [[0, 0, 0], [0, -24, 0], [0, -48, 0], [0, -72, 0]])
  assert.deepEqual(result.links.slice(0, links.length), links)
  assert.equal(createAssembly(result.parts, result.links).connections.length, 6)

  const hidden = snapScene(parts, links, { hidden: new Set(['d']), fixed: new Set(['a']) })
  assert.equal(hidden.added, 0)
  assert.equal(hidden.adjusted, 0)
})

test('scene snap skips large offsets, large angles, and tied corrective seats', () => {
  const base = brick('base', [0, 0, 0])
  const far = brick('far', [0, -34, 0])
  const angled = { ...brick('angle', [0, -24, 0]), rotation: axisTurn([1, 0, 0], 30).toArray() }
  for (const part of [far, angled]) {
    const result = snapScene([base, part], [])
    assert.equal(result.added, 0)
    assert.equal(result.adjusted, 0)
  }
  const left = brick('left', [-1, 0, 0])
  const right = brick('right', [1, 0, 0])
  const top = brick('top', [0, -25, 0])
  const tied = snapScene([left, right, top], [], { fixed: new Set(['left', 'right']) })
  assert.equal(tied.added, 0)
  assert.equal(tied.adjusted, 0)

  const seated = brick('seated', [0, -24, 0])
  const conflicting = brick('conflicting', [1, -25, 0])
  const crowded = [base, seated, conflicting]
  const assembly = createAssembly(crowded, [])
  const installed = connectAligned(assembly, [seated], [base])
  const occupied = snapScene(crowded, installed)
  assert.equal(occupied.added, 0)
  assert.equal(occupied.adjusted, 0)
})

test('scene snap recovers every existing gearbox joint from unlinked geometry', async () => {
  const file = new URL('../examples/5-plus-r-gearbox.bricklab', import.meta.url)
  const gearbox = JSON.parse(await readFile(file, 'utf8'))
  const result = snapScene(gearbox.parts, [])
  assert.equal(result.added, gearbox.connections.length)
  const key=l=>JSON.stringify([l.shaft.part,l.shaft.port,l.socket.part,l.socket.port])
  assert.deepEqual(result.links.map(key).sort(),gearbox.connections.map(key).sort())
  assert.equal(result.adjusted, 0)
  assert.equal(createAssembly(result.parts, result.links).connections.length, gearbox.connections.length)
})

test('scene snap preserves the dune buggy steering and suspension', () => {
  const result = snapScene(buggy.parts, buggy.connections)
  const connected = createAssembly(result.parts, result.links)
  assert.equal(connected.connections.length, result.links.length)
  assert.equal(rotationMotion('8845-42', result.parts, connected)?.kind, 'linkage')
  assert.equal(rotationMotion('8845-106', result.parts, connected)?.kind, 'suspension')
})

test('nominal Technic pin capture removes a 0.14 LDU axial error without rounding sliding axles', () => {
  const male = portsFor('2780').find(port => port.id === 'shaft')
  const female = portsFor('3700').find(port => port.id === 'bore')
  const axle = portsFor('3705').find(port => port.id === 'shaft')
  assert.equal(preferredPinOffset(male, female, 1, 'start', -20.14), -20)
  assert.equal(preferredPinOffset(male, female, 1, 'start', -20.4), -20.4)
  assert.equal(preferredPinOffset(axle, female, 1, 'start', -20.14), -20.14)
  assert.equal(preferredPinOffset(male, female, 1, 'start', -20), -20)
})

test('scene snap repairs a 0.14 LDU pin-depth error in a rotated frame before inferring the joint', () => {
  const base = { ...brick('base', [17.25, 30, -11]), rotation: axisTurn([0, 1, 0], 37).toArray() }
  const pin = { ...brick('pin', [0, 0, 0]), design: '2780' }
  const male = portsFor(pin.design).find(port => port.id === 'shaft')
  const female = portsFor(base.design).find(port => port.id === 'bore')
  const exact = { ...pin, ...joinedPose(pin, male, base, female, {offset:-20,direction:1,roll:0}) }
  const axis = worldPort(base, female).axis
  const crooked = {...exact,position:new Vector3().fromArray(exact.position).addScaledVector(axis,-.14).toArray()}
  const result = snapScene([base,crooked],[],{fixed:new Set(['base'])})
  assert.equal(result.added,1)
  assert.equal(result.adjusted,1)
  assert.equal(result.parts[0],base)
  assert.ok(samePose(result.parts[1],exact))
  const measured=retainedPlacement(result.parts[1],male,base,female)
  assert.ok(Math.abs(measured.placement.offset+20)<.0001)
  assert.equal(createAssembly(result.parts,result.links).connections.length,1)
  const repeat=snapScene(result.parts,result.links,{fixed:new Set(['base'])})
  assert.equal(repeat.added,0)
  assert.equal(repeat.adjusted,0)
})

test('scene snap repairs a saved single-joint pin seat and respects locked pins', () => {
  const base=brick('base',[0,0,0])
  const pin={...brick('pin',[0,0,0]),design:'2780'}
  const male=portsFor(pin.design).find(port=>port.id==='shaft')
  const female=portsFor(base.design).find(port=>port.id==='bore')
  const exact={...pin,...joinedPose(pin,male,base,female,{offset:-20,direction:1,roll:0})}
  const displaced={...exact,position:new Vector3().fromArray(exact.position).addScaledVector(worldPort(base,female).axis,-.14).toArray()}
  const parts=[base,displaced]
  const links=connectAligned(createAssembly(parts,[]),[displaced],[base])
  assert.equal(links.length,1)
  const result=snapScene(parts,links,{fixed:new Set(['base'])})
  assert.equal(result.added,0)
  assert.equal(result.adjusted,1)
  assert.ok(samePose(result.parts[1],exact))
  assert.equal(createAssembly(result.parts,result.links).connections.length,1)
  assert.ok(Math.abs(result.links[0].placement.offset+20)<.0001)
  assert.equal(snapScene(result.parts,result.links).adjusted,0)
  const locked=snapScene(parts,links,{fixed:new Set(['pin'])})
  assert.equal(locked.adjusted,0)
  assert.equal(locked.parts[1],displaced)
})

const {auditPrecision, connectionKey, independentContactCount, precisionSamePose, portResidual, proposePinRepairs} =
  await import('../src/editor/precision.js')

function pinFrame(){
  const first=brick('first',[0,0,0]),second=brick('second',[0,0,-20])
  const pin={...brick('pin',[0,0,0]),design:'2780'}
  const male=portsFor(pin.design).find(port=>port.id==='shaft')
  const female=portsFor(first.design).find(port=>port.id==='bore')
  const exact={...pin,...joinedPose(pin,male,first,female,{offset:-20,direction:1,roll:0})}
  const parts=[first,second,exact]
  const links=connectAligned(createAssembly(parts,[]),[exact],[first,second])
  assert.equal(links.length,2)
  return {first,second,exact,parts,links,male,female}
}

test('saved pin through two bores recovers lateral and angular errors only if both agree',()=>{
  const {first,second,exact,links,male,female}=pinFrame()
  const displaced={...exact,position:exact.position.map((v,i)=>v+(i===0?.14:0)),
    rotation:axisTurn([0,1,0],.1).multiply(new Quaternion().fromArray(exact.rotation)).toArray()}
  const original=[first,second,displaced]
  const locked=new Set([first.id,second.id])
  const result=snapScene(original,links,{fixed:locked})
  assert.equal(result.adjusted,1)
  assert.equal(result.added,0)
  assert.equal(result.parts[0],first)
  assert.equal(result.parts[1],second)
  assert.equal(createAssembly(result.parts,result.links).connections.length,2)
  for(const socket of [first,second]){
    const link=result.links.find(l=>l.socket.part===socket.id)
    const error=portResidual(result.parts[2],male,socket,female,link.placement)
    assert.ok(error.lateral<=.0001)
    assert.ok(error.angle<=1e-6)
    assert.ok(error.axial<=.0001)
  }
  assert.equal(snapScene(result.parts,result.links,{fixed:locked}).adjusted,0)

  const incompatible={...second,position:[.14,0,-20]}
  const conflict=snapScene([first,incompatible,displaced],links,{fixed:locked})
  assert.equal(conflict.adjusted,0)
  assert.equal(conflict.parts[2],displaced)
})

test('pin repair leaves deliberate partial seating and belts alone',()=>{
  const {first,exact,links,male,female}=pinFrame()
  const link=links.find(l=>l.socket.part===first.id)
  const partial={...exact,...joinedPose(exact,male,first,female,{...link.placement,offset:-20.4,roll:0})}
  const result=proposePinRepairs([first,partial],[{...link,placement:{...link.placement,offset:-20.4}}],[],new Set())
  assert.equal(result.replacements.size,0)
  const drift={...exact,position:new Vector3().fromArray(exact.position).addScaledVector(worldPort(first,female).axis,-.14).toArray()}
  const beltProtected=proposePinRepairs([first,drift],[link],[{a:{part:drift.id},b:{part:first.id}}],new Set())
  assert.equal(beltProtected.replacements.size,0)
  assert.equal(proposePinRepairs([first,drift],[link],[],new Set(),new Set([first.id])).replacements.size,0)
})

test('precision audit measures actual residuals and keeps input records unchanged',()=>{
  const {first,exact,links}=pinFrame()
  const link=links.find(l=>l.socket.part===first.id)
  const drift={...exact,position:[exact.position[0]+.14,...exact.position.slice(1)]}
  const before=JSON.stringify([first,drift,link])
  const report=auditPrecision([first,drift],[link])
  assert.equal(report.checked,1)
  assert.equal(report.issues.length,1)
  assert.ok(Math.abs(report.maxLateral-.14)<1e-9)
  assert.equal(JSON.stringify([first,drift,link]),before)
  assert.equal(auditPrecision([first,exact],[link]).issues.length,0)
  assert.equal(auditPrecision([first,drift],[link],{hidden:new Set([first.id])}).skipped,1)
})

test('independent snap evidence never double-counts a repeated socket or moving port',()=>{
  const edge=(movingPort,fixedPort)=>({movingPort,fixedPort})
  assert.equal(independentContactCount([edge('a','1'),edge('a','1'),edge('b','1')]),1)
  assert.equal(independentContactCount([edge('a','1'),edge('a','2'),edge('b','1')]),2)
  assert.equal(independentContactCount([edge('a','1'),edge('b','1'),edge('c','1')]),1)
})

test('precision pose comparison treats equivalent quaternion signs as identical',()=>{
  const a=brick('a',[0,0,0])
  assert.ok(precisionSamePose(a,{...a,rotation:a.rotation.map(v=>-v)}))
  assert.ok(!precisionSamePose(a,{...a,position:[.00014,0,0]}))
  assert.ok(!precisionSamePose(a,{...a,rotation:axisTurn([0,1,0],.001).toArray()}))
})

test('near-antiparallel axes align without a residual tilt',()=>{
  const {first,exact,male,female,links}=pinFrame()
  const rotated={...exact,rotation:axisTurn([0,1,0],179.99999)
    .multiply(new Quaternion().fromArray(exact.rotation)).toArray()}
  const link=links.find(l=>l.socket.part===first.id)
  const pose={...rotated,...joinedPose(rotated,male,first,female,{...link.placement,roll:0})}
  const error=portResidual(pose,male,first,female,link.placement)
  assert.ok(error.angle<1e-8)
  assert.ok(error.lateral<1e-8)
  assert.ok(error.axial<1e-8)
})

test('repeated rigid transforms and reflections preserve local geometry',async()=>{
  const {movePose,turnPose}=await import('../src/mechanics/linkage.js')
  const {mirrorPose}=await import('../src/editor/placement.js')
  const {first,exact,links}=pinFrame()
  const link=links.find(l=>l.socket.part===first.id)
  const center=new Vector3(17.25,-42.14,8.5),axis=new Vector3(1,2,3).normalize()
  const forward=turnPose(center,axis,.037),back=turnPose(center,axis,-.037)
  let a=first,b=exact
  for(let i=0;i<1000;i++){
    a=movePose(movePose(a,forward),back)
    b=movePose(movePose(b,forward),back)
    a=mirrorPose(mirrorPose(a,0,[17.25,0,0]),0,[17.25,0,0])
    b=mirrorPose(mirrorPose(b,0,[17.25,0,0]),0,[17.25,0,0])
  }
  assert.ok(precisionSamePose(a,first))
  assert.ok(precisionSamePose(b,exact))
  assert.ok(Math.abs(Math.hypot(...b.rotation)-1)<1e-12)
  assert.equal(auditPrecision([a,b],[link]).issues.length,0)
})

const {previewPrecisionRepair,precisionIssueKinds}=await import('../src/editor/precision-inspector.js')

test('precision inspector previews a saved pin correction without mutating or adding links',()=>{
  const {first,exact,links}=pinFrame()
  const link=links.find(l=>l.socket.part===first.id)
  const drift={...exact,position:[exact.position[0]+.14,...exact.position.slice(1)]}
  const parts=[first,drift],saved=[link],snapshot=JSON.stringify({parts,saved})
  const plan=previewPrecisionRepair(parts,saved,{fixed:new Set([first.id])})
  assert.equal(plan.safe,true)
  assert.equal(plan.applicable,true)
  assert.equal(plan.before.issues.length,1)
  assert.deepEqual(precisionIssueKinds(plan.before.issues[0]),['lateral'])
  assert.equal(plan.after.issues.length,0)
  assert.equal(plan.moved.length,1)
  assert.equal(plan.resolved.size,1)
  assert.equal(plan.result.links.length,saved.length)
  assert.equal(plan.result.parts[0],first)
  assert.equal(JSON.stringify({parts,saved}),snapshot)
})

test('precision inspector cannot apply an empty or locked repair plan',()=>{
  const {first,exact,links}=pinFrame()
  const link=links.find(l=>l.socket.part===first.id)
  const drift={...exact,position:[exact.position[0]+.14,...exact.position.slice(1)]}
  const locked=previewPrecisionRepair([first,drift],[link],{fixed:new Set([exact.id])})
  assert.equal(locked.applicable,false)
  assert.equal(locked.moved.length,0)
  assert.equal(locked.after.issues.length,1)
  assert.equal(previewPrecisionRepair([first,exact],[link]).applicable,false)
  assert.equal(previewPrecisionRepair([],[]).applicable,false)
})

test('System repair aligns both studs and quarter-turn orientation without moving the base',()=>{
  const base=brick('base',[0,0,0]),top=brick('top',[0,-24,0])
  const links=connectAligned(createAssembly([base,top],[]),[top],[base])
  assert.equal(links.length,2)
  const drift={...top,position:[.14,-24.02,0],rotation:axisTurn([0,1,0],.1).toArray()}
  const plan=previewPrecisionRepair([base,drift],links,{fixed:new Set([base.id])})
  assert.equal(plan.applicable,true)
  assert.equal(plan.before.issues.length,2)
  assert.ok(plan.before.maxRoll>0)
  assert.equal(plan.after.issues.length,0)
  assert.equal(plan.result.parts[0],base)
  assert.ok(precisionSamePose(plan.result.parts[1],top))
  assert.equal(plan.result.links.length,2)
})

test('ordinary bush repair corrects keyed roll without rounding arbitrary axial depth',()=>{
  const bush={...brick('bush',[0,0,0]),design:'3713'}
  const axle={...brick('axle',[0,0,0]),design:'3705'}
  const male=portsFor(axle.design).find(p=>p.gender==='M')
  const female=portsFor(bush.design).find(p=>p.gender==='F')
  const exact={...axle,...joinedPose(axle,male,bush,female,{offset:-20.14,direction:1,roll:0,keyStep:Math.PI/2})}
  const links=connectAligned(createAssembly([bush,exact],[]),[exact],[bush])
  assert.equal(links.length,1)
  const drift={...exact,rotation:axisTurn(female.axis,.1).multiply(new Quaternion().fromArray(exact.rotation)).toArray()}
  const plan=previewPrecisionRepair([bush,drift],links,{fixed:new Set([bush.id])})
  assert.equal(plan.applicable,true)
  assert.ok(plan.before.maxRoll>0)
  assert.equal(plan.after.issues.length,0)
  assert.ok(Math.abs(plan.result.links[0].placement.offset+20.14)<1e-8)
})

test('sliding axle retains its measured axial position and free rotation during correction',()=>{
  const base=brick('base',[0,0,0]),axle={...brick('axle',[0,0,0]),design:'3705'}
  const male=portsFor(axle.design).find(p=>p.id==='shaft')
  const female=portsFor(base.design).find(p=>p.id==='bore')
  const exact={...axle,...joinedPose(axle,male,base,female,{offset:-20.14,direction:1,roll:.37})}
  const links=connectAligned(createAssembly([base,exact],[]),[exact],[base])
  assert.equal(links.length,1)
  const drift={...exact,position:[exact.position[0]+.14,...exact.position.slice(1)]}
  const plan=previewPrecisionRepair([base,drift],links,{fixed:new Set([base.id])})
  assert.equal(plan.applicable,true)
  assert.equal(plan.after.issues.length,0)
  assert.ok(precisionSamePose(plan.result.parts[1],exact))
  assert.ok(Math.abs(plan.result.links[0].placement.offset+20.14)<1e-8)
  const fit=createAssembly(plan.result.parts,plan.result.links).connections[0].fit
  assert.ok(fit.motion.travel[1]-fit.motion.travel[0]>0)
  assert.equal(fit.motion.rotation,'continuous')
})

test('snap hysteresis retains a nearby target, releases stale depth and prefers supported seats',async()=>{
  const {chooseSnapCandidate}=await import('../src/editor/snap.js')
  const pose={position:[0,0,0],rotation:[0,0,0,1]}
  const a={key:'a',pose,fit:{},distance:10,depth:10,shift:1,contactCount:1}
  const b={...a,key:'b',distance:11,depth:11,shift:1.2}
  assert.equal(chooseSnapCandidate([a,b],b),b)
  assert.equal(chooseSnapCandidate([a,b],b,{cycle:true}).key,a.key)
  const manual=chooseSnapCandidate([a,b],a,{cycle:true})
  assert.equal(chooseSnapCandidate([{...a,contactCount:3},b],manual).key,b.key)
  assert.equal(chooseSnapCandidate([a,{...b,depth:20}],b),a)
  const stronger={...a,contactCount:3}
  assert.equal(chooseSnapCandidate([stronger,b],b),stronger)
  const blocked={key:'b',distance:0,failure:'occupied'}
  assert.equal(chooseSnapCandidate([a,blocked],b),a)
  assert.equal(chooseSnapCandidate([],a),null)
  assert.equal(chooseSnapCandidate([a,b],b,{gizmo:true}),b)
})

test('nominal pin seat lookup distinguishes an exact seat from an unsupported depth',async()=>{
  const {nominalPinSeat,precisionSeatOffset}=await import('../src/editor/placement.js')
  const male=portsFor('2780').find(p=>p.id==='shaft')
  const female=portsFor('3700').find(p=>p.id==='bore')
  assert.equal(nominalPinSeat(male,female,1,'start',-20),-20)
  assert.equal(nominalPinSeat(male,female,1,'start',-20.4),null)
  const stud=portsFor('3700').find(p=>p.id==='stud-left')
  const anti=portsFor('3700').find(p=>p.id==='anti-stud-left')
  assert.equal(precisionSeatOffset(stud,anti,1,'start',.14),0)
})

const {inspectConstraintGraph,inspectRejectedConnections,previewImportRecovery}=await import('../src/editor/precision-recovery.js')

test('import recovery restores original pin links with bounded correction and does not mutate input',()=>{
  const base=brick('base',[0,0,0]),pin={...brick('pin',[0,0,0]),design:'2780'}
  const male=portsFor(pin.design).find(p=>p.id==='shaft'),female=portsFor(base.design).find(p=>p.id==='bore')
  const exact={...pin,...joinedPose(pin,male,base,female,{offset:-20,direction:1,roll:0})}
  const link=connectAligned(createAssembly([base,exact],[]),[exact],[base])[0]
  assert.ok(link)
  const drift={...exact,position:[exact.position[0]+.14,...exact.position.slice(1)]}
  const parts=[base,drift],snapshot=JSON.stringify({parts,link})
  const plan=previewImportRecovery(parts,[],[link],{fixed:new Set([base.id])})
  assert.equal(plan.applicable,true)
  assert.equal(plan.restored,1)
  assert.equal(plan.moved,1)
  assert.equal(plan.result.parts[0],base)
  assert.equal(plan.after.issues.length,0)
  assert.equal(JSON.stringify({parts,link}),snapshot)
  assert.equal(previewImportRecovery(parts,[],[link],{fixed:new Set([base.id,pin.id])}).applicable,false)
  assert.equal(previewImportRecovery([base,exact],[],[link,link]).applicable,false)
  const direct=previewImportRecovery([base,exact],[],[link])
  assert.equal(direct.applicable,true)
  assert.equal(direct.moved,0)
  assert.equal(inspectRejectedConnections(direct.result.parts,direct.result.links,[link])[0].reason,'already-restored')
})

test('import recovery rejects competing occupied ports rather than selecting one record',()=>{
  const base=brick('base',[0,0,0]),pin={...brick('p1',[0,0,0]),design:'2780'}
  const male=portsFor(pin.design).find(p=>p.id==='shaft'),female=portsFor(base.design).find(p=>p.id==='bore')
  const a={...pin,...joinedPose(pin,male,base,female,{offset:-20,direction:1,roll:0})}
  const b={...a,id:'p2'}
  const link=connectAligned(createAssembly([base,a],[]),[a],[base])[0]
  const second={...link,shaft:{...link.shaft,part:b.id}}
  const result=previewImportRecovery([base,a,b],[],[link,second])
  assert.equal(result.applicable,false)
  assert.equal(result.restored,0)
  assert.equal(result.result.links.length,0)
})

test('structural graph distinguishes closed frames from multiple contacts between two parts',()=>{
  const parts=['a','b','c','d'].map(id=>brick(id,[0,0,0]))
  const link=(a,b,n)=>({shaft:{part:a,port:'s'+n},socket:{part:b,port:'f'+n}})
  const links=[link('a','b',1),link('a','b',2),link('b','c',3),link('c','d',4),link('d','a',5)]
  const graph=inspectConstraintGraph(parts,links,{issues:[links[0]]})
  assert.equal(graph.length,1)
  assert.equal(graph[0].loops,1)
  assert.equal(graph[0].redundantContacts,1)
  assert.equal(graph[0].deviations,1)
  assert.equal(inspectConstraintGraph(parts,links.slice(0,2),{issues:[]})[0].loops,0)
})

test('large independent connection graph preserves loop counts without recursive traversal',()=>{
  const parts=Array.from({length:10000},(_,i)=>brick('p'+i,[0,0,i*20]))
  const links=parts.slice(1).map((p,i)=>({shaft:{part:parts[i].id,port:'shaft'},socket:{part:p.id,port:'bore'}}))
  const report=inspectConstraintGraph(parts,links,{issues:[]})
  assert.equal(report.length,1)
  assert.equal(report[0].partIds.length,10000)
  assert.equal(report[0].loops,0)
})

test('unlinked multi-part assembly preserves all valid measured joints before precision correction',()=>{
  const base=brick('base',[0,0,0]),top=brick('top',[0,-24,0])
  const pin={...brick('pin',[0,0,0]),design:'2780'}
  const male=portsFor(pin.design).find(p=>p.id==='shaft')
  const female=portsFor(base.design).find(p=>p.id==='bore')
  const exact={...pin,...joinedPose(pin,male,base,female,{offset:-20,direction:1,roll:0})}
  const partial={...exact,position:new Vector3().fromArray(exact.position).addScaledVector(worldPort(base,female).axis,-.14).toArray()}
  const parts=[base,top,partial]
  const measured=createAssembly(parts,[])
  const links=[...connectAligned(measured,[top],[base]),...connectAligned(measured,[partial],[base])]
  assert.equal(links.length,3)
  const result=snapScene(parts,[])
  assert.equal(result.added,3)
  assert.equal(result.adjusted,0)
  assert.deepEqual(result.parts,parts)
  assert.equal(createAssembly(result.parts,result.links).connections.length,3)
  assert.equal(snapScene(result.parts,result.links,{fixed:new Set(parts.map(p=>p.id))}).adjusted,0)
})

const {previewGeometryAlignment}=await import('../src/editor/precision-practical.js')

test('inspector corrects a rigid subgroup across an erroneous bridge without breaking internal joints',()=>{
  const a=brick('a',[0,0,0]),b=brick('b',[0,-24,0]),c=brick('c',[0,-48,0]),d=brick('d',[0,-72,0])
  const parts=[a,b,c,d]
  const assembly=createAssembly(parts,[])
  const links=[...connectAligned(assembly,[b],[a]),...connectAligned(assembly,[c],[b]),...connectAligned(assembly,[d],[c])]
  assert.equal(links.length,6)
  const drift=[a,b,...[c,d].map(p=>({...p,position:[.14,p.position[1],0]}))]
  const plan=previewPrecisionRepair(drift,links,{fixed:new Set(['a','b'])})
  assert.equal(plan.applicable,true)
  assert.equal(plan.moved.length,2)
  assert.equal(plan.after.issues.length,0)
  assert.ok(plan.result.parts.every((p,i)=>precisionSamePose(p,parts[i])))
  assert.equal(createAssembly(plan.result.parts,plan.result.links).connections.length,6)
  assert.equal(previewPrecisionRepair(drift,links,{fixed:new Set(['a','b','d'])}).applicable,false)
})

test('explicit geometry search discovers unlinked nearby parts in selected scope',()=>{
  const base=brick('base',[0,0,0]),top=brick('top',[.14,-24,0])
  const parts=[base,top]
  const plan=previewGeometryAlignment(parts,[],{selected:['top']})
  assert.equal(plan.applicable,true)
  assert.equal(plan.added,2)
  assert.equal(plan.moved.length,1)
  assert.equal(plan.result.parts[0],base)
  assert.equal(plan.after.issues.length,0)
  assert.equal(createAssembly(plan.result.parts,plan.result.links).connections.length,2)
  assert.deepEqual(top.position,[.14,-24,0])
})

// Reduced, translated connector geometry from the user's EC500 assembly.
// Only these four part poses and four joints are necessary for the regression.
test('EC500 double hybrid-pin connector corrects the actual 0.138142 LDU offset',()=>{
  const q=Math.SQRT1_2
  const parts=[
    {id:'beam',design:'32278',position:[0,0,0],rotation:[q,q,0,0]},
    {id:'pin-a',design:'18651',position:[-20,0,60],rotation:[0,1,0,0]},
    {id:'pin-b',design:'18651',position:[-20,0,20],rotation:[0,1,0,0]},
    {id:'connector',design:'32184',position:[-20.138142392298164,0,40],rotation:[0,q,q,0]}
  ]
  const joint=(part,socket,port,offset,side,roll,keyStep)=>({
    shaft:{part,port:'shadow-6f8e8f323356'},socket:{part:socket,port},
    placement:{offset,direction:1,side,roll,keyStep}
  })
  const links=[
    joint('pin-a','beam','bore-5',0,'end',0,null),
    joint('pin-b','beam','bore-7',0,'end',0,null),
    joint('pin-a','connector','shadow-2b9497b6f819',-20.138142392298164,'start',-Math.PI/2,Math.PI/2),
    joint('pin-b','connector','shadow-4e8b47a2cd87',-20.138142392298164,'start',-Math.PI/2,Math.PI/2)
  ]
  assert.equal(createAssembly(parts,links).connections.length,4)
  const report=auditPrecision(parts,links)
  assert.equal(report.issues.length,2)
  assert.ok(Math.abs(report.maxAxial-.138142392298164)<1e-8)
  const plan=previewPrecisionRepair(parts,links,{fixed:new Set(['beam','pin-a','pin-b'])})
  assert.equal(plan.applicable,true)
  assert.equal(plan.moved.length,1)
  assert.equal(plan.moved[0].id,'connector')
  assert.ok(Math.abs(plan.moved[0].position[0]+20)<1e-8)
  assert.equal(plan.after.issues.length,0)
  assert.equal(createAssembly(plan.result.parts,plan.result.links).connections.length,4)
  assert.equal(previewPrecisionRepair(plan.result.parts,plan.result.links).applicable,false)
})

test('EC500 blind cross-hole captures the hybrid tip but does not round a sliding axle',async()=>{
  const {nominalPinSeat}=await import('../src/editor/placement.js')
  const male=portsFor('18651').find(p=>p.id==='shadow-6f8e8f323356')
  const female=portsFor('42195').find(p=>p.id==='shadow-9cd45c2d45f8')
  const axle=portsFor('3705').find(p=>p.id==='shaft')
  assert.equal(nominalPinSeat(male,female,1,'start',-40.13611785600227),-40)
  assert.equal(nominalPinSeat(axle,female,1,'start',-40.13611785600227),null)
})

test('EC500 connector with a blind cross-hole preserves the opposite sliding axle while seating the hybrid pin',()=>{
  const q=Math.SQRT1_2
  const parts=[
    {id:'pin',design:'18651',position:[0,0,0],rotation:[q,0,-q,0]},
    {id:'beam',design:'32316',position:[0,-20,20],rotation:[q,0,0,q]},
    {id:'bush',design:'3713',position:[0,0,-.06492588933133447],rotation:[1,0,0,0]},
    {id:'connector',design:'42195',position:[0,0,-40.13611785600227],rotation:[1,0,0,0]},
    {id:'axle',design:'32073',position:[0,0,-113.21599922065468],rotation:[q,0,-q,0]}
  ]
  const joint=(part,male,socket,female,offset,direction,side,roll,keyStep)=>({
    shaft:{part,port:male},socket:{part:socket,port:female},
    placement:{offset,direction,side,roll,keyStep}
  })
  const pin='shadow-6f8e8f323356'
  const links=[
    joint('pin',pin,'beam','bore-2',0,1,'end',Math.PI/2,null),
    joint('pin',pin,'bush','bore',40.064925889331334,-1,'end',-Math.PI/2,Math.PI/2),
    joint('pin',pin,'connector','shadow-9cd45c2d45f8',-40.13611785600227,1,'start',Math.PI/2,Math.PI/2),
    joint('axle','shadow-a58c2a9d7718','connector','shadow-09124f8aa584',6.920118635347592,-1,'start',-Math.PI/2,Math.PI/2)
  ]
  assert.equal(createAssembly(parts,links).connections.length,4)
  // The bush currently occupies [20.064925...,40.064925...] along the
  // hybrid shaft. Seating only the connector at [40,60] overlaps it by
  // 0.064925... LDU, so a locked bush must prevent that correction.
  const snapshot=JSON.stringify({parts,links})
  const lockedSupports=new Set(['pin','beam','bush','axle'])
  const cadBlocked=previewCadRepair(parts,links,{fixed:lockedSupports})
  assert.equal(cadBlocked.applicable,false,JSON.stringify(cadBlocked.diagnostics))
  assert.equal(JSON.stringify({parts:cadBlocked.result.parts,links:cadBlocked.result.links}),snapshot)
  const blocked=previewPrecisionRepair(parts,links,{fixed:lockedSupports})
  assert.equal(blocked.applicable,false)
  assert.equal(JSON.stringify({parts:blocked.result.parts,links:blocked.result.links}),snapshot)
  // Move both sockets together, keeping the beam, pin and sliding axle fixed.
  const plan=previewPrecisionRepair(parts,links,{fixed:new Set(['pin','beam','axle'])})
  assert.equal(plan.applicable,true)
  assert.deepEqual(plan.moved.map(p=>p.id).sort(),['bush','connector'])
  assert.ok(Math.abs(plan.result.parts.find(p=>p.id==='connector').position[2]+40)<1e-8)
  assert.ok(Math.abs(plan.result.parts.find(p=>p.id==='bush').position[2])<1e-8)
  assert.equal(JSON.stringify({parts,links}),snapshot)
  assert.equal(plan.after.issues.length,0)
  const corrected=createAssembly(plan.result.parts,plan.result.links)
  assert.equal(corrected.connections.length,4)
  const sliding=corrected.connections.find(l=>l.shaft.part==='axle')
  assert.ok(Math.abs(sliding.fit.placement.offset-links[3].placement.offset)>.13)
  assert.ok(Math.abs(sliding.fit.placement.offset-links[3].placement.offset)<.14)
  assert.ok(sliding.fit.motion.travel[1]-sliding.fit.motion.travel[0]>0)
  assert.ok(!plan.after.issues.some(i=>i.socket.part==='connector'))
})

test('EC500 ten clutch gears align both planes and all four selector guides without losing connections',async()=>{
  const {auditGearRows,previewGearAlignment}=await import('../src/editor/precision-gears.js')
  const fixture=JSON.parse(await readFile(new URL('./fixtures/ec500-clutch-gear-rows.json',import.meta.url),'utf8'))
  const {parts,connections:links}=fixture
  const fixed=new Set(fixture.fixed)
  const snapshot=JSON.stringify(fixture)
  const assembly=createAssembly(parts,links)
  assert.equal(assembly.connections.length,37)
  const before=auditGearRows(parts,links)
  assert.equal(before.issues.length,2)
  assert.deepEqual(before.issues.map(r=>r.partIds.length).sort(),[5,5])
  assert.ok(Math.abs(before.maxSpread-2.042947303049)<1e-7)
  const plan=previewGearAlignment(parts,links,{fixed})
  assert.equal(plan.applicable,true,JSON.stringify(plan.diagnostics))
  assert.equal(plan.resolved,2)
  assert.equal(plan.after.issues.length,0)
  assert.ok(plan.after.maxSpread<.0001)
  assert.equal(createAssembly(plan.result.parts,plan.result.links).connections.length,37)
  assert.equal(JSON.stringify(fixture),snapshot)
  const poses=new Map(plan.result.parts.map(p=>[p.id,p]))
  for(const p of parts){
    const next=poses.get(p.id)
    assert.deepEqual(next.rotation,p.rotation)
    assert.ok(new Vector3().fromArray(next.position).distanceTo(new Vector3().fromArray(p.position))<=3.000001)
    if(fixed.has(p.id))assert.equal(next,p)
  }
  for(const [a,b] of [['p20','p16'],['p21','p17'],['p22','p18'],['p23','p19']]){
    assert.ok(Math.abs(poses.get(a).position[2]-poses.get(b).position[2])<.0001)
    const gears=plan.result.parts.filter(p=>p.design==='18946'&&Math.abs(p.position[0]-poses.get(a).position[0])<.0001)
    assert.equal(gears.length,2)
    for(const g of gears)assert.ok(Math.abs(Math.abs(g.position[2]-poses.get(a).position[2])-40)<.0001)
  }
  const repeat=previewGearAlignment(plan.result.parts,plan.result.links,{fixed})
  assert.equal(repeat.applicable,false)
  const blocked=previewGearAlignment(parts,links,{fixed:new Set(parts.map(p=>p.id))})
  assert.equal(blocked.applicable,false)
  assert.deepEqual(blocked.result.parts,parts)
  const integrated=previewPrecisionRepair(parts,links,{fixed})
  assert.equal(integrated.applicable,true)
  assert.equal(integrated.gearResolved,2)
  assert.equal(integrated.gearAfter.issues.length,0)
})

test('EC500 adjoining frame aligns five pin seats together while preserving all exact neighbours',async()=>{
  const {auditFrameSeats,previewFrameAlignment}=await import('../src/editor/precision-frame.js')
  const fixture=JSON.parse(await readFile(new URL('./fixtures/ec500-frame-supports.json',import.meta.url),'utf8'))
  const {parts,connections:links}=fixture
  const fixed=new Set(fixture.fixed)
  const snapshot=JSON.stringify(fixture)
  assert.equal(createAssembly(parts,links).connections.length,10)
  const before=auditFrameSeats(parts,links)
  assert.equal(before.issues.length,5)
  assert.ok(Math.abs(before.maxError-.103801262194)<1e-8)
  const plan=previewFrameAlignment(parts,links,{fixed})
  assert.equal(plan.applicable,true,JSON.stringify(plan.diagnostics))
  assert.equal(plan.resolved,5)
  assert.equal(plan.after.issues.length,0)
  assert.equal(plan.moved.length,6)
  assert.equal(createAssembly(plan.result.parts,plan.result.links).connections.length,10)
  assert.equal(JSON.stringify(fixture),snapshot)
  for(const [i,p] of parts.entries()){
    const n=plan.result.parts[i]
    assert.deepEqual(n.rotation,p.rotation)
    if(fixed.has(p.id))assert.equal(n,p)
    else{
      assert.ok(Math.abs(n.position[0]-p.position[0])<1e-8)
      assert.ok(Math.abs(n.position[1]-p.position[1])<1e-8)
      assert.ok(Math.abs(n.position[2]-p.position[2]+.103801262194)<1e-8)
    }
  }
  assert.equal(previewFrameAlignment(plan.result.parts,plan.result.links,{fixed}).applicable,false)
  const locked=previewFrameAlignment(parts,links,{fixed:new Set([...fixed,'f0'])})
  assert.equal(locked.applicable,false)
  assert.deepEqual(locked.result.parts,parts)
  const selected=previewFrameAlignment(parts,links,{selected:['f0']})
  assert.equal(selected.applicable,false)
  assert.deepEqual(selected.result.parts,parts)
  const integrated=previewPrecisionRepair(parts,links,{fixed})
  assert.equal(integrated.applicable,true)
  assert.equal(integrated.frameResolved,5)
  assert.equal(integrated.frameAfter.issues.length,0)
  assert.equal(createAssembly(integrated.result.parts,integrated.result.links).connections.length,10)
})

test('one visible-scene action repairs the EC500 frame and preserves original links',async()=>{
  const {connectVisibleScene}=await import('../src/editor/connect-visible-scene.js')
  const fixture=JSON.parse(await readFile(new URL('./fixtures/ec500-frame-supports.json',import.meta.url),'utf8'))
  const {parts,connections:links}=fixture
  const fixed=new Set(fixture.fixed)
  const snapshot=JSON.stringify(fixture)
  const plan=connectVisibleScene(parts,links,{fixed})
  assert.ok(plan.adjusted>=6,JSON.stringify(plan.phases))
  assert.equal(plan.remainingFrame,0)
  assert.ok(links.every(l=>plan.links.some(n=>connectionKey(n)===connectionKey(l))))
  assert.equal(createAssembly(plan.parts,plan.links).connections.length,plan.links.length)
  assert.equal(JSON.stringify(fixture),snapshot)
  for(const p of parts.filter(p=>fixed.has(p.id)))assert.ok(precisionSamePose(plan.parts.find(n=>n.id===p.id),p))
})

test('one visible-scene action aligns both EC500 gear rows',async()=>{
  const {connectVisibleScene}=await import('../src/editor/connect-visible-scene.js')
  const fixture=JSON.parse(await readFile(new URL('./fixtures/ec500-clutch-gear-rows.json',import.meta.url),'utf8'))
  const {parts,connections:links}=fixture
  const plan=connectVisibleScene(parts,links,{fixed:new Set(fixture.fixed)})
  assert.ok(plan.adjusted>0,JSON.stringify(plan.phases))
  assert.equal(plan.remainingRows,0)
  assert.ok(links.every(l=>plan.links.some(n=>connectionKey(n)===connectionKey(l))))
  assert.equal(createAssembly(plan.parts,plan.links).connections.length,plan.links.length)
})

test('one visible-scene action discovers nearby joints, protects hidden parts and is repeatable',async()=>{
  const {connectVisibleScene}=await import('../src/editor/connect-visible-scene.js')
  const base=brick('base',[0,0,0]),top=brick('top',[.14,-24,0]),invisible=brick('hidden',[0,-48,0])
  const parts=[base,top,invisible],hidden=new Set(['hidden']),fixed=new Set(['base'])
  const plan=connectVisibleScene(parts,[],{fixed,hidden})
  assert.equal(plan.added,2)
  assert.equal(plan.adjusted,1)
  assert.equal(plan.parts[0],base)
  assert.equal(plan.parts[2],invisible)
  assert.ok(plan.links.every(l=>l.shaft.part!=='hidden'&&l.socket.part!=='hidden'))
  assert.equal(createAssembly(plan.parts,plan.links).connections.length,2)
  const repeat=connectVisibleScene(plan.parts,plan.links,{fixed,hidden})
  assert.equal(repeat.added,0)
  assert.equal(repeat.adjusted,0)
})

// The new two-tooth catch has the same transverse pivot and fork datum as
// 6641, but a different, blind longitudinal axle opening.
test('51149 recognizes the transverse pivot and the actual blind axle end',async()=>{
  const {candidateOffsets,bottomSeatOffset}=await import('../src/editor/placement.js')
  const {evaluateInsertion}=await import('../src/mechanics/axial.js')
  const {changeoverPivotId}=await import('../src/mechanics/catalog.js')
  const catchPorts=portsFor('51149')
  const pivot=catchPorts.find(p=>p.id===changeoverPivotId)
  const blind=catchPorts.find(p=>p.id==='shadow-bd9238322ea4')
  const shaft=portsFor('32062').find(p=>p.id==='shadow-1fbfd28c8e39')
  assert.deepEqual(pivot.start,[-10,0,-20])
  assert.deepEqual(pivot.axis,[1,0,0])
  assert.deepEqual(pivot.openings,['start','end'])
  assert.deepEqual(blind.start,[0,0,-11])
  assert.deepEqual(blind.openings,['end'])
  assert.equal(blind.role,'blind-key')
  assert.equal(bottomSeatOffset(shaft,blind,1,'end'),0)
  assert.equal(bottomSeatOffset(shaft,blind,-1,'end'),40)
  assert.deepEqual(candidateOffsets(shaft,blind,1,'end',0),[0])
  assert.deepEqual(candidateOffsets(shaft,blind,-1,'end',0),[40])
  assert.equal(evaluateInsertion(shaft,blind,{offset:-2.3506023513681242,direction:1,side:'end'},{seated:true}).ok,false)
  assert.equal(evaluateInsertion(shaft,blind,{offset:0,direction:1,side:'start'},{seated:true}).ok,false)
  assert.equal(evaluateInsertion(shaft,blind,{offset:0,direction:1,side:'end'},{seated:true}).ok,true)
  const lever={...brick('lever',[0,0,0]),design:'51149'}
  const axle={...brick('axle',[0,0,0]),design:'32062'}
  const placement={offset:-10,direction:1,side:'start',roll:0,keyStep:Math.PI/2}
  const installed={...axle,...joinedPose(axle,shaft,lever,pivot,placement)}
  const link={shaft:{part:axle.id,port:shaft.id},socket:{part:lever.id,port:pivot.id},placement}
  assert.equal(createAssembly([lever,installed],[link]).connections.length,1)
  const {nearbyConnections}=await import('../src/editor/snap.js')
  const assembly=createAssembly([lever,axle],[])
  const line=worldPort(axle,shaft)
  for(const [side,direction,offset] of [['start',1,0],['end',-1,40]]){
    const target=line.start.clone().addScaledVector(line.axis,side==='end'?40:0)
    const candidates=nearbyConnections({scene:{pixelDistance:p=>p.distanceTo(target)},assembly,
      parts:[axle],moving:lever,event:{},depth:0,roll:0})
    const mount=candidates.find(p=>p.fit?.ok&&p.socket.port===blind.id)
    assert.ok(mount,'Missing snap at shaft '+side)
    assert.equal(mount.fit.placement.side,'end')
    assert.equal(mount.fit.placement.direction,direction)
    assert.ok(Math.abs(mount.fit.placement.offset-offset)<1e-8)
  }
  const old=portsFor('6641').filter(p=>p.role==='shift-tip')
  assert.equal(old.length,7)
  assert.deepEqual(catchPorts.filter(p=>p.role==='shift-tip'),old)
})

test('EC500 legacy 51149 blind mount is repaired by the single visible-scene action',async()=>{
  const {connectVisibleScene}=await import('../src/editor/connect-visible-scene.js')
  const q=Math.SQRT1_2,drift=2.3506023513681242
  // Real EC500 (4) geometry, translated to the lever origin, without IDs.
  const lever={id:'catch',design:'51149',position:[0,0,0],rotation:[0,q,q,0]}
  const axle={id:'axle',design:'32062',position:[0,9-drift,0],rotation:[.5,.5,-.5,-.5]}
  const coupler={id:'coupler',design:'59443',position:[0,29-drift,0],rotation:[.5,-.5,-.5,-.5]}
  const parts=[lever,axle,coupler]
  const joint=(part,port,offset,side)=>({shaft:{part:'axle',port:'shadow-1fbfd28c8e39'},
    socket:{part,port},placement:{offset,direction:1,side,roll:0,keyStep:Math.PI/2}})
  const existing=joint('coupler','shadow-79d94dfb1259',-20,'start')
  const old=joint('catch','shadow-bd9238322ea4',-drift,'start')
  const snapshot=JSON.stringify(parts)
  assert.equal(createAssembly(parts,[existing,old]).connections.length,1)
  const fixed=new Set(['axle','coupler'])
  const recovery=previewImportRecovery(parts,[existing],[old],{fixed})
  assert.equal(recovery.applicable,true,JSON.stringify(recovery.diagnostics))
  assert.equal(recovery.restored,1)
  assert.equal(recovery.moved,1)
  assert.ok(Math.abs(recovery.result.parts[0].position[1]+drift)<1e-8)
  const restored=recovery.result.links.find(l=>l.socket.part==='catch')
  assert.equal(restored.placement.side,'end')
  assert.ok(Math.abs(restored.placement.offset)<1e-8)
  assert.equal(createAssembly(recovery.result.parts,recovery.result.links).connections.length,2)
  assert.equal(previewImportRecovery(parts,[existing],[old],{fixed:new Set([...fixed,'catch'])}).applicable,false)
  assert.equal(previewImportRecovery(parts,[existing],[old],{fixed,hidden:new Set(['catch'])}).applicable,false)
  assert.equal(previewImportRecovery(parts,[existing],[old,old],{fixed}).applicable,false)
  const plan=connectVisibleScene(parts,[existing],{fixed,rejected:[old]})
  assert.equal(plan.added,1)
  assert.equal(plan.adjusted,1)
  assert.ok(Math.abs(plan.parts[0].position[1]+drift)<1e-8)
  assert.equal(plan.parts[1],axle)
  assert.equal(plan.parts[2],coupler)
  assert.equal(JSON.stringify(parts),snapshot)
  const repeat=connectVisibleScene(plan.parts,plan.links,{fixed,rejected:[old]})
  assert.equal(repeat.added,0)
  assert.equal(repeat.adjusted,0)
})

test('yielding bulk snap produces the same result as the synchronous solver',async()=>{
 const {snapSceneAsync}=await import('../src/editor/scene-snap.js')
 const base=brick('base',[0,0,0]),top=brick('top',[1,-25,0])
 const parts=[base,top],before=JSON.stringify(parts)
 const expected=snapScene(parts,[])
 const actual=await snapSceneAsync(parts,[],{yieldTask:async()=>{}})
 assert.deepEqual(actual,expected)
 assert.equal(JSON.stringify(parts),before)
})
test('bulk snap bounds dense searches without applying partial topology',async()=>{
 const {snapSceneAsync}=await import('../src/editor/scene-snap.js')
 const parts=[brick('a',[0,0,0]),brick('b',[0,-24,0]),brick('c',[0,-48,0])]
 const before=JSON.stringify(parts)
 const result=await snapSceneAsync(parts,[],{maxPairs:0,yieldTask:async()=>{}})
 assert.equal(result.limited,true)
 assert.equal(result.added,0)
 assert.equal(result.adjusted,0)
 assert.deepEqual(result.parts,parts)
 assert.equal(JSON.stringify(parts),before)
})
test('bulk snap stops before modifying anything when its request is cancelled',async()=>{
 const {connectVisibleSceneAsync}=await import('../src/editor/connect-visible-scene.js')
 const parts=[brick('a',[0,0,0]),brick('b',[1,-25,0])]
 const original=JSON.stringify(parts),controller=new AbortController()
 await assert.rejects(connectVisibleSceneAsync(parts,[],{signal:controller.signal,yieldTask:async()=>controller.abort()}),{name:'AbortError'})
 assert.equal(JSON.stringify(parts),original)
 const expected=(await import('../src/editor/connect-visible-scene.js')).connectVisibleScene(parts,[])
 const actual=await connectVisibleSceneAsync(parts,[],{yieldTask:async()=>{}})
 assert.deepEqual(actual,expected)
})
