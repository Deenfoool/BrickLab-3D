import test from 'node:test'
import assert from 'node:assert/strict'
import {normalizeScenario,replayNodes,orderByNodes,directorFrame,nodeCompletion,resolveShots,sampleShot,autoShots} from '../src/timelapse/director.js'
const parts=Array.from({length:2833},(_,i)=>({id:String(i)}))
const doc={parts,sceneLayers:{groups:[{id:'rear',name:'Rear axle',partIds:['12','13','2820']},{id:'engine',name:'Engine',partIds:['200','201','202']}]}}
const nodes=replayNodes(doc,parts),targets=new Set(nodes.map(n=>n.id))
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' != '+b)
test('held camera cue follows actual node completion after changing assembly order',()=>{
 const s=normalizeScenario({duration:60,order:['group:rear'],keyframes:[{time:0,target:'all'},{time:1,target:'group:rear',untilBuilt:true},{time:2,target:'all'}]},targets)
 const ordered=orderByNodes(parts,nodes,s.order)
 assert.deepEqual(ordered.slice(0,3).map(p=>p.id),['12','13','2820'])
 assert.equal(new Set(ordered.map(p=>p.id)).size,parts.length)
 const finish=nodeCompletion(nodes,ordered,s),resolved=resolveShots(s,finish)
 assert.ok(resolved[1].end>=finish.get('group:rear'))
 assert.ok(resolved[2].time>=resolved[1].end)
 const slow=normalizeScenario({...s,order:[]},targets),late=resolveShots(slow,nodeCompletion(nodes,parts,slow))
 assert.ok(late[2].time>45)
 const during=sampleShot(late[1].end-.01,late);assert.equal(during.from.target,'group:rear');near(during.blend,0)
})
test('speed curve never reverses assembly and final hold lands all 2833 parts',()=>{
 const s=normalizeScenario({duration:60,hold:8,speed:[{time:.2,progress:.1},{time:.6,progress:.1},{time:.8,progress:.7}]},targets)
 let last=0
 for(let i=0;i<=600;i++){const f=directorFrame(i/10,s,parts.length);assert.ok(f.completed>=last);assert.ok(f.completed<=f.started);last=f.completed}
 const f=directorFrame(52,s,parts.length);assert.equal(f.completed,2833);assert.equal(f.offset(2832),0)
 assert.equal(directorFrame(60,s,parts.length).done,true)
})
test('camera zoom, light, pan, depth and orbit interpolate continuously',()=>{
 const s=normalizeScenario({duration:60,keyframes:[{time:0,azimuth:0,zoom:1,light:1,depth:0},{time:20,azimuth:90,zoom:2,light:2,depth:1,panX:1,transition:'linear',orbit:80}]},targets)
 const shots=resolveShots(s,new Map())
 const a=sampleShot(10,shots);near(a.azimuth,45);near(a.zoom,1.5);near(a.light,1.5);near(a.depth,.5);near(a.panX,.5)
 near(sampleShot(20,shots).azimuth,90);near(sampleShot(40,shots).azimuth,130);near(sampleShot(60,shots).azimuth,170)
})
test('cut transitions retain the previous shot until the exact key',()=>{
 const s=normalizeScenario({keyframes:[{time:0,azimuth:0},{time:10,azimuth:90,transition:'cut'}]},targets)
 const shots=resolveShots(s,new Map());near(sampleShot(9.999,shots).azimuth,0);near(sampleShot(10,shots).azimuth,90)
})
test('malformed scenarios are bounded and automatic direction produces valid shots',()=>{
 const s=normalizeScenario({duration:1000,hold:99,aspect:'invalid',fps:1000,keyframes:[{time:0,target:'unknown',zoom:-1,depth:100,light:Infinity}],speed:[{time:.3,progress:.9},{time:.5,progress:.1}]},targets)
 assert.equal(s.duration,120);assert.equal(s.hold,48);assert.equal(s.keyframes[0].target,'all');assert.equal(s.keyframes[0].zoom,.35);assert.equal(s.keyframes[0].depth,1);assert.equal(s.fps,30);assert.equal(s.aspect,'9:16');near(s.speed[1].progress,s.speed[2].progress)
 const automatic=normalizeScenario({duration:60,keyframes:autoShots(nodes,nodeCompletion(nodes,parts,s),60)},targets);assert.equal(automatic.keyframes[0].time,0);assert.ok(automatic.keyframes.every(k=>targets.has(k.target)&&k.time<=60))
})
