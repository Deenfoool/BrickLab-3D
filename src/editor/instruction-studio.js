import {instructionPdf,renderInstructionPage} from './instruction-export.js?v=reader-1'
import {createProjectPreviewRenderer} from './project-preview.js?v=installation-1'
import {generateInstructionSteps,initialInstructionSteps} from './instruction-steps.js?v=context-pages-1'
import {planInstallation} from './instruction-trajectories.js'
import {openInstructionEditor} from './instruction-step-editor.js?v=reader-1'
import {createPageCache,detailSizes} from './instruction-page-cache.js'
export {normalizeSteps} from './instruction-steps.js'

export function openInstructionStudio({document:build,selection,language,signal,save,partsCatalog,models}){
 if(signal.aborted)return
 if(!build.parts.length||build.parts.length>2000)throw Error('instruction_limit')
 if(build.parts.some(p=>!Array.isArray(p.position)||p.position.length!==3||!p.position.every(Number.isFinite)||!Array.isArray(p.rotation)||p.rotation.length!==4||!p.rotation.every(Number.isFinite)||!p.rotation.some(Boolean)||!models?.has(p.design)))throw Error('incomplete_model_geometry')
 const ru=language==='ru',tr=(a,b)=>ru?a:b,el=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n}
 const dialog=el('dialog','instruction-reader'),header=el('header','studio-header'),rail=el('aside','instruction-reader-rail'),main=el('main','instruction-reader-main'),settings=el('aside','instruction-reader-settings'),stage=el('div','instruction-reader-sheet'),image=el('img'),status=el('p','instruction-reader-status'),nav=el('div','instruction-reader-nav'),label=el('span'),count=el('span','instruction-reader-count')
 status.setAttribute('role','status');status.setAttribute('aria-live','polite');stage.append(image,status)
 let steps=initialInstructionSteps(build),page=0,revision,renderer,queue=Promise.resolve(),closed=false,downloading=false,editing=false,viewToken=0,url=null
 const lifetime=new AbortController(),byId=new Map(build.parts.map(p=>[p.id,p])),thumbs=[]
 const options={detail:'current',paper:'A4',orientation:'portrait',arrows:true,ids:true}
 const btn=(txt,fn,cls='workspace-action')=>{const b=el('button',cls,txt);b.type='button';b.onclick=fn;return b}
 const close=btn(tr('Назад','Back'),()=>dialog.close()),download=btn(tr('Скачать PDF','Download PDF'),()=>void exportPdf(),'workspace-action instruction-reader-download')
 const advanced=btn(tr('Редактировать этапы','Edit steps'),edit),toggle=btn(tr('Настройки','Settings'),()=>{settings.hidden=!settings.hidden;toggle.setAttribute('aria-expanded',String(!settings.hidden))})
 toggle.setAttribute('aria-expanded','false');settings.hidden=true
 header.append(el('strong',null,tr('Инструкция по сборке','Assembly instructions')+' · '+build.name),count,toggle,advanced,download,close)
 const prev=btn('‹',()=>void show(page-1)),next=btn('›',()=>void show(page+1)),retry=btn(tr('Повторить','Retry'),()=>void show(page))
 prev.setAttribute('aria-label',tr('Предыдущая страница','Previous page'));next.setAttribute('aria-label',tr('Следующая страница','Next page'))
 retry.hidden=true;nav.append(prev,label,next,retry);main.append(stage,nav)
 function select(key,title,choices){
  const l=el('label'),s=el('select');for(const [v,t] of choices){const o=el('option',null,t);o.value=v;s.append(o)}s.value=options[key];l.append(el('span',null,title),s);settings.append(l)
  s.onchange=()=>{
   if(key==='detail'){
    if(s.value==='current'){s.value=options.detail;return}
    if(steps.some(x=>x.note||x.angle!=='iso')&&!window.confirm(tr('Пересоздать этапы? Ручные комментарии и ракурсы будут сброшены в предпросмотре.','Regenerate steps? Manual notes and angles will be reset in the preview.'))){s.value=options.detail;return}
    steps=generateInstructionSteps(build,detailSizes[s.value]);page=0
   }
   options[key]=s.value;reset()
  };return s
 }
 function checkbox(key,title){
  const l=el('label','instruction-reader-check'),c=el('input');c.type='checkbox';c.checked=options[key];l.append(c,el('span',null,title));settings.append(l);c.onchange=()=>{options[key]=c.checked;reset()}
 }
 settings.append(el('h3',null,tr('Оформление','Layout')))
 const detail=select('detail',tr('Детализация','Detail'),[['current',tr('Текущие этапы','Current steps')],['detailed',tr('Подробная','Detailed')],['standard',tr('Стандартная','Standard')],['compact',tr('Компактная','Compact')]])
 select('paper',tr('Бумага','Paper'),[['A4','A4'],['A5','A5'],['A3','A3']])
 select('orientation',tr('Ориентация','Orientation'),[['portrait',tr('Книжная','Portrait')],['landscape',tr('Альбомная','Landscape')]])
 checkbox('arrows',tr('Стрелки установки','Installation arrows'));checkbox('ids',tr('Артикулы деталей','Part IDs'))
 settings.append(el('p','studio-help',tr('Автоматический порядок — предложение. Шаги с неподтверждённым путём отмечены на страницах.','Automatic order is a proposal. Steps with unresolved paths are marked on the pages.')))
 dialog.append(header,rail,main,settings)
 function inventory(ids,includeIds){
  const rows=new Map()
  for(const id of ids){const p=byId.get(id),item=partsCatalog[p.design],color=p.color??item?.color??'',name=item?.[language]??p.design,key=p.design+'|'+color
   if(!rows.has(key))rows.set(key,{name,design:p.design,color,count:0});rows.get(key).count++
  }
  return [...rows.values()].map(r=>r.count+' × '+r.name+(includeIds&&r.name!==r.design?' · '+r.design:'')+(r.color!==''?' · '+r.color:'')).join(' | ')
 }
 function clearImage(){if(url)URL.revokeObjectURL(url);url=null;image.removeAttribute('src');image.hidden=true}
 function syncControls(){for(const b of [download,advanced,toggle])b.disabled=downloading||editing;for(const c of settings.querySelectorAll('input,select'))c.disabled=downloading||editing}
 function shot(doc,angle,highlightIds,installationTracks,renderSignal){
  const job=queue.then(()=>{renderSignal.throwIfAborted();lifetime.signal.throwIfAborted();renderer??=createProjectPreviewRenderer({width:1000,height:700,format:'png',requireAll:true,shadow:false,models});return renderer.render(doc,renderSignal,{angle,highlightIds,installationTracks})})
  queue=job.catch(()=>{});return job
 }
 function reset(){
  if(closed)return
  revision?.dispose();viewToken++;clearImage();page=Math.max(0,Math.min(page,steps.length-1))
  const snapshot=structuredClone(steps),config={...options}
  let plans
  revision=createPageCache(snapshot.length,async(i,renderSignal)=>{
   // The first browser paint precedes planning; the renderer is shared across pages.
   await new Promise(resolve=>requestAnimationFrame(resolve));renderSignal.throwIfAborted()
   plans??=planInstallation(build,snapshot,models)
   const s=snapshot[i],ids=new Set(snapshot.slice(0,i+1).flatMap(v=>v.ids)),doc={...build,parts:build.parts.filter(p=>ids.has(p.id)),connections:(build.connections??[]).filter(l=>ids.has(l.shaft.part)&&ids.has(l.socket.part)),belts:(build.belts??[]).filter(b=>ids.has(b.a.part)&&ids.has(b.b.part)),sceneLayers:{groups:[],hiddenPartIds:[]}}
   const tracks=plans[i],blob=await shot(doc,s.angle,s.ids,config.arrows?tracks:[],renderSignal)
   renderSignal.throwIfAborted();if(!blob)throw Error('preview')
   return renderInstructionPage({name:build.name,index:i,total:snapshot.length,note:s.note,inventory:inventory(s.ids,config.ids),blob,language,unresolved:tracks.filter(t=>t.kind==='manual').length,orientation:config.orientation})
  })
  rail.replaceChildren();thumbs.length=0
  for(const [i,s] of snapshot.entries()){const b=btn('',()=>void show(i),'instruction-reader-thumb');b.append(el('strong',null,String(i+1)),el('span',null,s.ids.length+' '+tr('дет.','parts')));b.setAttribute('aria-label',tr('Страница ','Page ')+(i+1));rail.append(b);thumbs.push(b)}
  count.textContent=build.parts.length+' '+tr('дет.','parts')+' · '+steps.length+' '+tr('стр.','pages')
  void show(page)
 }
 async function show(i){
  if(closed||editing||!revision)return
  const cache=revision,token=++viewToken;page=Math.max(0,Math.min(steps.length-1,i))
  const current=page;label.textContent=(page+1)+' / '+steps.length;prev.disabled=!page;next.disabled=page===steps.length-1;retry.hidden=true
  thumbs.forEach((b,j)=>b.setAttribute('aria-current',j===page?'page':'false'));thumbs[page]?.scrollIntoView({block:'nearest',inline:'nearest'})
  clearImage();status.textContent=tr('Подготовка страницы ','Preparing page ')+(page+1)+'…'
  try{
   const result=await cache.get(current)
   if(closed||cache!==revision||token!==viewToken)return
   url=URL.createObjectURL(new Blob([result.jpeg],{type:'image/jpeg'}));image.src=url;image.alt=tr('Страница ','Page ')+(current+1);image.hidden=false;status.textContent=''
   // Warm only the next page, avoiding a long up-front render for large builds.
   if(!downloading&&current+1<steps.length)void cache.get(current+1).catch(()=>{})
  }catch{if(!closed&&cache===revision&&token===viewToken){status.textContent=tr('Не удалось подготовить страницу.','Could not prepare page.');retry.hidden=false}}
 }
 async function exportPdf(){
  if(closed||downloading||editing)return
  downloading=true;syncControls();const cache=revision,config={...options},pages=[]
  try{
   for(let i=0;i<steps.length;i++){lifetime.signal.throwIfAborted();download.textContent=tr('Подготовка ','Preparing ')+(i+1)+' / '+steps.length;pages.push(await cache.get(i))}
   if(closed||cache!==revision)return
   const blob=instructionPdf(pages,{paper:config.paper,orientation:config.orientation}),href=URL.createObjectURL(blob),a=el('a')
   a.href=href;a.download=build.name.replace(/[\\/:*?"<>|]/g,'-')+'-instructions.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(href),3000)
   status.textContent=tr('PDF готов.','PDF ready.')
  }catch{if(!closed)status.textContent=tr('Не удалось скачать PDF. Повторите попытку.','Could not download PDF. Retry.')}
  finally{downloading=false;if(!closed){download.textContent=tr('Скачать PDF','Download PDF');syncControls()}}
 }
 async function edit(){
  if(closed||downloading||editing)return
  editing=true;syncControls();viewToken++;revision?.dispose()
  await queue
  if(closed)return
  renderer?.dispose();renderer=null
  try{openInstructionEditor({document:build,selection,language,signal:lifetime.signal,save,partsCatalog,models,initialSteps:steps,onDone:updated=>{
   if(closed)return
   steps=updated;options.detail='current';detail.value='current';editing=false;syncControls();reset()
  }})}catch{editing=false;syncControls();reset();status.textContent=tr('Не удалось открыть редактор этапов.','Could not open step editor.')}
 }
 function dispose(){if(closed)return;closed=true;viewToken++;revision?.dispose();lifetime.abort();clearImage();signal.removeEventListener('abort',dispose);void queue.finally(()=>renderer?.dispose());dialog.remove()}
 dialog.addEventListener('close',dispose,{once:true});signal.addEventListener('abort',dispose,{once:true})
 dialog.addEventListener('keydown',e=>{if(editing||e.target.matches('input,select,textarea'))return;if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();void show(page+(e.key==='ArrowRight'?1:-1))}})
 document.body.append(dialog);dialog.showModal();reset()
}
