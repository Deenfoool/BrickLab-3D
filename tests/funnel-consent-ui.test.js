import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
const source=readFileSync(new URL('../src/menu/funnel-client.js',import.meta.url),'utf8').replace(/\bexport\s+(?=(?:async\s+)?function)/g,'')
function fixture({stored=null,enabled=true}={}){
 const calls=[]
 const node=()=>({isConnected:true,children:[],append(...items){this.children.push(...items)},replaceChildren(...items){this.children=items}})
 const document={documentElement:{lang:'ru'},createElement:node}
 const sessionStorage={getItem:()=>stored,setItem:(_,v)=>{stored=v},removeItem:()=>{stored=null}}
 const fetch=async(url,options)=>{if(url.endsWith('/config'))return {ok:true,json:async()=>({enabled,version:'funnel-v1'})};calls.push(JSON.parse(options.body));return {ok:true}}
 const crypto={randomUUID:()=> '12345678-1234-1234-1234-123456789abc'}
 const api=runInNewContext(source+'\n;({mountFunnelConsent,recordFunnel})',{document,sessionStorage,fetch,crypto})
 return {api,calls,node,get stored(){return stored}}
}
async function mount(f){
 const popup=f.node(),settings=f.node()
 await f.api.mountFunnelConsent(popup,()=> 'ru',{popup:true})
 await f.api.mountFunnelConsent(settings,()=> 'ru')
 return {popup,settings}
}
test('funnel consent popup closes after refusal without sending events',async()=>{
 const f=fixture(),{popup,settings}=await mount(f)
 assert.equal(popup.hidden,false)
 await popup.children[3].children[1].onclick()
 assert.equal(popup.hidden,true)
 assert.equal(settings.hidden,false)
 assert.equal(JSON.parse(f.stored).choice,'no')
 assert.equal(await f.api.recordFunnel('editor'),false)
 assert.equal(f.calls.length,0)
})
test('funnel acceptance closes popup and remains revocable from settings',async()=>{
 const f=fixture(),{popup,settings}=await mount(f)
 popup.children[3].children[0].onclick()
 assert.equal(popup.hidden,true)
 assert.equal(JSON.parse(f.stored).choice,'yes')
 await f.api.recordFunnel('editor')
 assert.equal(f.calls.some(x=>x.event==='editor'),true)
 await settings.children[3].children[1].onclick()
 assert.equal(JSON.parse(f.stored).choice,'no')
 assert.equal(f.calls.some(x=>x.action==='revoke'),true)
 assert.equal(await f.api.recordFunnel('save'),false)
})
test('saved refusal and disabled analytics do not show popup',async()=>{
 for(const options of [{stored:'{"choice":"no"}'},{enabled:false}]){
  const f=fixture(options),{popup}=await mount(f)
  assert.equal(popup.hidden,true)
  assert.equal(f.calls.length,0)
 }
})
