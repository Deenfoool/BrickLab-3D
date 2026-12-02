import test from 'node:test'
import assert from 'node:assert/strict'
import {eligibleTelegramWelcome,claimTelegramWelcome,telegramWelcomeLinks} from '../src/menu/telegram-welcome.js'
const account={signedIn:true,checked:true,busy:false,ownerId:'account-1'}
test('invitation requires an authenticated account and an idle visible shell',()=>{
 assert.equal(eligibleTelegramWelcome(account,true,true,false),true)
 for(const state of [null,{...account,signedIn:false},{...account,checked:false},{...account,busy:true},{...account,ownerId:null}])assert.equal(eligibleTelegramWelcome(state,true,true,false),false)
 assert.equal(eligibleTelegramWelcome(account,false,true,false),false)
 assert.equal(eligibleTelegramWelcome(account,true,false,false),false)
 assert.equal(eligibleTelegramWelcome(account,true,true,true),false)
})
test('claim is a same-origin POST bound to the current account',async()=>{
 for(const show of [true,false])assert.equal(await claimTelegramWelcome(account.ownerId,async(url,options)=>{
  assert.equal(url,'/api/telegram/welcome-claim');assert.equal(options.method,'POST');assert.equal(options.credentials,'same-origin');assert.equal(options.cache,'no-store')
  assert.deepEqual(JSON.parse(options.body),{accountId:account.ownerId});return {ok:true,json:async()=>({show})}
 }),show)
 await assert.rejects(claimTelegramWelcome(account.ownerId,async()=>({ok:false})))
 await assert.rejects(claimTelegramWelcome(account.ownerId,async()=>({ok:true,json:async()=>({show:'true'})})))
})
test('official bot and group destinations',()=>{
 assert.equal(telegramWelcomeLinks.bot,'https://t.me/BrickLabCloudMonitor_bot')
 assert.equal(telegramWelcomeLinks.group,'https://t.me/br1icklab')
})

test('server invitation claim rejects cross-origin, guest and mismatched account requests',async()=>{
 const {createTelegramHubHandler}=await import('../server/telegram-hub.js')
 const {Readable}=await import('node:stream')
 const origin='https://bricklab.example',token='a'.repeat(64),path='/api/telegram/welcome-claim'
 let calls=0
 const handler=createTelegramHubHandler({origin,store:{
  getSession:async()=>({id:account.ownerId}),
  claimTelegramWelcome:async id=>{assert.equal(id,account.ownerId);return ++calls===1}
 }})
 async function request({site=origin,cookie=true,id=account.ownerId,method='POST'}={}){
  const req=Readable.from([Buffer.from(JSON.stringify({accountId:id}))]);req.url=path;req.method=method
  req.headers={origin:site,...(cookie?{cookie:'__Host-bricklab_session='+token}:{})}
  let status,body
  const res={writeHead(code){status=code},end(bytes){body=JSON.parse(bytes)}}
  assert.equal(await handler(req,res,path),true)
  return {status,body}
 }
 assert.equal((await request({method:'GET'})).status,405)
 assert.equal((await request({site:'https://other.example'})).status,403)
 assert.equal((await request({cookie:false})).status,401)
 assert.equal((await request({id:'another-account'})).status,409)
 assert.equal(calls,0)
 assert.deepEqual(await request(),{status:200,body:{show:true}})
 assert.deepEqual(await request(),{status:200,body:{show:false}})
})
