import {bricklabQR,paintQR} from './bricklab-qr.js'
import {telegramIcon as icon} from './telegram-icons.js'
export const telegramWelcomeLinks=Object.freeze({
 bot:'https://t.me/BrickLabCloudMonitor_bot',
 group:'https://t.me/br1icklab'
})
const copy={
 ru:{kicker:'BRICKLAB 3D / TELEGRAM',title:'BrickLab теперь ближе',intro:'Оставайся на связи с BrickLab 3D. Все самое интересное - прямо в Telegram.',bot:'BrickLab Hub',botDesc:'Твоя мастерская, достижения и уведомления в Telegram.',botAction:'Открыть бота',group:'Сообщество BrickLab 3D',groupDesc:'Новости разработки, сборки участников, конкурсы и общение с конструкторами.',groupAction:'Вступить в группу',close:'Закрыть приглашение',skip:'Продолжить на сайт',once:'Это приглашение показывается только один раз.'},
 en:{kicker:'BRICKLAB 3D / TELEGRAM',title:'BrickLab, closer to you',intro:'Stay connected to BrickLab 3D. Discover what is happening right in Telegram.',bot:'BrickLab Hub',botDesc:'Your workshop, achievements and notifications in Telegram.',botAction:'Open bot',group:'BrickLab 3D community',groupDesc:'Development news, member builds, competitions and conversations with builders.',groupAction:'Join the group',close:'Close invitation',skip:'Continue to BrickLab',once:'This invitation is shown only once.'}
}
export function eligibleTelegramWelcome(account,ready,visible,otherDialog){
 return !!(account?.signedIn&&account.checked&&!account.busy&&account.ownerId&&ready&&visible&&!otherDialog)
}
export async function claimTelegramWelcome(accountId,fetcher=globalThis.fetch){
 const response=await fetcher('/api/telegram/welcome-claim',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({accountId})})
 if(!response.ok)throw Error('welcome_unavailable')
 const data=await response.json()
 if(typeof data.show!=='boolean')throw Error('welcome_unavailable')
 return data.show
}

