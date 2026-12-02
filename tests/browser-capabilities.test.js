import test from 'node:test'
import assert from 'node:assert/strict'
import {graphicsProfile,browserCapabilities,observeSize} from '../src/compat/browser.js'
test('auto quality respects device constraints and manual selection',()=>{
 const win={navigator:{deviceMemory:4,hardwareConcurrency:8},devicePixelRatio:3,matchMedia:()=>({matches:true})}
 assert.deepEqual(graphicsProfile('auto',win),{quality:'low',antialias:false,pixelRatio:.75})
 assert.deepEqual(graphicsProfile('high',win),{quality:'high',antialias:true,pixelRatio:1.75})
 assert.equal(graphicsProfile('auto',{navigator:{hardwareConcurrency:8},matchMedia:()=>({matches:true})}).quality,'balanced')
 assert.equal(graphicsProfile('auto',{}).quality,'high')
})
test('diagnostics distinguish unknown WebGL from unsupported without collecting device identifiers',()=>{
 assert.equal(browserCapabilities({}).webgl2,null)
 assert.equal(browserCapabilities({document:{querySelector:()=>null,createElement:()=>({getContext:()=>null})}}).webgl2,false)
})
test('resize fallback schedules initial layout and unregisters when disposed',async()=>{
 let callback,calls=0
 const win={addEventListener:(name,fn)=>{assert.equal(name,'resize');callback=fn},removeEventListener:(name,fn)=>{assert.equal(fn,callback)}}
 const observer=observeSize({},()=>calls++,win)
 await Promise.resolve()
 assert.equal(calls,1);callback();assert.equal(calls,2);observer.disconnect();callback();assert.equal(calls,2)
})
