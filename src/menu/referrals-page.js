const root=document.getElementById('referrals-page'),base='/api/referrals'
const en=document.documentElement.lang==='en',t=(ru,eng)=>en?eng:ru
const el=(tag,cls,label)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(label!==undefined)n.textContent=label;return n}
const button=(label,fn)=>{const b=el('button','season-button secondary',label);b.type='button';b.onclick=fn;return b}
const initialCode=new URLSearchParams(location.search).get('ref')?.toUpperCase()??''
async function call(path,method='GET',data){
 const r=await fetch(path,{method,credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Accept:'application/json',...(data?{'Content-Type':'application/json'}:{})},...(data?{body:JSON.stringify(data)}:{})})
 const result=await r.json();if(!r.ok)throw Error(result.error||'request_failed');return result
}
let busy=false
const notice=el('p','engineering-notice'),content=el('div','engineering-content')
notice.setAttribute('role','status')
const messages={ineligible:t('Условия приглашения не выполнены: проверь подтверждение почты, возраст аккаунта и код.','Invitation conditions not met: check email verification, account age and code.'),claim_exists:t('Приглашение уже было привязано к этому аккаунту.','An invitation was already linked to this account.'),referral_closed:t('Программа или действие сейчас закрыты.','Programme or action is closed.'),invalid_referral:t('Проверь код и согласие с правилами.','Check the code and acceptance of rules.')}
async function run(fn){
 if(busy)return;busy=true;notice.textContent=t('Выполняется…','Working…')
 const controls=[...content.querySelectorAll('button,input,textarea')].filter(n=>!n.disabled);for(const n of controls)n.disabled=true
 try{await fn();notice.textContent=''}catch(e){notice.textContent=messages[e.message]??t('Не удалось выполнить запрос.','Request failed.')}finally{busy=false;for(const n of controls)n.disabled=false}
}
async function render(){
 const state=await call(base+'/status'),area=el('div','engineering-content')
 if(!state.enabled){area.append(el('p',null,t('Программа приглашений в подготовке. Награды пока не начисляются.','Invitation programme in preparation. No rewards are granted yet.')));content.replaceChildren(area);return}
 area.append(el('h2',null,t('Пригласи друга','Invite a friend')),el('p',null,t('После проверки нового участника пригласивший получит ','After review of the new member, the inviter receives ')+state.rewardDays+t(' дней Plus. Лимит в месяц: ',' Plus days. Monthly limit: ')+state.monthlyCap),el('p',null,t('Минимум деталей в облачной сборке приглашённого: ','Minimum parts in the invited member’s cloud build: ')+state.minimumParts))
 const details=el('details');details.append(el('summary',null,t('Правила программы','Programme rules')),el('p','season-description',state.rulesText));area.append(details)
 let member
 try{member=(await call(base)).member}catch(e){if(e.message!=='unauthenticated')throw e;member=null}
 if(!member){
  const login=el('a','season-button',t('Войти / зарегистрироваться в новой вкладке','Sign in / register in a new tab'));login.href='/#account';login.target='_blank';login.rel='noopener'
  area.append(el('p',null,t('После регистрации и подтверждения почты вернись сюда и нажми «Обновить».','After registering and verifying email, return here and press Refresh.')),login,button(t('Обновить','Refresh'),()=>run(render)))
  if(/^[A-F0-9]{16}$/.test(initialCode))area.append(el('p',null,t('Код приглашения: ','Invitation code: ')+initialCode))
 }else{
  const invite=el('section','season-section');invite.append(el('h2',null,t('Моя ссылка','My invitation link')))
  if(member.code){
   const url=location.origin+'/referrals?ref='+member.code,field=el('input');field.readOnly=true;field.value=url;field.setAttribute('aria-label',t('Ссылка приглашения','Invitation link'))
   invite.append(field,button(t('Скопировать','Copy'),async()=>{try{await navigator.clipboard.writeText(url);notice.textContent=t('Ссылка скопирована.','Link copied.')}catch{field.focus();field.select()}}))
  }else invite.append(button(t('Получить персональную ссылку','Create personal link'),()=>run(async()=>{await call(base+'/code','POST',{confirm:true});await render()})))
  invite.append(el('p',null,t('На проверке: ','Pending: ')+member.pending+' · '+t('Одобрено: ','Approved: ')+member.approved+' · '+t('Получено дней Plus: ','Plus days earned: ')+member.earnedDays));area.append(invite)
  const claim=el('section','season-section');claim.append(el('h2',null,t('Меня пригласили','I was invited')))
  if(member.claim){
   const states={pending:t('Ожидает проверки','Pending'),approved:t('Одобрено','Approved'),rejected:t('Отклонено','Rejected'),withdrawn:t('Отозвано','Withdrawn')}
   claim.append(el('p',null,states[member.claim.state]??member.claim.state))
   if(member.claim.note)claim.append(el('p','season-description',member.claim.note))
   if(member.claim.state==='pending')claim.append(button(t('Отозвать','Withdraw'),()=>{if(confirm(t('Отозвать приглашение? Повторная привязка невозможна.','Withdraw invitation? You cannot attach another.')))void run(async()=>{await call(base+'/withdraw','POST',{confirm:true});await render()})}))
  }else{
   const form=el('form','engineering-form'),code=el('input');code.required=true;code.maxLength=16;code.pattern='[A-Fa-f0-9]{16}';code.value=/^[A-F0-9]{16}$/.test(initialCode)?initialCode:'';code.placeholder=t('Код приглашения','Invitation code');code.setAttribute('aria-label',code.placeholder)
   const accept=el('input'),genuine=el('input');accept.type=genuine.type='checkbox';accept.required=genuine.required=true
   const label=(input,text)=>{const l=el('label','engineering-check');l.append(input,el('span',null,text));return l}
   const submit=el('button','season-button',t('Привязать приглашение','Attach invitation'));submit.type='submit'
   form.append(code,label(accept,t('Я принимаю правила программы.','I accept the programme rules.')),label(genuine,t('Это мой первый настоящий аккаунт, не мультиаккаунт.','This is my first genuine account, not an additional account.')),submit)
   form.onsubmit=e=>{e.preventDefault();if(!accept.checked||!genuine.checked)return;void run(async()=>{await call(base+'/claim','POST',{code:code.value.trim().toUpperCase(),rulesVersion:state.rulesVersion,acceptRules:true,genuineNewAccount:true});await render()})}
   claim.append(form)
  }
  area.append(claim)
 }
 content.replaceChildren(area)
}
if(root){root.replaceChildren(notice,content);void run(render)}
