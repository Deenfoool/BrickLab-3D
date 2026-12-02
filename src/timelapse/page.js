import {readProjects,parseProject} from '../projects/documents.js'
import {createProjectsClient} from '../menu/projects-client.js'
import {readSceneLayers,hiddenSceneParts} from '../editor/scene-layers.js'
import {loadPartModel,loadStudioGeometryModel,parts} from '../editor/parts.js?v=studio-replay-1'
import {validateStudioGeometry,studioRenderAsset} from '../editor/studio-geometry.js'
import {openTimelapseStudio} from '../editor/timelapse-studio.js?v=director-1'
const $=id=>document.getElementById(id)
const status=$('studio-status'),home=$('studio-home'),local=$('studio-local'),cloud=$('studio-cloud')
const client=createProjectsClient()
let active,access,opening=false,disposed=false,loading
const language=(()=>{try{return localStorage.getItem('bricklab.language')==='en'?'en':'ru'}catch{return 'ru'}})()
async function api(path,body){
 const response=await fetch('/api/timelapse/'+path,{method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Accept:'application/json',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})})
 const data=await response.json()
 if(!response.ok){const e=Error(data.error??'studio_unavailable');e.status=response.status;throw e}
 return data
}
async function check(){
 const next=await api('access')
 if(access&&next.user.id!==access.user.id)throw Object.assign(Error('account_changed'),{status:403})
 access=next
 return next
}
function deny(){disposed=true;active?.abort();loading?.abort();home.replaceChildren();const h=document.createElement('h1'),a=document.createElement('a');h.textContent='Доступ к Timelapse Studio отозван';a.href='/';a.textContent='В мастерскую';home.append(h,a)}
function projectButton(parent,label,meta,fn){const b=document.createElement('button'),strong=document.createElement('strong'),small=document.createElement('small');b.type='button';b.className='ts-project';strong.textContent=label;small.textContent=meta;b.append(strong,small);b.onclick=()=>void fn();parent.append(b)}
async function open(doc,key){
 if(opening||disposed||active)return
 opening=true;const controller=new AbortController();loading=controller
 const embedded=[],models=new Map()
 const cleanup=()=>{for(const [id,value] of embedded){if(parts[id]===value)delete parts[id]}for(const model of models.values())for(const g of model.meshes??[])g.dispose();models.clear()}
 controller.signal.addEventListener('abort',cleanup,{once:true})
 try{
  await check();controller.signal.throwIfAborted()
  if(!Array.isArray(doc.parts)||!doc.parts.length||doc.parts.length>6000)throw Error('Поддерживаются сборки от 1 до 6000 деталей')
  const ids=new Set()
  for(const p of doc.parts){if(typeof p?.id!=='string'||ids.has(p.id)||typeof p.design!=='string'||!Array.isArray(p.position)||p.position.length!==3||!p.position.every(Number.isFinite)||!Array.isArray(p.rotation)||p.rotation.length!==4||!p.rotation.every(Number.isFinite)||Math.hypot(...p.rotation)<.001)throw Error('Некорректная геометрия сборки');ids.add(p.id)}
  const layers=readSceneLayers(doc.sceneLayers,ids),hidden=hiddenSceneParts(layers,doc.parts)
  const designs=[...new Set(doc.parts.filter(p=>!hidden.has(p.id)).map(p=>p.design))]
  const pack=doc.studioGeometry?validateStudioGeometry(doc.studioGeometry):null
  for(let i=0;i<designs.length;i+=3){
   controller.signal.throwIfAborted()
   status.textContent='Загрузка геометрии '+i+' / '+designs.length
   const results=await Promise.allSettled(designs.slice(i,i+3).map(async id=>{
    let model
    if(Object.hasOwn(parts,id))model=await loadPartModel(parts[id])
    else if(pack&&Object.hasOwn(pack.parts,id)){
     const renderAsset=await studioRenderAsset(pack,id)
     model=await loadStudioGeometryModel(renderAsset.text)
     if(!controller.signal.aborted){const value={design:id,en:'Studio '+pack.parts[id].sourceDesign,ru:'Studio '+pack.parts[id].sourceDesign,color:'#9ba3ad',group:'other'};const canonical=renderAsset.design&&parts[renderAsset.design];if(canonical)Object.assign(value,{en:canonical.en,ru:canonical.ru,group:canonical.group,sourceDesign:renderAsset.design});parts[id]=value;embedded.push([id,value])}
    }
    if(!model)throw Error('Нет геометрии детали '+id)
    if(controller.signal.aborted){for(const g of model.meshes??[])g.dispose();return}
    models.set(id,model)
   }))
   const rejected=results.find(r=>r.status==='rejected');if(rejected)throw rejected.reason
  }
  await check();controller.signal.throwIfAborted()
  active=controller
  controller.signal.removeEventListener('abort',cleanup)
  openTimelapseStudio({document:doc,models,hidden,language,signal:controller.signal,scenarioKey:access.user.id+':'+key,onClose:()=>{active=null;cleanup();status.textContent='';controller.abort()},verifyAccess:check})
  controller.signal.addEventListener('abort',cleanup,{once:true})
  status.textContent=''
 }catch(e){controller.abort();cleanup();active=null;if(e.status===401||e.status===403)deny();else if(!disposed)status.textContent=String(e.message??e)}finally{opening=false;loading=null}
}
async function grants(){
 const data=await api('grants'),list=$('studio-grant-list');list.replaceChildren()
 for(const g of data.grants){const row=document.createElement('div'),name=document.createElement('span'),remove=document.createElement('button');row.className='ts-grant';name.textContent=g.displayName+' (@'+g.username+')'+(g.blocked?' · заблокирован':'');remove.textContent='Отозвать';remove.type='button';remove.onclick=async()=>{remove.disabled=true;try{await api('grants',{username:g.username,allowed:false});await grants()}catch(e){status.textContent=e.message;remove.disabled=false}};row.append(name,remove);list.append(row)}
}
async function start(){
 try{
  const {role,user}=await check();$('studio-account').textContent=user.displayName+' · '+(role==='owner'?'Владелец':'Доступ выдан')
  const projects=readProjects()
  for(const p of projects)projectButton(local,p.document.name,p.document.parts.length+' деталей',()=>open(p.document,'local:'+p.id))
  if(!projects.length)local.textContent='Нет локальных сборок'
  if(role==='owner'){
   $('studio-grants').hidden=false
   $('studio-grant-form').onsubmit=async e=>{e.preventDefault();const form=e.currentTarget,button=form.querySelector('button');button.disabled=true;try{await api('grants',{username:form.elements.username.value.trim().toLowerCase(),allowed:true});form.reset();await grants();status.textContent='Доступ выдан'}catch(err){status.textContent=err.message}finally{button.disabled=false}}
   void grants().catch(e=>status.textContent=e.message)
  }
  const query=new URLSearchParams(location.search).get('project')
  const selected=projects.find(p=>p.id===query)
  if(selected)void open(selected.document,'local:'+selected.id)
  try{const items=await client.list();if(disposed)return;for(const p of items)projectButton(cloud,p.name,'Ревизия '+p.revision,async()=>{try{const result=await client.get(p.id,p.revision);await open(result.document,'cloud:'+p.id+':'+p.revision)}catch(e){status.textContent=e.message}});if(!items.length)cloud.textContent='Нет облачных сборок'}catch(e){cloud.textContent='Облачные сборки недоступны'}
 }catch(e){deny()}
}
$('studio-file').onchange=async e=>{const file=e.target.files[0];e.target.value='';if(!file)return;try{if(file.size>20*1024*1024)throw Error('Файл слишком большой');const doc=parseProject(await file.text());await open(doc,'file:'+doc.name+':'+doc.parts.length)}catch(err){status.textContent=err.message}}
const timer=setInterval(()=>{if(!disposed)void check().catch(e=>{if(e.status===401||e.status===403)deny()})},20000)
addEventListener('pagehide',()=>{clearInterval(timer);loading?.abort();active?.abort()},{once:true})
void start()
