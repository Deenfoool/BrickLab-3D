import {createHash} from 'node:crypto'
const endpoint='/api/analytics/funnel'
export const funnelVersion='funnel-v1'
export const funnelEvents=Object.freeze({visit:1,editor:2,part:4,mechanism:8,registration:16,save:32,entry:64})
export function funnelConfig(env=process.env){return env.BRICKLAB_FUNNEL_ENABLED==='true'&&env.BRICKLAB_FUNNEL_APPROVED_VERSION===funnelVersion}
export function validateFunnel(d){
 if(!d||typeof d!=='object'||Array.isArray(d)||typeof d.token!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(d.token)||d.version!==funnelVersion)return null
 if(d.action==='revoke'&&Object.keys(d).length===3)return {token:d.token,action:'revoke'}
 if(d.action==='event'&&Object.keys(d).length===4&&Object.hasOwn(funnelEvents,d.event))return {token:d.token,action:'event',flag:funnelEvents[d.event]}
 return null
}
export function createFunnelHandler({store,origin,enabled=false,logger=console}){
 let active=0,windowStart=0,count=0
 const reply=(res,status,data)=>{const b=JSON.stringify(data);res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Content-Length':Buffer.byteLength(b),'X-Robots-Tag':'noindex, nofollow'});res.end(b)}
 return async(req,res,path)=>{
  if(path!==endpoint&&path!==endpoint+'/config')return false
  let acquired=false
  try{
   if(req.url!==path){reply(res,400,{error:'invalid_path'});return true}
   if(path.endsWith('/config')){reply(res,req.method==='GET'?200:405,{enabled,version:funnelVersion});return true}
   if(req.method!=='POST'||req.headers.origin!==origin){reply(res,403,{error:'invalid_request'});return true}
   if(req.headers['content-type']?.split(';')[0].trim()!=='application/json'||Number(req.headers['content-length'])>1024){reply(res,400,{error:'invalid_request'});return true}
   const now=Date.now();if(now-windowStart>=60000){windowStart=now;count=0}
   if(active>=4||count>=600){reply(res,429,{error:'rate_limit'});return true}
   active++;count++;acquired=true
   let size=0;const chunks=[]
   for await(const chunk of req.iterator({destroyOnReturn:false})){size+=chunk.length;if(size>1024){req.resume();reply(res,413,{error:'body_too_large'});return true}chunks.push(chunk)}
   let input
   try{input=validateFunnel(JSON.parse(Buffer.concat(chunks).toString('utf8')))}catch{}
   if(!input){reply(res,400,{error:'invalid_event'});return true}
   const hash=createHash('sha256').update('bricklab-funnel-v1\0'+input.token.toLowerCase()).digest('hex')
   if(input.action==='revoke')await store.funnelRevoke(hash)
   else if(!enabled){reply(res,403,{error:'analytics_disabled'});return true}
   else await store.funnelRecord(hash,input.flag)
   reply(res,200,{ok:true})
  }catch(e){logger.error('Funnel unavailable:',e.code||e.name);reply(res,503,{error:'analytics_unavailable'})}
  finally{if(acquired)active--}
  return true
 }
}
