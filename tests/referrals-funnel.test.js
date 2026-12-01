import test from 'node:test'
import assert from 'node:assert/strict'
import {validateReferralClaim} from '../server/referrals.js'
import {funnelConfig,validateFunnel,createFunnelHandler} from '../server/funnel.js'
const token='12345678-1234-1234-1234-123456789abc',origin='https://bricklab-3d.ru',path='/api/analytics/funnel'
test('referral acceptance is explicit and versioned',()=>{
 const claim={code:'ABCDEF0123456789',rulesVersion:'a'.repeat(64),acceptRules:true,genuineNewAccount:true}
 assert.equal(validateReferralClaim(claim).code,claim.code)
 assert.throws(()=>validateReferralClaim({...claim,acceptRules:false}))
 assert.throws(()=>validateReferralClaim({...claim,genuineNewAccount:false}))
 assert.throws(()=>validateReferralClaim({...claim,code:'bad'}))
})
test('analytics requires both operator flags and accepts only known events',()=>{
 assert.equal(funnelConfig({}),false)
 assert.equal(funnelConfig({BRICKLAB_FUNNEL_ENABLED:'true'}),false)
 assert.equal(funnelConfig({BRICKLAB_FUNNEL_ENABLED:'true',BRICKLAB_FUNNEL_APPROVED_VERSION:'funnel-v1'}),true)
 const event={token,version:'funnel-v1',action:'event',event:'editor'}
 assert.equal(validateFunnel(event).flag,2)
 assert.equal(validateFunnel({...event,accountId:'private'}),null)
 assert.equal(validateFunnel({...event,event:'unknown'}),null)
})
test('disabled analytics refuses events but permits deletion',async()=>{
 let recorded=0,revoked=0
 const handler=createFunnelHandler({origin,store:{funnelRecord:async()=>recorded++,funnelRevoke:async()=>revoked++}})
 async function send(input){
  let status
  const req={url:path,method:'POST',headers:{origin,'content-type':'application/json'},async *iterator(){yield Buffer.from(JSON.stringify(input))}}
  await handler(req,{writeHead(n){status=n},end(){}},path)
  return status
 }
 assert.equal(await send({token,version:'funnel-v1',action:'event',event:'visit'}),403)
 assert.equal(await send({token,version:'funnel-v1',action:'revoke'}),200)
 assert.equal(recorded,0);assert.equal(revoked,1)
})
