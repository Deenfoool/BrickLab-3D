import test from 'node:test'
import assert from 'node:assert/strict'
import {createPerformanceInspector,normalizePerformance} from '../src/feedback/performance-inspector.js'
import {createSupportCollector,normalizeSupportReport,validSupportReport} from '../src/feedback/support-diagnostics.js'
test('active frame intervals exclude idle gaps and report actual main-pass counters',()=>{
 let now=10000;const p=createPerformanceInspector({clock:()=>now});const id=p.begin()
 const info={render:{calls:10,triangles:200},memory:{geometries:3,textures:4}}
 for(const time of [0,20,40,1040,1060])p.frame(time,4,info,id,time===1040?340:10)
 p.operation('collision',12,{contact:{kind:'budget'}});p.operation('kinematics',3);p.longTask(55)
 const w=p.snapshot().windows[0]
 assert.equal(w.frames,5);assert.equal(w.intervals,3);assert.equal(w.activeFps,50);assert.equal(w.frameP95Ms,20)
 assert.equal(w.scheduleWait.maxMs,340);assert.equal(w.scheduleWait.avgMs,76);assert.equal(w.graphics.calls,10);assert.equal(w.cpuRender.avgMs,4);assert.equal(w.collisionBudget,1);assert.equal(w.ops.collision.maxMs,12);assert.equal(w.longTasks.count,1)
 p.pause();p.frame(1080,4,info,id);assert.equal(p.snapshot().windows[0].intervals,3)
 p.end(id);p.frame(1100,4,info,id);assert.equal(p.snapshot().windows[0].frames,6)
 now+=65000;assert.equal(p.snapshot(),null)
})
test('new scene, ownership clear and mode changes cannot mix frame intervals',()=>{
 let now=10000;const p=createPerformanceInspector({clock:()=>now,maxWindows:2});const first=p.begin()
 p.frame(10,2,{},first);p.mode('kinematics');p.frame(30,2,{},first)
 assert.equal(p.snapshot().windows[1].intervals,0)
 const next=p.begin();p.frame(40,2,{},first);assert.equal(p.snapshot(),null)
 p.frame(50,2,{},next);p.clear();assert.equal(p.snapshot(),null)
})
test('performance is optional, bounded and excludes extra fields',()=>{
 const p=createPerformanceInspector({clock:()=>10000});p.begin();p.frame(0,2,{})
 const base=createSupportCollector({clock:()=>10000}).snapshot({},'diagnostics-5','editor')
 assert.equal(validSupportReport(base),true)
 const perf=p.snapshot(),report=normalizeSupportReport({...base,performance:perf})
 assert.equal(validSupportReport(report),true)
 assert.equal(validSupportReport({...report,performance:{...perf,secret:'token'}}),false)
 assert.equal(normalizePerformance({version:1,windows:Array(20).fill(perf.windows[0])}).windows.length,12)
})
