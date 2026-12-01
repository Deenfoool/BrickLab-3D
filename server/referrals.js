import {createHash} from 'node:crypto'
import {ProjectError} from './projects.js'
const base='/api/referrals',admin='/api/admin/referrals'
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const fail=(status,code)=>{throw new ProjectError(status,code)}
export function validateReferralClaim(d){
 if(!d||typeof d.code!=='string'||!/^[A-F0-9]{16}$/.test(d.code)||typeof d.rulesVersion!=='string'||!/^[a-f0-9]{64}$/.test(d.rulesVersion)||d.acceptRules!==true||d.genuineNewAccount!==true)fail(400,'invalid_referral')
 return {code:d.code,rulesVersion:d.rulesVersion}
}
async function body(req){
 if(req.headers['content-type']?.split(';')[0].trim()!=='application/json')fail(415,'json_required')
 if(Number(req.headers['content-length'])>4096)fail(413,'body_too_large')
 let size=0;const chunks=[]
 for await(const chunk of req.iterator({destroyOnReturn:false})){
  size+=chunk.length
  if(size>4096){req.resume();fail(413,'body_too_large')}
  chunks.push(chunk)
 }
 let d
 try{d=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{fail(400,'invalid_json')}
 if(!d||typeof d!=='object'||Array.isArray(d))fail(400,'invalid_json')
 return d
}
export function createReferralHandler({store,origin,logger=console}){
 let active=0
 const cookieName=new URL(origin).protocol==='https:'?'__Host-bricklab_session':'bricklab_session'
 const reply=(res,status,data)=>{const b=JSON.stringify(data);res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Content-Length':Buffer.byteLength(b),'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow'});res.end(b)}
 return async(req,res,path)=>{
  if(path!==base&&!path.startsWith(base+'/')&&path!==admin&&!path.startsWith(admin+'/'))return false
  let acquired=false
  try{
   if(active>=4)fail(429,'too_many_attempts')
   active++;acquired=true
   const isAdmin=path===admin||path.startsWith(admin+'/'),suffix=path.slice((isAdmin?admin:base).length),review=isAdmin&&/^\/([^/]+)\/review$/.exec(suffix)
   const method=isAdmin?(suffix===''?'GET':review&&uuid.test(review[1])?'POST':null):suffix===''||suffix==='/status'?'GET':['/code','/claim','/withdraw'].includes(suffix)?'POST':null
   if(!method)fail(404,'not_found')
   if(req.method!==method)fail(405,'method_not_allowed')
   let offset=0
   if(isAdmin&&suffix===''){
    const p=new URL(req.url,'http://localhost').searchParams,raw=p.get('offset')??'0'
    if([...p.keys()].some(k=>k!=='offset')||p.getAll('offset').length>1||!/^\d{1,5}$/.test(raw)||Number(raw)>10000)fail(400,'invalid_offset')
    offset=Number(raw)
   }else if(req.url!==path)fail(400,'invalid_path')
   if(method==='POST'&&req.headers.origin!==origin)fail(403,'invalid_origin')
   if(!isAdmin&&suffix==='/status'){reply(res,200,await store.referralStatus());return true}
   const token=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='))?.slice(cookieName.length+1)
   const user=/^[a-f0-9]{64}$/.test(token||'')&&await store.getSession(createHash('sha256').update(token).digest('hex'))
   if(!user)fail(401,'unauthenticated')
   if(isAdmin&&user.admin!==true)fail(403,'admin_required')
   if(isAdmin){
    if(suffix===''){const items=await store.referralAdminList(user.id,offset);reply(res,200,{items,nextOffset:items.length===50&&offset<10000?offset+50:null})}
    else{
     const d=await body(req)
     if(typeof d.approve!=='boolean'||d.confirm!==true||typeof d.note!=='string'||!d.note.trim()||d.note.length>500||/[\u0000-\u001f\u007f]/.test(d.note)||/[\ud800-\udfff]/u.test(d.note))fail(400,'invalid_review')
     await store.referralReview(user.id,review[1],{approve:d.approve,note:d.note.trim()});reply(res,200,{ok:true})
    }
   }else if(suffix==='')reply(res,200,{member:await store.referralMine(user.id)})
   else if(suffix==='/code'){const d=await body(req);if(d.confirm!==true)fail(400,'invalid_referral');reply(res,200,{code:await store.referralCode(user.id)})}
   else if(suffix==='/claim')reply(res,201,{id:await store.referralClaim(user.id,validateReferralClaim(await body(req)))})
   else{const d=await body(req);if(d.confirm!==true)fail(400,'invalid_referral');await store.referralWithdraw(user.id);reply(res,200,{ok:true})}
  }catch(e){if(e instanceof ProjectError)reply(res,e.status,{error:e.message});else{logger.error('Referrals unavailable:',e.code||e.name);reply(res,503,{error:'referrals_unavailable'})}}
  finally{if(acquired)active--}
  return true
 }
}
