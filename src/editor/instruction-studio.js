import {instructionViews} from './instruction-camera.js?v=local-1'
import {readAssemblyEdits,serializeAssemblyEdits} from './assembly-edits.js?v=assembly-5'
import {readInstructionSource} from './instruction-source.js?v=assembly-4'
import {assemblyPageDescriptors,instructionSizeGuides} from './instruction-presentation.js?v=assembly-6'
import {createInstructionSweepQuery} from './collision-engine.js?v=instruction-sweep-1'
import {rankInstructionViews} from './instruction-camera.js?v=local-1'
import {installationBounds} from './instruction-trajectories.js?v=smart-order-1'
import {instructionPdf,renderInstructionPage,renderInstructionExtraPage,renderInstructionPanels,renderInstructionGuides} from './instruction-export.js?v=assembly-6'
import {createProjectPreviewRenderer} from './project-preview.js?v=assembly-6'
import {hasSavedInstructionSteps} from './instruction-smart-plan.js?v=assembly-2'
import {generateAssemblyIntelligence,initialAssemblyIntelligence,flattenAssemblyOperations} from './assembly-intelligence.js?v=assembly-5'
import {planInstallation} from './instruction-trajectories.js?v=smart-order-1'
import {openInstructionEditor} from './instruction-step-editor.js?v=assembly-5'
import {createPageCache,detailSizes,instructionInventory,instructionBook} from './instruction-page-cache.js?v=assembly-3'
export {normalizeSteps} from './instruction-steps.js'

