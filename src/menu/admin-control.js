import {achievementName,achievements} from './achievement-catalog.js'
import {controlEl as el,controlButton as btn,controlRequest,controlMessageList,controlIcon,downloadSupportFile} from './control-ui.js?v=diagnostics-7'
export function renderControlAdmin({lang,signal,fetcher,mode}){
 const ru=lang!=='en',t=(a,b)=>ru?a:b,root=el('section','cc-admin'),status=el('p','account-muted'),content=el('div','cc-admin-content')
 const call=data=>controlRequest('admin',data,signal,fetcher),fail=()=>{status.textContent=t('Запрос не выполнен.','Request failed.')},refresh=()=>void load()
 let active=null,busy=false,accepting=false,filter='open',serial=0
 const area=(placeholder,max=2000)=>{const a=el('textarea');a.placeholder=placeholder;a.setAttribute('aria-label',placeholder);a.maxLength=max;return a}
 const title=el('h3',null,mode==='presence'?'BrickLab Live':mode==='knowledge'?t('База знаний','Knowledge base'):mode==='announcements'?t('Объявления','Announcements'):t('Центр поддержки','Support center'))
 root.append(title,btn(t('Обновить','Refresh'),refresh,'clock'),status,content)
 function metric(label,value,icon){const x=el('div','account-card cc-stat');x.append(controlIcon(icon),el('strong',null,String(value??0)),el('small','account-muted',label));return x}
 async function load(){
  const version=++serial
  if(signal.aborted||busy)return
  status.textContent=''
  try{
   if(mode==='presence'){
    const d=await call({action:'presence'});if(signal.aborted||version!==serial)return
    const grid=el('div','admin-metrics');for(const [label,value,icon] of [[t('Сейчас онлайн','Online now'),d.online,'users'],[t('Авторизованные','Signed in'),d.registered,'user'],[t('Гости','Guests'),d.guests,'eye'],[t('В редакторе','Editor'),d.editor,'box'],[t('По инструкции','Instructions'),d.sets,'news'],[t('Кинематика','Kinematics'),d.kinematics,'zap']])grid.append(metric(label,value,icon))
    const graph=el('div','account-card'),bars=el('div','cc-history');graph.append(el('strong',null,t('Пиковый онлайн за 24 часа (с запуска сервера)','Peak online over 24h (since server start)')))
    const max=Math.max(1,...d.history.map(x=>x.online));for(const p of d.history){const b=el('span');b.style.height=(100*p.online/max)+'%';b.title=new Date(p.at).toLocaleTimeString(lang)+' · '+p.online;bars.append(b)}
    graph.append(bars,el('small','account-muted',t('5-минутные интервалы; после перезапуска история начинается заново.','5-minute buckets; history resets on restart.')));content.replaceChildren(grid,graph);return
   }
   if(mode==='announcements'){
    const a=area(t('Текст объявления','Announcement text')),audience=el('select');audience.setAttribute('aria-label',t('Получатели','Audience'));for(const [v,l] of [['all',t('Все аккаунты','All accounts')],['verified',t('Подтверждённые аккаунты','Verified accounts')]]){const o=el('option',null,l);o.value=v;audience.append(o)}
    const publish=btn(t('Опубликовать','Publish'),async()=>{if(busy||!a.value.trim()||!confirm(t('Опубликовать объявление выбранной аудитории?','Publish to this audience?')))return;busy=true;publish.disabled=true;try{await call({action:'publish',body:a.value.trim(),audience:audience.value});a.value='';status.textContent=t('Объявление опубликовано.','Announcement published.')}catch{fail()}finally{busy=false;publish.disabled=false}},'news','workspace-action primary')
    content.replaceChildren(el('p','account-muted',t('Объявления появятся в поддержке и колокольчике.','Announcements appear in support and notifications.')),audience,a,publish);return
   }
   if(mode==='knowledge'){
    const data=await call({action:'admin_articles'});if(signal.aborted||version!==serial)return;content.replaceChildren()
    const edit=(item={})=>{
     const card=el('article','account-card cc-article'),q=el('input'),keywords=el('input'),a=area(t('Ответ','Answer')),language=el('select'),enabled=el('input');q.placeholder=t('Вопрос','Question');q.setAttribute('aria-label',q.placeholder);q.maxLength=160;q.value=item.question??'';keywords.placeholder=t('Ключевые фразы через запятую','Comma-separated key phrases');keywords.setAttribute('aria-label',keywords.placeholder);keywords.maxLength=250;keywords.value=item.keywords??'';a.value=item.answer??'';for(const k of ['ru','en']){const o=el('option',null,k.toUpperCase());o.value=k;language.append(o)}language.value=item.language??lang;language.setAttribute('aria-label',t('Язык','Language'));enabled.type='checkbox';enabled.checked=item.enabled!==false;const label=el('label');label.append(enabled,document.createTextNode(t(' Активна',' Enabled')))
     const save=btn(t('Сохранить','Save'),async()=>{if(busy||!q.value.trim()||!a.value.trim())return;busy=true;save.disabled=true;try{await call({action:'admin_article',...(item.id?{id:item.id}:{}),question:q.value.trim(),answer:a.value.trim(),keywords:keywords.value,language:language.value,enabled:enabled.checked});busy=false;await load()}catch{fail()}finally{busy=false;save.disabled=false}},'check');card.append(q,keywords,language,a,label,save);return card
    }
    const add=btn(t('Новая статья','New article'),()=>{add.disabled=true;content.prepend(edit())},'plus');content.append(add);for(const item of data.items)content.append(edit(item));return
   }
   const [stats,data]=await Promise.all([call({action:'admin_stats'}),call({action:'admin_list'})]);if(signal.aborted||version!==serial)return
   if(active){await show(active,true);return}
   const grid=el('div','admin-metrics');for(const [label,value,icon] of [[t('Новые','New'),stats.new,'chat'],[t('В работе','Working'),stats.working,'clock'],[t('Решено','Resolved'),stats.resolved,'check'],[t('Средняя оценка','Mean rating'),stats.rating??'—','star'],[t('Первый ответ, мин','First reply, min'),stats.replyMinutes??'—','headset']])grid.append(metric(label,value,icon))
   const toggle=btn(accepting?t('Принимаю обращения','Accepting requests'):t('Включить статус оператора','Go online'),async()=>{try{accepting=!accepting;await call({action:'admin_status',accepting});await load()}catch{accepting=false;fail()}},'headset')
   const filters=el('div','community-actions');for(const [k,l] of [['open',t('Открытые','Open')],['new',t('Новые','New')],['resolved',t('Решённые','Resolved')],['all',t('Все','All')]]){const b=btn(l,()=>{filter=k;void load()});b.setAttribute('aria-pressed',String(filter===k));filters.append(b)}
   const list=el('div','cc-admin-cases');for(const x of data.items.filter(x=>filter==='all'||filter==='open'&&x.status!=='resolved'||x.status===filter)){const card=el('article','account-card cc-admin-case'),copy=el('div');copy.append(el('strong',null,'#'+x.number+' · '+x.name),el('small','account-muted',x.category+' · '+x.status+' · '+new Date(x.updatedAt).toLocaleString(lang)),el('p',null,x.preview??''));card.append(copy,btn(t('Открыть','Open'),()=>show(x.id),'chat'));if(x.priority)card.classList.add('cc-priority');list.append(card)}
   content.replaceChildren(grid,toggle,filters,list)
  }catch{if(!signal.aborted)fail()}
 }
 async function show(id,background=false){
  active=id;try{const d=await call({action:'admin_thread',id});if(signal.aborted||active!==id)return
   const existing=content.querySelector('.cc-messages'),draft=content.querySelector('textarea')?.value??''
   if(background&&existing&&content.dataset.status===d.status){const bottom=existing.scrollHeight-existing.scrollTop-existing.clientHeight<45,next=controlMessageList(d.messages,lang,a=>downloadSupportFile(x=>call({action:'admin_download',...x}),id,a));existing.replaceChildren(...next.childNodes);if(bottom)existing.scrollTop=existing.scrollHeight;return}
   const list=controlMessageList(d.messages,lang,a=>downloadSupportFile(x=>call({action:'admin_download',...x}),id,a)),reply=area(t('Ответ пользователю','Reply to visitor')),back=btn(t('Все обращения','All cases'),()=>{active=null;void load()},'arrow');reply.value=draft
   const send=btn(t('Ответить','Reply'),async()=>{if(busy||!reply.value.trim())return;busy=true;send.disabled=true;try{await call({action:'admin_reply',id,body:reply.value.trim()});reply.value='';await show(id)}catch{fail()}finally{busy=false;send.disabled=false}},'send','workspace-action primary')
   const resolve=btn(d.status==='resolved'?t('Открыть снова','Reopen'):t('Решено','Resolve'),async()=>{try{await call({action:d.status==='resolved'?'admin_reopen':'admin_resolve',id});await show(id)}catch{fail()}},'check')
   content.dataset.status=d.status;content.replaceChildren(back,el('h3',null,'#'+d.number+' · '+d.status),list);if(d.status!=='resolved')content.append(reply,send);content.append(resolve);list.scrollTop=list.scrollHeight
  }catch{if(!signal.aborted)fail()}
 }
 let timer
 if(mode==='support')timer=setInterval(()=>{if(signal.aborted||!root.isConnected){clearInterval(timer);return}if(document.hidden)return;if(accepting)void call({action:'admin_status',accepting:true}).catch(()=>{});if(!busy)void load()},15000)
 signal.addEventListener('abort',()=>clearInterval(timer),{once:true});void load();return root
}

