import { buildDiagnosticRegistry, registryPeriods } from './diagnostic-registry.js'
import { diagnosticFilename, diagnosticLimit, validSupportReport } from '../src/feedback/support-diagnostics.js'
import {createHash,randomBytes} from 'node:crypto'
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
const token=/^[a-f0-9]{64}$/
const hash=s=>createHash('sha256').update(s).digest('hex')
const categories=new Set(['editor','account','payment','other'])
const text=(v,max)=>typeof v==='string'&&v.trim().length>0&&v.trim().length<=max&&!/[\u0000\ud800-\udfff]/u.test(v)
const routes=new Map([
 ['/api/control/presence','POST'],['/api/control/live','GET'],['/api/control/support','POST'],
 ['/api/control/admin','POST'],['/api/control/announcements','POST']
])
export function validateSupportAttachment(d){
 if(typeof d.name!=='string'||d.name.length<1||d.name.length>120||/[\\/\u0000-\u001f\u007f]/.test(d.name)||typeof d.data!=='string'||d.data.length>2796204||d.data.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(d.data))return false
 const bytes=Buffer.from(d.data,'base64');if(bytes.length<1||bytes.length>2097152||bytes.toString('base64')!==d.data)return false
 if(d.mime==='image/png')return bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))
 if(d.mime==='image/jpeg')return bytes.subarray(0,3).equals(Buffer.from('ffd8ff','hex'))
 if(d.mime==='image/webp')return bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'
 if(d.name===diagnosticFilename){if(d.mime!=='application/json'||d.consent!==true||bytes.length>diagnosticLimit)return false;try{return validSupportReport(JSON.parse(bytes.toString('utf8')))}catch{return false}}
 if(d.mime==='application/json'&&/\.(bricklab|json)$/i.test(d.name)){try{const x=JSON.parse(bytes.toString('utf8'));return x?.format==='bricklab-3d'&&x.version===1&&typeof x.name==='string'&&Array.isArray(x.parts)&&Array.isArray(x.connections)}catch{return false}}
 return false
}
export function crmFilters(d){
 const result={q:typeof d.q==='string'?d.q.trim():'',offset:d.offset??0,limit:d.limit??30}
 if(d.q!==undefined&&typeof d.q!=='string'||result.q.length>100||/[\u0000-\u001f\u007f]/.test(result.q)||!Number.isInteger(result.offset)||result.offset<0||result.offset>100000||![20,30,50].includes(result.limit))return null
 const allowed={status:['all','active','blocked','deletion','admin'],plan:['all','plus','free'],presence:['all','online','offline'],verification:['all','verified','unverified'],telegram:['all','linked','unlinked'],sort:['newest','oldest','name','activity','projects']}
 for(const [key,values] of Object.entries(allowed)){const value=d[key]??values[0];if(!values.includes(value))return null;result[key]=value}
 return result
}
export function createPresence({clock=Date.now,max=20000}={}){
 const active=new Map(),history=new Map()
 const prune=()=>{const now=clock();for(const [k,v] of active)if(now-v.at>=90000)active.delete(k);for(const k of history.keys())if(k<Math.floor(now/300000)*300000-86400000)history.delete(k)}
 function snapshot(){prune();const d={online:active.size,registered:0,guests:0,editor:0,sets:0,kinematics:0};for(const v of active.values()){d[v.uid?'registered':'guests']++;if(v.area==='editor'||v.area==='kinematics')d.editor++;if(v.area==='sets')d.sets++;if(v.area==='kinematics')d.kinematics++}return d}
 return {beat(key,uid,area,guestKey){
  prune();if(uid&&guestKey)active.delete(guestKey)
  if(active.has(key)||active.size<max)active.set(key,{uid,area,at:clock()})
  const d=snapshot(),bucket=Math.floor(clock()/300000)*300000;history.set(bucket,Math.max(history.get(bucket)||0,d.online));return d
 },snapshot,onlineIds(){prune();return [...new Set([...active.values()].map(v=>v.uid).filter(Boolean))]},users(ids){prune();const seen=new Set([...active.values()].map(v=>v.uid).filter(Boolean));return ids.filter(id=>seen.has(id))},history(){prune();return [...history].sort((a,b)=>a[0]-b[0]).map(([at,online])=>({at,online}))}}
}
export function createControlCenterHandler({store,origin,presence=createPresence(),logger=console,clock=Date.now}){
 const secure=new URL(origin).protocol==='https:',sessionName=secure?'__Host-bricklab_session':'bricklab_session',guestName=secure?'__Host-bricklab_support':'bricklab_support',limits=new Map()
 const cookie=(req,name)=>(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='))?.slice(name.length+1)
 function rate(k,max,window){const now=clock();let old=limits.get(k);if(old&&old.until>now){if(old.count>=max)return false;old.count++;return true}if(limits.size>=20000){for(const [id,v] of limits)if(v.until<=now)limits.delete(id);if(limits.size>=20000)return false}limits.set(k,{count:1,until:now+window});return true}
 const reply=(res,status,data,setCookie)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...(setCookie?{'Set-Cookie':setCookie}:{})});res.end(JSON.stringify(data))}
 async function read(req,limit=12288){if(req.headers['content-type']?.split(';')[0]!=='application/json')throw Error('invalid_body');let size=0;const chunks=[];for await(const c of req.iterator({destroyOnReturn:false})){size+=c.length;if(size>limit){req.resume();throw Error('invalid_body')}chunks.push(c)}const d=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!d||typeof d!=='object'||Array.isArray(d))throw Error('invalid_body');return d}
 return async(req,res,path)=>{
  if(!routes.has(path))return false
  let setCookie
  try{
   if(req.method!==routes.get(path)){reply(res,405,{error:'method_not_allowed'});return true}
   if(req.method==='POST'&&req.headers.origin!==origin){reply(res,403,{error:'invalid_origin'});return true}
   if(path==='/api/control/live'){reply(res,200,presence.snapshot());return true}
   const d=await read(req,path.endsWith('/support')?2810000:12288),rawSession=cookie(req,sessionName),user=token.test(rawSession||'')?await store.getSession(hash(rawSession)):null
   let guest=cookie(req,guestName)
   if(!token.test(guest||'')){
    guest=randomBytes(32).toString('hex')
    setCookie=guestName+'='+guest+'; Path=/; HttpOnly; SameSite=Lax; Max-Age=7776000'+(secure?'; Secure':'')
   }
   const guestHash=hash(guest),uid=user?.id??'',key=uid?'u:'+uid:'g:'+guestHash
   const ip=req.socket?.remoteAddress||'unknown'
   if(!rate('global:'+path,600,60000)||(!uid&&!rate('ip:'+path+':'+ip,180,60000))||!rate(path+key, path.endsWith('/presence')?8:60,60000)){reply(res,429,{error:'rate_limit'},setCookie);return true}
   let result
   if(path.endsWith('/presence')){
    const area=['home','editor','sets','kinematics','other'].includes(d.area)?d.area:'other'
    const ua=req.headers['user-agent']||''
    const human=ua&&!/bot|spider|crawler|headless|curl|wget/i.test(ua)
    result=human?presence.beat(key,uid,area,'g:'+guestHash):presence.snapshot()
    if(human&&uid&&store.controlSeen){try{await store.controlSeen(uid)}catch(e){logger.error('CRM last seen unavailable:',e.code||e.name)}}
   }else if(path.endsWith('/support')){
    if(!['list','create','thread','send','rating','visitor_resolve','visitor_reopen','attach','download'].includes(d.action)){reply(res,400,{error:'invalid_action'},setCookie);return true}
    if(d.action==='create'&&(!categories.has(d.category)||!text(d.body,2000)||!['ru','en'].includes(d.language))||['thread','send','rating','visitor_resolve','visitor_reopen','attach','download'].includes(d.action)&&!uuid.test(d.id||'')||d.action==='attach'&&(!validateSupportAttachment(d)||!['ru','en'].includes(d.language))||d.action==='download'&&!uuid.test(d.attachmentId||'')||d.action==='send'&&!text(d.body,2000)||d.action==='rating'&&(!Number.isInteger(d.rating)||d.rating<1||d.rating>5)){reply(res,400,{error:'invalid_input'},setCookie);return true}
    if(d.action==='attach'&&!rate('upload:'+key,3,60000)){reply(res,429,{error:'rate_limit'},setCookie);return true}
    result=await store.supportControl(uid,guestHash,d.action,d)
   }else if(path.endsWith('/announcements')){
    if(!user){reply(res,401,{error:'unauthenticated'});return true}
    if(!['list','read'].includes(d.action)||d.action==='read'&&!/^\d{1,18}$/.test(d.id||'')){reply(res,400,{error:'invalid_input'});return true}
    result=await store.controlAnnouncement(uid,d.action,d)
   }else{
    if(user?.admin!==true){reply(res,user?403:401,{error:'admin_required'});return true}
    const a=d.action
    if(a==='presence'){result={...presence.snapshot(),history:presence.history()}}
    else if(a==='diagnostic_registry'){
     if(!registryPeriods.includes(d.days)){reply(res,400,{error:'invalid_input'},setCookie);return true}
     if(!rate('diagnostic-registry:'+key,6,60000)){reply(res,429,{error:'rate_limit'},setCookie);return true}
     result=buildDiagnosticRegistry(await store.controlDiagnosticReports(uid,d.days),d.days)
    }
    else if(a==='crm_list'){const filters=crmFilters(d);if(!filters){reply(res,400,{error:'invalid_input'});return true}result=await store.controlCrmList(uid,filters,presence.onlineIds())}
    else if(a==='crm_detail'){if(!uuid.test(d.userId||'')){reply(res,400,{error:'invalid_input'});return true}const data=await store.controlCrmDetail(uid,d.userId);result=data?{...data,online:!data.blockedAt&&presence.users([d.userId]).length===1}:null}
    else if(a==='presence_users'){if(!Array.isArray(d.ids)||d.ids.length>100||d.ids.some(x=>!uuid.test(x))){reply(res,400,{error:'invalid_input'});return true}result={ids:presence.users(d.ids)}}
    else if(['detail','note','schedule_delete','restore','finalize_delete','temporary_block'].includes(a)){
     if(!uuid.test(d.userId||'')||a==='note'&&!text(d.body,1000)||['schedule_delete','restore','finalize_delete','temporary_block'].includes(a)&&!text(d.reason,500)||a==='temporary_block'&&![1,3,7,30].includes(d.days)){reply(res,400,{error:'invalid_input'});return true}
     result=await store.controlUser(uid,a,d.userId,d);if(result?.ok===false){reply(res,409,result);return true}
    }else if(a==='publish'){
     if(!text(d.body,2000)||!['all','verified'].includes(d.audience)){reply(res,400,{error:'invalid_input'});return true}
     result=await store.controlAnnouncement(uid,a,d)
    }else if(['admin_list','admin_stats','admin_status','admin_articles','admin_article','admin_message','admin_thread','admin_reply','admin_resolve','admin_reopen','admin_download'].includes(a)){
     if(a==='admin_status'&&typeof d.accepting!=='boolean'||a==='admin_article'&&(!text(d.question,160)||!text(d.answer,2000)||typeof d.keywords!=='string'||d.keywords.length>250||!['ru','en'].includes(d.language)||d.id&&!uuid.test(d.id))||a==='admin_message'&&(!uuid.test(d.userId||'')||!text(d.body,2000))||['admin_thread','admin_reply','admin_resolve','admin_reopen','admin_download'].includes(a)&&!uuid.test(d.id||'')||a==='admin_download'&&!uuid.test(d.attachmentId||'')||a==='admin_reply'&&!text(d.body,2000)){reply(res,400,{error:'invalid_input'});return true}
     const {requestId,...safe}=d;result=await store.supportControl(uid,guestHash,a,safe)
    }else{reply(res,400,{error:'invalid_action'});return true}
   }
   reply(res,result?200:409,result??{error:'not_available'},setCookie);return true
  }catch(e){if(e instanceof SyntaxError||e.message==='invalid_body')reply(res,400,{error:'invalid_body'},setCookie);else{logger.error('Control operation failed:',e.code||e.name);reply(res,503,{error:'control_unavailable'},setCookie)}return true}
 }
}