export function openInstructionStudio({document:build,selection,language,signal,save,partsCatalog,models}){
 if(signal.aborted)return
 if(!build.parts.length||build.parts.length>2000)throw Error('instruction_limit')
 if(build.parts.some(p=>!Array.isArray(p.position)||p.position.length!==3||!p.position.every(Number.isFinite)||!Array.isArray(p.rotation)||p.rotation.length!==4||!p.rotation.every(Number.isFinite)||!p.rotation.some(Boolean)||!models?.has(p.design)))throw Error('incomplete_model_geometry')
 const ru=language==='ru',tr=(a,b)=>ru?a:b,el=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n}
 const dialog=el('dialog','instruction-reader'),header=el('header','studio-header'),rail=el('aside','instruction-reader-rail'),main=el('main','instruction-reader-main'),settings=el('aside','instruction-reader-settings'),stage=el('div','instruction-reader-sheet'),image=el('img'),status=el('p','instruction-reader-status'),nav=el('div','instruction-reader-nav'),label=el('span'),count=el('span','instruction-reader-count')
 status.setAttribute('role','status');status.setAttribute('aria-live','polite');stage.append(image,status)
 let manualEdited=hasSavedInstructionSteps(build),steps=[],originalSteps=[],plannedTracks=null,originalTracks=null,assembly=null,originalAssembly=null,sourcePlan=readAssemblyEdits(build)?.source??null,requested=readAssemblyEdits(build)?.requested??4,originalRequested=requested,book=[],initializing=true,page=0,revision,renderer,queue=Promise.resolve(),closed=false,downloading=false,editing=false,viewToken=0,url=null
 const lifetime=new AbortController(),byId=new Map(build.parts.map(p=>[p.id,p])),thumbs=[],pageUrls=new Map(),partImages=new Map(),worldBoxes=new Map(build.parts.map(p=>[p.id,installationBounds(p,models.get(p.design))]))
 const options={detail:'current',paper:'A4',orientation:'portrait',style:'classic',arrows:true,ids:true,cover:true,partsList:true,repeatUnits:true,multiStep:true,sizeGuides:true}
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
    if(s.value==='current'){steps=structuredClone(originalSteps);plannedTracks=originalTracks;assembly=originalAssembly;requested=originalRequested;options.detail=s.value;page=0;reset();return}
    if(options.detail==='current'&&manualEdited&&!window.confirm(tr('Пересоздать этапы? Ручные комментарии и ракурсы будут сброшены в предпросмотре.','Regenerate steps? Manual notes and angles will be reset in the preview.'))){s.value=options.detail;return}
    requested=detailSizes[s.value];applyResult(generateAssemblyIntelligence(build,models,requested,{catalog:partsCatalog,meshSweep:createInstructionSweepQuery(models),source:sourcePlan}));page=0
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
 select('style',tr('Стиль','Style'),[['classic',tr('Классический','Classic')],['technical',tr('Технический','Technical')]])
 checkbox('cover',tr('Обложка','Cover'));checkbox('partsList',tr('Полный список деталей','Complete parts list'))
 checkbox('repeatUnits',tr('Повторяющиеся узлы','Repeated subassemblies'));checkbox('multiStep',tr('Объединять простые шаги','Combine simple steps'));checkbox('sizeGuides',tr('Размеры осей 1:1','Axle size guides 1:1'))
 checkbox('arrows',tr('Стрелки установки','Installation arrows'));checkbox('ids',tr('Артикулы деталей','Part IDs'))
 const sourceInput=el('input');sourceInput.type='file';sourceInput.accept='.mpd,.ldr';sourceInput.hidden=true
 const sourceButton=btn(tr('Использовать шаги MPD/LDR','Use MPD/LDR steps'),()=>sourceInput.click()),sourceStatus=el('p','studio-help')
 sourceInput.onchange=async()=>{
  const file=sourceInput.files?.[0];sourceInput.value='';if(!file||closed||downloading||editing||initializing)return
  initializing=true;syncControls()
  try{
   if(file.size>5000000)throw Error('instruction_source_limit')
   const parsed=readInstructionSource(await file.text(),build,{catalog:partsCatalog})
   if(closed)return
   const result=generateAssemblyIntelligence(build,models,requested,{catalog:partsCatalog,meshSweep:createInstructionSweepQuery(models),source:parsed})
   if(!result.sourceUsed){sourceStatus.textContent=tr('Исходный порядок не прошёл сравнение с автоматическим планом.','Source order did not pass comparison with the automatic plan.');return}
   sourcePlan=parsed;applyResult(result);originalAssembly=assembly;originalRequested=requested;originalSteps=structuredClone(steps);originalTracks=plannedTracks;manualEdited=false;options.detail='current';detail.value='current';page=0;reset()
   sourceStatus.textContent=tr('Исходные шаги сопоставлены: ','Source steps matched: ')+parsed.steps.length
  }catch{if(!closed)sourceStatus.textContent=tr('Файл не совпадает с текущей моделью или не поддерживается.','Source does not match the current model or is unsupported.')}
  finally{initializing=false;if(!closed)syncControls()}
 }
 settings.append(sourceButton,sourceInput,sourceStatus)
 const editArea=el('div','instruction-operation-edit'),operationChoice=el('select'),operationAngle=el('select'),operationNote=el('textarea'),operationStatus=el('p','studio-help')
 const editHeading=el('h3',null,tr('Правки операции','Operation edits'))
 operationChoice.setAttribute('aria-label',tr('Операция','Operation'));operationAngle.setAttribute('aria-label',tr('Ракурс операции','Operation view'))
 operationNote.placeholder=tr('Комментарий к операции','Operation note');operationNote.maxLength=400
 for(const angle of Object.keys(instructionViews)){const o=el('option',null,angle);o.value=angle;operationAngle.append(o)}
 const saveOperation=btn(tr('Применить и сохранить','Apply and save'),()=>{
  if(!assembly||downloading||editing||initializing||operationChoice.value==='')return
  const op=assembly.operations[Number(operationChoice.value)];if(!op||!Object.hasOwn(instructionViews,operationAngle.value))return
  op.angle=operationAngle.value;op.note=operationNote.value;op.lockedView=true
  if(options.detail==='current'){originalAssembly=assembly;originalRequested=requested}
  const saved=save(serializeAssemblyEdits(build,assembly,sourcePlan,requested))
  operationStatus.textContent=saved?tr('Правки сохранены в проекте.','Operation edits saved.'):tr('Правки применены только в предпросмотре.','Edits applied to preview only.')
  reset()
 })
 function loadOperation(){
  const op=assembly?.operations[Number(operationChoice.value)]
  if(!op)return
  operationAngle.value=op.angle;operationNote.value=op.note??''
 }
 operationChoice.onchange=loadOperation
 function refreshOperation(){
  const descriptor=book[page],items=descriptor?.kind==='panels'?descriptor.panels:descriptor?.kind==='step'?[descriptor]:[]
  editArea.hidden=!assembly||!items.length
  if(editArea.hidden)return
  operationChoice.replaceChildren()
  for(const entry of items){const o=el('option',null,tr('Операция ','Operation ')+((entry.displayStep??entry.step)+1));o.value=entry.step;operationChoice.append(o)}
  loadOperation()
 }
 editArea.append(editHeading,operationChoice,operationAngle,operationNote,saveOperation,operationStatus)
 settings.append(editArea)
 settings.append(el('p','studio-help',tr('Узлы собираются отдельно, если найден путь их присоединения. Неподтверждённые операции отмечены.','Subassemblies are built separately when an attachment path is found. Unresolved operations are marked.')))
 dialog.append(header,rail,main,settings)
 function clearImage(){url=null;image.removeAttribute('src');image.hidden=true}
 function clearUrls(){for(const href of pageUrls.values())URL.revokeObjectURL(href);pageUrls.clear();clearImage()}
 function pageUrl(i,result){
  if(!pageUrls.has(i)){
   const href=URL.createObjectURL(new Blob([result.jpeg],{type:'image/jpeg'}));pageUrls.set(i,href);const thumb=thumbs[i]?.querySelector('img');if(thumb)thumb.src=href
  }
  while(pageUrls.size>48){
   const old=[...pageUrls.keys()].find(k=>k!==page&&k!==i);if(old===undefined)break
   URL.revokeObjectURL(pageUrls.get(old));pageUrls.delete(old);thumbs[old]?.querySelector('img')?.removeAttribute('src')
  }
  return pageUrls.get(i)
 }
 function syncControls(){for(const b of [download,advanced,toggle,sourceButton,saveOperation])b.disabled=downloading||editing||initializing;for(const c of settings.querySelectorAll('input,select,textarea'))c.disabled=downloading||editing||initializing}
 function shot(doc,angle,highlightIds,installationTracks,renderSignal,extras={}){
  const job=queue.then(()=>{renderSignal.throwIfAborted();lifetime.signal.throwIfAborted();renderer??=createProjectPreviewRenderer({width:1000,height:700,format:'png',requireAll:true,shadow:false,models});return renderer.render(doc,renderSignal,{angle,highlightIds,installationTracks,outlines:true,...extras})})
  queue=job.catch(()=>{});return job
 }

 async function partImage(part,renderSignal){
  const key=JSON.stringify([part.design,part.color??partsCatalog[part.design]?.color??'',!!part.mirrored])
  if(partImages.has(key))return partImages.get(key)
  // Use real model and original part color; canonical orientation means that
  // duplicates share one thumbnail across the whole instruction.
  const item={id:'inventory-part',design:part.design,color:part.color??partsCatalog[part.design]?.color,position:[0,0,0],rotation:[0,0,0,1],mirrored:!!part.mirrored}
  const doc={...build,parts:[item],connections:[],belts:[],components:[],sceneLayers:{groups:[],hiddenPartIds:[]}}
  const blob=await shot(doc,'iso',undefined,[],renderSignal)
  renderSignal.throwIfAborted();if(!blob)throw Error('part_preview')
  partImages.set(key,blob);return blob
 }
 async function visualInventory(ids,config,renderSignal){
  const parts=ids.map(id=>byId.get(id)),rows=instructionInventory(parts,partsCatalog,language,config.ids)
  for(const row of rows){
   const part=parts.find(p=>p.design===row.design&&(p.color??partsCatalog[p.design]?.color??'')===row.color)
   renderSignal.throwIfAborted()
   row.image=await partImage(part,renderSignal)
  }
  return rows
 }

 function applyResult(result){
  assembly=result.legacy?null:result
  steps=result.legacy?result.legacy.steps:flattenAssemblyOperations(result.operations)
  plannedTracks=result.legacy?result.legacy.tracks:null
 }
 function localDocument(ids){
  const set=new Set(ids)
  return {...build,parts:build.parts.filter(p=>set.has(p.id)),connections:(build.connections??[]).filter(l=>set.has(l.shaft?.part)&&set.has(l.socket?.part)),belts:(build.belts??[]).filter(b=>set.has(b.a?.part)&&set.has(b.b?.part)),sceneLayers:{groups:[],hiddenPartIds:[]}}
 }
 const unitName=(scope,name)=>name||tr('Узел ','Subassembly ')+scope.replace('unit-','')
 function reset(){
  if(closed)return
  revision?.dispose();viewToken++;clearUrls()
  const snapshot=structuredClone(steps),operations=assembly?structuredClone(assembly.operations):null,config={...options},automatic=!manualEdited||options.detail!=='current'
  const descriptorsForAssembly=operations?assemblyPageDescriptors(operations,build,config):null,guides=config.sizeGuides?instructionSizeGuides(build.parts):[]
  book=instructionBook(operations??snapshot,instructionInventory(build.parts,partsCatalog,language,config.ids),{...config,descriptors:descriptorsForAssembly,guides});page=Math.max(0,Math.min(page,book.length-1))
  const descriptors=book;let plans=plannedTracks
  revision=createPageCache(book.length,async(i,renderSignal)=>{
   // The first browser paint precedes planning; the renderer is shared across pages.
   await new Promise(resolve=>requestAnimationFrame(resolve));renderSignal.throwIfAborted()
   const entry=descriptors[i],common={name:build.name,language,orientation:config.orientation,style:config.style,index:i,total:descriptors.length}
   if(entry.kind==='guides')return renderInstructionGuides({...common,rows:entry.rows,paper:config.paper})
   if(entry.kind==='inventory')return renderInstructionExtraPage({...common,kind:'inventory',rows:entry.rows,partCount:build.parts.length})
   if(entry.kind==='cover'){
    const blob=await shot({...build,sceneLayers:{groups:[],hiddenPartIds:[]}},'iso',undefined,[],renderSignal)
    renderSignal.throwIfAborted();if(!blob)throw Error('preview')
    return renderInstructionExtraPage({...common,kind:'cover',blob,partCount:build.parts.length,stepCount:(operations??snapshot).length})
   }
   if(operations){
    const renderOperation=async(entry,orientation=config.orientation)=>{
    const op=operations[entry.step],ids=[...op.beforeIds,...op.ids],doc=localDocument(ids),attach=op.kind==='attach'
    const unit=attach?unitName(op.childScope,op.childName):op.scopeId!=='root'?unitName(op.scopeId,op.scopeName):'',repeat=entry.repeat,previous=operations.slice(0,entry.step).reverse().find(o=>o.scopeId===op.scopeId)
    let inventoryRows,renderDoc=doc,tracks=op.tracks
    if(attach){
     const preview=await shot(localDocument(op.ids),'iso',undefined,[],renderSignal,{keepColors:true})
     if(!preview)throw Error('part_preview')
     inventoryRows=[{count:1,design:unit,label:unit,image:preview}]
     // Show a short segment of the already validated common translation.
     const scale=config.arrows?Math.min(1,60/op.motion.distance):0,delta=op.motion.delta.map(v=>v*scale),moving=new Set(op.ids)
     renderDoc={...doc,parts:doc.parts.map(p=>moving.has(p.id)?{...p,position:p.position.map((v,i)=>v+delta[i])}:p),connections:doc.connections.filter(l=>moving.has(l.shaft.part)===moving.has(l.socket.part)),belts:doc.belts.filter(b=>moving.has(b.a.part)===moving.has(b.b.part))}
     tracks=[{...op.motion,from:op.motion.to.map((v,i)=>v+delta[i])}]
    }else{
     inventoryRows=await visualInventory(op.ids,config,renderSignal)
     if(op.beforeIds.length===0)tracks=[]
     else if(config.arrows&&op.ids.length===1&&tracks[0]?.kind!=='manual'&&tracks[0]?.distance>0){
      const t=tracks[0],scale=Math.min(1,48/t.distance),delta=t.from.map((v,i)=>(v-t.to[i])*scale),id=op.ids[0]
      renderDoc={...doc,parts:doc.parts.map(p=>p.id===id?{...p,position:p.position.map((v,i)=>v+delta[i])}:p),connections:doc.connections.filter(l=>l.shaft.part!==id&&l.socket.part!==id),belts:doc.belts.filter(b=>b.a.part!==id&&b.b.part!==id)}
      tracks=[{...t,from:t.to.map((v,i)=>v+delta[i])}]
     }
    }
    const candidates=op.lockedView?[]:rankInstructionViews(worldBoxes,ids,op.ids,op.tracks,op.angle,{remaining:350000}).slice(0,5)
    let actualView=op.angle
    const blob=await shot(renderDoc,op.angle,op.ids,config.arrows?tracks:[],renderSignal,{autoView:!op.lockedView,viewCandidates:candidates,viewContinuity:1.0,keepColors:true,onView:angle=>{actualView=angle}})
    renderSignal.throwIfAborted();if(!blob)throw Error('preview')
    return renderInstructionPage({...common,orientation,stepIndex:entry.displayStep??entry.step,stepTotal:operations.length,note:op.note,operationLabel:attach?tr('Установите: ','Attach: ')+unit:repeat?tr('Соберите одинаковые узлы: ','Build identical units: ')+repeat.scopes.map(scope=>unitName(scope,operations.find(o=>o.scopeId===scope)?.scopeName)).join(' / '):unit?tr('Сборка: ','Build: ')+unit:'',inventoryTitle:attach?tr('Готовый узел','Completed subassembly'):undefined,inventoryRows,includeIds:attach||config.ids,blob,repeatCount:repeat?.count??1,rotationHint:!!previous&&(previous.angle!==actualView||actualView!==op.angle),viewLabel:tr(({iso:'3/4',front:'Спереди',side:'Справа',left:'Слева',rear:'Сзади 3/4',top:'Сверху',back:'Сзади',bottom:'Снизу','iso-left':'3/4 слева','iso-back-right':'3/4 сзади справа','high-front':'Спереди сверху','high-back':'Сзади сверху','high-right':'Справа сверху','high-left':'Слева сверху','low-front':'Спереди снизу','low-back':'Сзади снизу','low-right':'Справа снизу','low-left':'Слева снизу'})[actualView]??actualView,actualView),unresolved:op.tracks.filter(t=>t.kind==='manual').length})
    }
    if(entry.kind==='panels'){
     const panels=[];for(const panel of entry.panels)panels.push(await renderOperation(panel,config.orientation==='portrait'?'landscape':'portrait'))
     return renderInstructionPanels(panels,common)
    }
    return renderOperation(entry)
   }
   plans??=planInstallation(build,snapshot,models,{preserveOrder:true,externalApproach:true})
   const step=entry.step,s=snapshot[step],ids=new Set(snapshot.slice(0,step+1).flatMap(v=>v.ids)),doc={...build,parts:build.parts.filter(p=>ids.has(p.id)),connections:(build.connections??[]).filter(l=>ids.has(l.shaft.part)&&ids.has(l.socket.part)),belts:(build.belts??[]).filter(b=>ids.has(b.a.part)&&ids.has(b.b.part)),sceneLayers:{groups:[],hiddenPartIds:[]}}
   const tracks=plans[step],viewCandidates=automatic?rankInstructionViews(worldBoxes,[...ids],s.ids,tracks,s.angle,{remaining:1200000}).slice(0,8):[]
   const blob=await shot(doc,s.angle,s.ids,config.arrows?tracks:[],renderSignal,{autoView:automatic,viewCandidates,onView:angle=>{if(!renderSignal.aborted){s.angle=angle;steps[step].angle=angle;if(options.detail==='current'&&!manualEdited)originalSteps[step].angle=angle}}})
   const inventoryRows=await visualInventory(s.ids,config,renderSignal)
   renderSignal.throwIfAborted();if(!blob)throw Error('preview')
   return renderInstructionPage({...common,stepIndex:step,stepTotal:snapshot.length,note:s.note,inventoryRows,includeIds:config.ids,blob,unresolved:tracks.filter(t=>t.kind==='manual').length})
  })
  rail.replaceChildren();thumbs.length=0
  for(const [i,entry] of book.entries()){const b=btn('',()=>void show(i),'instruction-reader-thumb'),mini=el('img');mini.alt='';mini.loading='lazy';const meta=el('div');meta.append(el('strong',null,String(i+1)),el('span',null,entry.kind==='cover'?tr('Обложка','Cover'):entry.kind==='inventory'?tr('Детали','Parts'):entry.kind==='guides'?'1:1':entry.kind==='panels'?tr('Шаги ','Steps ')+(entry.displayStep+1)+'–'+(entry.displayStep+2):operations?.[entry.step]?.kind==='attach'?tr('Узел ','Unit ')+(entry.step+1):tr('Шаг ','Step ')+((entry.displayStep??entry.step)+1)));b.append(mini,meta);b.setAttribute('aria-label',tr('Страница ','Page ')+(i+1));rail.append(b);thumbs.push(b)}
  const unresolved=assembly?.report.unresolved??plannedTracks?.flat().filter(t=>t.kind==='manual').length??0
  count.textContent=build.parts.length+' '+tr('дет.','parts')+' · '+book.length+' '+tr('стр.','pages')+(assembly?.report.subassemblies?' · '+assembly.report.subassemblies+' '+tr('узл.','units'):'')+(unresolved?' · '+tr('Проверить: ','Review: ')+unresolved:'')
  count.toggleAttribute('data-warning',unresolved>0);count.title=unresolved?tr('Не для всех деталей найден безопасный прямолинейный путь. Проверьте отмеченные шаги.','Not all parts have a verified straight-line approach. Review the marked steps.') : ''
  void show(page)
 }
 async function show(i){
  if(closed||editing||!revision)return
  const cache=revision,token=++viewToken;page=Math.max(0,Math.min(book.length-1,i))
  refreshOperation();const current=page;label.textContent=(page+1)+' / '+book.length;prev.disabled=!page;next.disabled=page===book.length-1;retry.hidden=true
  thumbs.forEach((b,j)=>b.setAttribute('aria-current',j===page?'page':'false'));thumbs[page]?.scrollIntoView({block:'nearest',inline:'nearest'})
  clearImage();status.textContent=tr('Подготовка страницы ','Preparing page ')+(page+1)+'…'
  try{
   const result=await cache.get(current)
   if(closed||cache!==revision||token!==viewToken)return
   url=pageUrl(current,result);image.src=url;image.alt=tr('Страница ','Page ')+(current+1);image.hidden=false;status.textContent=''
   // Warm only the next page, avoiding a long up-front render for large builds.
   if(!downloading&&current+1<book.length)void cache.get(current+1).then(result=>{if(!closed&&cache===revision)pageUrl(current+1,result)}).catch(()=>{})
  }catch{if(!closed&&cache===revision&&token===viewToken){status.textContent=tr('Не удалось подготовить страницу.','Could not prepare page.');retry.hidden=false}}
 }
 async function exportPdf(){
  if(closed||downloading||editing||initializing)return
  downloading=true;syncControls();const cache=revision,config={...options},pages=[]
  try{
   for(let i=0;i<book.length;i++){lifetime.signal.throwIfAborted();download.textContent=tr('Подготовка ','Preparing ')+(i+1)+' / '+book.length;const result=await cache.get(i);if(closed||cache!==revision)return;if(i===page||Math.abs(i-page)<=3)pageUrl(i,result);pages.push(result)}
   if(closed||cache!==revision)return
   const blob=instructionPdf(pages,{paper:config.paper,orientation:config.orientation}),href=URL.createObjectURL(blob),a=el('a')
   a.href=href;a.download=build.name.replace(/[\\/:*?"<>|]/g,'-')+'-instructions.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(href),3000)
   status.textContent=tr('PDF готов.','PDF ready.')
  }catch{if(!closed)status.textContent=tr('Не удалось скачать PDF. Повторите попытку.','Could not download PDF. Retry.')}
  finally{downloading=false;if(!closed){download.textContent=tr('Скачать PDF','Download PDF');syncControls()}}
 }
 async function edit(){
  if(closed||downloading||editing||initializing)return
  if(assembly?.report.subassemblies&&!window.confirm(tr('Ручное редактирование преобразует подсборки в обычные шаги. Продолжить?','Manual editing converts subassemblies to flat steps. Continue?')))return
  editing=true;syncControls();viewToken++;revision?.dispose()
  await queue
  if(closed)return
  renderer?.dispose();renderer=null
  try{openInstructionEditor({document:build,selection,language,signal:lifetime.signal,save,partsCatalog,models,initialSteps:steps,onDone:updated=>{
   if(closed)return
   steps=updated;assembly=originalAssembly=null;sourcePlan=null;manualEdited=true;originalSteps=structuredClone(updated);plannedTracks=planInstallation(build,steps,models,{preserveOrder:true,externalApproach:true});originalTracks=plannedTracks;options.detail='current';detail.value='current';editing=false;syncControls();reset()
  }})}catch{editing=false;syncControls();reset();status.textContent=tr('Не удалось открыть редактор этапов.','Could not open step editor.')}
 }
 function dispose(){if(closed)return;closed=true;viewToken++;revision?.dispose();lifetime.abort();partImages.clear();clearUrls();signal.removeEventListener('abort',dispose);void queue.finally(()=>renderer?.dispose());dialog.remove()}
 dialog.addEventListener('close',dispose,{once:true});signal.addEventListener('abort',dispose,{once:true})
 dialog.addEventListener('keydown',e=>{if(editing||e.target.matches('input,select,textarea'))return;if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();void show(page+(e.key==='ArrowRight'?1:-1))}})
 document.body.append(dialog);dialog.showModal();syncControls();status.textContent=tr('Расчёт последовательности сборки…','Planning assembly order…')
 requestAnimationFrame(()=>requestAnimationFrame(()=>{if(closed)return;try{const result=initialAssemblyIntelligence(build,models,{catalog:partsCatalog,meshSweep:createInstructionSweepQuery(models)});applyResult(result);originalAssembly=assembly;originalRequested=requested;originalSteps=structuredClone(steps);originalTracks=plannedTracks;initializing=false;syncControls();reset()}catch{status.textContent=tr('Не удалось рассчитать инструкцию.','Could not plan instructions.')}}))
}
