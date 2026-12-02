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
