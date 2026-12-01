import {createHash} from 'node:crypto'
import {ProjectError,validateDocument} from './projects.js'
import {normalizeImage} from './profile-media.js'
import {scoreEntry} from '../src/menu/season-one.js'
const base='/api/championships/season-01',admin='/api/admin/engineering/season-01'
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const fail=(status,code)=>{throw new ProjectError(status,code)}
const clean=(value,min,max)=>typeof value==='string'&&value.trim().length>=min&&value.length<=max&&!/[\u0000-\u0008\u000b-\u001f\u007f]/.test(value)&&!/[\ud800-\udfff]/u.test(value)
async function body(req,limit=8192){
 if(req.headers['content-type']?.split(';')[0].trim()!=='application/json')fail(415,'json_required')
 if(Number(req.headers['content-length'])>limit)fail(413,'body_too_large')
 let size=0;const chunks=[]
 for await(const chunk of req.iterator({destroyOnReturn:false})){
  size+=chunk.length
  if(size>limit){req.resume();fail(413,'body_too_large')}
  chunks.push(chunk)
 }
 let d
 try{d=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{fail(400,'invalid_json')}
 if(!d||typeof d!=='object'||Array.isArray(d))fail(400,'invalid_json')
 return d
}
export function validateEntry(d){
 if(!d||typeof d.projectId!=='string'||!uuid.test(d.projectId)||!Number.isSafeInteger(d.revision)||d.revision<1||d.revision>2147483647||typeof d.rulesVersion!=='string'||!/^[a-f0-9]{64}$/.test(d.rulesVersion)||!clean(d.description,1,1000)||d.acceptRules!==true||d.adultResident!==true||d.originalAuthor!==true||d.publicationConsent!==true)fail(400,'invalid_entry')
 if(d.telegramConsent!==undefined&&typeof d.telegramConsent!=='boolean')fail(400,'invalid_entry')
 if(d.cover!==undefined&&(typeof d.cover!=='string'||d.cover.length>699120||!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(d.cover)))fail(400,'invalid_image')
 return {projectId:d.projectId,revision:d.revision,rulesVersion:d.rulesVersion,description:d.description.trim(),attested:true,telegramConsent:d.telegramConsent===true,cover:d.cover}
}
export function validateReview(d){
 if(!d||!['score','reject'].includes(d.action)||!clean(d.note,1,500)||(d.appealReply!==undefined&&!clean(d.appealReply,1,500)))fail(400,'invalid_review')
 if(d.action==='score'){try{scoreEntry(d.scores)}catch{fail(400,'invalid_scores')}}
 else if(d.scores!==undefined)fail(400,'invalid_review')
 return {action:d.action,note:d.note.trim(),...(d.action==='score'?{scores:d.scores}:{}),...(d.appealReply?{appealReply:d.appealReply.trim()}:{})}
}
function offset(req){
 const params=new URL(req.url,'http://localhost').searchParams
 const values=params.getAll('offset'),raw=values[0]??'0'
 if(values.length>1||[...params.keys()].some(k=>k!=='offset')||!/^\d{1,5}$/.test(raw)||Number(raw)>10000)fail(400,'invalid_offset')
 return Number(raw)
}
export function createEngineeringHandler({store,origin,logger=console}){
 const cookieName=new URL(origin).protocol==='https:'?'__Host-bricklab_session':'bricklab_session'
 let active=0
 const reply=(res,status,data)=>{const b=JSON.stringify(data);res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Content-Length':Buffer.byteLength(b),'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow'});res.end(b)}
 return async(req,res,path)=>{
  if(path!==base&&!path.startsWith(base+'/')&&path!==admin&&!path.startsWith(admin+'/'))return false
  let acquired=false
  try{
   if(active>=8)fail(429,'too_many_attempts')
   active++;acquired=true
   const isAdmin=path===admin||path.startsWith(admin+'/'),suffix=path.slice((isAdmin?admin:base).length)
   const entry=isAdmin&&/^\/entries\/([^/]+)\/(snapshot|review|admit|cover)$/.exec(suffix)
   const cover=!isAdmin&&/^\/entries\/([^/]+)\/cover$/.exec(suffix)
   const method=isAdmin?(suffix==='/entries'?'GET':suffix==='/finalize'||suffix==='/payment'?'POST':entry&&uuid.test(entry[1])?(['snapshot','cover'].includes(entry[2])?'GET':'POST'):null):(suffix===''||suffix==='/gallery'||suffix==='/mine'||(cover&&uuid.test(cover[1]))?'GET':suffix==='/submit'||suffix==='/action'?'POST':null)
   if(!method)fail(404,'not_found')
   if(req.method!==method)fail(405,'method_not_allowed')
   const paginated=suffix==='/gallery'||(isAdmin&&suffix==='/entries')
   const pageOffset=paginated?offset(req):0
   if(!paginated&&req.url!==path)fail(400,'invalid_path')
   if(method==='POST'&&req.headers.origin!==origin)fail(403,'invalid_origin')
   if(!isAdmin&&suffix===''){reply(res,200,await store.engineeringStatus());return true}
   if(cover){const bytes=await store.engineeringCover(cover[1]);if(!bytes)fail(404,'not_found');const data=Buffer.isBuffer(bytes)?bytes:Buffer.from(bytes);res.writeHead(200,{'Content-Type':'image/webp','Content-Length':data.length,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex'});res.end(data);return true}
   if(!isAdmin&&suffix==='/gallery'){const items=await store.engineeringGallery(pageOffset);reply(res,200,{items,nextOffset:items.length===50&&pageOffset<10000?pageOffset+50:null});return true}
   const token=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='))?.slice(cookieName.length+1)
   const user=/^[a-f0-9]{64}$/.test(token||'')&&await store.getSession(createHash('sha256').update(token).digest('hex'))
   if(!user)fail(401,'unauthenticated')
   if(isAdmin&&user.admin!==true)fail(403,'admin_required')
   if(isAdmin){
    if(suffix==='/entries'){const items=await store.engineeringAdminList(user.id,pageOffset);reply(res,200,{items,nextOffset:items.length===50&&pageOffset<10000?pageOffset+50:null})}
    else if(suffix==='/finalize'){const d=await body(req);if(d.confirm!==true)fail(400,'confirmation_required');await store.engineeringFinalize(user.id);reply(res,200,{ok:true})}
    else if(suffix==='/payment'){const d=await body(req);if(d.confirm!==true||!clean(d.note,1,500))fail(400,'invalid_payment_record');await store.engineeringRecordPayment(user.id,d.note.trim());reply(res,200,{ok:true})}
    else if(entry[2]==='admit'){const d=await body(req);if(d.confirm!==true)fail(400,'confirmation_required');await store.engineeringAdmit(user.id,entry[1]);reply(res,200,{ok:true})}
    else if(entry[2]==='cover'){const bytes=await store.engineeringAdminCover(user.id,entry[1]);if(!bytes)fail(404,'not_found');const data=Buffer.isBuffer(bytes)?bytes:Buffer.from(bytes);res.writeHead(200,{'Content-Type':'image/webp','Content-Length':data.length,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});res.end(data)}
    else if(entry[2]==='snapshot')reply(res,200,{document:await store.engineeringSnapshot(user.id,entry[1])})
    else{await store.engineeringReview(user.id,entry[1],validateReview(await body(req)));reply(res,200,{ok:true})}
   }else if(suffix==='/mine')reply(res,200,{entry:await store.engineeringMine(user.id)})
   else if(suffix==='/submit'){
    const status=await store.engineeringStatus()
    if(status.phase!=='submissions'||status.approved!==true)fail(409,'season_action_closed')
    if(user.admin===true)fail(403,'ineligible')
    const input=validateEntry(await body(req,720000))
    const project=await store.getProject(user.id,input.projectId,input.revision)
    const doc=validateDocument(project.document)
    if(!doc.parts.length)fail(400,'empty_document')
    if(input.cover){const [head,encoded]=input.cover.split(',');input.cover=await normalizeImage(Buffer.from(encoded,'base64'),head.slice(5,-7),'publication')}
    reply(res,201,{id:await store.engineeringSubmit(user.id,input)})
   }else{
    const d=await body(req)
    if(d.action==='withdraw'&&d.confirm===true)await store.engineeringParticipantAction(user.id,{action:'withdraw',note:''})
    else if(d.action==='appeal'&&clean(d.note,1,1000))await store.engineeringParticipantAction(user.id,{action:'appeal',note:d.note.trim()})
    else fail(400,'invalid_action')
    reply(res,200,{ok:true})
   }
  }catch(e){if(e instanceof ProjectError)reply(res,e.status,{error:e.message});else{logger.error('Engineering League unavailable:',e.code||e.name);reply(res,503,{error:'season_unavailable'})}}
  finally{if(acquired)active--}
  return true
 }
}
