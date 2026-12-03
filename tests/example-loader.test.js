import test from 'node:test'
import assert from 'node:assert/strict'
import {loadExampleDocument} from '../src/projects/example-loader.js'

const url=new URL('https://example.test/examples/model.json?v=1')
const document={format:'bricklab-3d',version:1,name:'Example',parts:[],connections:[]}
const body=JSON.stringify(document)
function xhrFactory(send,onAbort=()=>{}){
 return ()=>({
  open(method,target,async){assert.equal(method,'GET');assert.equal(target,url.href);assert.equal(async,true)},
  send(){send(this)},
  abort(){onAbort();this.onabort?.()}
 })
}
test('example uses XHR text and validates document without Fetch',async()=>{
 const stages=[]
 const result=await loadExampleDocument(url,{makeXHR:xhrFactory(r=>{r.status=200;r.responseText=body;r.onload()}),fetcher:()=>{throw Error('Fetch must not be used')},stage:v=>stages.push(v)})
 assert.deepEqual(result,document)
 assert.deepEqual(stages,['xhr','parse','loaded'])
})
test('XHR failure falls back to bounded Fetch',async()=>{
 const stages=[]
 const result=await loadExampleDocument(url,{makeXHR:xhrFactory(r=>r.onerror()),fetcher:async(target,{signal})=>{assert.equal(target,url.href);assert.equal(signal.aborted,false);return {ok:true,text:async()=>body}},stage:v=>stages.push(v)})
 assert.deepEqual(result,document)
 assert.deepEqual(stages,['xhr','fetch-fallback','parse','loaded'])
})
test('stalled XHR is aborted even without an XHR timeout event',async()=>{
 let aborted=0
 const result=await loadExampleDocument(url,{timeout:10,makeXHR:xhrFactory(()=>{},()=>aborted++),fetcher:async()=>({ok:true,text:async()=>body})})
 assert.equal(aborted,1)
 assert.deepEqual(result,document)
})
test('stalled Fetch body is aborted and rejected',async()=>{
 let signal
 await assert.rejects(loadExampleDocument(url,{timeout:10,makeXHR:xhrFactory(r=>r.onerror()),fetcher:async(_,{signal:s})=>{signal=s;return {ok:true,text:()=>new Promise(()=>{})}}}),/Example Fetch deadline/)
 assert.equal(signal.aborted,true)
})
test('invalid document is never accepted',async()=>{
 await assert.rejects(loadExampleDocument(url,{makeXHR:xhrFactory(r=>{r.status=200;r.responseText='{}';r.onload()}),fetcher:()=>{throw Error('unexpected fallback')}}),/Invalid project document/)
})
