import {controlEl as el,controlButton as btn,controlRequest,controlMessageList,controlIcon,downloadSupportFile} from './control-ui.js?v=1'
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
export function openControlUser({user,lang,signal,fetcher,onChanged}){
 const ru=lang!=='en',t=(a,b)=>ru?a:b,dialog=el('dialog','cc-user'),content=el('div'),status=el('p','account-muted'),call=d=>controlRequest('admin',{userId:user.id,...d},signal,fetcher)
 const close=btn(t('Закрыть','Close'),()=>dialog.close(),'x');dialog.append(el('h2',null,user.displayName),el('p','account-muted',user.email),status,content,close)
 dialog.addEventListener('close',()=>dialog.remove(),{once:true});signal.addEventListener('abort',()=>{if(dialog.open)dialog.close()},{once:true});document.body.append(dialog);dialog.showModal()
 let busy=false
 const fail=e=>{status.textContent=e?.message==='retention_review_required'?t('Есть финансовые, конкурсные или совместные данные. Требуется отдельная проверка хранения.','Financial, contest or shared records require separate retention review.'):t('Действие не выполнено.','Action failed.')}
 async function perform(data,refresh=true){if(busy)return;busy=true;try{await call(data);status.textContent=t('Сохранено.','Saved.');if(data.action==='finalize_delete'){dialog.close();onChanged?.();return}if(refresh)await load();onChanged?.()}catch(e){fail(e)}finally{busy=false}}
 async function load(){
  try{
   const d=await call({action:'detail'});if(!dialog.open)return
   const info=el('div','cc-user-info');for(const [label,value] of [[t('Регистрация','Registered'),new Date(d.createdAt).toLocaleDateString(lang)],[t('Облачных проектов','Cloud projects'),d.projects],[t('Публичных сборок','Public builds'),d.publicBuilds],['Telegram',d.telegram?t('Привязан','Linked'):t('Не привязан','Not linked')]])info.append(el('p',null,label+': '+value))
   const msg=el('textarea');msg.placeholder=t('Персональное сообщение','Personal message');msg.setAttribute('aria-label',msg.placeholder);msg.maxLength=2000
   const note=el('textarea');note.placeholder=t('Внутренняя заметка','Internal note');note.setAttribute('aria-label',note.placeholder);note.maxLength=1000
   content.replaceChildren(info,msg,btn(t('Отправить сообщение','Send message'),()=>{if(msg.value.trim())void perform({action:'admin_message',body:msg.value.trim()})},'send'),note,btn(t('Добавить заметку','Add note'),()=>{if(note.value.trim())void perform({action:'note',body:note.value.trim()})},'news'))
   for(const n of d.notes??[])content.append(el('p','cc-note',new Date(n.createdAt).toLocaleString(lang)+' · '+n.body))
   if(!user.admin){
    const reason=el('textarea');reason.placeholder=t('Причина действия','Reason');reason.setAttribute('aria-label',reason.placeholder);reason.maxLength=500;content.append(reason)
    if(d.deletion){
     content.append(el('p','cc-error',t('Удаление запрошено. Проверка не ранее ','Deletion requested. Review after ')+new Date(d.deletion.reviewAfter).toLocaleDateString(lang)),btn(t('Отменить удаление','Restore account'),()=>{if(reason.value.trim()&&confirm(t('Восстановить прежнее состояние аккаунта?','Restore previous account state?')))void perform({action:'restore',reason:reason.value.trim()})},'check'))
     if(Date.parse(d.deletion.reviewAfter)<=Date.now())content.append(btn(t('Удалить окончательно','Permanently delete'),()=>{if(!reason.value.trim()){fail();return}if(prompt(t('Введи DELETE FOREVER для необратимого удаления. Проверка финансовых и совместных данных обязательна.','Type DELETE FOREVER to permanently delete. Financial and shared data checks are mandatory.'))==='DELETE FOREVER')void perform({action:'finalize_delete',reason:reason.value.trim()},false)},'trash','workspace-action cc-danger'))
    }else{
     if(!d.blockedAt){const days=el('select');days.setAttribute('aria-label',t('Дни блокировки','Block duration'));for(const n of [1,3,7,30]){const o=el('option',null,n+' '+t('дн.','days'));o.value=n;days.append(o)}content.append(days,btn(t('Временная блокировка','Temporary block'),()=>{if(reason.value.trim()&&confirm(t('Завершить сеансы и заблокировать аккаунт?','Revoke sessions and block account?')))void perform({action:'temporary_block',days:Number(days.value),reason:reason.value.trim()})},'clock'))}
     if(d.temporaryUntil)content.append(el('p',null,t('Блокировка до ','Blocked until ')+new Date(d.temporaryUntil).toLocaleString(lang)))
     content.append(btn(t('Удалить аккаунт','Delete account'),()=>{if(!reason.value.trim()){fail();return}if(prompt(t('Для подтверждения введи DELETE. Аккаунт будет заблокирован и помещён в очередь проверки удаления на 14 дней. Данные не стираются автоматически.','Type DELETE to confirm. Account will be blocked and queued for deletion review for 14 days. Data is not automatically erased.'))==='DELETE')void perform({action:'schedule_delete',reason:reason.value.trim()})},'trash','workspace-action cc-danger'))
    }
   }
   if(d.history?.length){content.append(el('h3',null,t('История действий','Action history')));for(const n of d.history)content.append(el('p','cc-note',new Date(n.createdAt).toLocaleString(lang)+' · '+n.action+' · '+n.detail))}
  }catch{fail()}
 }
 void load();return dialog
}
