import test from 'node:test'
import assert from 'node:assert/strict'
import {createCrashRecovery,recoveryKey,normalizeRecovery} from '../src/feedback/crash-recovery.js'
import {createSupportCollector,normalizeSupportReport,validSupportReport} from '../src/feedback/support-diagnostics.js'
function fixture(){const data=new Map([['projects','private']]);let now=10000;const storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};return {data,advance:n=>now+=n,clock:()=>now,make:()=>createCrashRecovery({storage,clock:()=>now})}}
test('normal pagehide is not an interrupted session; missing exit is only evidence',()=>{
 const f=fixture(),a=f.make();a.loading();a.pageHide();assert.equal(f.make().snapshot(),null)
 const b=f.make();b.loading();const c=f.make();assert.equal(c.snapshot().previous.phase,'loading');assert.equal(c.snapshot().previous.clean,false)
 assert.equal(f.data.get('projects'),'private');c.dismiss();assert.equal(c.snapshot(),null)
})
test('explicit issue survives clean exit, expires and clears on account change',()=>{
 const f=fixture(),a=f.make();a.loading();a.fail(true);a.pageHide();const b=f.make()
 assert.equal(b.snapshot().previous.issue,'mount-timeout');assert.equal(b.snapshot().previous.clean,true)
 b.loading();b.ready();b.stall(1500);b.stall(2000);assert.equal(b.snapshot().current.ms,1500)
 b.setSafeMode(true);assert.equal(b.safeMode,true);b.clear();assert.equal(b.snapshot(),null);assert.equal(b.safeMode,false)
 assert.equal(f.data.has(recoveryKey),false);b.loading();f.advance(1800001);assert.equal(f.make().snapshot(),null)
})
test('WebGL restoration clears unresolved context loss and storage failures do not block recovery',()=>{
 const f=fixture(),a=f.make();a.loading();a.ready();a.lost();assert.equal(a.snapshot().current.phase,'webgl-lost')
 a.restored();assert.equal(a.snapshot().current.issue,null);a.leave();assert.equal(a.snapshot(),null)
 const b=createCrashRecovery({storage:{getItem(){throw Error()},setItem(){throw Error()},removeItem(){throw Error()}},clock:()=>1000});b.loading();b.ready();assert.equal(b.snapshot().current.phase,'ready')
})
test('recovery is optional and its schema strips arbitrary fields',()=>{
 const f=fixture(),a=f.make();a.loading()
 const base=createSupportCollector({clock:f.clock}).snapshot({},'diagnostics-6','editor')
 const recovery=a.snapshot(),report=normalizeSupportReport({...base,recovery})
 assert.equal(validSupportReport(base),true);assert.equal(validSupportReport(report),true)
 assert.equal(validSupportReport({...report,recovery:{...recovery,project:'secret'}}),false)
 assert.equal(normalizeRecovery(recovery,2000000).current,null)
})
