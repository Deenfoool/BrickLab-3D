import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
registerHooks({resolve(s,c,next){return next(s==='three'?new URL('../vendor/three/build/three.module.min.js',import.meta.url).href:s,c)}})
const {practicalDeviationCount}=await import('../src/editor/connect-visible-scene.js')
test('ordinary assembly ignores import-scale residuals but retains mechanical errors',()=>{
 const issue={directionMatches:true,lateral:.0072,axial:.0047,seatError:.002,angle:.0075*Math.PI/180,rollError:0}
 const report={ports:{unknown:0,issues:[issue]},frame:{issues:[{error:.002}]},gears:{issues:[]}}
 assert.equal(practicalDeviationCount(report),0)
 assert.equal(practicalDeviationCount({...report,ports:{unknown:0,issues:[{...issue,lateral:.1}]}}),1)
 assert.equal(practicalDeviationCount({...report,ports:{unknown:0,issues:[{...issue,directionMatches:false}]}}),1)
})
