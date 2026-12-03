import {blackBox} from '../feedback/black-box.js?v=2'
import {inspectVersions} from '../feedback/version-inspector.js?v=1'
import { crashRecovery } from '../feedback/crash-recovery.js?v=1'
import {openSystemCheck} from './system-check-ui.js?v=5'
import { analyzeSupportReport } from '../feedback/diagnostic-analysis.js?v=2'
import { diagnosticFilename, diagnosticLimit, supportReport, validSupportReport, clearSupportDiagnostics } from '../feedback/support-diagnostics.js?v=7'
import {telegramIcon} from './telegram-icons.js'
import {supportFaq,supportGreeting} from './support-faq.js?v=1'
export const controlEl=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e}
export function controlIcon(kind){
 if(['headset','shield','trash','clock','star','plus','check','user','menu'].includes(kind)){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),p=document.createElementNS(svg.namespaceURI,'path')
  const paths={headset:'M3 14v-3a9 9 0 0 1 18 0v5a4 4 0 0 1-4 4h-4M3 12h3v6H4a1 1 0 0 1-1-1zm18 0h-3v6h2a1 1 0 0 0 1-1z',shield:'m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6z',trash:'M3 6h18M9 6V3h6v3m4 0-1 15H6L5 6m5 4v7m4-7v7',clock:'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',star:'m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z',plus:'M12 5v14M5 12h14',check:'m5 12 4 4L19 6',user:'M20 21v-2a5 5 0 0 0-5-5H9a5 5 0 0 0-5 5v2m12-13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',menu:'M5 12h.01M12 12h.01M19 12h.01'}
  for(const [k,v] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))svg.setAttribute(k,v)
  p.setAttribute('d',paths[kind]);svg.append(p);return svg
 }
 return telegramIcon(document,kind)
}
export function controlButton(label,fn,kind,cls='workspace-action'){const b=controlEl('button',cls);b.type='button';if(kind)b.append(controlIcon(kind));b.append(controlEl('span',null,label));b.onclick=fn;return b}
export async function controlRequest(route,data,signal,fetcher=globalThis.fetch){
 const r=await fetcher('/api/control/'+route,{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',signal,headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(data)})
 const d=await r.json();if(!r.ok)throw Error(d.error??'control_request_failed')
 return d
}

function diagnosticsChoice(lang,getArea,version,getContext){
 const ru=lang!=='en',t=(a,b)=>ru?a:b,root=controlEl('div','cc-diagnostics-choice'),consent=controlEl('input'),label=controlEl('label','cc-muted'),details=controlEl('details','cc-diagnostics'),preview=controlEl('pre'),summary=controlEl('summary',null,t('Посмотреть технический отчёт','Preview technical report'))
 consent.type='checkbox';label.append(consent,document.createTextNode(t(' Приложить технический отчёт к обращению (необязательно)',' Attach technical report to this case (optional)')))
 details.append(summary,preview);details.hidden=true;root.append(label,controlEl('small','cc-muted',t('Технические события за последние 30 минут. Отчёт передаётся только с твоего согласия и хранится до 30 дней.','Technical events from the last 30 minutes. Sent only with your consent and retained for up to 30 days.')),details)
 const fixture=controlEl('input'),fixtureLabel=controlEl('label','cc-muted');fixture.type='checkbox';fixtureLabel.hidden=!blackBox.hasFixture;fixtureLabel.append(fixture,document.createTextNode(t(' Включить записанный механический пример (расположение деталей и соединения)',' Include recorded mechanical fixture (part poses and connections)')));root.append(fixtureLabel)
 let report=null
 fixture.onchange=()=>{if(consent.checked)consent.onchange()}
 consent.onchange=()=>{try{report=consent.checked?supportReport(window,version,getArea(),getContext?.(),fixture.checked):null;preview.textContent=report?JSON.stringify(report,null,2):'';details.hidden=!report}catch{report=null;consent.checked=false;details.hidden=false;preview.textContent=t('Не удалось подготовить отчёт. Сообщение можно отправить без него.','Could not prepare the report. You can send your message without it.')}}
 return {root,consent,getReport:()=>report}
}
async function attachDiagnostics(request,id,report,language){
 const bytes=new TextEncoder().encode(JSON.stringify(report))
 if(bytes.length>diagnosticLimit)throw Error('diagnostic_limit')
 let binary='';for(const byte of bytes)binary+=String.fromCharCode(byte)
 return request({action:'attach',id,name:diagnosticFilename,mime:'application/json',data:btoa(binary),language,consent:true})
}
function showDiagnostics(data,bytes){
 const report=JSON.parse(new TextDecoder().decode(bytes));if(!validSupportReport(report))throw Error('invalid_diagnostic')
 const dialog=controlEl('dialog','cc-diagnostic-dialog'),title=controlEl('h2',null,'BrickLab Diagnostics'),pre=controlEl('pre',null,JSON.stringify(report,null,2)),ru=document.documentElement.lang!=='en'
 const close=controlButton(ru?'Закрыть':'Close',()=>dialog.close(),'x')
 const save=controlButton(ru?'Скачать JSON':'Download JSON',()=>saveSupportBytes(data.name,bytes),'box')
 const t=(a,b)=>ru?a:b,env=report.environment,context=report.context,errors=report.events.filter(e=>e.state==='error'),network=report.events.filter(e=>e.http!==null&&e.http>=400),metrics=controlEl('div','cc-diagnostic-metrics')
 for(const [label,value] of [[t('Версия приложения','App version'),report.appVersion],[t('Ошибки','Errors'),errors.length],[t('Ошибки HTTP','HTTP errors'),network.length],[t('Браузер','Browser'),env.browser],[t('Движок','Engine'),env.engine],[t('Устройство','Device'),env.model],[t('Система','OS'),env.os],[t('Раздел','Area'),report.area],[t('Набор / страница','Set / page'),[context.set,context.page].filter(x=>x!==null).join(' / ')||null],[t('Детали / соединения','Parts / connections'),[context.parts,context.connections].map(x=>x??'—').join(' / ')]]){const card=controlEl('div','cc-detail-record');card.append(controlEl('small',null,label),controlEl('strong',null,String(value??'—')));metrics.append(card)}
 const findings=controlEl('details','cc-diagnostics'),findingRows=controlEl('div','cc-diagnostic-events');findings.open=true
 const labels={'rate-limit':t('API вернул 429','API returned 429'),'server-http':t('Сервер вернул 5xx','Server returned 5xx'),'client-http':t('Запрос отклонён (4xx)','Request rejected (4xx)'),'missing-browser-api':t('Вызов отсутствующего API браузера','Unavailable browser API called'),'storage-quota':t('Исчерпана квота хранилища','Storage quota exceeded'),'webgl-context-lost':t('Потерян контекст WebGL','WebGL context lost'),'webgl-init':t('Не удалось запустить WebGL','WebGL initialization failed'),'timeout':t('Истекло время ожидания','Operation timed out'),'module-load':t('Возможный сбой загрузки модуля','Possible module loading failure'),'network-or-browser':t('Возможная проблема сети или браузера','Possible network or browser problem'),'javascript':t('Исключение JavaScript','JavaScript exception'),'pdf-failure':t('Сбой этапа PDF, причина не установлена','PDF stage failed, cause unknown'),'unclassified':t('Причина не установлена','Cause unknown'),'system-check-failure':t('Не пройдена проверка устройства','Device check failed')}
 const confidence={high:t('Прямой признак','Direct evidence'),medium:t('Вероятная категория','Likely category'),low:t('Недостаточно данных','Insufficient evidence')}
 const groups=analyzeSupportReport(report)
 findings.append(controlEl('summary',null,t('Анализ ошибок','Error analysis')+' · '+groups.length),controlEl('small','cc-muted',t('Группы и признаки относятся только к этому отчёту; первопричина может отличаться.','Groups and evidence apply only to this report; the root cause may differ.')),findingRows)
 if(!groups.length)findingRows.append(controlEl('p',null,t('В отчёте нет зарегистрированных ошибок.','No recorded errors in this report.')))
 for(const g of groups){const card=controlEl('article','cc-detail-record');card.append(controlEl('strong','cc-error',labels[g.kind]),controlEl('small',null,[confidence[g.confidence],g.stage,g.code,g.http===null?null:'HTTP '+g.http,'×'+g.count].filter(Boolean).join(' · ')));if(g.frame)card.append(controlEl('small',null,g.frame));for(const id of g.requestIds)card.append(controlEl('code','cc-request-id',id));findingRows.append(card)}
 const capabilities=controlEl('details','cc-diagnostics'),capSummary=controlEl('summary',null,t('Возможности браузера','Browser capabilities')),capRows=controlEl('div','cc-diagnostic-metrics');for(const [key,value] of Object.entries(env.capabilities)){const card=controlEl('div','cc-detail-record');card.append(controlEl('small',null,key),controlEl('strong',value===false?'cc-error':null,value===null?'—':value?'✓':'×'));capRows.append(card)}capabilities.append(capSummary,capRows)
 const timeline=controlEl('details','cc-diagnostics'),events=controlEl('div','cc-diagnostic-events');timeline.open=true;timeline.append(controlEl('summary',null,t('Этапы и ошибки','Stages and errors')+' · '+report.events.length),events);for(const e of [...report.events].reverse()){const row=controlEl('article','cc-detail-record');row.append(controlEl('strong',e.state==='error'?'cc-error':null,e.stage+' · '+e.state),controlEl('small',null,new Date(e.at).toLocaleTimeString()+' · '+[e.area,e.set,e.page===null?null:'p. '+e.page,e.http===null?null:'HTTP '+e.http,e.ms===null?null:e.ms+' ms',e.error,e.code].filter(Boolean).join(' · ')));if(e.frames.length)row.append(controlEl('pre',null,e.frames.join('\n')));if(e.requestId)row.append(controlEl('code','cc-request-id','Request ID: '+e.requestId));events.append(row)}
 const performance=controlEl('details','cc-diagnostics');performance.append(controlEl('summary',null,t('Производительность редактора','Editor performance')))
 const windows=report.performance?.windows??[]
 if(!windows.length)performance.append(controlEl('p','account-muted',t('Нет недавних замеров редактора.','No recent editor samples.')))
 else{performance.append(controlEl('p','account-muted',t('Активный FPS исключает интервалы более 250 мс, включая возможные длительные зависания. CPU-время не равно времени GPU. Счётчики относятся к основному проходу без контуров. Коллизии включают вызовы кинематики.','Active FPS excludes gaps over 250 ms, including possible severe stalls. CPU time is not GPU time. Counters refer to the main pass, excluding outlines. Collision timings include kinematics calls.')));const list=controlEl('div','cc-diagnostic-events');const ms=v=>v===null?'—':v+' ms';for(const w of [...windows].reverse()){const card=controlEl('article','cc-detail-record');card.append(controlEl('strong',null,new Date(w.at).toLocaleTimeString()+' · '+(w.mode??'—')),controlEl('p',null,t('Кадры / активный FPS / P95 интервала: ','Frames / active FPS / interval P95: ')+w.frames+' / '+(w.activeFps??'—')+' / '+ms(w.frameP95Ms)),controlEl('p',null,t('CPU отрисовки, среднее / максимум: ','Render CPU, avg / max: ')+ms(w.cpuRender.avgMs)+' / '+ms(w.cpuRender.maxMs)),controlEl('p',null,t('Вызовы / треугольники / геометрии / текстуры: ','Calls / triangles / geometries / textures: ')+[w.graphics.calls,w.graphics.triangles,w.graphics.geometries,w.graphics.textures].map(v=>v??'—').join(' / ')));if(w.scheduleWait?.count)card.append(controlEl('small',null,t('Ожидание запрошенного кадра, среднее / максимум: ','Requested frame wait, avg / max: ')+ms(w.scheduleWait.avgMs)+' / '+ms(w.scheduleWait.maxMs)));for(const [key,value] of Object.entries(w.ops))if(value.count)card.append(controlEl('small',null,key+' · '+value.count+' × · '+ms(value.avgMs)+' / '+ms(value.maxMs)));if(w.longTasks.count)card.append(controlEl('small',null,t('Длинные задачи: ','Long tasks: ')+w.longTasks.count+' · '+ms(w.longTasks.maxMs)));if(w.collisionBudget)card.append(controlEl('small','cc-error',t('Лимит коллизий: ','Collision budget: ')+w.collisionBudget));list.append(card)}performance.append(list)}
 const recovery=controlEl('details','cc-diagnostics');recovery.append(controlEl('summary',null,t('Восстановление после сбоя','Crash recovery')))
 const rec=report.recovery
 if(!rec)recovery.append(controlEl('p','account-muted',t('Нет сохранённых контрольных точек.','No saved checkpoints.')))
 else{recovery.append(controlEl('p','account-muted',t('Незавершённая сессия не доказывает аварию. Состояние относится только к этой вкладке.','An unfinished session does not prove a crash. State is limited to this tab.')),controlEl('p',null,t('Пониженная графика: ','Reduced graphics: ')+(rec.safeMode?t('включена','on'):t('выключена','off'))));for(const [label,c] of [[t('Предыдущая сессия','Previous session'),rec.previous],[t('Текущая сессия','Current session'),rec.current]])if(c){const item=controlEl('div','cc-detail-record');item.append(controlEl('strong',null,label),controlEl('small',null,[new Date(c.at).toLocaleString(),c.phase,c.issue,c.ms===null?null:c.ms+' ms',c.clean?t('обычное завершение','normal exit'):t('нет отметки завершения','no exit marker')].filter(Boolean).join(' · ')));recovery.append(item)}}
 const versions=controlEl('details','cc-diagnostics');versions.append(controlEl('summary',null,t('Версии и кэш','Versions and cache')))
 const vc=report.versionCheck;if(vc){versions.append(controlEl('p',null,vc.client+' / '+vc.server+' · '+vc.status),controlEl('code','cc-request-id',vc.build));for(const m of vc.modules)versions.append(controlEl('small',null,m.path+' · '+(m.loaded.join(', ')||'—')+' / '+m.expected+' · '+m.status),controlEl('div'))}else versions.append(controlEl('p','account-muted',t('Проверка не запускалась.','Check not run.')))
 const history=controlEl('details','cc-diagnostics');history.append(controlEl('summary',null,t('Журнал операций','Operation history')))
 for(const e of report.blackBox?.events??[])history.append(controlEl('p',null,[new Date(e.at).toLocaleTimeString(),e.kind,e.mode,e.design,e.parts,e.connections,e.contact].filter(x=>x!==null).join(' · ')))
 if(report.blackBox?.fixture){const output=controlEl('pre'),run=controlButton(t('Повторить расчёт механики','Replay mechanics computation'),async()=>{run.disabled=true;try{const {replayMechanics}=await import('../feedback/mechanics-replay.js?v=2');output.textContent=JSON.stringify(await replayMechanics(report.blackBox.fixture),null,2)}catch{output.textContent=t('Не удалось воспроизвести пример.','Unable to replay fixture.')}finally{run.disabled=false}},'box');history.append(controlEl('p','account-muted',t('Сравнение результата расчёта без изменения сборок. Для коллизий загружается штатная геометрия; достижение лимита расчёта не считается регрессией.','Compare solver results without changing builds. Collision replay loads catalog geometry; calculation budget results are inconclusive.')),run,output)}
 const raw=controlEl('details','cc-diagnostics');raw.append(controlEl('summary',null,t('Полный JSON','Full JSON')),pre);dialog.append(title,metrics,findings,capabilities,performance,recovery,versions,history,timeline,raw,save,close);dialog.addEventListener('close',()=>dialog.remove(),{once:true});document.body.append(dialog);dialog.showModal()
}
function saveSupportBytes(name,bytes){
 const url=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'})),a=controlEl('a')
 a.href=url;a.download=name;a.rel='noopener';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000)
}
export async function downloadSupportFile(request,id,attachmentId){
 const d=await request({id,attachmentId}),bytes=Uint8Array.from(atob(d.data),x=>x.charCodeAt(0));if(d.name===diagnosticFilename){showDiagnostics(d,bytes);return}saveSupportBytes(d.name,bytes)
}
export function controlMessageList(messages,lang,download){
 const list=controlEl('div','cc-messages')
 for(const m of messages??[]){const node=controlEl('article','cc-message cc-'+m.sender),label=m.sender==='bot'?(lang==='en'?'Automatic helper':'Автоматический помощник'):m.sender==='operator'?(lang==='en'?'Support':'Поддержка'):(lang==='en'?'Visitor':'Посетитель');node.append(controlEl('small',null,label),controlEl('p',null,m.body),controlEl('time',null,new Date(m.createdAt).toLocaleString(lang)));if(m.attachment&&download){const a=controlButton((m.attachment.name===diagnosticFilename?'BrickLab Diagnostics':m.attachment.name)+' · '+Math.ceil(m.attachment.size/1024)+' KB',async()=>{a.disabled=true;try{await download(m.attachment.id)}catch{a.title=lang==='en'?'Download failed':'Не удалось скачать'}finally{a.disabled=false}},'box','workspace-action');node.append(a)}list.append(node)}
 return list
}
export function mountControlCenter({getAccount,getLanguage,getArea,isReady,onNotices,getContext,appVersion='diagnostics-8'}){
 const ru=()=>getLanguage()!=='en',tr=(a,b)=>ru()?a:b,launcher=controlButton('BrickLab Support',open,'headset','cc-launcher'),counter=document.querySelector('[data-live-online]'),live=document.querySelector('[data-live-metrics]'),badge=controlEl('span','cc-unread')
 launcher.hidden=true;badge.hidden=true;launcher.append(badge);launcher.setAttribute('aria-label','BrickLab Support');document.body.append(launcher)
 let checkDialog=null,panel=null,body=null,heading=null,activeId=null,owner=null,busy=false,polling=false,online=false,serial=0,latest=[],announcements=[],readyCookie=false
 const request=(data)=>controlRequest('support',data)
 function accountKey(){const a=getAccount();return a?.signedIn?a.ownerId:'guest'}
 function updateOwner(){const next=accountKey();if(next===owner)return;if(owner!==null)clearSupportDiagnostics();owner=next;serial++;activeId=null;latest=[];announcements=[];badge.hidden=true;onNotices?.([]);close()}
 function close(){checkDialog?.stopSystemCheck();checkDialog=null;panel?.remove();panel=null;body=null;heading=null;activeId=null;launcher.setAttribute('aria-expanded','false')}
 function updateNotices(){badge.hidden=!latest.some(x=>x.unread);badge.textContent=String(latest.filter(x=>x.unread).length)
  onNotices?.([...latest.filter(x=>x.unread).map(x=>({kind:'support',id:x.id,body:x.preview,at:x.updatedAt,read:false})),...announcements.map(x=>({kind:'announcement',id:x.id,body:x.body,at:x.createdAt,read:x.read}))])}
 async function beat(){
  if(!isReady()||document.hidden)return
  updateOwner();launcher.hidden=false
  try{
   const d=await controlRequest('presence',{area:getArea()});readyCookie=true
   if(counter){counter.hidden=false;counter.textContent=d.online+' '+tr('онлайн','online')}
   if(live&&getArea()==='home'){live.replaceChildren(...[['users',tr('Онлайн','Online'),d.online],['box',tr('В редакторе','In editor'),d.editor],['news',tr('По инструкции','Instructions'),d.sets],['zap',tr('Кинематика','Kinematics'),d.kinematics]].map(([icon,label,value])=>{const x=controlEl('div','cc-live-metric');x.append(controlIcon(icon),controlEl('strong',null,String(value)),controlEl('span',null,label));return x}));live.hidden=false}else if(live)live.hidden=true
   await refresh()
  }catch{if(counter)counter.hidden=true;if(live)live.hidden=true}
 }
 async function refresh(){
  if(polling||!readyCookie||!isReady()||document.hidden)return;polling=true
  const key=owner,version=serial
  try{
   const data=await request({action:'list'});if(version!==serial||key!==accountKey())return;latest=data.items;online=data.operatorOnline===true
   if(key!=='guest'){const a=await controlRequest('announcements',{action:'list'});if(version!==serial||key!==accountKey())return;announcements=a.items}
   updateNotices();if(heading)heading.textContent=online?tr('Оператор онлайн','Operator online'):tr('Ответим в ближайшее время','We will respond soon')
   if(panel&&activeId&&!busy)await thread(activeId,true)
   else if(panel&&!activeId&&!busy&&body.dataset.view==='list')renderList()
  }catch{}finally{polling=false}
 }
 function error(){if(body)body.append(controlEl('p','cc-error',tr('Не удалось выполнить запрос. Попробуй ещё раз.','Request failed. Try again.')))}
 async function open(id){
  if(panel){if(typeof id==='string')void thread(id);return}
  if(!isReady())return;updateOwner();panel=controlEl('section','cc-support');panel.setAttribute('aria-label','BrickLab Support');launcher.setAttribute('aria-expanded','true')
  const head=controlEl('header','cc-head'),title=controlEl('div');title.append(controlEl('strong',null,'BrickLab Support'));heading=controlEl('small',null,online?tr('Оператор онлайн','Operator online'):tr('Ответим в ближайшее время','We will respond soon'));title.append(heading);head.append(controlIcon('headset'),title,controlButton(tr('Закрыть','Close'),close,'x','cc-close'))
  body=controlEl('div','cc-body');panel.append(head,body);document.body.append(panel);renderList()
  if(!readyCookie)await beat();else await refresh()
  if(typeof id==='string')void thread(id);else if(panel&&!activeId&&body.dataset.view==='list')renderList()
 }
 function systemCheckButton(diagnostic){return controlButton(tr('Проверить устройство','Check device'),()=>{if(checkDialog?.open)return;checkDialog=openSystemCheck({lang:getLanguage(),onComplete:()=>{if(diagnostic?.consent.checked){diagnostic.consent.checked=false;diagnostic.consent.dispatchEvent(new Event('change'))}}})},'shield')}
 function recoveryControls(){
  const root=controlEl('div','cc-recovery'),rec=crashRecovery.snapshot()
  if(rec?.previous){const c=rec.previous,notice=controlEl('div','cc-detail-record');notice.append(controlEl('strong',null,tr('Предыдущая сессия','Previous session')),controlEl('p',null,c.clean?tr('Сохранён признак технического сбоя предыдущей сессии.','A technical issue was saved from the previous session.'):tr('Предыдущая сессия не имеет отметки обычного завершения. Это не обязательно авария.','Previous session has no normal exit marker. This does not necessarily mean a crash.')),controlEl('small','cc-muted',[c.phase,c.issue,new Date(c.at).toLocaleString()].filter(Boolean).join(' · ')),controlEl('small','cc-muted',tr('Можно приложить эти сведения к техническому отчёту.','You can include this information in a technical report.')),controlButton(tr('Скрыть сведения','Dismiss details'),()=>{crashRecovery.dismiss();renderList()},'x'));root.append(notice)}
  const mode=controlEl('label','cc-muted'),toggle=controlEl('input');toggle.type='checkbox';toggle.checked=crashRecovery.safeMode;toggle.onchange=()=>crashRecovery.setSafeMode(toggle.checked)
  mode.append(toggle,document.createTextNode(tr(' Пониженная графика при следующем открытии редактора',' Reduced graphics next time the editor opens')))
  root.append(mode,controlEl('small','cc-muted',tr('Действует в этой вкладке до перезагрузки. Сборки и постоянные настройки не меняются.','Applies in this tab until reload. Builds and permanent settings stay unchanged.')))
  return root
 }
 function advancedDiagnostics(){
  const root=controlEl('div','cc-recovery'),status=controlEl('p','cc-muted'),toggle=controlEl('input'),label=controlEl('label','cc-muted')
  toggle.type='checkbox';toggle.checked=blackBox.armed;toggle.onchange=()=>blackBox.arm(toggle.checked)
  label.append(toggle,document.createTextNode(tr(' Записать следующий поддерживаемый механический расчёт',' Record next supported mechanics calculation')))
  const check=controlButton(tr('Проверить версии приложения','Check app versions'),async()=>{check.disabled=true;const version=serial;try{const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),6000);let result;try{result=await inspectVersions(window,appVersion,controller.signal)}finally{clearTimeout(timer)}if(version!==serial)return;status.textContent=result.client+' / '+result.server+' · '+(result.status==='mismatch'?tr('Обнаружено различие версий. Сохрани сборку перед обновлением страницы.','Version mismatch. Save your build before reloading.'):tr('Различий в наблюдаемых версиях не найдено.','No mismatch in observed versions.'))}catch{status.textContent=tr('Не удалось проверить версии.','Version check unavailable.')}finally{check.disabled=false}},'shield')
  root.append(check,status,label,controlButton(tr('Удалить запись механики','Discard mechanics recording'),()=>{blackBox.arm(false);renderList()},'trash'),controlEl('small','cc-muted',blackBox.hasFixture?tr('Механический пример записан. Открой новое обращение или приложи отчёт.','Mechanics fixture recorded. Open a case or attach a report.'):tr('Запись выполняется один раз после включения.','Recording runs once after enabling.')),controlEl('small','cc-muted',tr('До 48 обычных деталей, коллизии до 12 уникальных артикулов, без электрики и ремней. Запись остаётся локальной, её можно отдельно включить в отчёт.','Up to 48 ordinary parts, collision replay up to 12 unique designs, no electrical parts or belts. Recording stays local; inclusion in a report is separately optional.')))
  return root
 }
 function renderList(){
  if(!body)return;activeId=null;body.dataset.view='list'
  body.replaceChildren(controlEl('h3',null,tr('Чем помочь?','How can we help?')))
  const topics=controlEl('div','cc-topics')
  for(const [id,label,icon] of [['editor',tr('Редактор и сборки','Editor and builds'),'box'],['account',tr('Аккаунт','Account'),'user'],['payment',tr('Оплата и Plus','Payments and Plus'),'shield'],['other',tr('Другой вопрос','Other question'),'chat']])topics.append(controlButton(label,()=>renderFaq(id,label),icon))
  body.append(topics,systemCheckButton(),recoveryControls(),advancedDiagnostics())
  if(latest.length){body.append(controlEl('h3',null,tr('Мои обращения','My conversations')));for(const x of latest){const btn=controlButton('#'+x.number+' · '+(x.preview||'').slice(0,90),()=>thread(x.id),'chat','cc-case');if(x.unread)btn.classList.add('cc-new');body.append(btn)}}
  if(announcements.length){body.append(controlEl('h3',null,tr('Объявления','Announcements')));for(const a of announcements){const card=controlEl('article','cc-announcement');card.append(controlEl('p',null,a.body));if(!a.read)card.append(controlButton(tr('Прочитано','Mark read'),async()=>{try{await controlRequest('announcements',{action:'read',id:a.id});a.read=true;updateNotices();renderList()}catch{error()}},'check'));body.append(card)}}
  body.append(controlEl('small','cc-muted',tr('Не отправляй пароли, коды доступа или платёжные данные. Гостевой чат доступен в этом браузере.','Do not send passwords, access codes or payment data. Guest chat is available in this browser.')))
 }
 function renderFaq(category,label){
  if(!body)return;activeId=null;body.dataset.view='faq'
  const questions=controlEl('div','cc-faq');const items=supportFaq(category,getLanguage());
  for(const item of items){const details=controlEl('details','cc-faq-item'),summary=controlEl('summary',null,item.question),answer=controlEl('p',null,item.answer);details.append(summary,answer);questions.append(details)}
  body.replaceChildren(controlButton(tr('Все категории','All categories'),renderList,'arrow'),controlEl('h3',null,label),controlEl('small','cc-muted',tr('Часто задаваемые вопросы','Frequently asked questions')),questions,controlEl('small','cc-muted',tr('Не нашёл решение?','Still need help?')),controlButton(tr('Написать в поддержку','Contact support'),()=>compose(category,label),'chat','workspace-action primary'))
 }
 function compose(category,label){
  if(!body)return;activeId=null;body.dataset.view='compose';const area=controlEl('textarea');area.maxLength=2000;area.placeholder=tr('Опиши проблему…','Describe your issue…');area.setAttribute('aria-label',area.placeholder)
  const diagnostic=diagnosticsChoice(getLanguage(),getArea,appVersion,getContext)
  const submit=controlButton(tr('Отправить','Send'),async()=>{if(busy||!area.value.trim())return;busy=true;submit.disabled=true;const version=serial
   try{const report=diagnostic.getReport();if(!readyCookie)await beat();if(version!==serial)return;const d=await request({action:'create',category,language:ru()?'ru':'en',body:area.value.trim()});if(version!==serial||!panel)return;let failed=false;if(report){try{await attachDiagnostics(request,d.id,report,ru()?'ru':'en')}catch{failed=true}}if(version===serial&&panel){await thread(d.id);if(failed&&body&&activeId===d.id)body.append(controlEl('p','cc-error',tr('Обращение создано, но отчёт не прикрепился. Можно отправить его отдельно.','Case created, but the report was not attached. You can send it separately.')))}}catch{error()}finally{busy=false;submit.disabled=false}
  },'send','workspace-action primary')
  const greeting=controlEl('article','cc-message cc-bot cc-greeting');greeting.append(controlEl('small',null,tr('Автоматический помощник','Automatic helper')),controlEl('p',null,supportGreeting(getLanguage())))
  body.replaceChildren(controlButton(tr('Назад к вопросам','Back to questions'),()=>renderFaq(category,label),'arrow'),greeting,area,systemCheckButton(diagnostic),diagnostic.root,submit);area.focus()
 }
 async function thread(id,background=false){
  if(!body)return;const version=serial,was=activeId;activeId=id;body.dataset.view='thread'
  try{const d=await request({action:'thread',id});if(version!==serial||!body||activeId!==id)return
   const previous=body.querySelector('textarea')?.value??'',existing=body.querySelector('.cc-messages'),bottom=existing?existing.scrollHeight-existing.scrollTop-existing.clientHeight<45:true
   if(background&&was===id&&existing){const next=controlMessageList(d.messages,getLanguage(),a=>downloadSupportFile(x=>request({action:'download',...x}),id,a));existing.replaceChildren(...next.childNodes);if(bottom)existing.scrollTop=existing.scrollHeight;latest=latest.map(x=>x.id===id?{...x,unread:false}:x);updateNotices();if(body.dataset.status===d.status)return}
   const list=controlMessageList(d.messages,getLanguage(),a=>downloadSupportFile(x=>request({action:'download',...x}),id,a));body.dataset.status=d.status;body.replaceChildren(controlButton(tr('Все обращения','All conversations'),renderList,'arrow'),controlEl('h3',null,'#'+d.number),list)
   if(d.status==='resolved'){body.append(controlEl('p',null,tr('Обращение решено','Resolved')));if(!d.rating){const stars=controlEl('div','cc-stars');for(let n=1;n<=5;n++)stars.append(controlButton(String(n),async()=>{try{await request({action:'rating',id,rating:n});await thread(id)}catch{error()}},'star'));body.append(stars)}body.append(controlButton(tr('Открыть снова','Reopen'),async()=>{try{await request({action:'visitor_reopen',id});await thread(id)}catch{error()}},'chat'))}
   else{const area=controlEl('textarea');area.maxLength=2000;area.value=previous;area.placeholder=tr('Сообщение…','Message…');area.setAttribute('aria-label',area.placeholder);const send=controlButton(tr('Отправить','Send'),async()=>{if(busy||!area.value.trim())return;busy=true;send.disabled=true;try{await request({action:'send',id,body:area.value.trim()});area.value='';await thread(id)}catch{error()}finally{busy=false;send.disabled=false}},'send','workspace-action primary');const file=controlEl('input');file.type='file';file.accept='.bricklab,.json,image/png,image/jpeg,image/webp';file.hidden=true
    const attach=controlButton(tr('Прикрепить файл (до 2 МБ)','Attach file (up to 2 MB)'),()=>file.click(),'box')
    file.onchange=async()=>{const f=file.files?.[0];if(!f||busy)return;if(f.size>2097152){error();return}if(!confirm(tr('Передать этот файл администратору?','Share this file with support?')))return;busy=true;attach.disabled=true
     try{const mime=/\.(bricklab|json)$/i.test(f.name)?'application/json':f.type,data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=reject;reader.readAsDataURL(f)});await request({action:'attach',id,name:f.name,mime,data,language:ru()?'ru':'en'});await thread(id)}catch{error()}finally{busy=false;attach.disabled=false;file.value=''}}
    const solved=controlButton(tr('Вопрос решён','Issue solved'),async()=>{try{await request({action:'visitor_resolve',id});await thread(id)}catch{error()}},'check')
    const diagnostics=diagnosticsChoice(getLanguage(),getArea,appVersion,getContext),sendDiagnostics=controlButton(tr('Отправить технический отчёт','Send technical report'),async()=>{const report=diagnostics.getReport();if(!report||busy)return;busy=true;sendDiagnostics.disabled=true;const version=serial;try{await attachDiagnostics(request,id,report,ru()?'ru':'en');if(version===serial&&activeId===id)await thread(id)}catch{error()}finally{busy=false;sendDiagnostics.disabled=false}},'box');sendDiagnostics.disabled=true;diagnostics.consent.addEventListener('change',()=>{sendDiagnostics.disabled=!diagnostics.consent.checked});
    body.append(area,send,file,attach,systemCheckButton(diagnostics),diagnostics.root,sendDiagnostics,solved)}
   list.scrollTop=list.scrollHeight;latest=latest.map(x=>x.id===id?{...x,unread:false}:x);updateNotices()
  }catch{if(!background)error()}
 }
 async function notice(n){if(n.kind==='support')return open(n.id);await open();if(panel&&activeId)renderList();if(n.kind==='announcement'&&owner!=='guest'){try{await controlRequest('announcements',{action:'read',id:n.id});await refresh();if(body&&!activeId)renderList()}catch{error()}}}
 let beating=false;const tick=async()=>{if(beating)return;beating=true;try{await beat()}finally{beating=false}}
 setInterval(tick,30000);setInterval(()=>{if(panel)void refresh()},5000)
 window.addEventListener('focus',tick);document.addEventListener('visibilitychange',tick);window.addEventListener('hashchange',tick)
 return {start:tick,open,notice,reset(){const changed=owner!==accountKey();updateOwner();if(changed)void tick()}}
}
