import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {ProjectError} from './projects.js'
const page='/TimelapseStudio',api='/api/timelapse'
const username=/^(?:[a-z0-9][a-z0-9_.-]{2,31}|id_[a-f0-9]{32})$/
export function studioAsset(path){return path.startsWith('/src/timelapse/')||path==='/src/editor/timelapse-studio.js'}
export function studioPath(path){return path===page||path===page+'/'||path===api||path.startsWith(api+'/')||studioAsset(path)}
function reply(req,res,status,data,type='application/json; charset=utf-8'){
 const body=Buffer.from(type.startsWith('application/json')?JSON.stringify(data):data)
 res.writeHead(status,{'Content-Type':type,'Content-Length':body.length,'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','X-Frame-Options':'DENY'})
 res.end(req.method==='HEAD'?undefined:body)
}
const fail=(status,code)=>{throw new ProjectError(status,code)}
async function body(req){
 if(req.headers['content-type']?.split(';')[0].trim()!=='application/json')fail(415,'json_required')
 if(Number(req.headers['content-length'])>2048)fail(413,'body_too_large')
 const chunks=[];let n=0
 for await(const c of req.iterator({destroyOnReturn:false})){n+=c.length;if(n>2048){req.resume();fail(413,'body_too_large')}chunks.push(c)}
 let data
 try{data=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{fail(400,'invalid_json')}
 if(!data||typeof data.username!=='string'||!username.test(data.username)||typeof data.allowed!=='boolean'||Object.keys(data).length!==2)fail(400,'invalid_grant')
 return data
}
export function createTimelapseHandler({store,origin,logger=console,loadPage=()=>readFile(new URL('./timelapse-studio.html',import.meta.url),'utf8')}){
 const cookieName=new URL(origin).protocol==='https:'?'__Host-bricklab_session':'bricklab_session'
 let writes=0
 return async(req,res,path)=>{
  if(!studioPath(path))return false
  const html=path===page||path===page+'/'
  const asset=studioAsset(path)
  try{
   if(html||asset){if(!['GET','HEAD'].includes(req.method))fail(405,'method_not_allowed')}
   else if(path===api+'/access'||path===api+'/grants'){if(req.method!=='GET'&&!(path===api+'/grants'&&req.method==='POST'))fail(405,'method_not_allowed')}
   else fail(404,'not_found')
   if(req.method==='POST'&&req.headers.origin!==origin)fail(403,'invalid_origin')
   const token=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='))?.slice(cookieName.length+1)
   const user=/^[a-f0-9]{64}$/.test(token||'')&&await store.getSession(createHash('sha256').update(token).digest('hex'))
   if(!user)fail(401,'unauthenticated')
   const role=await store.timelapseRole(user.id)
   if(!['owner','editor'].includes(role))fail(403,'studio_access_required')
   if(asset){res.setHeader('X-Robots-Tag','noindex, nofollow');res.setHeader('X-Frame-Options','DENY');return false}
   if(html){reply(req,res,200,await loadPage(),'text/html; charset=utf-8');return true}
   if(path===api+'/access'){reply(req,res,200,{role,user:{id:user.id,username:user.username,displayName:user.displayName}});return true}
   if(role!=='owner')fail(403,'owner_required')
   if(req.method==='POST'){
    if(writes>=3)fail(429,'too_many_attempts')
    writes++
    try{const data=await body(req);await store.timelapseSet(user.id,data.username,data.allowed)}finally{writes--}
   }
   reply(req,res,200,{grants:await store.timelapseGrants(user.id)})
  }catch(error){
   const code=error instanceof ProjectError?error.status:({'42501':403,'P0002':404,'22023':400,'54000':409}[error.code]??503)
   const reason=error instanceof ProjectError?error.message:({'42501':'forbidden','P0002':'account_not_found','22023':'invalid_grant','54000':'grant_limit'}[error.code]??'studio_unavailable')
   if(code===503)logger.error('Timelapse Studio unavailable:',error.code||error.name)
   if(html){reply(req,res,code,'<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><title>Timelapse Studio</title><h1>Timelapse Studio</h1><p>'+(code===401?'Войдите в аккаунт BrickLab.':code===403?'Студия доступна только по приглашению владельца.':'Студия временно недоступна.')+'</p><a href="/">Вернуться в BrickLab</a>','text/html; charset=utf-8')}
   else reply(req,res,code,{error:reason})
  }
  return true
 }
}
