import {controlEl as el,controlButton as btn,controlRequest,downloadSupportFile} from './control-ui.js?v=diagnostics-8'

export function renderDiagnosticRegistry({lang,signal,fetcher}){
 const ru=lang!=='en',t=(a,b)=>ru?a:b,root=el('section','cc-admin cc-registry'),status=el('p','account-muted'),metrics=el('div','cc-diagnostic-metrics'),list=el('div','cc-registry-list'),filters=el('div','community-actions')
 const period=el('select'),search=el('input'),sort=el('select')
 let data=null,serial=0
 const call=d=>controlRequest('admin',d,signal,fetcher)
 const labels={'rate-limit':t('Лимит запросов','Rate limit'),'server-http':t('Ошибка сервера','Server error'),'client-http':t('Запрос отклонён','Request rejected'),'missing-browser-api':t('Отсутствующий API браузера','Unavailable browser API'),'storage-quota':t('Квота хранилища','Storage quota'),'webgl-context-lost':t('Потеря контекста WebGL','WebGL context lost'),'webgl-init':t('Ошибка запуска WebGL','WebGL initialization failure'),'timeout':t('Тайм-аут','Timeout'),'module-load':t('Загрузка модуля','Module loading'),'network-or-browser':t('Сеть или браузер','Network or browser'),'javascript':t('Исключение JavaScript','JavaScript exception'),'pdf-failure':t('Сбой PDF','PDF failure'),'unclassified':t('Причина не установлена','Unclassified'),'system-check-failure':t('Проверка устройства не пройдена','Device check failed')}
 const option=(parent,value,label)=>{const o=el('option',null,label);o.value=value;parent.append(o)}
 for(const n of [1,7,30])option(period,String(n),t(n===1?'Последние сутки':'Последние '+n+' дней',n===1?'Last 24 hours':'Last '+n+' days'))
 period.value='30';period.setAttribute('aria-label',t('Период','Period'))
 search.type='search';search.maxLength=100;search.placeholder=t('Ошибка, браузер, версия, набор','Error, browser, release, set');search.setAttribute('aria-label',search.placeholder)
 option(sort,'cases',t('По обращениям','By cases'));option(sort,'count',t('По событиям','By events'));option(sort,'recent',t('По дате','Most recent'));sort.setAttribute('aria-label',t('Сортировка','Sort'))
 const refresh=btn(t('Обновить','Refresh'),()=>void load(),'clock')
 filters.append(period,search,sort,refresh)
 status.setAttribute('role','status')
 root.append(el('h3',null,'BrickLab Diagnostics'),el('p','account-muted',t('Только добровольно отправленные отчёты поддержки. События не равны числу пользователей. Даты — время получения отчётов сервером.','Only voluntarily shared support reports. Events are not unique users. Dates refer to server receipt of reports.')),filters,status,metrics,list)
 function render(){
  if(!data)return
  metrics.replaceChildren()
  for(const [label,value] of [[t('Отчёты','Reports'),data.reports],[t('Обращения с ошибками','Cases with errors'),data.errorCaseCount],[t('Группы ошибок','Error groups'),data.groupCount],[t('Уникальные события в обращениях','Distinct events within cases'),data.occurrences]]){
   const card=el('div','cc-detail-record');card.append(el('small',null,label),el('strong',null,String(value)));metrics.append(card)
  }
  const q=search.value.trim().toLowerCase(),items=data.items.filter(g=>!q||[labels[g.kind],g.kind,g.stage,g.code,g.error,g.frame,g.http,...g.browsers.map(x=>x.name),...g.versions.map(x=>x.name),...g.sets.map(x=>x.name),...g.examples.map(x=>x.caseNumber)].join(' ').toLowerCase().includes(q))
  if(sort.value==='recent')items.sort((a,b)=>b.lastAt-a.lastAt)
  if(sort.value==='count')items.sort((a,b)=>b.count-a.count)
  list.replaceChildren()
  if(!items.length)list.append(el('p','account-muted',t('Нет подходящих ошибок в доступных отчётах.','No matching errors in available reports.')))
  const date=v=>new Date(v).toLocaleString(lang)
  for(const g of items){
   const card=el('details','account-card cc-registry-group'),summary=el('summary'),title=el('strong',null,labels[g.kind]??g.kind)
   summary.append(title,el('small','account-muted',g.stage+' · '+g.caseCount+' '+t('обр.','cases')+' · '+g.count+' '+t('событ.','events')));card.append(summary)
   const body=el('div','cc-registry-details')
   body.append(el('p',null,[g.code,g.error,g.http===null?null:'HTTP '+g.http,g.frame].filter(Boolean).join(' · ')||'—'),el('small','account-muted',t('Первый / последний отчёт: ','First / last report: ')+date(g.firstAt)+' / '+date(g.lastAt)),el('small','account-muted',t('Отчётов с этой ошибкой: ','Reports with this error: ')+g.reportCount))
   for(const [label,values] of [[t('Браузеры (отчёты)','Browsers (reports)'),g.browsers],[t('Версии (отчёты)','Releases (reports)'),g.versions],[t('Наборы (события)','Sets (events)'),g.sets]])if(values.length)body.append(el('p',null,label+': '+values.map(x=>x.name+' ('+x.count+')').join(' · ')))
   body.append(el('small','account-muted',t('Последний исходный отчёт по каждому из выбранных обращений (до 8)','Latest source report per selected case (up to 8)')))
   for(const x of g.examples){
    const row=el('div','cc-detail-record');row.append(el('strong',null,'#'+x.caseNumber+' · '+date(x.createdAt)))
    if(x.requestId)row.append(el('code','cc-request-id',x.requestId))
    const open=btn(t('Открыть отчёт','Open report'),async()=>{open.disabled=true;try{await downloadSupportFile(d=>call({action:'admin_download',...d}),x.caseId,x.attachmentId)}catch{status.textContent=t('Отчёт недоступен или срок хранения истёк.','Report unavailable or expired.')}finally{open.disabled=false}},'box')
    row.append(open);body.append(row)
   }
   card.append(body);list.append(card)
  }
 }
 async function load(){
  const version=++serial;refresh.disabled=true;status.textContent=t('Загрузка…','Loading…');data=null;metrics.replaceChildren();list.replaceChildren()
  try{
   const next=await call({action:'diagnostic_registry',days:Number(period.value)})
   if(signal.aborted||version!==serial)return
   data=next;render()
   const notes=[]
   if(next.truncated)notes.push(t('Выборка ограничена последними ','Sample limited to latest ')+next.reportLimit+t(' отчётами.',' reports.'))
   if(next.groupsTruncated)notes.push(t('Показано не более ','Showing up to ')+next.groupLimit+t(' групп.',' groups.'))
   if(next.invalid)notes.push(t('Пропущено недействительных отчётов: ','Invalid reports skipped: ')+next.invalid)
   status.textContent=notes.join(' ')
  }catch{if(!signal.aborted&&version===serial)status.textContent=t('Не удалось получить реестр.','Could not load registry.')}
  finally{if(version===serial)refresh.disabled=false}
 }
 period.onchange=()=>void load();search.oninput=render;sort.onchange=render
 void load();return root
}
