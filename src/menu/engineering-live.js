import {initFunnel,mountFunnelConsent,recordFunnel} from './funnel-client.js?v=1'
import {publicBuildCover,contestCover,resultValues} from './engineering-display.js?v=2'
// Public contest interface. All authoritative phase and ownership checks are on the server.
const base='/api/championships/season-01'
const root=document.getElementById('engineering-live')
const en=document.documentElement.lang==='en',t=(ru,eng)=>en?eng:ru
const el=(tag,cls,label)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(label!==undefined)n.textContent=label;return n}
const fields=[['functionality','Работоспособность','Functionality',400],['complexity','Сложность','Complexity',250],['originality','Оригинальность','Originality',200],['appearance','Внешний вид','Appearance',150]]
async function call(path,method='GET',data){
 const res=await fetch(path,{method,credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Accept:'application/json',...(data?{'Content-Type':'application/json'}:{})},...(data?{body:JSON.stringify(data)}:{})})
 const result=await res.json();if(!res.ok)throw Error(result.error||'request_failed');return result
}
function button(label,fn){const b=el('button','season-button secondary',label);b.type='button';b.onclick=fn;return b}
function link(path,label){const a=el('a','season-button secondary',label);a.href=path;return a}
function label(text,input){const n=el('label','engineering-field');n.append(el('span',null,text),input);return n}
const errors={
 unauthenticated:t('Войди в BrickLab.','Sign in to BrickLab.'),
 ineligible:t('Нужны подтверждённая почта и публичный профиль. Администраторы не участвуют.','Verified email and public profile are required. Administrators are excluded.'),
 entry_exists_or_duplicate:t('Одна заявка на участника; точные дубликаты запрещены.','One entry per participant; exact duplicates are prohibited.'),
 invalid_entry:t('Проверь данные и версию правил.','Check the details and rules version.'),
 season_action_closed:t('Действие недоступно на текущем этапе. Обнови страницу.','Action unavailable in this phase. Refresh the page.'),
 invalid_image:t('Не удалось подготовить обложку. Используй PNG, JPEG или WebP до 10 МБ.','Could not prepare cover. Use PNG, JPEG or WebP up to 10 MB.'),
 empty_document:t('Сборка должна содержать детали.','Your build must contain parts.')
}
async function prepareCover(file){
 if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>10*1024*1024)throw Error('invalid_image')
 const bitmap=await createImageBitmap(file)
 try{if(bitmap.width>6000||bitmap.height>6000)throw Error('invalid_image');const scale=Math.min(1,1200/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);for(const quality of [.84,.7,.52,.35]){const data=canvas.toDataURL('image/webp',quality);if(data.startsWith('data:image/webp;')&&data.length<=699120)return data}throw Error('invalid_image')}finally{bitmap.close()}
}
let busy=false
const notice=el('p','engineering-notice')
notice.setAttribute('role','status')
const main=el('div','engineering-content')
async function run(fn){
 if(busy)return
 busy=true;notice.textContent=t('Выполняется…','Working…');root.setAttribute('aria-busy','true')
 const controls=[...main.querySelectorAll('button,input,textarea,select')].filter(n=>!n.disabled);for(const n of controls)n.disabled=true
 try{await fn();notice.textContent=''}catch(e){notice.textContent=errors[e.message]??t('Не удалось выполнить запрос.','Request failed.')}
 finally{busy=false;root.removeAttribute('aria-busy');for(const n of controls)n.disabled=false}
}
function scoreBlock(scores){
 const box=el('div','engineering-scores')
 if(!scores||scores.functionality===null||scores.functionality===undefined)return box
 let total=0
 for(const [key,ru,eng,max] of fields){const n=Number(scores[key]);if(!Number.isInteger(n)||n<0||n>max)return el('div');total+=n;box.append(el('p',null,t(ru,eng)+' · '+n+'/'+max))}
 box.prepend(el('strong',null,total+'/1000'));return box
}
async function render(){
 const state=await call(base)
 const content=el('div','engineering-content')
 if(state.approved!==true){content.append(el('p',null,t('Конкурс ещё не утверждён.','Competition is not approved yet.')));main.replaceChildren(content);return}
 let mine
 try{mine=(await call(base+'/mine')).entry}catch(e){if(e.message!=='unauthenticated'&&e.message!=='ineligible')throw e;mine=undefined}
 const personal=el('section','engineering-personal')
 personal.append(el('h2',null,t('Моя заявка','My entry')))
 if(mine===undefined)personal.append(link('/#account',t('Войти или зарегистрироваться','Sign in or register')))
 else if(mine){
  personal.append(el('h3',null,mine.title),el('p',null,'v'+mine.revision+' · '+({pending:mine.admitted?t('Допущена','Admitted'):t('Ожидает проверки','Pending'),scored:t('Оценена','Scored'),rejected:t('Отклонена','Rejected'),withdrawn:t('Отозвана','Withdrawn')}[mine.state]??mine.state)),scoreBlock(mine.scores))
  if(mine.rank)personal.append(el('strong',null,t('Место: ','Place: ')+mine.rank))
  if(mine.note)personal.append(el('p','season-description',mine.note))
  if(mine.appeal)personal.append(el('p','season-description',t('Апелляция: ','Appeal: ')+mine.appeal))
  if(mine.appealReply)personal.append(el('p','season-description',t('Ответ: ','Reply: ')+mine.appealReply))
  if(state.phase!=='finished'&&mine.state!=='withdrawn')personal.append(button(t('Отозвать заявку','Withdraw entry'),()=>{if(confirm(t('Отозвать заявку без повторной подачи?','Withdraw without resubmitting?')))void run(async()=>{await call(base+'/action','POST',{action:'withdraw',confirm:true});await render()})}))
  if(state.phase==='appeals'&&['scored','rejected'].includes(mine.state)&&!mine.appeal){
   const form=el('form','engineering-form'),note=el('textarea');note.required=true;note.maxLength=1000
   const send=el('button','season-button',t('Отправить замечание к оценке','Send appeal'));send.type='submit';form.append(label(t('Обоснование апелляции','Appeal reason'),note),send)
   form.onsubmit=e=>{e.preventDefault();void run(async()=>{await call(base+'/action','POST',{action:'appeal',note:note.value});await render()})};personal.append(form)
  }
 }else if(state.phase==='submissions'){
  const projects=(await call('/api/projects')).projects??[]
  if(!projects.length)personal.append(el('p',null,t('Сначала сохрани собственную сборку в облако.','Save your own build to the cloud first.')),link('/#projects',t('К сборкам','My builds')))
  else{
   const form=el('form','engineering-form'),select=el('select'),description=el('textarea')
   for(const p of projects){const o=el('option',null,p.name+' · v'+p.revision);o.value=p.id;o.dataset.revision=String(p.revision);select.append(o)}
   description.required=true;description.maxLength=1000
   form.append(label(t('Сохранённая сборка','Saved build'),select),label(t('Описание работающего механизма','Description of the working mechanism'),description))
   const coverPicker=el('input');coverPicker.type='file';coverPicker.accept='image/png,image/jpeg,image/webp'
   form.append(label(t('Обложка конкурсной работы (необязательно)','Contest cover (optional)'),coverPicker),el('p','season-description',t('Загрузи снимок именно этой ревизии без личных данных. После допуска обложка станет публичной. Если обложки нет, используем снимок совпадающей публичной сборки.','Upload an image of this revision without personal information. It becomes public after admission. Otherwise we use the matching public build cover, if available.')))
   const checks={}
   for(const [key,ru,eng] of [['acceptRules','Я прочитал и принимаю официальные правила этой редакции.','I read and accept this version of the official rules.'],['adultResident','Мне исполнилось 18 лет, я проживаю в РФ.','I am 18 or older and live in Russia.'],['originalAuthor','Работа моя, не скопирована и не является готовым набором.','This is my original work, not a copied or prebuilt set.'],['publicationConsent','Согласен на публикацию конкурсного имени, названия, описания, обложки и оценок на сайте.','I agree to publication of my contest name, title, description, cover and scores on the website.']]){
    const input=el('input');input.type='checkbox';input.required=true;checks[key]=input;const l=el('label','engineering-check');l.append(input,el('span',null,t(ru,eng)));form.append(l)
   }
   const telegram=el('input');telegram.type='checkbox';telegram.checked=true
   const tgLabel=el('label','engineering-check');tgLabel.append(telegram,el('span',null,t('Разрешаю публиковать карточку работы и результаты в публичной группе BrickLab 3D в Telegram. Копии сообщений могут сохраняться после удаления работы.','I allow entry cards and results in the public BrickLab 3D Telegram group. Copies may remain after removal.')));form.append(tgLabel)
   form.append(link('/championships/season-01/rules'+(en?'/en':''),t('Открыть правила','Open rules')))
   const submit=el('button','season-button',t('Подать конкурсную работу','Submit entry'));submit.type='submit';form.append(submit)
   form.onsubmit=e=>{e.preventDefault();const choice=select.selectedOptions[0];if(!choice||!Object.values(checks).every(c=>c.checked))return;void run(async()=>{await call(base+'/submit','POST',{projectId:choice.value,revision:Number(choice.dataset.revision),description:description.value,rulesVersion:state.rulesVersion,telegramConsent:telegram.checked,...(coverPicker.files[0]?{cover:await prepareCover(coverPicker.files[0])}:{}),...Object.fromEntries(Object.keys(checks).map(k=>[k,true]))});void recordFunnel('entry');await render()})}
   personal.append(form)
  }
 }else personal.append(el('p',null,t('Приём работ закрыт.','Submissions are closed.')))
 content.append(personal)
 const gallery=el('section','engineering-gallery');gallery.append(el('h2',null,state.phase==='finished'?t('Зал славы · итоги','Hall of fame · results'):t('Конкурсные работы и предварительные оценки','Entries and provisional scores')))
 if(state.phase==='finished')gallery.append(el('p',null,state.paid?t('Организатор отметил денежный приз выплаченным.','Organizer recorded the cash prize as paid.'):t('Статус выплаты: не подтверждена.','Payment status: not confirmed.')))
 const grid=el('div','season-grid');gallery.append(grid)
 const tableSection=el('section','engineering-table-section');tableSection.hidden=true
 tableSection.append(el('h3',null,state.phase==='finished'?t('Таблица результатов','Final standings'):t('Таблица оценок','Provisional standings')))
 const scroll=el('div','engineering-table-scroll');scroll.tabIndex=0;scroll.setAttribute('aria-label',t('Таблица оценок с горизонтальной прокруткой','Scrollable standings'))
 const table=el('table','engineering-table'),head=el('thead'),header=el('tr'),rows=el('tbody')
 for(const label of [t('Место','Rank'),t('Модель','Build'),t('Автор','Author'),...fields.map(([key,ru,eng,max])=>t(ru,eng)+' / '+max),t('Итого / 1000','Total / 1000')]){const cell=el('th',null,label);cell.scope='col';header.append(cell)}
 head.append(header);table.append(head,rows);scroll.append(table);tableSection.append(scroll);gallery.append(tableSection)
 async function page(offset=0){
  const data=await call(base+'/gallery?offset='+offset)
  for(const item of data.items??[]){
   const card=el('article','season-tile');const cover=contestCover(item)
   if(cover){const image=el('img','engineering-entry-cover');image.alt='';image.loading='lazy';image.decoding='async';image.addEventListener('error',()=>image.remove(),{once:true});image.src=cover;card.append(image)}
   card.append(el('h3',null,(item.rank?'#'+item.rank+' · ':'')+item.title),el('p',null,item.author),el('p','season-description',item.description),scoreBlock(item))
   if(item.scoreVisible){const row=el('tr');for(const value of resultValues(item))row.append(el('td',null,value===null?'·':String(value??'')));rows.append(row);tableSection.hidden=false}else card.append(el('p','engineering-entry-status',t('Допущена · оценка будет позже','Admitted · scores published later')))
   if(typeof item.buildId==='string'&&/^[a-f0-9-]{36}$/i.test(item.buildId))card.append(link('/#community/build/'+item.buildId,t('Открыть опубликованную сборку','Open published build')))
   if(typeof item.profileId==='string'&&/^[a-f0-9-]{36}$/i.test(item.profileId))card.append(link('/#community/profile/'+item.profileId,t('Мастерская автора','Author workshop')))
   grid.append(card)
  }
  if(!grid.children.length)grid.append(el('p',null,t('Пока нет допущенных работ.','No admitted entries yet.')))
  if(data.nextOffset!==null){const more=button(t('Ещё работы','More entries'),()=>run(async()=>{await page(data.nextOffset);more.remove()}));gallery.append(more)}
 }
 await page()
 content.append(gallery);main.replaceChildren(content)
}
if(root){root.replaceChildren(notice,main);void initFunnel();void mountFunnelConsent(document.getElementById('funnel-season'));void run(render)}
