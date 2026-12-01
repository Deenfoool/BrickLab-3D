import {createHash} from 'node:crypto'
import {ProjectError,validateDocument} from './projects.js'
import {seasonOne,scoreEntry,compareEntries} from '../src/menu/season-one.js'
const base='/api/admin/season-01/rehearsal'
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const fail=(status,code)=>{throw new ProjectError(status,code)}
async function body(req){
 if(req.headers['content-type']?.split(';')[0].trim()!=='application/json')fail(415,'json_required')
 if(Number(req.headers['content-length'])>8192)fail(413,'body_too_large')
 const chunks=[];let size=0
 for await(const chunk of req.iterator({destroyOnReturn:false})){
  size+=chunk.length
  if(size>8192){req.resume();fail(413,'body_too_large')}
  chunks.push(chunk)
 }
 let data
 try{data=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{fail(400,'invalid_json')}
 if(!data||typeof data!=='object'||Array.isArray(data))fail(400,'invalid_json')
 return data
}
export function validateRehearsalSubmit(data){
 if(!data||typeof data.projectId!=='string'||!uuid.test(data.projectId)||!Number.isSafeInteger(data.revision)||data.revision<1||data.revision>2147483647||data.rulesVersion!==seasonOne.rulesVersion||data.acknowledgeRehearsal!==true)fail(400,'invalid_rehearsal')
 return {projectId:data.projectId,revision:data.revision,rulesVersion:data.rulesVersion}
}
export function validateRehearsalReview(data){
 if(!data||!['score','reject','withdraw'].includes(data.action)||typeof data.note!=='string'||data.note.length>500||/[\u0000-\u001f\u007f]/.test(data.note)||/[\ud800-\udfff]/u.test(data.note)||(data.action==='reject'&&!data.note.trim()))fail(400,'invalid_review')
 if(data.action==='score'){
  try{scoreEntry(data.scores)}catch{fail(400,'invalid_scores')}
  return {action:data.action,note:data.note.trim(),scores:{...data.scores}}
 }
 if(data.scores!==undefined)fail(400,'invalid_review')
 return {action:data.action,note:data.note.trim()}
}
export function rehearsalRanking(entries){
 return entries.filter(e=>e.state==='scored').sort((a,b)=>compareEntries(a,b)||a.id.localeCompare(b.id)).map((e,i)=>({id:e.id,title:e.title,total:scoreEntry(e.scores),position:i+1}))
}
export function createSeasonRehearsalHandler({store,origin,logger=console}){
 const cookieName=new URL(origin).protocol==='https:'?'__Host-bricklab_session':'bricklab_session'
 let active=0
 function reply(res,status,data){
  const value=JSON.stringify(data)
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Content-Length':Buffer.byteLength(value),'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow'})
  res.end(value)
 }
 return async(req,res,path)=>{
  if(path!==base&&!path.startsWith(base+'/'))return false
  let acquired=false
  try{
   if(active>=4)fail(429,'too_many_attempts')
   active++;acquired=true
   if(req.url!==path)fail(400,'invalid_path')
   const suffix=path.slice(base.length),match=/^\/entries\/([^/]+)\/(snapshot|review)$/.exec(suffix)
   const allowed=suffix===''?'GET':suffix==='/entries'?'POST':match&&uuid.test(match[1])?(match[2]==='snapshot'?'GET':'POST'):null
   if(!allowed)fail(404,'not_found')
   if(req.method!==allowed)fail(405,'method_not_allowed')
   if(allowed==='POST'&&req.headers.origin!==origin)fail(403,'invalid_origin')
   const token=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='))?.slice(cookieName.length+1)
   const user=/^[a-f0-9]{64}$/.test(token||'')&&await store.getSession(createHash('sha256').update(token).digest('hex'))
   if(!user)fail(401,'unauthenticated')
   if(user.admin!==true)fail(403,'admin_required')
   if(suffix===''){
    const entries=await store.seasonRehearsalList(user.id)
    reply(res,200,{mode:'rehearsal',publicEntriesOpen:false,rulesVersion:seasonOne.rulesVersion,criteria:seasonOne.criteria,entries,ranking:rehearsalRanking(entries)})
   }else if(suffix==='/entries'){
    const input=validateRehearsalSubmit(await body(req))
    const project=await store.getProject(user.id,input.projectId,input.revision)
    const doc=validateDocument(project.document)
    if(!doc.parts.length)fail(400,'empty_document')
    const id=await store.seasonRehearsalSubmit(user.id,input)
    reply(res,200,{id,mode:'rehearsal'})
   }else if(match[2]==='snapshot'){
    reply(res,200,{document:await store.seasonRehearsalSnapshot(user.id,match[1])})
   }else{
    await store.seasonRehearsalReview(user.id,match[1],validateRehearsalReview(await body(req)))
    reply(res,200,{ok:true})
   }
  }catch(error){
   if(error instanceof ProjectError)reply(res,error.status,{error:error.message})
   else{logger.error('Season rehearsal unavailable:',error.code||error.name);reply(res,503,{error:'rehearsal_unavailable'})}
  }finally{if(acquired)active--}
  return true
 }
}