export function openControlUser({user,lang,signal,fetcher,onChanged,definitions=[],initialTab='overview',moderate}){
 const ru=lang!=='en',t=(a,b)=>ru?a:b,dialog=el('dialog','cc-user cc-crm-dialog'),content=el('div','cc-user-tab-content'),status=el('p','account-muted'),tabs=el('nav','cc-user-tabs'),call=d=>controlRequest('admin',{userId:user.id,...d},signal,fetcher)
 const title=el('h2',null,user.displayName);title.id='cc-crm-user-title';dialog.setAttribute('aria-labelledby',title.id);status.setAttribute('role','status')
 const close=btn(t('Закрыть','Close'),()=>dialog.close(),'x'),header=el('header','cc-user-header'),identity=el('div')
 identity.append(title,el('small','account-muted',user.email),el('small','account-muted',user.id));header.append(identity,close);dialog.append(header,tabs,status,content)
 let busy=false,data=null,tab=initialTab,version=0,caseId=null
 const names={overview:t('Обзор','Overview'),orders:t('Покупки','Orders'),awards:t('Достижения','Awards'),support:t('Поддержка','Support'),message:t('Сообщение','Message'),notes:t('Заметки','Notes'),history:t('История','History'),manage:t('Управление','Manage')}
 if(user.admin&&tab==='manage')tab='overview'
 const controls=new Map()
 for(const [k,label] of Object.entries(names)){if(k==='manage'&&user.admin)continue;const b=btn(label,()=>{if(busy)return;tab=k;caseId=null;render()});controls.set(k,b);tabs.append(b)}
 const date=v=>v?new Date(v).toLocaleString(lang):'—'
 const money=v=>new Intl.NumberFormat(lang,{style:'currency',currency:'RUB'}).format(Number(v??0)/100)
 const area=(placeholder,max=2000)=>{const x=el('textarea');x.placeholder=placeholder;x.setAttribute('aria-label',placeholder);x.maxLength=max;return x}
 const fail=e=>{status.textContent=e?.message==='retention_review_required'?t('Есть финансовые, конкурсные или совместные данные. Требуется отдельная проверка хранения.','Financial, contest or shared records require separate retention review.'):t('Действие не выполнено.','Action failed.')}
 const empty=()=>el('p','account-muted',t('Нет записей','No records'))
 function record(heading,detail){const x=el('article','cc-detail-record');x.append(el('strong',null,heading),el('small','account-muted',detail));return x}
 async function reload(){const current=++version;try{const d=await call({action:'crm_detail'});if(current!==version||!dialog.open)return;data=d;render()}catch(e){if(dialog.open)fail(e)}}
 async function perform(task,{refresh=true,deleted=false}={}){
  if(busy||!dialog.open)return;busy=true;status.textContent=''
  try{await task();if(!dialog.open)return;status.textContent=t('Сохранено.','Saved.');if(deleted){dialog.close();onChanged?.();return}if(refresh)await reload();onChanged?.()}catch(e){if(dialog.open)fail(e)}finally{busy=false}
 }
 function write(action,extra={}){return call({action,...extra})}
 function confirmReason(reason,label){if(!reason.value.trim()){status.textContent=t('Укажи причину действия.','Enter a reason.');reason.focus();return false}return confirm(label)}
 async function openCase(id){
  caseId=id;const current=++version;try{const d=await call({action:'admin_thread',id});if(!dialog.open||current!==version||tab!=='support'||caseId!==id)return
   const list=controlMessageList(d.messages,lang,a=>downloadSupportFile(x=>controlRequest('admin',{action:'admin_download',...x},signal,fetcher),id,a)),reply=area(t('Ответ пользователю','Reply to visitor'))
   const back=btn(t('Назад к обращениям','Back to cases'),()=>{caseId=null;render()},'arrow')
   const send=btn(t('Ответить','Reply'),async()=>{if(busy||!reply.value.trim())return;busy=true;send.disabled=true;try{await call({action:'admin_reply',id,body:reply.value.trim()});if(dialog.open&&caseId===id)await openCase(id);onChanged?.()}catch(e){fail(e)}finally{busy=false;send.disabled=false}},'send','workspace-action primary')
   const resolve=btn(d.status==='resolved'?t('Открыть снова','Reopen'):t('Решено','Resolve'),async()=>{if(busy)return;busy=true;try{await call({action:d.status==='resolved'?'admin_reopen':'admin_resolve',id});if(dialog.open&&caseId===id)await openCase(id);onChanged?.()}catch(e){fail(e)}finally{busy=false}},'check')
   content.replaceChildren(back,el('h3',null,'#'+d.number+' · '+d.status),list);if(d.status!=='resolved')content.append(reply,send);content.append(resolve);list.scrollTop=list.scrollHeight
  }catch(e){if(dialog.open)fail(e)}
 }
 function render(){
  for(const [key,b] of controls)b.setAttribute('aria-pressed',String(key===tab))
  if(!data){content.replaceChildren(el('p','account-muted',t('Загрузка…','Loading…')));return}
  const d=data;content.replaceChildren()
  if(tab==='overview'){
   const grid=el('div','cc-user-info')
   for(const [label,value] of [[t('Регистрация','Registered'),date(d.createdAt)],[t('Последняя активность','Last seen'),d.online?t('Сейчас онлайн','Online now'):date(d.lastSeen)],[t('Почта','Email'),d.verifiedAt?t('Подтверждена','Verified'):t('Не подтверждена','Unverified')],['BrickLab Plus',d.plusUntil?t('До ','Until ')+date(d.plusUntil):'Free'],[t('Облачные проекты','Cloud projects'),d.projects],[t('Публичные сборки','Public builds'),d.publicBuilds],['Telegram',d.telegram?t('Привязан','Linked'):t('Не привязан','Not linked')],[t('Аккаунт','Account'),d.deletion?t('На удалении','Deletion review'):d.blockedAt?t('Заблокирован','Blocked'):t('Активен','Active')]])grid.append(record(label,String(value)))
   content.append(grid)
  }else if(tab==='orders'){
   content.append(record('BrickLab Plus',d.plusUntil?t('Действует до ','Active until ')+date(d.plusUntil):t('Нет активной подписки','No active subscription')),el('small','account-muted',t('Последние 50 заказов, включая тестовые. Платёжные реквизиты не отображаются.','Latest 50 orders, including test orders. Payment credentials are not shown.')))
   for(const o of d.orders??[])content.append(record((o.orderNumber?'#'+o.orderNumber+' · ':'')+o.title+' · '+money(o.amountKopecks),(o.environment==='test'?'TEST · ':'LIVE · ')+o.status+' · '+date(o.createdAt)+(Number(o.refundedKopecks)>0?' · '+t('Возврат: ','Refund: ')+money(o.refundedKopecks):'')))
   if(!d.orders?.length)content.append(empty())
  }else if(tab==='awards'){
   for(const a of d.awards??[])content.append(record(achievementName(a.award,lang,definitions),date(a.awardedAt)))
   if(!d.awards?.length)content.append(empty())
   if(!d.blockedAt&&moderate){
    const select=el('select');select.setAttribute('aria-label',t('Достижение','Achievement'));for(const a of [...achievements,...definitions].filter(a=>a.metric===null&&!a.id.startsWith('leagueSeason01')&&!d.awards?.some(x=>x.award===a.id))){const o=el('option',null,achievementName(a.id,lang,definitions));o.value=a.id;select.append(o)}
    const reason=area(t('Причина выдачи','Grant reason'),450);content.append(select,reason,btn(t('Выдать достижение','Grant achievement'),()=>{if(select.value&&confirmReason(reason,t('Выдать выбранное достижение?','Grant selected achievement?')))void perform(()=>moderate('grant_achievement',user.id,reason.value.trim(),select.value))},'trophy'))
   }
  }else if(tab==='support'){
   if(!d.cases?.length)content.append(empty());for(const c of d.cases??[]){const x=record('#'+c.number+' · '+c.category,c.status+' · '+date(c.updatedAt));x.append(btn(t('Открыть обращение','Open conversation'),()=>openCase(c.id),'chat'));content.append(x)}
  }else if(tab==='message'){
   const msg=area(t('Персональное сообщение пользователю','Personal message to user'));content.append(el('p','account-muted',t('Сообщение создаст личное обращение и уведомление в аккаунте пользователя.','This creates a private conversation and account notification.')),msg,btn(t('Отправить сообщение','Send message'),()=>{if(msg.value.trim())void perform(()=>write('admin_message',{body:msg.value.trim()}))},'send','workspace-action primary'));msg.focus()
  }else if(tab==='notes'){
   const note=area(t('Внутренняя заметка (только администрация)','Internal note (administrators only)'),1000);content.append(note,btn(t('Добавить заметку','Add note'),()=>{if(note.value.trim())void perform(()=>write('note',{body:note.value.trim()}))},'news'))
   for(const n of d.notes??[])content.append(record(n.body,date(n.createdAt)))
  }else if(tab==='history'){
   if(!d.history?.length)content.append(empty())
   for(const n of d.history??[])content.append(record(n.action+' · '+n.detail,date(n.createdAt)+(n.actorId?' · '+n.actorId:'')))
  }else if(tab==='manage'&&!user.admin){
   const reason=area(t('Причина административного действия','Reason for administrative action'),500);content.append(reason)
   if(d.deletion){
    content.append(el('p','cc-error',t('Удаление запрошено. Проверка не ранее ','Deletion requested. Review after ')+date(d.deletion.reviewAfter)),el('p',null,d.deletion.reason),btn(t('Отменить удаление','Restore account'),()=>{if(confirmReason(reason,t('Восстановить прежнее состояние аккаунта?','Restore previous account state?')))void perform(()=>write('restore',{reason:reason.value.trim()}))},'check'))
    if(Date.parse(d.deletion.reviewAfter)<=Date.now())content.append(btn(t('Удалить окончательно','Permanently delete'),()=>{if(!reason.value.trim()){reason.focus();return}if(prompt(t('Введи DELETE FOREVER для необратимого удаления. Проверка зависимостей обязательна.','Type DELETE FOREVER for irreversible deletion. Dependency checks are mandatory.'))==='DELETE FOREVER')void perform(()=>write('finalize_delete',{reason:reason.value.trim()}),{deleted:true})},'trash','workspace-action cc-danger'))
   }else{
    if(moderate)content.append(btn(d.blockedAt?t('Разблокировать','Unblock'):t('Заблокировать бессрочно','Block indefinitely'),()=>{if(confirmReason(reason,t('Подтвердить изменение блокировки?','Confirm block status change?')))void perform(()=>moderate(d.blockedAt?'unblock':'block',user.id,reason.value.trim()))},'shield'))
    if(!d.blockedAt){const days=el('select');days.setAttribute('aria-label',t('Дни блокировки','Block duration'));for(const n of [1,3,7,30]){const o=el('option',null,n+' '+t('дн.','days'));o.value=n;days.append(o)}content.append(days,btn(t('Временная блокировка','Temporary block'),()=>{if(confirmReason(reason,t('Завершить сеансы и заблокировать аккаунт?','Revoke sessions and block account?')))void perform(()=>write('temporary_block',{days:Number(days.value),reason:reason.value.trim()}))},'clock'))}
    if(d.temporaryUntil)content.append(el('p',null,t('Блокировка до ','Blocked until ')+date(d.temporaryUntil)))
    content.append(btn(t('Удалить аккаунт','Delete account'),()=>{if(!reason.value.trim()){reason.focus();return}if(prompt(t('Введи DELETE. Аккаунт будет заблокирован на период проверки удаления в 14 дней.','Type DELETE. Account will be blocked for a 14-day deletion review.'))==='DELETE')void perform(()=>write('schedule_delete',{reason:reason.value.trim()}))},'trash','workspace-action cc-danger'))
   }
   if(moderate)content.append(btn(t('Завершить все сеансы','Revoke all sessions'),()=>{if(confirmReason(reason,t('Завершить сеансы пользователя?','Revoke user sessions?')))void perform(()=>moderate('revoke_sessions',user.id,reason.value.trim()))},'shield'))
   reason.focus()
  }
 }
 const abort=()=>{if(dialog.open)dialog.close()};signal.addEventListener('abort',abort,{once:true});dialog.addEventListener('close',()=>{version++;signal.removeEventListener('abort',abort);dialog.remove()},{once:true});document.body.append(dialog);dialog.showModal();render();void reload();return dialog
}
