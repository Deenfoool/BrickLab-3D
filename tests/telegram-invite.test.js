import test from 'node:test'
import assert from 'node:assert/strict'
import {inviteDestination,createTelegramInviteHandler} from '../server/telegram-invite.js'
import {trackedTelegramUrl,reserveTelegramWelcome} from '../src/menu/telegram-welcome.js'
import {bricklabQR} from '../src/menu/bricklab-qr.js'
import {Readable} from 'node:stream'
const token='a'.repeat(32),origin='https://bricklab-3d.ru'
test('tracked QR is local, encodable, and has a fixed Telegram destination',()=>{
 for(const kind of ['bot','group'])for(const source of ['qr','button']){
  const url=new URL(trackedTelegramUrl(origin,token,kind,source));assert.equal(url.origin,origin);assert.equal(bricklabQR(url.href).length,37)
  assert.match(inviteDestination(kind+'_'+source,token),/^https:\/\/t\.me\//)
 }
 assert.equal(inviteDestination('https://evil.example',token),null);assert.equal(inviteDestination('bot_qr','wrong'),null)
})
test('reservation response must carry an opaque valid token',async()=>{
 assert.deepEqual(await reserveTelegramWelcome('account',async()=>({ok:true,json:async()=>({show:true,token})})),{show:true,token})
 await assert.rejects(reserveTelegramWelcome('account',async()=>({ok:true,json:async()=>({show:true})})))
})
test('redirect is fixed, stats require session, and events require same origin',async()=>{
 let events=0
 const handler=createTelegramInviteHandler({origin,store:{getSession:async()=>({id:'account'}),telegramInvitePublicEvent:async()=>{events++},telegramInviteStats:async()=>null}})
 async function req(path,method='GET',headers={},body={}){
  const request=Readable.from([Buffer.from(JSON.stringify(body))]);request.url=path;request.method=method;request.headers=headers
  let status,h;await handler(request,{writeHead(s,headers){status=s;h=headers},end(){}},path.split('?')[0]);return {status,h}
 }
 assert.equal((await req('/api/telegram/welcome-go?c='+token+'&s=bot_qr')).h.Location,'https://t.me/BrickLabCloudMonitor_bot?start=blw_'+token)
 assert.equal(events,1);assert.equal((await req('/api/telegram/welcome-go?c='+token+'&s=bad')).status,400)
 assert.equal((await req('/api/telegram/welcome-stats')).status,401)
 assert.equal((await req('/api/telegram/welcome-stats','GET',{cookie:'__Host-bricklab_session='+token.repeat(2)})).status,403)
 assert.equal((await req('/api/telegram/welcome-event','POST',{origin:'https://elsewhere.example'})).status,403)
})
