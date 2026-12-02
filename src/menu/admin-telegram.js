import {telegramIcon} from './telegram-icons.js'
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e}
export function renderTelegramAnalytics({lang,signal,fetcher}){
 const ru=lang!=='en',root=el('section','tg-invite-admin'),controls=el('div','community-actions'),status=el('p','account-muted'),content=el('div')
 const title=el('h3',null,ru?'Telegram: воронка приглашений':'Telegram invitation funnel');title.prepend(telegramIcon(document,'chart'))
 const select=el('select');select.setAttribute('aria-label',ru?'Период показов':'Impression period')
 for(const [days,label] of [[1,ru?'Сегодня':'Today'],[7,ru?'7 дней':'7 days'],[30,ru?'30 дней':'30 days'],[36500,ru?'Всё время':'All time']]){const o=el('option',null,label);o.value=days;select.append(o)}select.value='30'
 const refresh=el('button','workspace-action',ru?'Обновить':'Refresh');refresh.type='button';controls.append(select,refresh)
 let serial=0
 async function load(){
  const current=++serial;status.textContent=ru?'Загрузка…':'Loading…'
  try{
   const r=await fetcher('/api/telegram/welcome-stats?days='+select.value,{signal,credentials:'same-origin',cache:'no-store',redirect:'error'})
   if(!r.ok)throw Error('analytics_unavailable');const d=await r.json();if(signal.aborted||current!==serial)return
   const grid=el('div','admin-metrics'),num=n=>Number(n||0),fmt=n=>num(n).toLocaleString(lang)
   const metrics=[['eye',ru?'Подтверждённые показы':'Confirmed views',d.shown],['qr',ru?'Открыли QR-панель':'QR panel opens',d.sources?.qr_open?.unique],['qr',ru?'Открыли QR-ссылку':'QR link opens',d.qr],['chart',ru?'Конверсия':'Conversion',d.shown?(100*num(d.converted)/num(d.shown)).toFixed(1)+'%':'0%'],['bot',ru?'Запустили бота':'Bot starts',d.sources?.bot_start?.unique],['link',ru?'Привязали после показа':'Linked after view',d.linkedAfter],['x',ru?'Закрыли без перехода':'Closed without click',d.closedWithoutClick]]
   for(const [icon,label,value] of metrics){const card=el('div','account-card'),head=el('span','account-muted',label);head.prepend(telegramIcon(document,icon));card.append(head,el('strong',null,typeof value==='string'&&value.endsWith('%')?value:fmt(value)));grid.append(card)}
   grid.append(el('p','account-muted',ru?'Запуски бота учитываются после обновления службы Telegram.':'Bot starts are recorded after updating the Telegram service.'));
   const sources=el('div','account-card');sources.append(el('h3',null,ru?'Источники переходов':'Link sources'))
   for(const [key,label] of [['bot_button',ru?'Кнопка бота':'Bot button'],['bot_qr',ru?'QR бота':'Bot QR'],['group_button',ru?'Кнопка группы':'Group button'],['group_qr',ru?'QR группы':'Group QR']]){
    const row=el('div'),v=d.sources?.[key],unique=num(v?.unique),bar=el('progress');bar.max=Math.max(1,num(d.shown));bar.value=unique;bar.setAttribute('aria-label',label)
    row.append(el('p',null,label+' · '+fmt(unique)+' / '+fmt(v?.hits)),bar);sources.append(row)
   }
   sources.append(el('p','account-muted',ru?'Уникальные аккаунты / все открытия. QR означает открытие ссылки, а не наведение камеры. Привязка после показа не доказывает причинность.':'Unique accounts / all opens. QR means URL opened, not camera detection. Linking after a view is not proof of causation.'))
   const joins=el('div','account-card');joins.append(el('h3',null,ru?'Подтверждённые вступления в группу':'Confirmed group joins'))
   if(d.groupConfigured){
    joins.append(el('p',null,(ru?'По ссылке кнопки: ':'Button invite: ')+fmt(d.groupJoins?.group_button)),el('p',null,(ru?'По QR-ссылке: ':'QR invite: ')+fmt(d.groupJoins?.group_qr)))
    joins.append(el('p','account-muted',ru?'Уникальные Telegram-пользователи за выбранный период. Считаются отдельно от когорты показов; ссылка могла быть переслана.':'Unique Telegram users in the selected period, separate from the impression cohort; links may have been forwarded.'))
   }else joins.append(el('p','account-muted',ru?'Требуется активация двух пригласительных ссылок и права бота на приглашение участников.':'Activate two invitation links and grant the bot invite permissions.'))
   const daily=el('div','account-card');daily.append(el('h3',null,ru?'Показы по дням (UTC)':'Views by day (UTC)'));const list=el('div','tg-invite-daily')
   for(const item of [...(d.daily??[])].reverse())list.append(el('p',null,item.day+' · '+fmt(item.shown)));daily.append(list)
   content.replaceChildren(grid,sources,joins,daily,el('p','account-muted',(ru?'Старые отметки без подтверждения, за всё время: ':'Legacy unconfirmed marks, all time: ')+fmt(d.legacy)));status.textContent=''
  }catch{if(!signal.aborted&&current===serial)status.textContent=ru?'Не удалось загрузить статистику':'Could not load analytics'}
 }
 select.onchange=refresh.onclick=()=>void load();root.append(title,controls,status,content);void load();return root
}
