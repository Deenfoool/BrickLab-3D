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
function element(doc,tag,cls,text){const el=doc.createElement(tag);if(cls)el.className=cls;if(text)el.textContent=text;return el}
function icon(doc,kind){
 const svg=doc.createElementNS('http://www.w3.org/2000/svg','svg')
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.7');svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round')
 const p=doc.createElementNS(svg.namespaceURI,'path')
 p.setAttribute('d',kind==='bot'?'M12 3v3m-2-3h4M5 10H3v7h2m14-7h2v7h-2M5 8h14v12H5zM9 12v2m6-2v2m-5 3h4':kind==='group'?'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m18 0v-2a4 4 0 0 0-3-3.9M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8m7-8a4 4 0 0 1 0 8':'M22 2 2 10l7 3 3 7 10-18ZM9 13 22 2')
 svg.append(p);return svg
}
function buildDialog(doc,language){
 const t=copy[language==='en'?'en':'ru'],dialog=element(doc,'dialog','telegram-welcome')
 dialog.lang=language==='en'?'en':'ru';dialog.setAttribute('aria-labelledby','telegram-welcome-title');dialog.setAttribute('aria-describedby','telegram-welcome-intro')
 const close=element(doc,'button','tg-welcome-close','×');close.type='button';close.setAttribute('aria-label',t.close);close.autofocus=true;close.onclick=()=>dialog.close()
 const hero=element(doc,'div','tg-welcome-hero'),mark=element(doc,'div','tg-welcome-mark');mark.append(icon(doc,'telegram'))
 const title=element(doc,'h2',null,t.title);title.id='telegram-welcome-title'
 const intro=element(doc,'p','tg-welcome-intro',t.intro);intro.id='telegram-welcome-intro'
 hero.append(mark,element(doc,'p','tg-welcome-kicker',t.kicker),title,intro)
 const cards=element(doc,'div','tg-welcome-cards')
 for(const kind of ['bot','group']){
  const card=element(doc,'section','tg-welcome-card'),head=element(doc,'div','tg-welcome-card-head'),symbol=element(doc,'span','tg-welcome-symbol')
  symbol.append(icon(doc,kind));head.append(symbol,element(doc,'h3',null,t[kind]))
  const link=element(doc,'a','tg-welcome-link',t[kind+'Action']);link.href=telegramWelcomeLinks[kind];link.target='_blank';link.rel='noopener noreferrer';link.append(element(doc,'span',null,'↗'));link.onclick=()=>dialog.close()
  card.append(head,element(doc,'p',null,t[kind+'Desc']),link);cards.append(card)
 }
 const skip=element(doc,'button','tg-welcome-skip',t.skip);skip.type='button';skip.onclick=()=>dialog.close()
 dialog.append(close,hero,cards,skip,element(doc,'p','tg-welcome-once',t.once))
 dialog.addEventListener('close',()=>dialog.remove(),{once:true})
 return dialog
}
export function mountTelegramWelcome({getAccount,getLanguage,isReady,doc=document,win=window,claim=claimTelegramWelcome}){
 const decided=new Map();let pending=null,active=null,retryAfter=0
 const eligible=()=>eligibleTelegramWelcome(getAccount(),isReady(),doc.visibilityState!=='hidden',!!doc.querySelector('dialog[open]'))
 function show(id){
  if(!eligible()||getAccount().ownerId!==id||decided.get(id)!=='claimed')return
  const dialog=buildDialog(doc,getLanguage());doc.body.append(dialog)
  try{dialog.showModal();decided.set(id,'done');active={id,dialog};dialog.addEventListener('close',()=>{active=null},{once:true})}catch{dialog.remove()}
 }
 async function check(){
  const account=getAccount(),id=account?.ownerId
  if(active&&active.id!==id&&active.dialog.open)active.dialog.close()
  if(!eligible()||pending||Date.now()<retryAfter||decided.get(id)==='done')return
  if(decided.get(id)==='claimed'){show(id);return}
  pending=id
  try{decided.set(id,await claim(id)?'claimed':'done');show(id)}
  catch{retryAfter=Date.now()+15000}
  finally{pending=null;if(getAccount()?.ownerId!==id)queueMicrotask(check)}
 }
 doc.addEventListener('close',()=>queueMicrotask(check),true)
 doc.addEventListener('visibilitychange',check)
 win.addEventListener('focus',check)
 win.addEventListener('hashchange',()=>queueMicrotask(check))
 return {check}
}