const details={
 ru:{headline:'BrickLab всегда рядом',intro:'Твоя мастерская и сообщество конструкторов - прямо в Telegram.',botItems:['Опыт','Награды','Сборки','События'],groupItems:['Новости проекта','Конкурсы и сезоны','Работы участников','Курилка'],qr:'Открыть на смартфоне',hide:'Скрыть QR-коды',scan:'Наведи камеру телефона на QR-код',privacy:'BrickLab учитывает открытие приглашения и переходы по ссылкам. QR-код не содержит данные для входа.'},
 en:{headline:'BrickLab is always close',intro:'Your workshop and builder community - right in Telegram.',botItems:['Experience','Awards','Builds','Events'],groupItems:['Project news','Competitions','Member builds','Lounge'],qr:'Open on your phone',hide:'Hide QR codes',scan:'Scan the QR code with your phone',privacy:'BrickLab records invitation views and link opens. QR codes do not contain login credentials.'}
}
function element(doc,tag,cls,text){const el=doc.createElement(tag);if(cls)el.className=cls;if(text)el.textContent=text;return el}
async function post(kind,accountId,token,event,fetcher=globalThis.fetch){
 const response=await fetcher('/api/telegram/welcome-'+kind,{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',keepalive:true,headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({accountId,token,event})})
 if(!response.ok)throw Error('welcome_unavailable')
 return response.json()
}
export async function reserveTelegramWelcome(accountId,fetcher=globalThis.fetch){
 const data=await post('reserve',accountId,undefined,undefined,fetcher)
 if(typeof data.show!=='boolean'||(data.show&&!/^[a-f0-9]{32}$/.test(data.token)))throw Error('welcome_unavailable')
 return data
}
export function trackedTelegramUrl(origin,token,kind,source){
 if(!/^[a-f0-9]{32}$/.test(token)||!['bot','group'].includes(kind)||!['button','qr'].includes(source))throw Error('invalid_invite')
 return new URL('/api/telegram/welcome-go?c='+token+'&s='+kind+'_'+source,origin).href
}
function buildDialog(doc,language,{token,origin,record}={}){
 const lang=language==='en'?'en':'ru',t=copy[lang],d=details[lang],dialog=element(doc,'dialog','telegram-welcome')
 dialog.lang=lang;dialog.setAttribute('aria-labelledby','telegram-welcome-title');dialog.setAttribute('aria-describedby','telegram-welcome-intro')
 const close=element(doc,'button','tg-welcome-close');close.append(icon(doc,'x'));close.type='button';close.setAttribute('aria-label',t.close);close.autofocus=true;close.onclick=()=>dialog.close()
 const hero=element(doc,'div','tg-welcome-hero'),scene=element(doc,'div','tg-welcome-scene'),mark=element(doc,'div','tg-welcome-mark');mark.append(icon(doc,'send'))
 for(let i=0;i<8;i++){const dot=element(doc,'i','tg-welcome-particle');dot.setAttribute('aria-hidden','true');scene.append(dot)}
 scene.append(mark);const title=element(doc,'h2',null,d.headline);title.id='telegram-welcome-title'
 const intro=element(doc,'p','tg-welcome-intro',d.intro);intro.id='telegram-welcome-intro'
 hero.append(scene,element(doc,'p','tg-welcome-kicker',t.kicker),title,intro)
 const cards=element(doc,'div','tg-welcome-cards'),qrPanel=element(doc,'div','tg-welcome-qr-panel');qrPanel.hidden=true
 for(const kind of ['bot','group']){
  const card=element(doc,'section','tg-welcome-card'),head=element(doc,'div','tg-welcome-card-head'),symbol=element(doc,'span','tg-welcome-symbol')
  symbol.append(icon(doc,kind==='bot'?'bot':'users'));head.append(symbol,element(doc,'h3',null,t[kind]))
  const preview=element(doc,'div','tg-welcome-preview '+kind)
  for(const [i,label] of d[kind+'Items'].entries()){const line=element(doc,'span','tg-welcome-feature');line.append(icon(doc,(kind==='bot'?['zap','trophy','box','bell']:['news','trophy','box','chat'])[i]),element(doc,'span',null,label));preview.append(line)}
  const link=element(doc,'a','tg-welcome-link',t[kind+'Action']);link.href=token?trackedTelegramUrl(origin,token,kind,'button'):telegramWelcomeLinks[kind];link.target='_blank';link.rel='noopener noreferrer';link.append(icon(doc,'external'))
  card.append(head,preview,element(doc,'p',null,t[kind+'Desc']),link);cards.append(card)
  const qr=element(doc,'div','tg-welcome-qr-code'),canvas=element(doc,'canvas');canvas.width=canvas.height=225;canvas.setAttribute('role','img');canvas.setAttribute('aria-label',t[kind]+' QR')
  const url=token?trackedTelegramUrl(origin,token,kind,'qr'):telegramWelcomeLinks[kind]
  try{paintQR(canvas.getContext('2d'),bricklabQR(url),0,0,5);qr.append(canvas)}catch{const a=element(doc,'a',null,t[kind+'Action']);a.href=url;a.target='_blank';a.rel='noopener noreferrer';qr.append(a)}
  qr.append(element(doc,'strong',null,t[kind]));qrPanel.append(qr)
 }
 const toggle=element(doc,'button','tg-welcome-skip tg-welcome-qr-toggle');toggle.type='button';toggle.append(icon(doc,'qr'),element(doc,'span',null,d.qr));toggle.setAttribute('aria-expanded','false')
 toggle.onclick=()=>{qrPanel.hidden=!qrPanel.hidden;toggle.setAttribute('aria-expanded',String(!qrPanel.hidden));toggle.lastChild.textContent=qrPanel.hidden?d.qr:d.hide;if(!qrPanel.hidden)record?.('qr_open')}
 const skip=element(doc,'button','tg-welcome-skip',t.skip);skip.type='button';skip.append(icon(doc,'arrow'));skip.onclick=()=>dialog.close()
 dialog.append(close,hero,cards,toggle,qrPanel,skip,element(doc,'p','tg-welcome-once',token?t.once+' '+d.privacy:d.scan))
 dialog.addEventListener('close',()=>{record?.('close');dialog.remove()},{once:true})
 return dialog
}
export function mountTelegramWelcome({getAccount,getLanguage,isReady,doc=document,win=window,reserve=reserveTelegramWelcome}){
 const decided=new Map(),retryAfter=new Map(),reservedAt=new Map();let pending=null,active=null
 const eligible=()=>eligibleTelegramWelcome(getAccount(),isReady(),doc.visibilityState!=='hidden',!!doc.querySelector('dialog[open]'))
 function show(id){
  const token=decided.get(id)
  if(!eligible()||getAccount().ownerId!==id||typeof token!=='string'||!/^[a-f0-9]{32}$/.test(token))return
  let confirmation
  const confirm=()=>post('confirm',id,token).then(r=>{if(!r.ok)throw Error('confirm_failed')})
  const ensure=()=>confirmation??(confirmation=confirm().catch(e=>{confirmation=null;throw e}))
  const record=event=>{void ensure().then(()=>post('event',id,token,event)).catch(()=>{})}
  const dialog=buildDialog(doc,getLanguage(),{token,origin:win.location.origin,record});doc.body.append(dialog)
  try{dialog.showModal();decided.set(id,'done');active={id,dialog,ensure};dialog.addEventListener('close',()=>{active=null},{once:true});void ensure().catch(()=>{})}catch{dialog.remove()}
 }
 async function check(){
  const account=getAccount(),id=account?.ownerId
  if(active&&active.id!==id&&active.dialog.open)active.dialog.close()
  if(active&&active.id===id)void active.ensure?.().catch(()=>{})
  if(!eligible()||pending||Date.now()<(retryAfter.get(id)??0)||decided.get(id)==='done')return
  if(decided.has(id)&&Date.now()-(reservedAt.get(id)??0)<75000){show(id);return}
  decided.delete(id);reservedAt.delete(id)
  pending=id
  try{const started=Date.now(),r=await reserve(id);if(r.show){decided.set(id,r.token);reservedAt.set(id,started);if(Date.now()-started<75000)show(id)}else{retryAfter.set(id,Date.now()+95000)}}
  catch{retryAfter.set(id,Date.now()+15000)}
  finally{pending=null;if(getAccount()?.ownerId!==id)queueMicrotask(check)}
 }
 doc.addEventListener('close',()=>queueMicrotask(check),true)
 doc.addEventListener('visibilitychange',check)
 win.addEventListener('focus',check)
 win.addEventListener('hashchange',()=>queueMicrotask(check))
 const nav=doc.querySelector('[data-telegram-community]')
 if(nav)nav.addEventListener('click',()=>{
  if(doc.querySelector('dialog[open]'))return
  const disclosure=nav.closest('details'),restore=disclosure?.querySelector('summary')??nav
  if(disclosure)disclosure.open=false
  const dialog=buildDialog(doc,getLanguage());doc.body.append(dialog)
  dialog.addEventListener('close',()=>restore.focus(),{once:true})
  try{dialog.showModal()}catch{dialog.remove();restore.focus()}
 })
 return {check}
}
