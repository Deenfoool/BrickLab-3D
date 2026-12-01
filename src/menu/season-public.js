// No analytics or remote services; countdown is informational, not an activation switch.
const en=document.documentElement.lang==='en'
const timer=document.querySelector('[data-season-target]')
if(timer){
 const target=Date.parse(timer.dataset.seasonTarget)
 if(Number.isFinite(target)){
  const update=()=>{
   const remaining=Math.max(0,Math.ceil((target-Date.now())/1000))
   if(!remaining&&timer.dataset.seasonLive){timer.textContent=en?'Deadline reached. Refresh for current status.':'Срок наступил. Обнови страницу для актуального статуса.';return false}
   if(!remaining){timer.textContent=en?'Planned start reached; registration remains closed until approval.':'Плановая дата наступила; заявки закрыты до утверждения.';return false}
   const days=Math.floor(remaining/86400),hours=Math.floor(remaining%86400/3600),minutes=Math.floor(remaining%3600/60),seconds=remaining%60
   timer.textContent=(timer.dataset.seasonLive==='close'?(en?'Until entries close: ':'До конца приёма: '):timer.dataset.seasonLive==='start'?(en?'Until start: ':'До старта: '):(en?'Until planned start: ':'До планируемого старта: '))+days+(en?'d ':' д. ')+hours+(en?'h ':' ч. ')+minutes+(en?'m ':' мин. ')+seconds+(en?'s':' сек.')
   return true
  }
  if(update()){const id=setInterval(()=>{if(!update())clearInterval(id)},1000);window.addEventListener('pagehide',()=>clearInterval(id),{once:true})}
 }
}
for(const button of document.querySelectorAll('[data-season-share]')){
 const box=button.closest('.season-share'),status=box.querySelector('[data-share-status]'),field=box.querySelector('[data-share-link]')
 button.addEventListener('click',async()=>{
  const url=location.origin+location.pathname
  try{
   if(typeof navigator.share==='function'){await navigator.share({title:document.title,url});return}
   if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(url);status.textContent=en?'Link copied':'Ссылка скопирована';return}
  }catch(error){if(error?.name==='AbortError')return}
  field.value=url;field.hidden=false;field.focus();field.select();status.textContent=en?'Copy the link manually':'Скопируй ссылку вручную'
 })
}
