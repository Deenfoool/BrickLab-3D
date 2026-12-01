import {seasonOne} from '../src/menu/season-one.js'
const origin='https://bricklab-3d.ru'
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]))
const season='/championships/season-01'
const rules=season+'/rules'
const type='text/html; charset=utf-8'
const examples=[
 {id:'gearbox',ru:'Коробка передач 5+R',en:'5+R gearbox',img:'/assets/examples/5-plus-r-gearbox.webp',hash:'gearbox-open'},
 {id:'buggy',ru:'Dune Buggy 8845',en:'Dune Buggy 8845',img:'/assets/examples/dune-buggy.webp',hash:'buggy-open'}
]
const link=(href,label,cls='')=>'<a class="'+esc(cls)+'" href="'+esc(href)+'">'+esc(label)+'</a>'
const frame=({path,title,description,body,en=false,image='/assets/examples/5-plus-r-gearbox.webp'})=>{
 const url=origin+path
 return {type,body:'<!doctype html><html lang="'+(en?'en':'ru')+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,follow"><title>'+esc(title)+' — BrickLab 3D</title><meta name="description" content="'+esc(description)+'"><link rel="canonical" href="'+esc(url)+'"><link rel="icon" href="/assets/bricklab.svg" type="image/svg+xml"><link rel="stylesheet" href="/src/menu/season-one.css?v=engineering-community-1"><meta property="og:type" content="website"><meta property="og:title" content="'+esc(title)+'"><meta property="og:description" content="'+esc(description)+'"><meta property="og:url" content="'+esc(url)+'"><meta property="og:image" content="'+esc(origin+image)+'"><meta name="twitter:card" content="summary_large_image"><script defer src="/src/menu/season-public.js?v=3"></script><script type="module" src="/src/menu/season-share-card.js?v=1"></script></head><body class="season-public"><header class="season-header"><a class="season-brand" href="/"><img src="/assets/bricklab.svg" width="38" height="38" alt="">BrickLab 3D</a><nav>'+link(season+(en?'/en':''),en?'Season 01':'Первый сезон')+link('/showcase'+(en?'/en':''),en?'Showcase':'Витрина')+link(en?path.replace(/\/en$/,''):path+'/en',en?'RU':'EN')+'</nav></header><main class="season-main">'+body+'</main><footer class="season-footer">'+link('/requisites',en?'Organizer details':'Реквизиты')+link('/privacy',en?'Privacy':'Конфиденциальность')+link('/offer',en?'Terms of sale':'Оферта')+link('/refund',en?'Refunds':'Возвраты')+'<p>BrickLab 3D · '+(en?'Independent project, not affiliated with LEGO Group.':'Независимый проект, не связан с LEGO Group.')+'</p></footer></body></html>'}
}
const share=(en)=>'<div class="season-share"><button type="button" class="season-button secondary" data-season-share>'+ (en?'Share link':'Поделиться ссылкой')+'</button><output aria-live="polite" data-share-status></output><input hidden readonly aria-label="'+(en?'Shareable link':'Ссылка для копирования')+'" data-share-link></div>'
const examplesGrid=en=>'<div class="season-grid">'+examples.map(e=>'<article class="season-tile"><img src="'+e.img+'" width="720" height="450" loading="lazy" decoding="async" alt=""><h3>'+esc(en?e.en:e.ru)+'</h3>'+link('/?demo='+e.id+'#examples',en?'Try this mechanism':'Попробовать механизм','season-button secondary')+'</article>').join('')+'</div>'
function renderSeason(en){
 const title=en?'Season 01 · Engineering Without Limits':'Первый сезон · Инженерия без границ'
 const draft=en?'Draft — registration is not open. Dates and prizes are proposed until rules and funding are confirmed.':'Проект чемпионата — приём заявок закрыт. Даты и награды предварительные до утверждения правил и подтверждения финансирования.'
 const body='<section class="season-hero"><div><p class="season-kicker">BRICKLAB ENGINEERING LEAGUE / 01</p><p class="season-state">'+(en?'IN PREPARATION':'В ПОДГОТОВКЕ')+'</p><h1>'+title+'</h1><p>'+draft+'</p><div class="season-prize">'+seasonOne.prizeRub.toLocaleString(en?'en-US':'ru-RU')+' ₽</div><p>'+(en?'Proposed prize · Free entry · No Plus required':'Планируемый приз · Бесплатное участие · Plus не требуется')+'</p><p class="season-countdown" data-season-target="'+seasonOne.start+'">'+(en?'Planned start: 7 December 2026':'Планируемый старт: 7 декабря 2026')+'</p><div class="season-actions">'+link(rules+(en?'/en':''),en?'Read draft rules':'Проект правил','season-button')+link('/#examples',en?'Practice in BrickLab':'Потренироваться в BrickLab','season-button secondary')+'</div></div><img class="season-hero-art" src="/assets/examples/5-plus-r-gearbox.webp" width="720" height="450" alt=""></section>'
 +'<section class="season-section"><h2>'+(en?'Planned schedule (Moscow time)':'Планируемые сроки (МСК)')+'</h2><div class="season-grid season-dates">'+(en?[['7 Dec','Start'],['27 Dec, 23:59','Submission deadline'],['28–30 Dec','Review'],['31 Dec','Results'],['By 10 Jan 2027','Prize payment']]:[['7 дек.','Старт'],['27 дек., 23:59','Приём работ до'],['28–30 дек.','Оценка'],['31 дек.','Итоги'],['До 10 янв. 2027','Выплата']]).map(([d,t])=>'<article class="season-tile"><strong>'+d+'</strong><p>'+t+'</p></article>').join('')+'</div></section>'
 +'<section class="season-section"><h2>'+(en?'How to prepare':'Как подготовиться')+'</h2><p>'+(en?'Create your own digital model with a functioning mechanism. Start with a demo or an empty build; use demos to learn, not as contest entries.':'Создай собственную цифровую модель с работающим механизмом. Начни с пустой сборки или изучи готовые примеры; примеры нужны для обучения, а не для подачи на конкурс.')+'</p>'+examplesGrid(en)+'</section>'
 +'<section class="season-section"><h2>'+(en?'Entries and ranking':'Работы и рейтинг')+'</h2><p>'+(en?'Not open yet. No applications or public scores have been collected. No payment is required to prepare.':'Приём ещё не открыт. Конкурсные заявки и оценки пока не собираются. Для подготовки ничего оплачивать не нужно.')+'</p>'+share(en)+'</section>'
 return frame({path:season+(en?'/en':''),title,description:draft,body,en})
}
function renderApproved(en,status,isRules=false){
 const title=isRules?(en?'Official competition rules':'Официальные правила конкурса'):(en?'Season 01 · Engineering Without Limits':'Первый сезон · Инженерия без границ')
 const labels=en?{scheduled:'Coming soon',submissions:'Entries open',review:'Judging',appeals:'Appeals',final_review:'Final review',finished:'Results'}:{scheduled:'Скоро старт',submissions:'Приём работ',review:'Оценка работ',appeals:'Апелляции',final_review:'Подведение итогов',finished:'Итоги сезона'}
 const date=val=>new Intl.DateTimeFormat(en?'en-GB':'ru-RU',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Moscow'}).format(new Date(val))
 const locale=en?'en-US':'ru-RU'
 const description=en?'Free engineering championship. No purchase required.':'Бесплатный инженерный чемпионат. Покупки не требуются.'
 const heading='<p class="season-kicker">BRICKLAB ENGINEERING LEAGUE / 01</p><p class="season-state">'+esc(labels[status.phase]??'')+'</p><h1>'+title+'</h1>'
 const schedule='<section class="season-section"><h2>'+(en?'Schedule (Moscow time)':'Расписание (МСК)')+'</h2><div class="season-grid season-dates">'+[[en?'Start':'Старт',status.start],[en?'Entries close':'Конец приёма',status.close],[en?'Appeals open':'Начало апелляций',status.appeals],[en?'Results no earlier than':'Итоги не ранее',status.result],[en?'Payment due':'Срок выплаты',status.payout]].map(([label,stamp])=>'<article class="season-tile"><strong>'+esc(date(stamp))+'</strong><p>'+esc(label)+'</p></article>').join('')+'</div></section>'
 const timer=['scheduled','submissions'].includes(status.phase)?'<p class="season-countdown" data-season-live="'+(status.phase==='scheduled'?'start':'close')+'" data-season-target="'+esc(status.phase==='scheduled'?status.start:status.close)+'"></p>':''
 const body=isRules?heading+'<p class="season-description">'+esc(status.rulesText)+'</p><p class="season-kicker">'+esc(status.rulesVersion)+'</p>'+link(season+(en?'/en':''),en?'Back to Season 01':'К первому сезону','season-button'):heading+'<p>'+description+'</p><div class="season-prize">'+esc(new Intl.NumberFormat(locale).format(status.prizeRub))+' ₽</div><p>'+(en?'Fixed organizer-funded prize':'Фиксированный приз организатора')+'</p>'+link(rules+(en?'/en':''),en?'Official rules':'Официальные правила','season-button')+timer+schedule+'<section id="engineering-live" class="season-section" aria-live="polite"><p>'+(en?'Loading entries…':'Загрузка чемпионата…')+'</p></section>'+share(en)+'<section id="funnel-season" class="funnel-consent" hidden></section><script type="module" src="/src/menu/engineering-live.js?v=3"></script>'
 return frame({path:(isRules?rules:season)+(en?'/en':''),title,description,body,en})
}
function renderRules(en){
 const title=en?'Season 01 — draft competition rules':'Первый сезон — проект правил конкурса'
 const sections=en?[
 ['Status','Draft only, not an announcement of an open public contest. The organizer, funding, legal and tax treatment, and final version must be approved before registration.'],
 ['Eligibility','Proposed: adults resident in Russia, one verified BrickLab account and one original entry per person. No purchase, Plus or fees required. The organizer and judges are excluded.'],
 ['Dates','Proposed schedule (Moscow time): 7 December 2026 00:00 to 27 December 23:59; review 28–29 December; comments on scores 30 December; results 31 December; payment by 10 January 2027, subject to timely payment details.'],
 ['Task','Create an original BrickLab model with at least one functioning mechanical assembly. Published examples, copied work, multiple accounts and manipulation are not eligible.'],
 ['Scoring','Functionality 400, complexity 250, originality 200, appearance 150; maximum 1000. Tie-break: functionality, originality, complexity, appearance, then earlier submission. Likes and purchases do not count.'],
 ['Proposed awards','First: 1,000 RUB and 90 Plus days; second: 60 Plus days; third: 30 Plus days; admitted entries receive a commemorative achievement. Fixed organizer-funded cash prize, independent of sales.'],
 ['Payment and rights','No fee to receive a prize. Proposed bank transfer, details requested privately from the winner only. Rights remain with the author; promotional use outside the contest gallery requires separate permission. Final rules will specify publication, review, withdrawals and lawful changes.']
 ]:[
 ['Статус документа','Проект, не объявление открытого публичного конкурса. До регистрации требуется утвердить организатора, финансирование, юридический и налоговый порядок и окончательную редакцию.'],
 ['Участники','Предлагается допускать совершеннолетних жителей РФ: одна подтверждённая учётная запись BrickLab и одна оригинальная работа на человека. Покупки, Plus и взносы не нужны. Организатор и судьи не участвуют.'],
 ['Сроки','Предварительно (МСК): 7 декабря 2026, 00:00 — 27 декабря, 23:59; оценка 28–29 декабря; замечания 30 декабря; итоги 31 декабря; выплата до 10 января 2027 при своевременной передаче реквизитов.'],
 ['Задание','Создать авторскую модель в BrickLab с хотя бы одним работающим механическим узлом. Готовые примеры, плагиат, мультиаккаунты и манипуляции не допускаются.'],
 ['Оценка','Работоспособность — 400, сложность — 250, оригинальность — 200, внешний вид — 150; максимум 1000. При равенстве — работоспособность, оригинальность, сложность, внешний вид, затем более ранняя подача. Лайки и покупки не учитываются.'],
 ['Планируемые награды','Первое место — 1 000 ₽ и 90 дней Plus; второе — 60 дней Plus; третье — 30 дней Plus; допущенные работы — памятное достижение. Фиксированный денежный приз из средств организатора, не зависит от продаж.'],
 ['Выплата и права','Никакой платы за получение приза. Предлагается банковский перевод, реквизиты запрашиваются конфиденциально только у победителя. Права остаются у автора; реклама за пределами конкурсной галереи требует отдельного разрешения. Итоговые правила определят публикацию, замечания, отзыв работ и законный порядок изменений.']
 ]
 return frame({path:rules+(en?'/en':''),title,description:en?'Unapproved draft; entries closed.':'Неутверждённый проект; приём заявок закрыт.',body:'<p class="season-kicker">SEASON 01 / '+seasonOne.rulesVersion+'</p><h1>'+title+'</h1><p class="season-state">'+(en?'NOT APPROVED':'НЕ УТВЕРЖДЕНО')+'</p>'+sections.map(([h,p])=>'<section class="season-section"><h2>'+esc(h)+'</h2><p>'+esc(p)+'</p></section>').join('')+link(season+(en?'/en':''),en?'Back to Season 01':'К первому сезону','season-button'),en})
}
export function createSeasonPages({store=null,publicBuilds=false,logger=console}={}){
 async function visibleBuild(row){
  if(!row||!uuid.test(row.id??'')||!uuid.test(row.authorId??'')||!await store.getPublicCard(row.authorId))return null
  return {id:row.id,title:String(row.title??'').slice(0,160),description:String(row.description??'').slice(0,1000),author:String(row.author??'').slice(0,80),count:Number.isSafeInteger(row.partCount)&&row.partCount>=0?row.partCount:0,image:Number(row.imageCount)>0?'/api/community/build/'+row.id+'/image/0':null}
 }
 return async path=>{
  const en=path.endsWith('/en'),plain=en?path.slice(0,-3):path
  if(plain==='/referrals')return frame({path,title:en?'Invite a friend':'Пригласи друга',description:en?'BrickLab invitation programme.':'Программа приглашений BrickLab.',body:'<p class="season-kicker">BRICKLAB / INVITATIONS</p><h1>'+(en?'Invite a friend':'Пригласи друга')+'</h1><section id="referrals-page" class="season-section"><p>'+(en?'Loading…':'Загрузка…')+'</p></section><script type="module" src="/src/menu/referrals-page.js?v=1"></script>',en})
  if(plain===season||plain===rules){
   try{const status=await store?.engineeringStatus?.();if(status?.approved===true)return renderApproved(en,status,plain===rules)}catch(error){logger.error('Season status unavailable:',error.code||error.name);return {status:503,type:'text/plain; charset=utf-8',body:'Season temporarily unavailable'}}
   return plain===season?renderSeason(en):renderRules(en)
  }
  if(plain!=='/showcase'&&!/^\/showcase\/build\/[^/]+$/.test(plain))return null
  try{
   if(plain==='/showcase'){
    const rows=publicBuilds&&store?await store.listPublicBuilds(null,{limit:12,sort:'recent'}):[]
    const builds=(await Promise.all(rows.map(visibleBuild))).filter(Boolean)
    const body='<p class="season-kicker">BRICKLAB / SHOWCASE</p><h1>'+(en?'Builds and mechanisms':'Сборки и механизмы')+'</h1><p>'+(en?'Browse on your phone without loading the 3D editor. Open an example when you are ready to build.':'Смотри модели с телефона без загрузки 3D-редактора. Когда будешь готов собирать, открой пример.')+'</p>'+examplesGrid(en)+'<section class="season-section"><h2>'+(en?'Community builds':'Работы сообщества')+'</h2>'+ (builds.length?'<div class="season-grid">'+builds.map(b=>'<article class="season-tile">'+(b.image?'<img loading="lazy" decoding="async" src="'+esc(b.image)+'" alt="">':'')+'<h3>'+esc(b.title)+'</h3><p>'+esc(b.author)+' · '+b.count+(en?' parts':' дет.')+'</p>'+link('/showcase/build/'+b.id+(en?'/en':''),en?'View build':'Посмотреть сборку','season-button secondary')+'</article>').join('')+'</div>':'<p>'+(en?'No shareable community builds here yet.':'Здесь пока нет работ, доступных для публичной витрины.')+'</p>')+link('/#community',en?'Open community':'Открыть сообщество','season-button secondary')+'</section>'+share(en)
    return frame({path,title:en?'Mobile showcase':'Мобильная витрина',description:en?'Explore BrickLab builds without WebGL.':'Посмотри модели BrickLab без загрузки редактора.',body,en})
   }
   const id=plain.split('/').at(-1)
   if(!publicBuilds||!store||!uuid.test(id))return null
   const b=await visibleBuild(await store.getPublicBuild(id))
   if(!b)return null
   return frame({path,title:b.title,description:b.description||'BrickLab 3D',image:b.image??undefined,en,body:'<p class="season-kicker">BRICKLAB / SHOWCASE</p><h1>'+esc(b.title)+'</h1><p>'+esc(b.author)+' · '+b.count+(en?' parts':' дет.')+'</p>'+(b.image?'<img class="season-build-cover" src="'+esc(b.image)+'" alt="">':'')+'<p class="season-description">'+esc(b.description)+'</p><div class="season-actions">'+link('/#community/build/'+b.id,en?'Open 3D model':'Открыть 3D-модель','season-button')+link('/showcase'+(en?'/en':''),en?'All builds':'Все сборки','season-button secondary')+'</div>'+share(en)})
  }catch(error){logger.error('Showcase unavailable:',error.code||error.name);return {status:503,type:'text/plain; charset=utf-8',body:'Showcase temporarily unavailable'}}
 }
}
