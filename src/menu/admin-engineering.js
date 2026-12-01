// Real competition administration. Rehearsal entries never appear here.
const endpoint='/api/admin/engineering/season-01'
const fields=[['functionality',400,'Работоспособность','Functionality'],['complexity',250,'Сложность','Complexity'],['originality',200,'Оригинальность','Originality'],['appearance',150,'Внешний вид','Appearance']]
export function renderEngineeringAdmin({lang='ru',signal,fetcher=globalThis.fetch}){
 const en=lang==='en',t=(ru,eng)=>en?eng:ru
 const el=(tag,cls,label)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(label!==undefined)n.textContent=label;return n}
 const root=el('section','admin-engineering'),status=el('p','account-muted'),content=el('div','admin-content');status.setAttribute('role','status')
 let busy=false,offset=0
 const button=(label,fn)=>{const n=el('button','workspace-action',label);n.type='button';n.onclick=fn;return n}
 const labeled=(text,input)=>{const n=el('label');n.append(el('span',null,text),input);return n}
 async function call(path,method='GET',data){
  const res=await fetcher(path,{method,signal,credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Accept:'application/json',...(data?{'Content-Type':'application/json'}:{})},...(data?{body:JSON.stringify(data)}:{})})
  const result=await res.json();if(!res.ok)throw Error(result.error||'request_failed');return result
 }
 async function run(fn){
  if(busy||signal.aborted||!root.isConnected)return
  busy=true;status.textContent=t('Выполняется…','Working…');root.setAttribute('aria-busy','true')
  const controls=[...root.querySelectorAll('button,input,textarea')].filter(n=>!n.disabled);for(const n of controls)n.disabled=true
  try{await fn();if(!signal.aborted)status.textContent=t('Готово','Ready')}
  catch(e){if(!signal.aborted)status.textContent=e.message==='season_action_closed'?t('Действие заблокировано: проверь сроки, нерассмотренные заявки и апелляции.','Action blocked: check deadlines, pending entries and appeals.'):t('Не удалось выполнить операцию.','Operation failed.')}
  finally{busy=false;root.removeAttribute('aria-busy');for(const n of controls)n.disabled=false}
 }
 async function refresh(){
  const state=await call('/api/championships/season-01')
  if(signal.aborted)return
  const area=el('div','admin-content')
  if(!state.approved){
   area.append(el('p','account-muted',t('Конкурс не утверждён. Публичный приём закрыт. Репетиция находится на отдельной вкладке.','Competition is unapproved. Entries are closed. Use the separate rehearsal tab.')))
   content.replaceChildren(area);return
  }
  const data=await call(endpoint+'/entries?offset='+offset)
  if(signal.aborted)return
  area.append(el('p','account-muted',t('Этап: ','Phase: ')+state.phase),el('p',null,t('Приз: ','Prize: ')+state.prizeRub+' ₽'))
  if(state.phase==='final_review')area.append(button(t('Зафиксировать итоговые места','Finalize ranking'),()=>{if(confirm(t('Проверены все работы, апелляции и право на награду? Итоги будут зафиксированы.','All entries, appeals and eligibility checked? Results will be frozen.')))void run(async()=>{await call(endpoint+'/finalize','POST',{confirm:true});await refresh()})}))
  if(state.phase==='finished'&&!state.paid){
   const form=el('form','workshop-form'),note=el('textarea');note.required=true;note.maxLength=500
   const send=el('button','workspace-action primary',t('Отметить фактическую выплату','Record completed payment'));send.type='submit'
   form.append(el('p','account-muted',t('Только после реального банковского перевода. Здесь деньги не отправляются. Не вводи банковские реквизиты.','Only after an actual bank transfer. This does not send money. Do not enter bank details.')),labeled(t('Внутренняя отметка без персональных данных','Internal note without personal data'),note),send)
   form.onsubmit=e=>{e.preventDefault();if(confirm(t('Деньги уже перечислены победителю?','Has the winner already been paid?')))void run(async()=>{await call(endpoint+'/payment','POST',{confirm:true,note:note.value});await refresh()})};area.append(form)
  }
  if(state.paid)area.append(el('p',null,t('Выплата отмечена организатором.','Payment recorded by organizer.')))
  const states={pending:t('Ожидает','Pending'),scored:t('Оценена','Scored'),rejected:t('Отклонена','Rejected'),withdrawn:t('Отозвана','Withdrawn')}
  for(const entry of data.items??[]){
   const row=el('article','account-card')
   row.append(el('h3',null,(entry.rank?'#'+entry.rank+' · ':'')+entry.title),el('p','account-muted',entry.author+' · v'+entry.revision+' · '+(entry.state==='pending'&&entry.admitted?t('Допущена','Admitted'):(states[entry.state]??entry.state))),el('p','community-comment-text',entry.description))
   if(typeof entry.ownerId==='string'&&/^[a-f0-9-]{36}$/i.test(entry.ownerId)){const a=el('a','workspace-action',t('Аккаунт участника','Participant account'));a.href='/#account/admin/user/'+entry.ownerId;row.append(a)}
   if(entry.state!=='withdrawn')row.append(button(t('Скачать зафиксированную сборку','Download fixed snapshot'),()=>run(async()=>{
    const result=await call(endpoint+'/entries/'+entry.id+'/snapshot')
    if(signal.aborted)return
    const url=URL.createObjectURL(new Blob([JSON.stringify(result.document)],{type:'application/json'}))
    const a=el('a');a.href=url;a.download='contest-'+entry.id+'.bricklab';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)
   })))
   if(entry.coverAvailable===true&&typeof entry.id==='string'&&/^[a-f0-9-]{36}$/i.test(entry.id)){const image=el('img','engineering-entry-cover');image.alt=t('Обложка конкурсной работы','Contest cover');image.loading='lazy';image.style.maxWidth='320px';image.src=endpoint+'/entries/'+entry.id+'/cover';image.addEventListener('error',()=>image.remove(),{once:true});row.append(image)}
   if(['submissions','review'].includes(state.phase)&&entry.state==='pending'&&!entry.admitted)row.append(button(t('Допустить и опубликовать карточку','Admit and publish card'),()=>{if(confirm(t('Проверены авторство, условия участия и обложка? Карточка станет публичной.','Checked authorship, eligibility and cover? The entry card will become public.')))void run(async()=>{await call(endpoint+'/entries/'+entry.id+'/admit','POST',{confirm:true});await refresh()})}))
   if(entry.note)row.append(el('p','community-comment-text',entry.note))
   if(entry.appeal)row.append(el('p','community-comment-text',t('Апелляция: ','Appeal: ')+entry.appeal))
   if(entry.appealReply)row.append(el('p','community-comment-text',t('Ответ: ','Reply: ')+entry.appealReply))
   if(entry.scores)row.append(el('strong',null,fields.reduce((n,[k])=>n+entry.scores[k],0)+'/1000'))
   if(['review','appeals','final_review'].includes(state.phase)&&entry.state!=='withdrawn'){
    const form=el('form','workshop-form'),inputs={}
    for(const [key,max,ru,eng] of fields){const input=el('input');input.type='number';input.min='0';input.max=String(max);input.step='1';input.required=true;input.value=String(entry.scores?.[key]??0);inputs[key]=input;form.append(labeled(t(ru,eng)+' / '+max,input))}
    const note=el('textarea');note.required=true;note.maxLength=500;note.value=entry.note??'';form.append(labeled(t('Обоснование решения','Decision reason'),note))
    let appealReply
    if(entry.appeal){appealReply=el('textarea');appealReply.required=true;appealReply.maxLength=500;appealReply.value=entry.appealReply??'';form.append(labeled(t('Ответ на апелляцию','Appeal reply'),appealReply))}
    const save=el('button','workspace-action primary',t('Сохранить оценку','Save score'));save.type='submit'
    const send=(action,scores)=>void run(async()=>{await call(endpoint+'/entries/'+entry.id+'/review','POST',{action,note:note.value,...(scores?{scores}:{}),...(appealReply?{appealReply:appealReply.value}:{})});await refresh()})
    form.onsubmit=e=>{e.preventDefault();send('score',Object.fromEntries(Object.entries(inputs).map(([k,v])=>[k,Number(v.value)])))}
    form.append(save,button(t('Отклонить работу','Reject entry'),()=>{if(!note.value.trim()||appealReply&&!appealReply.value.trim()){status.textContent=t('Укажи обоснование.','Enter a reason.');return}if(confirm(t('Отклонить работу?','Reject entry?')))send('reject')}));row.append(form)
   }
   area.append(row)
  }
  if(!data.items?.length)area.append(el('p','account-muted',t('Нет заявок.','No entries.')))
  if(offset>0)area.append(button(t('Предыдущая страница','Previous page'),()=>run(async()=>{offset=Math.max(0,offset-50);await refresh()})))
  if(data.nextOffset!==null)area.append(button(t('Следующая страница','Next page'),()=>run(async()=>{offset=data.nextOffset;await refresh()})))
  content.replaceChildren(area)
 }
 root.append(el('h2',null,t('Реальный чемпионат','Live championship')),button(t('Обновить','Refresh'),()=>run(refresh)),status,content)
 queueMicrotask(()=>{void run(refresh)})
 return root
}
