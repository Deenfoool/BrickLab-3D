import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {portsFor,hasConnectors} from '../src/mechanics/catalog.js'
import {evaluateInsertion} from '../src/mechanics/axial.js'
import {parts,sections} from '../src/editor/parts-data.js'

const seated={seated:true}
const key={gender:'F',role:'key',openings:['start','end'],sections:[{shape:'A',radius:6,length:20}]}
const soft={gender:'M',role:'axle',openings:['start','end'],flexible:true,flexTipRanges:[[0,20]],sections:[{shape:'R',radius:4,length:20},{shape:'A',radius:6,length:20}]}

test('supplemented designs have one library entry and a closed local asset graph',async()=>{
 const root=new URL('../assets/ldraw/technic-supplement/',import.meta.url)
 const pack=JSON.parse(await readFile(new URL('supra.json',root),'utf8'))
 const library=sections.find(s=>s.id==='technic')
 const pending=[],seen=new Set()
 for(const id of ['4368','4369','7101']){
  assert.ok(hasConnectors(id))
  assert.equal(library.parts.filter(p=>p.design===id).length,1)
  assert.equal(parts[id].assetPath,'technic-supplement')
  assert.equal(parts[id].pack,'supra')
  assert.match(await readFile(new URL('previews/'+id+'.svg',root),'utf8'),/^<svg/)
  pending.push(id+'.dat')
 }
 while(pending.length){
  const name=pending.pop();if(seen.has(name))continue;seen.add(name)
  assert.equal(typeof pack[name],'string',name)
  for(const row of pack[name].split('\n')){
   const f=row.trim().split(/\s+/)
   if(f[0]!=='1')continue
   const ref=f[14]
   pending.push(ref.startsWith('s/')?'parts/'+ref:ref.startsWith('48/')?'p/'+ref:ref)
  }
 }
 assert.equal(seen.size,Object.keys(pack).length)
})
test('native axle, piston stud, five panel ports and tyre match their datums',()=>{
 const beam=portsFor('7244')
 assert.equal(beam.filter(p=>p.role==='bearing').length,2)
 const axle=beam.find(p=>p.role==='axle')
 assert.deepEqual(axle.start,[10,0,0]);assert.deepEqual(axle.axis,[1,0,0])
 assert.equal(axle.sections[0].length,20)
 assert.equal(portsFor('4369').filter(p=>p.role==='stud').length,1)
 assert.equal(portsFor('7101').filter(p=>p.role==='bearing').length,3)
 assert.equal(portsFor('7101').filter(p=>p.role==='key').length,2)
 const rim=portsFor('56904').find(p=>p.role==='rim-seat')
 const tyre=portsFor('30699').find(p=>p.role==='tyre-seat')
 const fit=evaluateInsertion(rim,tyre,{offset:-2,direction:1},seated)
 assert.ok(fit.ok)
 assert.equal(evaluateInsertion(rim,tyre,{offset:2,direction:1},seated).ok,false)
})
test('skinny flexible tip is a seated non-torque guide, not a generic loose axle',()=>{
 const fit=evaluateInsertion(soft,key,{offset:20,direction:-1},seated)
 assert.ok(fit.ok)
 assert.equal(fit.motion.rotation,'flexible')
 assert.deepEqual(fit.occupancy.shaft,[0,20])
 assert.equal(evaluateInsertion(soft,key,{offset:20,direction:-1}).ok,false)
 assert.equal(evaluateInsertion({...soft,flexible:false},key,{offset:20,direction:-1},seated).ok,false)
 assert.equal(evaluateInsertion(soft,key,{offset:1,direction:-1},seated).ok,false)
 const bearing={...key,role:'bearing',sections:[{shape:'R',radius:8,length:2},{shape:'R',radius:6,length:16},{shape:'R',radius:8,length:2}]}
 assert.equal(evaluateInsertion(soft,bearing,{offset:0,direction:1},seated).motion.rotation,'flexible')
})
test('only the verified carrier pin can be a loose bevel satellite support',()=>{
 const rod={gender:'M',role:'rod',openings:['start','end'],satelliteSupport:true,sections:[{shape:'R',radius:4,length:10}]}
 const bevel={...key,satelliteBore:true,sections:[{shape:'R',radius:9,length:3},{shape:'A',radius:6,length:7}]}
 const fit=evaluateInsertion(rod,bevel,{offset:0,direction:1},seated)
 assert.ok(fit.ok);assert.equal(fit.motion.rotation,'continuous')
 assert.equal(evaluateInsertion({...rod,satelliteSupport:false},bevel,{offset:0,direction:1},seated).ok,false)
 assert.equal(evaluateInsertion(rod,{...bevel,satelliteBore:false},{offset:0,direction:1},seated).ok,false)
})

test('flexible axle tip fits a hollow pin without admitting its thick section',()=>{
 const bore={gender:'F',role:'rod-bore',openings:['start','end'],sections:[{shape:'R',radius:4,length:20}]}
 assert.ok(evaluateInsertion(soft,bore,{offset:0,direction:1},seated).ok)
 assert.equal(evaluateInsertion(soft,bore,{offset:-10,direction:1},seated).ok,false)
 assert.equal(evaluateInsertion({...soft,flexible:false},bore,{offset:0,direction:1},seated).ok,false)
})
test('round plate, hollow brick and steering wheel expose native missing seats',()=>{
 const stud=portsFor('6141').find(p=>p.id==='6141-top-stud')
 const seat=portsFor('3062b').find(p=>p.id==='3062b-bottom-seat')
 assert.ok(stud&&seat)
 assert.ok(evaluateInsertion(stud,seat,{offset:4,direction:-1,side:'end'},seated).ok)
 const wheel=portsFor('2819').find(p=>p.id==='2819-steering-axle')
 assert.equal(wheel.role,'blind-key')
 assert.deepEqual(wheel.openings,['end'])
})
