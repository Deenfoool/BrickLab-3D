// Optional, tab-scoped analytics. Never transmit account, project, URL or model data.
const key='bricklab.funnel.v1',version='funnel-v1',endpoint='/api/analytics/funnel'
const events=new Set(['visit','editor','part','mechanism','registration','save','entry'])
let enabled=false,ready=null,state=null,chain=Promise.resolve()
const sent=new Set(),pending=new Set(),views=new Map()
function refreshViews(message=''){for(const [root,render] of views){if(root.isConnected)render(message);else views.delete(root)}}
function read(){
 try{
  const d=JSON.parse(sessionStorage.getItem(key)??'null')
  if(d?.choice==='no')return {choice:'no'}
  if(d?.choice==='yes'&&typeof d.token==='string'&&/^[a-f0-9-]{36}$/i.test(d.token)&&Number.isFinite(d.expires)&&Date.now()<d.expires)return d
 }catch{}
 return null
}
function persist(value){
 try{sessionStorage.setItem(key,JSON.stringify(value));return true}catch{return false}
}
async function request(data){
 const r=await fetch(endpoint,{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',keepalive:true,headers:{'Content-Type':'application/json'},body:JSON.stringify({version,...data})})
 if(!r.ok)throw Error('analytics_request_failed')
}
export function initFunnel(){
 if(ready)return ready
 state=read()
 ready=fetch(endpoint+'/config',{credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'}).then(async r=>{
  if(!r.ok)return false
  const config=await r.json();enabled=config.enabled===true&&config.version===version
  if(enabled&&state?.choice==='yes')void recordFunnel('visit')
  return enabled
 }).catch(()=>false)
 return ready
}
export function recordFunnel(event){
 if(!enabled||!events.has(event)||state?.choice!=='yes'||Date.now()>=state.expires||sent.has(event)||pending.has(event))return Promise.resolve(false)
 const token=state.token
 pending.add(event)
 const task=chain.then(async()=>{
  if(state?.choice!=='yes'||state.token!==token||Date.now()>=state.expires)return false
  try{await request({action:'event',event,token});sent.add(event);return true}catch{return false}
 }).finally(()=>pending.delete(event))
 chain=task.catch(()=>{})
 return task
}
export async function mountFunnelConsent(root,getLanguage=()=>document.documentElement.lang,{popup=false}={}){
 const available=await initFunnel()
 if(!root?.isConnected)return
 root.hidden=!available&&state?.choice!=='yes'
 if(root.hidden)return
 function render(message=''){
  root.hidden=popup?(!available||state?.choice==='yes'||state?.choice==='no'):(!available&&state?.choice!=='yes')
  const en=getLanguage()==='en',t=(ru,eng)=>en?eng:ru
  const el=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n}
  const p=el('p',state?.choice==='yes'?t('Необязательная аналитика действий включена для этой вкладки.','Optional action analytics enabled for this tab.'):state?.choice==='no'?t('Необязательная аналитика действий отключена.','Optional action analytics is off.'):t('Помоги улучшить BrickLab: разрешить обезличенные счётчики действий на срок до 24 часов? Отказ не влияет на доступ.','Help improve BrickLab: allow optional action counters for up to 24 hours? Declining does not affect access.'))
  const a=el('a',t('Какие данные учитываются','What data is counted'));a.href='/assets/funnel-privacy.html';a.target='_blank';a.rel='noopener'
  const yes=el('button',t('Разрешить','Allow')),no=el('button',state?.choice==='yes'?t('Отозвать согласие','Withdraw consent'):t('Не разрешать','Decline'))
  yes.type=no.type='button';yes.className=no.className='season-button secondary';yes.hidden=!available||state?.choice==='yes'
  yes.onclick=()=>{
   if(state?.choice==='yes')return
   const token=globalThis.crypto?.randomUUID?.()
   const value={choice:'yes',token,expires:Date.now()+86400000}
   if(!token||!persist(value)){render(t('Не удалось сохранить выбор, аналитика выключена.','Could not save your choice; analytics is off.'));return}
   state=value;sent.clear();void recordFunnel('visit');refreshViews()
  }
  no.onclick=async()=>{
   const previous=state;state={choice:'no'};if(!persist(state)){try{sessionStorage.removeItem(key)}catch{}}sent.clear();refreshViews()
   if(previous?.choice==='yes'){
    try{await chain;await request({action:'revoke',token:previous.token});render(t('Запись текущей сессии удалена.','Current session record deleted.'))}
    catch{render(t('Сбор прекращён; удалить старую запись не удалось, она истечёт через 7 дней.','Collection stopped; prior record could not be deleted and expires within seven days.'))}
   }
  }
  const title=el('h2',t('Необязательная аналитика','Optional analytics'))
  const actions=el('div');actions.className='funnel-consent-actions';actions.append(yes,no)
  root.replaceChildren(title,p,a,actions,el('p',message))
 }
 views.set(root,render)
 render()
}
