import test from 'node:test'
import assert from 'node:assert/strict'
import {withDeadline,optionalStartup} from '../src/compat/deadline.js'
test('optional startup never waits indefinitely for a map',async()=>{
 assert.equal(await optionalStartup(()=>new Promise(()=>{}),10),false)
})
test('optional startup tolerates offline and parse errors',async()=>{
 assert.equal(await optionalStartup(()=>{throw Error('offline')},100),false)
 assert.equal(await optionalStartup(async()=>42,100),true)
})
test('deadline aborts once and late completion does not change result',async()=>{
 let aborted=0,finish
 const task=()=>new Promise(resolve=>{finish=resolve})
 await assert.rejects(withDeadline(task,10,{onTimeout:()=>aborted++,message:'expired'}),/expired/)
 finish(42)
 assert.equal(aborted,1)
 assert.equal(await withDeadline(()=>7,100),7)
})
