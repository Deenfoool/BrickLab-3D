import {createHash,randomBytes} from 'node:crypto'
import {readFileSync} from 'node:fs'
export const inviteSources=Object.freeze({bot_button:'bot',group_button:'group',bot_qr:'bot',group_qr:'group'})
const validToken=t=>typeof t==='string'&&/^[a-f0-9]{32}$/.test(t)
export function inviteDestination(source,token){
 if(!Object.hasOwn(inviteSources,source)||!validToken(token))return null
 return inviteSources[source]==='bot'?'https://t.me/BrickLabCloudMonitor_bot?start=blw_'+token:'https://t.me/br1icklab'
}
export function readGroupInviteLinks(file){
 if(!file)return null
 try{
  const d=JSON.parse(readFileSync(file,'utf8'))
  if(d.chat_id!==-1005795239924||!['group_button','group_qr'].every(k=>typeof d[k]==='string'&&/^https:\/\/t\.me\/\+[A-Za-z0-9_-]{10,100}$/.test(d[k]))||d.group_button===d.group_qr)return null
  return {group_button:d.group_button,group_qr:d.group_qr}
 }catch{return null}
}
export function createTelegramInviteHandler({store,origin,logger=console,groupFile=''}){
 const cookieName=new URL(origin).protocol==='https:'?'__Host-bricklab_session':'bricklab_session'
 const routes={'/api/telegram/welcome-reserve':'POST','/api/telegram/welcome-confirm':'POST','/api/telegram/welcome-event':'POST','/api/telegram/welcome-go':'GET','/api/telegram/welcome-stats':'GET'}
 const reply=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer'});res.end(JSON.stringify(data))}
 return async(req,res,path)=>{
  if(!Object.hasOwn(routes,path))return false
  try{
   if(req.method!==routes[path]){reply(res,405,{error:'method_not_allowed'});return true}
   const url=new URL(req.url,origin)
   if(path.endsWith('/welcome-go')){
    const token=url.searchParams.get('c'),source=url.searchParams.get('s'),destination=inviteDestination(source,token)
    if(!destination){reply(res,400,{error:'invalid_invitation'});return true}
    try{if(req.headers['sec-purpose']!=='prefetch'&&req.headers.purpose!=='prefetch')await store.telegramInvitePublicEvent(token,source)}catch(e){logger.error('Telegram invitation event failed:',e.code||e.name)}
    res.writeHead(302,{Location:readGroupInviteLinks(groupFile)?.[source]??destination,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});res.end();return true
   }
   if(req.method==='POST'&&req.headers.origin!==origin){reply(res,403,{error:'invalid_origin'});return true}
   const session=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='))?.slice(cookieName.length+1)
   const user=/^[a-f0-9]{64}$/.test(session||'')&&await store.getSession(createHash('sha256').update(session).digest('hex'))
   if(!user){reply(res,401,{error:'unauthenticated'});return true}
   if(path.endsWith('/welcome-stats')){
    const days=Number(url.searchParams.get('days')||30)
    if(![1,7,30,36500].includes(days)){reply(res,400,{error:'invalid_period'});return true}
    const data=await store.telegramInviteStats(user.id,days);reply(res,data?200:403,data?{...data,groupConfigured:!!readGroupInviteLinks(groupFile)}:{error:'admin_required'});return true
   }
   let input
   try{const chunks=[];let size=0;for await(const chunk of req.iterator({destroyOnReturn:false})){size+=chunk.length;if(size>4096){req.resume();throw Error('size')}chunks.push(chunk)}input=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{reply(res,400,{error:'invalid_body'});return true}
   if(input?.accountId!==user.id){reply(res,409,{error:'account_changed'});return true}
   if(path.endsWith('/welcome-reserve')){
    const token=randomBytes(16).toString('hex'),show=await store.telegramInviteReserve(user.id,token)
    reply(res,200,show?{show,token}:{show:false});return true
   }
   if(!validToken(input.token)){reply(res,400,{error:'invalid_token'});return true}
   if(path.endsWith('/welcome-confirm')){const ok=await store.telegramInviteConfirm(user.id,input.token);reply(res,ok?200:409,{ok});return true}
   if(!['qr_open','close'].includes(input.event)){reply(res,400,{error:'invalid_event'});return true}
   const ok=await store.telegramInviteEvent(user.id,input.token,input.event);reply(res,ok?200:409,{ok});return true
  }catch(e){logger.error('Telegram invitation failed:',e.code||e.name);reply(res,503,{error:'invite_unavailable'});return true}
 }
}
