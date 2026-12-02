import {createHash,createHmac,randomBytes,timingSafeEqual} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {createTelegramInviteHandler} from './telegram-invite.js'
const hash=s=>createHash('sha256').update(s).digest('hex')
export function bridgeIdentity({method,path,body,headers,key,now=Date.now()/1000}){
 const id=headers['x-bricklab-hub-id'],stamp=headers['x-bricklab-hub-time'],sig=headers['x-bricklab-hub-signature']
 if(!/^[1-9]\d{0,15}$/.test(id??'')||!Number.isSafeInteger(Number(id))||!/^\d{10}$/.test(stamp??'')||Math.abs(now-Number(stamp))>30||!/^[a-f0-9]{64}$/.test(sig??''))return null
 const expected=createHmac('sha256',key).update([method,path,id,stamp,hash(body)].join('\n')).digest()
 return timingSafeEqual(expected,Buffer.from(sig,'hex'))?id:null
}
export function createTelegramHubHandler({store,origin,keyFile='',ownerId='',logger=console}){
 let key=null
 if(keyFile){const raw=readFileSync(keyFile,'utf8').trim();if(!/^[a-f0-9]{64}$/.test(raw))throw Error('Invalid Hub bridge key');key=Buffer.from(raw,'hex')}
 const cookieName=new URL(origin).protocol==='https:'?'__Host-bricklab_session':'bricklab_session'
 const invite=createTelegramInviteHandler({store,origin,logger,groupFile:keyFile?join(dirname(keyFile),'telegram-invite-links.json'):''})
 const routes=new Map([['/api/telegram/support-owner','POST'],['/api/telegram/welcome-group-join','POST'],['/api/telegram/welcome-start','POST'],['/api/telegram/welcome-claim','POST'],['/api/telegram/link','GET'],['/api/telegram/site-notifications','GET'],['/api/telegram/site-notification-preference','POST'],['/api/telegram/code','POST'],['/api/telegram/unlink','POST'],['/api/telegram/site-redeem','POST'],['/api/telegram/hub','GET'],['/api/telegram/avatar','GET'],['/api/telegram/cover','GET'],['/api/telegram/claim','POST'],['/api/telegram/preferences','POST'],['/api/telegram/redeem','POST'],['/api/telegram/promos','GET'],['/api/telegram/promo-create','POST'],['/api/telegram/promo-disable','POST'],['/api/telegram/campaigns','GET'],['/api/telegram/campaign-create','POST'],['/api/telegram/campaign-queue','POST'],['/api/telegram/campaign-cancel','POST'],['/api/telegram/campaign-claim','POST'],['/api/telegram/campaign-finish','POST'],['/api/telegram/campaign-preview','POST'],['/api/telegram/personal-prepare','POST'],['/api/telegram/personal-claim','POST'],['/api/telegram/personal-finish','POST'],['/api/telegram/personal-preferences','POST']])
 function reply(res,status,data){const b=JSON.stringify(data);res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Content-Length':Buffer.byteLength(b)});res.end(b)}
 async function body(req){let size=0;const chunks=[];for await(const c of req.iterator({destroyOnReturn:false})){size+=c.length;if(size>16384){req.resume();throw Error('invalid_body')}chunks.push(c)}return Buffer.concat(chunks)}
 return async(req,res,path)=>{
  if(await invite(req,res,path))return true
  if(!routes.has(path))return false
  try{
   // The site invitation uses only the authenticated web session, not the Telegram bridge.
   if(!key&&path!=='/api/telegram/welcome-claim'){reply(res,503,{error:'hub_disabled'});return true}
   if(req.method!==routes.get(path)){reply(res,405,{error:'method_not_allowed'});return true}
   if(req.url!==path){reply(res,400,{error:'invalid_path'});return true}
   if(['/api/telegram/welcome-claim','/api/telegram/link','/api/telegram/code','/api/telegram/unlink','/api/telegram/site-redeem','/api/telegram/site-notifications','/api/telegram/site-notification-preference'].includes(path)){
    if(req.method==='POST'&&req.headers.origin!==origin){reply(res,403,{error:'invalid_origin'});return true}
    const token=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='))?.slice(cookieName.length+1)
    const user=/^[a-f0-9]{64}$/.test(token||'')&&await store.getSession(hash(token))
    if(!user){reply(res,401,{error:'unauthenticated'});return true}
    if(path.endsWith('/welcome-claim')){
      let input;try{input=JSON.parse((await body(req)).toString('utf8'))}catch{reply(res,400,{error:'invalid_body'});return true}
      if(input?.accountId!==user.id){reply(res,409,{error:'account_changed'});return true}
      reply(res,200,{show:await store.claimTelegramWelcome(user.id)});return true
     }
     if(path.endsWith('/site-notifications'))reply(res,200,await store.workshopNotificationSettings(user.id))
    else if(path.endsWith('/site-notification-preference')){const input=JSON.parse((await body(req)).toString('utf8'));if(typeof input?.push!=='boolean'){reply(res,400,{error:'invalid_preference'});return true}const ok=await store.telegramPersonalPreferences(user.id,input.push);reply(res,ok?200:409,{ok});return true}
    else if(path.endsWith('/link'))reply(res,200,await store.telegramStatus(user.id))
    else if(path.endsWith('/unlink'))reply(res,200,{ok:await store.telegramUnlink(user.id)})
    else if(path.endsWith('/site-redeem')){
     const input=JSON.parse((await body(req)).toString('utf8')),code=input?.code
     if(typeof code!=='string'||!/^[A-Z0-9][A-Z0-9_-]{3,31}$/.test(code)){reply(res,400,{error:'invalid_code'});return true}
     const ok=await store.telegramRedeemPromo(user.id,code);reply(res,ok?200:409,{ok});return true
    }
    else{
     const code=randomBytes(24).toString('base64url')
     const ok=await store.telegramCode(user.id,hash(code))
     reply(res,ok?200:409,ok?{code,expiresIn:600}:{error:'link_unavailable'})
    }
    return true
   }
   const raw=req.method==='POST'?await body(req):Buffer.alloc(0)
   const id=bridgeIdentity({method:req.method,path,body:raw,headers:req.headers,key})
   if(!id){reply(res,403,{error:'unauthorized'});return true}
   if(path==='/api/telegram/support-owner'){
    if(id!==ownerId){reply(res,403,{error:'admin_required'});return true}
    const input=JSON.parse(raw.toString('utf8')),uid=await store.telegramIdentity(id)
    if(!uid||!await store.telegramAdmin(uid)){reply(res,403,{error:'admin_required'});return true}
    if(!['admin_list','admin_thread','admin_reply','admin_resolve','admin_reopen'].includes(input?.action)||input.action!=='admin_list'&&!/^[a-f0-9-]{36}$/.test(input.id||'')||input.action==='admin_reply'&&(typeof input.body!=='string'||!input.body.trim()||input.body.length>2000||!/^[0-9]{1,18}$/.test(input.requestId||''))){reply(res,400,{error:'invalid_input'});return true}
    const data=await store.supportControl(uid,'',input.action,input);reply(res,data?200:409,data??{error:'not_available'});return true
   }
   if(path==='/api/telegram/welcome-group-join'){
    const input=JSON.parse(raw.toString('utf8'));if(!['group_button','group_qr'].includes(input?.source)){reply(res,400,{error:'invalid_source'});return true}
    const identityHash=createHmac('sha256',key).update('welcome-group:'+id).digest('hex')
    reply(res,200,{ok:await store.telegramInviteGroupJoin(identityHash,input.source)});return true
   }
   if(path==='/api/telegram/welcome-start'){
    const input=JSON.parse(raw.toString('utf8'));if(typeof input?.token!=='string'||!/^[a-f0-9]{32}$/.test(input.token)){reply(res,400,{error:'invalid_token'});return true}
    reply(res,200,{ok:await store.telegramInvitePublicEvent(input.token,'bot_start')});return true
   }
   if(path.endsWith('/claim')){
    const input=JSON.parse(raw.toString('utf8'))
    if(typeof input?.code!=='string'||!/^[A-Za-z0-9_-]{32}$/.test(input.code)){reply(res,400,{error:'invalid_code'});return true}
    const ok=await store.telegramClaim(hash(input.code),id)
    reply(res,ok?200:409,ok?{ok:true}:{error:'invalid_or_used_code'});return true
   }
   const uid=await store.telegramIdentity(id)
   if(!uid){reply(res,path.endsWith('/hub')?200:403,{linked:false,error:'link_required'});return true}
   // A signed linked identity is the only selector; no user IDs or image URLs are accepted.
   if(path==='/api/telegram/avatar'||path==='/api/telegram/cover'){
    const image=await store.getMedia(uid,path.endsWith('/avatar')?'avatar':'cover')
    if(!image){reply(res,404,{error:'not_found'});return true}
    const bytes=Buffer.isBuffer(image)?image:Buffer.from(image)
    if(bytes.length<12||bytes.length>524288||bytes.toString('ascii',0,4)!=='RIFF'||bytes.toString('ascii',8,12)!=='WEBP'){reply(res,503,{error:'invalid_media'});return true}
    res.writeHead(200,{'Content-Type':'image/webp','Cache-Control':'private, no-store','Content-Length':bytes.length,'X-Content-Type-Options':'nosniff'});res.end(bytes);return true
   }
   if(['/api/telegram/personal-prepare','/api/telegram/personal-claim','/api/telegram/personal-finish'].includes(path)){
    if(id!==ownerId||!await store.telegramAdmin(uid)){reply(res,403,{error:'admin_required'});return true}
    if(path.endsWith('/personal-prepare')){reply(res,200,{ok:await store.telegramPreparePersonal(uid)});return true}
    if(path.endsWith('/personal-claim')){reply(res,200,{item:await store.telegramPersonalClaim(uid)});return true}
    const input=JSON.parse(raw.toString('utf8'))
    if(typeof input?.attempt!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input.attempt)||!['sent','failed','unknown','retry'].includes(input.result)||!Number.isInteger(input.retry)||input.retry<0||input.retry>3600){reply(res,400,{error:'invalid_result'});return true}
    reply(res,200,{ok:await store.telegramPersonalFinish(uid,input)});return true
   }
   if(path.endsWith('/personal-preferences')){
    const input=JSON.parse(raw.toString('utf8'))
    if(typeof input?.push!=='boolean'){reply(res,400,{error:'invalid_preference'});return true}
    reply(res,200,{ok:await store.telegramPersonalPreferences(uid,input.push)});return true
   }
   if(path==='/api/telegram/campaigns'||path.startsWith('/api/telegram/campaign-')){
    if(id!==ownerId||!await store.telegramAdmin(uid)){reply(res,403,{error:'admin_required'});return true}
    const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
    if(path.endsWith('/campaigns')){reply(res,200,await store.telegramCampaigns(uid));return true}
    const input=JSON.parse(raw.toString('utf8'))
    if(path.endsWith('/campaign-claim')){reply(res,200,{item:await store.telegramCampaignClaim(uid)});return true}
    if(path.endsWith('/campaign-finish')){
     if(typeof input?.attempt!=='string'||!uuid.test(input.attempt)||!['sent','failed','unknown','retry'].includes(input.result)||!Number.isInteger(input.retry)||input.retry<0||input.retry>3600){reply(res,400,{error:'invalid_result'});return true}
     reply(res,200,{ok:await store.telegramCampaignFinish(uid,input)});return true
    }
    if(path.endsWith('/campaign-create')){
     if(!['all','plus','free','new'].includes(input?.audience)||typeof input?.body!=='string'||!input.body.trim()||input.body.length>2500||typeof input.sendAt!=='string'||!Number.isFinite(Date.parse(input.sendAt))){reply(res,400,{error:'invalid_campaign'});return true}
     const campaignId=await store.telegramCampaignCreate(uid,input);reply(res,campaignId?200:409,{id:campaignId});return true
    }
    if(typeof input?.id!=='string'||!uuid.test(input.id)){reply(res,400,{error:'invalid_id'});return true}
    if(path.endsWith('/campaign-preview')){const body=await store.telegramCampaignPreview(uid,input.id);reply(res,body?200:409,body?{body}:{error:'draft_required'});return true}
    const ok=path.endsWith('/campaign-queue')?await store.telegramCampaignQueue(uid,input.id):await store.telegramCampaignCancel(uid,input.id)
    reply(res,ok?200:409,{ok});return true
   }
   if(['/api/telegram/promos','/api/telegram/promo-create','/api/telegram/promo-disable'].includes(path)){
    if(id!==ownerId||!await store.telegramAdmin(uid)){reply(res,403,{error:'admin_required'});return true}
    if(path.endsWith('/promos')){reply(res,200,{items:await store.telegramPromos(uid)});return true}
    const input=JSON.parse(raw.toString('utf8')),code=input?.code
    if(typeof code!=='string'||!/^[A-Z0-9][A-Z0-9_-]{3,31}$/.test(code)){reply(res,400,{error:'invalid_code'});return true}
    if(path.endsWith('/promo-disable')){const ok=await store.telegramDisablePromo(uid,code);reply(res,ok?200:409,{ok});return true}
    if(!Number.isInteger(input.days)||input.days<1||input.days>90||!Number.isInteger(input.maxUses)||input.maxUses<1||input.maxUses>100000||typeof input.expiresAt!=='string'||!Number.isFinite(Date.parse(input.expiresAt))){reply(res,400,{error:'invalid_promo'});return true}
    const ok=await store.telegramCreatePromo(uid,input);reply(res,ok?200:409,{ok});return true
   }
   if(path.endsWith('/redeem')){
    const input=JSON.parse(raw.toString('utf8')),code=input?.code
    if(typeof code!=='string'||!/^[A-Z0-9][A-Z0-9_-]{3,31}$/.test(code)){reply(res,400,{error:'invalid_code'});return true}
    const ok=await store.telegramRedeemPromo(uid,code);reply(res,ok?200:409,{ok});return true
   }
   if(path.endsWith('/preferences')){
    const input=JSON.parse(raw.toString('utf8'))
    if(typeof input?.marketing!=='boolean'){reply(res,400,{error:'invalid_preference'});return true}
    reply(res,200,{ok:await store.telegramMarketing(uid,input.marketing)});return true
   }
   reply(res,200,{linked:true,...await store.telegramDashboard(uid)})
  }catch(e){logger.error('Telegram Hub operation failed:',e.code||e.name);reply(res,503,{error:'hub_unavailable'})}
  return true
 }
}
