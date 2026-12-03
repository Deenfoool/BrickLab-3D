import {controlEl as el,controlButton as btn,controlRequest} from './control-ui.js?v=1'
import {openControlUser} from './admin-control.js?v=diagnostics-8'
import {profileHref} from './profile-route.js'
export function renderCrm({lang,signal,fetcher,initialQuery='',definitions=[],moderate}){
 const ru=lang!=='en',t=(a,b)=>ru?a:b,root=el('section','cc-crm'),controls=el('form','cc-crm-filters'),notice=el('p','account-muted'),tableWrap=el('div','cc-crm-table-wrap'),nav=el('div','cc-crm-pagination')
 const labels={
  status:[t('Все статусы','All statuses'),[['all',t('Все','All')],['active',t('Активные','Active')],['blocked',t('Заблокированные','Blocked')],['deletion',t('На удалении','Deletion review')],['admin',t('Администраторы','Administrators')]]],
  plan:[t('Тариф','Plan'),[['all',t('Все тарифы','All plans')],['plus','Plus'],['free','Free']]],
  presence:[t('Присутствие','Presence'),[['all',t('Все','All')],['online',t('Онлайн','Online')],['offline',t('Офлайн','Offline')]]],
  verification:[t('Почта','Email'),[['all',t('Любая','Any')],['verified',t('Подтверждена','Verified')],['unverified',t('Не подтверждена','Unverified')]]],
  telegram:['Telegram',[['all',t('Все','All')],['linked',t('Привязан','Linked')],['unlinked',t('Не привязан','Unlinked')]]],
  sort:[t('Сортировка','Sort'),[['newest',t('Сначала новые','Newest')],['oldest',t('Сначала старые','Oldest')],['name',t('По имени','Name')],['activity',t('По активности','Activity')],['projects',t('По числу сборок','Project count')]]],
  limit:[t('На странице','Page size'),[['20','20'],['30','30'],['50','50']]]
 }
 const search=el('input');search.type='search';search.maxLength=100;search.placeholder=t('Имя, ник, email или ID','Name, username, email or ID');search.setAttribute('aria-label',search.placeholder);search.value=initialQuery
 const field=el('label','cc-crm-search');field.append(el('span',null,t('Поиск пользователя','Find account')),search);controls.append(field)
 const selects={};for(const [key,[label,opts]] of Object.entries(labels)){const wrap=el('label','cc-crm-filter'),s=el('select');for(const [v,l] of opts){const o=el('option',null,l);o.value=v;s.append(o)}if(key==='limit')s.value='30';wrap.append(el('span',null,label),s);controls.append(wrap);selects[key]=s}
 let offset=0,total=0,serial=0,loading=false,applied=null
 function filterValues(){const d={q:search.value.trim(),limit:Number(selects.limit.value)};for(const [k,s] of Object.entries(selects))if(k!=='limit')d[k]=s.value;return d}
 function apply(){applied=filterValues();offset=0;void load()}
 const submit=el('button','workspace-action primary',t('Найти','Search'));submit.type='submit';const reset=btn(t('Сбросить','Reset'),()=>{search.value='';for(const [key,s] of Object.entries(selects))s.value=key==='limit'?'30':labels[key][1][0][0];apply()},'x')
 controls.append(submit,reset);controls.onsubmit=e=>{e.preventDefault();apply()};for(const s of Object.values(selects))s.onchange=apply
 notice.setAttribute('role','status')
 const prev=btn(t('Назад','Previous'),()=>{if(!loading&&offset>0){offset=Math.max(0,offset-(applied?.limit??30));void load()}},'arrow')
 const next=btn(t('Далее','Next'),()=>{if(!loading&&offset+(applied?.limit??30)<total){offset+=applied?.limit??30;void load()}},'arrow')
 const page=el('span','account-muted');nav.append(prev,page,next)
 root.append(controls,notice,tableWrap,nav)
 function badge(text,style=''){return el('span','cc-crm-badge '+style,text)}
 function showUser(r,tab){openControlUser({user:r,lang,signal,fetcher,definitions,initialTab:tab,moderate,onChanged:()=>{if(root.isConnected)void load()}})}
 function renderTable(items){
  const table=el('table','cc-crm-table'),head=el('thead'),hr=el('tr')
  const cols=[t('Пользователь','User'),t('Статус','Status'),t('Тариф','Plan'),t('Активность','Activity'),t('Сборки','Builds'),t('Поддержка','Support'),t('Действия','Actions')]
  for(const label of cols){const th=el('th',null,label);th.scope='col';hr.append(th)}head.append(hr);table.append(head)
  const tbody=el('tbody')
  for(const r of items){
   const tr=el('tr'),cell=(label)=>{const td=el('td');td.dataset.label=label;tr.append(td);return td}
   const identity=cell(cols[0]),name=btn(r.displayName,()=>showUser(r,'overview'),'user','cc-crm-name');identity.append(name,el('small','account-muted',r.username?'@'+r.username:''),el('small','account-muted',r.email))
   if(r.admin)identity.append(badge(t('Администратор','Admin'),'cc-gold'))
   const status=cell(cols[1]);status.append(r.deletionAfter?badge(t('На удалении','Deletion review'),'cc-red'):r.blockedAt?badge(t('Заблокирован','Blocked'),'cc-red'):badge(t('Активен','Active'),'cc-green'),badge(r.verifiedAt?t('Почта подтверждена','Verified'):t('Почта не подтверждена','Unverified')),r.telegram?badge('Telegram','cc-blue'):el('span'))
   const plan=cell(cols[2]);plan.append(badge(r.plusUntil?'Plus':'Free',r.plusUntil?'cc-gold':''))
   const activity=cell(cols[3]);activity.append(badge(r.online?t('Онлайн','Online'):t('Офлайн','Offline'),r.online?'cc-green':''),el('small','account-muted',r.online?t('Сейчас','Now'):r.lastSeen?new Date(r.lastSeen).toLocaleString(lang):t('Нет данных','No data')))
   cell(cols[4]).append(el('strong',null,String(r.projects)));cell(cols[5]).append(el('strong',null,String(r.openCases)))
   const actions=cell(cols[6]);actions.className='cc-crm-cell-actions';const actionList=el('div','cc-crm-action-list');actions.append(actionList);actionList.append(btn(t('Подробнее','Details'),()=>showUser(r,'overview'),'menu'),btn(t('Сообщение','Message'),()=>showUser(r,'message'),'chat'))
   if(!r.admin)actionList.append(btn(r.deletionAfter?t('Удаление','Deletion'):t('Удалить','Delete'),()=>showUser(r,'manage'),'trash','workspace-action cc-danger'))
   if(r.publicId){const a=el('a','cc-crm-profile',t('Профиль','Profile'));a.href=profileHref(r.username,r.publicId);actionList.append(a)}
   tbody.append(tr)
  }
  table.append(tbody);tableWrap.replaceChildren(table);if(!items.length)tableWrap.append(el('p','account-muted',t('По этим фильтрам ничего не найдено.','No accounts match these filters.')))
 }
 async function load(){
  const version=++serial;loading=true;prev.disabled=next.disabled=true;notice.textContent=t('Загрузка…','Loading…')
  const data={action:'crm_list',...(applied??=filterValues()),offset}
  try{
   const r=await controlRequest('admin',data,signal,fetcher);if(signal.aborted||version!==serial||!root.isConnected)return
   total=Number(r.total)||0;if(offset>=total&&offset>0){offset=Math.max(0,Math.floor((total-1)/data.limit)*data.limit);void load();return}
   renderTable(r.items);notice.textContent=t('Найдено: ','Found: ')+total.toLocaleString(lang);page.textContent=total?String(offset+1)+'–'+Math.min(offset+r.items.length,total)+' / '+total:'0';prev.disabled=offset===0;next.disabled=r.nextOffset===null
  }catch{if(!signal.aborted&&version===serial){notice.textContent=t('Не удалось загрузить пользователей.','Could not load accounts.');tableWrap.replaceChildren();page.textContent=''}}finally{if(version===serial)loading=false}
 }
 queueMicrotask(apply);return root
}
