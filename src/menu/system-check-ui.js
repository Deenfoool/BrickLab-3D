import { runSystemCheck, systemCheckIds } from '../feedback/system-check.js?v=4'
import { recordDiagnostic } from '../feedback/support-diagnostics.js?v=6'

export function openSystemCheck({lang,onComplete}={}){
 const ru=lang!=='en',t=(a,b)=>ru?a:b,el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e}
 const labels={modules:t('Загрузка JS-модуля','JS module loading'),worker:t('Обмен сообщениями с Worker','Worker round trip'),wasm:t('Запуск WebAssembly','WebAssembly instantiation'),webgl:t('WebGL 2: отрисовка и чтение пикселя','WebGL 2 clear and readback'),'local-storage':t('LocalStorage: запись и чтение','LocalStorage write/read'),'indexed-db':t('IndexedDB: запись и чтение','IndexedDB write/read'),pdf:t('PDF.js: открытие и отрисовка страницы','PDF.js document and page rendering'),health:t('BrickLab API','BrickLab API'),catalog:t('Конфигурация каталога','Catalog configuration')}
 const dialog=el('dialog','cc-diagnostic-dialog'),heading=el('h2',null,'BrickLab System Check'),status=el('p','account-muted'),list=el('div','cc-system-check-list'),actions=el('div','community-actions'),rows=new Map()
 const button=(label,fn)=>{const b=el('button','workspace-action',label);b.type='button';b.onclick=fn;return b}
 const close=button(t('Закрыть','Close'),()=>stop()),start=button(t('Начать проверку','Start check'),()=>void run()),cancel=button(t('Остановить','Cancel'),()=>controller?.abort())
 let controller=null
 const stop=()=>{controller?.abort();if(dialog.open)dialog.close()}
 dialog.stopSystemCheck=stop
 status.setAttribute('role','status');status.setAttribute('aria-live','polite');cancel.disabled=true
 function reset(){rows.clear();list.replaceChildren();for(const id of systemCheckIds){const row=el('div','cc-system-check-row'),value=el('strong',null,t('Ожидание','Pending'));row.append(el('span',null,labels[id]),value);list.append(row);rows.set(id,value)}}
 async function run(){
  if(controller)return
  reset();const current=new AbortController();controller=current;start.disabled=true;cancel.disabled=false
  status.textContent=t('Проверяем устройство…','Testing device…')
  try{
   const results=await runSystemCheck({win:window,signal:current.signal,onResult:r=>{
    if(current.signal.aborted||!dialog.open)return
    const node=rows.get(r.id);node.textContent=(r.state==='ok'?t('Пройдено','Passed'):r.state==='info'?t('Недоступно / отключено','Unavailable / disabled'):t('Ошибка','Failed'))+' · '+r.ms+' ms'
    node.dataset.state=r.state
    recordDiagnostic('system.'+r.id,r.state,{ms:r.ms,error:r.error,http:r.http})
   }})
   if(!dialog.open)return
   if(current.signal.aborted){status.textContent=t('Проверка остановлена.','Check cancelled.');return}
   const errors=results.filter(r=>r.state==='error').length,skipped=results.filter(r=>r.state==='info').length
   status.textContent=t('Пройдено: ','Passed: ')+results.filter(r=>r.state==='ok').length+' / '+systemCheckIds.length+' · '+t('Ошибок: ','Failures: ')+errors+' · '+t('Пропущено: ','Skipped: ')+skipped+'. '+t('Чтобы передать результаты, приложи технический отчёт в чате поддержки.','To share results, attach a technical report in support chat.')
   onComplete?.()
  }catch{status.textContent=t('Не удалось завершить проверку.','Unable to finish check.')}
  finally{if(controller===current)controller=null;start.disabled=false;cancel.disabled=true}
 }
 reset()
 actions.append(start,cancel,close)
 dialog.append(heading,el('p','account-muted',t('Проверка запускается вручную. Используются временные тестовые данные, сборки не изменяются. Результаты не отправляются в поддержку автоматически. Конфигурация каталога проверяется без запроса к Rebrickable.','Checks run on demand using temporary test data; builds are untouched. Results are not automatically sent to support. Catalog configuration is checked without a Rebrickable upstream request.')),status,list,actions)
 dialog.addEventListener('cancel',()=>controller?.abort())
 dialog.addEventListener('close',()=>{controller?.abort();dialog.remove()},{once:true})
 document.body.append(dialog);dialog.showModal();return dialog
}
