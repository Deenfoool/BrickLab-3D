import test from 'node:test'
import assert from 'node:assert/strict'
import {startStartup} from '../src/menu/startup.js'
function checkImmediate(options){
 const root={hidden:false,dataset:{phase:'download'}},shell={inert:true},editor={inert:true}
 const never=new Promise(()=>{})
 let ready=0
 const result=startStartup(root,'ru',[shell,editor],()=>{
  assert.equal(root.hidden,true)
  assert.equal(root.dataset.phase,'ready')
  assert.equal(shell.inert,false)
  assert.equal(editor.inert,false)
  // An editor on a deep link owns its own loading state.
  editor.inert=true
  return never
 },()=>ready++,options)
 assert.equal(result,never)
 assert.equal(ready,1)
 assert.equal(root.hidden,true)
 assert.equal(editor.inert,true)
}
test('direct routes unlock synchronously without waiting for render or map',()=>checkImmediate({home:false,media:()=>({matches:false})}))
test('reduced motion bypasses the decorative intro',()=>checkImmediate({home:true,media:q=>({matches:q.includes('reduced-motion')})}))
test('touch devices bypass the decorative intro',()=>checkImmediate({home:true,media:q=>({matches:q.includes('pointer')})}))
test('narrow desktop viewports also bypass the decorative intro',()=>checkImmediate({home:true,media:q=>({matches:q.includes('max-width')})}))
