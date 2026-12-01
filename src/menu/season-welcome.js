import {seasonOne,seasonPhase} from './season-one.js?v=season-one-1'

// Local display preferences only. No account IDs, telemetry or network requests.
export const welcomeStorageKey='bricklab.season-01.welcome.v1'
export function welcomePhase(now=Date.now(),season=seasonOne){
 const time=Number(now),start=Date.parse(season.start),close=Date.parse(season.close)
 if(!Number.isFinite(time)||!Number.isFinite(start)||!Number.isFinite(close)||close<=start||time>=close)return null
 return seasonPhase(time,season)
}
export function readWelcomePreference(storage){
 try{
  const value=JSON.parse(storage?.getItem(welcomeStorageKey)??'null')
  if(value&&typeof value==='object')return {never:value.never===true,seen:Array.isArray(value.seen)?value.seen.filter(p=>['draft','scheduled','submissions'].includes(p)):[]}
 }catch{}
 return {never:false,seen:[]}
}
export function welcomeAllowed({phase,preference,home,ready,visible,otherDialog}){
 return ['draft','scheduled','submissions'].includes(phase)&&!preference.never&&!preference.seen.includes(phase)&&home&&ready&&visible&&!otherDialog
}
const copy={
 ru:{
  close:'Закрыть анонс',title:'Инженерия без границ',draft:'Готовим первый инженерный чемпионат BrickLab. Собирай, экспериментируй и готовь свою авторскую модель!',scheduled:'Первый инженерный чемпионат BrickLab скоро начнётся. Создай собственную модель с работающим механизмом.',submissions:'Создай уникальный механизм, брось вызов другим конструкторам и представь свою работу!',
  draftStatus:'Сезон в подготовке',scheduledStatus:'Скоро старт',submissionsStatus:'Приём работ',draftDates:'Планируемые даты: 7–27 декабря 2026',dates:'7–27 декабря 2026 · МСК',draftFree:'Планируется бесплатное участие',free:'Участие бесплатное · Plus не требуется',prize:'Главный приз',details:'Подробнее о чемпионате',continue:'Продолжить на сайт',never:'Больше не показывать анонсы этого сезона'
 },
 en:{
  close:'Close announcement',title:'Engineering Without Limits',draft:'We are preparing the first BrickLab engineering championship. Build, experiment and get your original model ready!',scheduled:'The first BrickLab engineering championship is coming. Create your own model with a functioning mechanism.',submissions:'Build a unique mechanism, challenge other builders and submit your work!',
  draftStatus:'Season in preparation',scheduledStatus:'Coming soon',submissionsStatus:'Entries open',draftDates:'Proposed dates: 7–27 December 2026',dates:'7–27 December 2026 · Moscow time',draftFree:'Free entry planned',free:'Free entry · No Plus required',prize:'Grand prize',details:'About the championship',continue:'Continue to BrickLab',never:'Do not show announcements for this season again'
 }
}
export function mountSeasonWelcome({dialog,getLanguage,isHome,isReady,season=seasonOne,doc=document,win=window}){
 let storage=null
 try{storage=win.localStorage}catch{}
 let preference=readWelcomePreference(storage),shownPhase=null
 const field=name=>dialog.querySelector('[data-welcome="'+name+'"]')
 const save=()=>{
  try{
   const current=readWelcomePreference(storage)
   preference={never:preference.never||current.never,seen:[...new Set([...preference.seen,...current.seen])]}
   storage?.setItem(welcomeStorageKey,JSON.stringify(preference))
  }catch{}
 }
 const rememberNever=()=>{if(field('never').checked){preference.never=true;save()}}
 const dismiss=()=>{rememberNever();if(dialog.open)dialog.close()}
 field('close').addEventListener('click',dismiss)
 field('continue').addEventListener('click',dismiss)
 field('details').addEventListener('click',rememberNever)
 dialog.addEventListener('cancel',rememberNever)
 dialog.addEventListener('close',rememberNever)
 function maybeShow(){
  if(!dialog.isConnected||typeof dialog.showModal!=='function'||dialog.open)return false
  const phase=welcomePhase(Date.now(),season)
  const stored=readWelcomePreference(storage)
  preference={never:preference.never||stored.never,seen:[...new Set([...preference.seen,...stored.seen])]}
  if(!welcomeAllowed({phase,preference,home:isHome(),ready:isReady(),visible:doc.visibilityState!=='hidden',otherDialog:!!doc.querySelector('dialog[open]')}))return false
  const en=getLanguage()==='en',t=copy[en?'en':'ru']
  dialog.lang=en?'en':'ru'
  for(const name of ['title','details','continue'])field(name).textContent=t[name]
  field('close').setAttribute('aria-label',t.close)
  field('status').textContent=t[phase+'Status']
  field('description').textContent=t[phase]
  field('dates').textContent=phase==='draft'?t.draftDates:t.dates
  field('free').textContent=phase==='draft'?t.draftFree:t.free
  // Draft text cannot promise a cash prize. Future live copy requires approved config;
  // the actual season remains unapproved and has no public submission route yet.
  field('prize').hidden=phase==='draft'
  field('prize-value').textContent=phase==='draft'?'':new Intl.NumberFormat(en?'en-US':'ru-RU').format(season.prizeRub)+' ₽'
  field('prize-label').textContent=t.prize
  field('never-label').textContent=t.never
  field('never').checked=false
  field('details').href='/championships/season-01'+(en?'/en':'')
  try{dialog.showModal()}catch{return false}
  shownPhase=phase
  preference.seen=[...new Set([...preference.seen,shownPhase])]
  save()
  return true
 }
 // No timers reopening a dialog while a user works. Called once after initial startup.
 return {maybeShow}
}
