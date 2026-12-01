export function renderReferralAdmin({lang='ru',signal,fetcher=globalThis.fetch}){
 const en=lang==='en',t=(ru,eng)=>en?eng:ru
 const el=(tag,cls,label)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(label!==undefined)n.textContent=label;return n}
 const root=el('section','admin-referrals'),status=el('p','account-muted'),content=el('div','admin-content');status.setAttribute('role','status')
 let busy=false,offset=0
 const button=(label,fn)=>{const n=el('button','workspace-action',label);n.type='button';n.onclick=fn;return n}
 async function call(path,method='GET',data){
  const res=await fetcher(path,{method,signal,credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Accept:'application/json',...(data?{'Content-Type':'application/json'}:{})},...(data?{body:JSON.stringify(data)}:{})})
  const result=await res.json();if(!res.ok)throw Error(result.error||'request_failed');return result
 }
 async function run(fn){
  if(busy||signal.aborted||!root.isConnected)return
  busy=true;status.textContent=t('Выполняется…','Working…');const controls=[...root.querySelectorAll('button,textarea')].filter(n=>!n.disabled);for(const n of controls)n.disabled=true
  try{await fn();if(!signal.aborted)status.textContent=t('Готово','Ready')}
  catch(e){if(!signal.aborted)status.textContent=t('Не удалось выполнить операцию. Проверь условия и месячный лимит.','Operation failed. Check eligibility and the monthly limit.')}
  finally{busy=false;for(const n of controls)n.disabled=false}
 }
 async function refresh(){
  const [state,data]=await Promise.all([call('/api/referrals/status'),call('/api/admin/referrals?offset='+offset)])
  if(signal.aborted)return
  const area=el('div','admin-content')
  area.append(el('p','account-muted',state.enabled?t('Программа активна; награды выдаются только после проверки.','Programme active; rewards require review.'):t('Программа не утверждена. Начисления отключены.','Programme unapproved. Rewards disabled.')))
  const states={pending:t('Ожидает','Pending'),approved:t('Одобрено','Approved'),rejected:t('Отклонено','Rejected'),withdrawn:t('Отозвано','Withdrawn')}
  for(const entry of data.items??[]){
   const row=el('article','account-card')
   row.append(el('strong',null,entry.inviter+' → '+entry.invited),el('p','account-muted',states[entry.state]??entry.state),el('p',null,entry.qualifies?t('Минимальные требования к сборке выполнены.','Minimum build requirements met.'):t('Минимальные требования ещё не выполнены.','Minimum requirements not met.')))
   for(const [id,label] of [[entry.inviterId,t('Пригласивший','Inviter')],[entry.invitedId,t('Приглашённый','Invited')]]){
    if(typeof id==='string'&&/^[a-f0-9-]{36}$/i.test(id)){const a=el('a','workspace-action',label);a.href='/#account/admin/user/'+id;row.append(a)}
   }
   if(entry.note)row.append(el('p',null,entry.note))
   if(entry.state==='pending'&&state.enabled){
    const note=el('textarea');note.maxLength=500;note.placeholder=t('Результат проверки и причина','Review result and reason');note.setAttribute('aria-label',note.placeholder);row.append(note)
    const send=approve=>{
     if(!note.value.trim()){note.focus();return}
     if(!confirm(approve?t('Проверил реальность приглашения и отсутствие накрутки? Начислить дни Plus?','Verified genuine invitation and no abuse? Award Plus days?'):t('Отклонить заявку?','Reject claim?')))return
     void run(async()=>{await call('/api/admin/referrals/'+entry.id+'/review','POST',{approve,confirm:true,note:note.value});await refresh()})
    }
    const approve=button(t('Одобрить и начислить','Approve and grant'),()=>send(true));approve.disabled=!entry.qualifies
    row.append(approve,button(t('Отклонить','Reject'),()=>send(false)))
   }
   area.append(row)
  }
  if(!data.items?.length)area.append(el('p','account-muted',t('Нет заявок.','No claims.')))
  if(offset>0)area.append(button(t('Назад','Previous'),()=>run(async()=>{offset=Math.max(0,offset-50);await refresh()})))
  if(data.nextOffset!==null)area.append(button(t('Ещё','More'),()=>run(async()=>{offset=data.nextOffset;await refresh()})))
  content.replaceChildren(area)
 }
 root.append(el('h2',null,t('Приглашения','Referrals')),button(t('Обновить','Refresh'),()=>run(refresh)),status,content)
 queueMicrotask(()=>{void run(refresh)})
 return root
}
