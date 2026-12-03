import test from 'node:test'
import assert from 'node:assert/strict'
import {createRouteNavigation} from '../src/menu/route-navigation.js'

function fixture(){
 let hash='#examples'
 const calls=[],writes=[]
 let nav
 nav=createRouteNavigation({readHash:()=>hash,writeHash:next=>{writes.push(next);hash=next},applyRoute:(before,next)=>{calls.push([before,next]);nav.markRendered(next)}})
 nav.markRendered(hash)
 return {nav,calls,writes,setHash:value=>{hash=value}}
}
test('opens a project without any browser navigation event',()=>{
 const {nav,calls,writes}=fixture()
 assert.equal(nav.open('#project/buggy'),true)
 assert.deepEqual(writes,['#project/buggy'])
 assert.deepEqual(calls,[['#examples','#project/buggy']])
})
test('late hashchange and popstate do not remount an opened project',()=>{
 const {nav,calls}=fixture()
 nav.open('#project/buggy')
 assert.equal(nav.sync(),false)
 assert.equal(nav.sync(),false)
 assert.equal(calls.length,1)
})
test('history back and forward still render distinct routes once',()=>{
 const {nav,calls,setHash}=fixture()
 nav.open('#project/buggy')
 setHash('#examples');assert.equal(nav.sync(),true)
 setHash('#project/buggy');assert.equal(nav.sync(),true)
 assert.equal(nav.sync(),false)
 assert.deepEqual(calls,[['#examples','#project/buggy'],['#project/buggy','#examples'],['#examples','#project/buggy']])
})
test('opening the same project explicitly preserves forced refresh',()=>{
 const {nav,calls,writes}=fixture()
 nav.open('#project/buggy')
 assert.equal(nav.open('#project/buggy'),true)
 assert.equal(calls.length,2)
 assert.equal(writes.length,1)
})
test('a failed render is not marked ready and can be retried',()=>{
 let hash='#examples',attempt=0
 const nav=createRouteNavigation({readHash:()=>hash,writeHash:value=>hash=value,applyRoute:(_,next)=>{if(++attempt===1)throw Error('render failed');nav.markRendered(next)}})
 nav.markRendered(hash)
 assert.throws(()=>nav.open('#project/buggy'),/render failed/)
 assert.equal(nav.sync(),true)
 assert.equal(nav.sync(),false)
})
