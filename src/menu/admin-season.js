// Private rehearsal: never publishes entries or grants rewards.
const endpoint='/api/admin/season-01/rehearsal'
const fields=[['functionality',400,'Работоспособность','Functionality'],['complexity',250,'Сложность','Complexity'],['originality',200,'Оригинальность','Originality'],['appearance',150,'Внешний вид','Appearance']]
export function renderSeasonRehearsal({lang='ru',signal,fetcher=globalThis.fetch}){
 const en=lang==='en',t=(ru,eng)=>en?eng:ru
 const el=(tag,cls,label)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(label!==undefined)n.textContent=label;return n}
 const root=el('section','admin-season-rehearsal'),status=el('p','account-muted'),content=el('div','admin-content')
 status.setAttribute('role','status')
 const btn=(label,fn)=>{const b=el('button','workspace-action',label);b.type='button';b.onclick=fn;return b}
 let busy=false
 async function call(path,method='GET',data){
  const res=await fetcher(path,{method,signal,credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Accept:'application/json',...(data?{'Content-Type':'application/json'}:{})},...(data?{body:JSON.stringify(data)}:{})})
  const result=await res.json()
  if(!res.ok)throw Error(result.error||'request_failed')
  return result
 }
 async function run(fn){
  if(busy||signal.aborted)return
  busy=true;status.textContent=t('Выполняется…','Working…');root.setAttribute('aria-busy','true')
  for(const node of root.querySelectorAll('button,input,select,textarea'))node.disabled=true
  try{await fn();if(!signal.aborted)status.textContent=t('Готово','Ready')}
  catch(e){if(!signal.aborted){const errors={admin_required:t('Нужны права администратора.','Administrator required.'),unauthenticated:t('Войди в аккаунт заново.','Sign in again.'),empty_document:t('Сборка не содержит деталей.','Build is empty.'),entry_closed:t('Заявка уже закрыта.','Entry closed.'),rehearsal_limit:t('Достигнут лимит репетиции.','Rehearsal limit reached.')};status.textContent=errors[e.message]??t('Не удалось выполнить операцию.','Operation failed.')}}
  finally{busy=false;root.removeAttribute('aria-busy');for(const node of root.querySelectorAll('button,input,select,textarea'))node.disabled=false}
 }
 function labeled(label,control){const wrap=el('label');wrap.append(el('span',null,label),control);return wrap}
 async function refresh(){
  const [data,cloud]=await Promise.all([call(endpoint),call('/api/projects')])
  if(signal.aborted)return
  const form=el('form','workshop-form'),select=el('select'),check=el('input')
  check.type='checkbox';check.required=true
  for(const p of cloud.projects??[]){const o=el('option',null,p.name+' · v'+p.revision);o.value=p.id;o.dataset.revision=String(p.revision);select.append(o)}
  if(select.options.length){
   const submit=el('button','workspace-action primary',t('Создать пробную заявку','Create rehearsal entry'));submit.type='submit'
   form.append(labeled(t('Моя облачная сборка','My cloud build'),select),labeled(t('Понимаю: это только репетиция','I understand this is a rehearsal'),check),submit)
   form.onsubmit=e=>{e.preventDefault();const choice=select.selectedOptions[0];if(!choice||!check.checked)return;const input={projectId:choice.value,revision:Number(choice.dataset.revision),rulesVersion:data.rulesVersion,acknowledgeRehearsal:true};void run(async()=>{await call(endpoint+'/entries','POST',input);await refresh()})}
  }else form.append(el('p','account-muted',t('Сначала сохрани непустую сборку в облако.','Save a nonempty cloud build first.')))
  const ranking=el('section','account-card');ranking.append(el('h3',null,t('Пробный рейтинг','Rehearsal ranking')))
  for(const row of data.ranking??[])ranking.append(el('p',null,'#'+row.position+' · '+row.title+' · '+row.total+'/1000'))
  if(!data.ranking?.length)ranking.append(el('p','account-muted',t('Нет оценённых работ.','No scored entries.')))
  const entries=el('div','admin-content')
  const labels={pending:t('Ожидает оценки','Pending'),scored:t('Оценена','Scored'),rejected:t('Отклонена','Rejected'),withdrawn:t('Отозвана','Withdrawn')}
  for(const entry of data.entries??[]){
   const row=el('article','account-card')
   row.append(el('h3',null,entry.title),el('p','account-muted','v'+entry.revision+' · '+entry.partCount+' · '+(labels[entry.state]??entry.state)+' · '+new Date(entry.submittedAt).toLocaleString(lang)))
   row.append(btn(t('Скачать зафиксированную сборку','Download fixed snapshot'),()=>run(async()=>{
    const result=await call(endpoint+'/entries/'+entry.id+'/snapshot')
    if(signal.aborted)return
    const url=URL.createObjectURL(new Blob([JSON.stringify(result.document)],{type:'application/json'}))
    const a=el('a');a.href=url;a.download='rehearsal-'+entry.id+'.bricklab';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)
   })))
   if(entry.state==='pending'||entry.state==='scored'){
    const review=el('form','workshop-form'),inputs={}
    for(const [key,max,ru,eng] of fields){const input=el('input');input.type='number';input.min='0';input.max=String(max);input.step='1';input.required=true;input.value=String(entry.scores?.[key]??0);inputs[key]=input;review.append(labeled(t(ru,eng)+' / '+max,input))}
    const note=el('textarea');note.maxLength=500;note.value=entry.note??'';review.append(labeled(t('Комментарий (обязателен при отклонении)','Note (required to reject)'),note))
    const save=el('button','workspace-action primary',t('Сохранить оценку','Save score'));save.type='submit';review.append(save)
    const send=(action,scores)=>{const input={action,note:note.value,...(scores?{scores}:{})};void run(async()=>{await call(endpoint+'/entries/'+entry.id+'/review','POST',input);await refresh()})}
    review.onsubmit=e=>{e.preventDefault();send('score',Object.fromEntries(Object.entries(inputs).map(([k,v])=>[k,Number(v.value)])))}
    review.append(btn(t('Отклонить','Reject'),()=>{if(!note.value.trim()){note.focus();status.textContent=t('Укажи причину отклонения.','Enter a rejection reason.');return}if(confirm(t('Отклонить пробную заявку?','Reject rehearsal entry?')))send('reject')}),btn(t('Отозвать','Withdraw'),()=>{if(confirm(t('Отозвать пробную заявку?','Withdraw rehearsal entry?')))send('withdraw')}))
    row.append(review)
   }else if(entry.note)row.append(el('p',null,entry.note))
   entries.append(row)
  }
  content.replaceChildren(form,ranking,entries)
 }
 root.append(el('h2',null,t('Первый сезон · репетиция','Season 01 · rehearsal')),el('p','account-muted',t('Закрытый тест на собственных облачных сборках. Никаких реальных участников, публикаций, выплат и начислений.','Private test with your own cloud builds. No real entries, publications, payments or grants.')),btn(t('Обновить','Refresh'),()=>run(refresh)),status,content)
 void run(refresh)
 return root
}
