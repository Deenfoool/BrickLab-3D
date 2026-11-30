import {auditPrecision,connectionKey,precisionSamePose,precisionLinear,precisionAngle} from './precision.js?v=precision-seats-2'
import {createAssembly} from './model.js?v=precision-inspector-3'
import {repairConnectorSeats} from './scene-snap.js?v=precision-inspector-3'

export function precisionIssueKinds(issue){
  const kinds=[]
  if(issue.lateral>precisionLinear)kinds.push('lateral')
  if(Math.max(issue.axial,issue.seatError)>precisionLinear)kinds.push('axial')
  if(Math.max(issue.angle,issue.rollError??0)>precisionAngle||!issue.directionMatches)kinds.push('angle')
  return kinds
}

export function previewPrecisionRepair(parts,links,{belts=[],fixed=new Set(),hidden=new Set()}={}){
  const before=auditPrecision(parts,links,{hidden})
  const result=repairConnectorSeats(parts,links,belts,fixed,hidden)
  const after=auditPrecision(result.parts,result.links,{hidden})
  const remaining=new Set(after.issues.map(connectionKey))
  const previous=new Set(before.issues.map(connectionKey))
  const resolved=new Set(before.issues.filter(i=>!remaining.has(connectionKey(i))).map(connectionKey))
  const moved=result.parts.filter((p,i)=>!precisionSamePose(p,parts[i]))
  const oldIssues=new Map(before.issues.map(i=>[connectionKey(i),i]))
  const worsened=after.issues.some(i=>{
    const old=oldIssues.get(connectionKey(i))
    return !old||i.lateral>old.lateral+1e-8||i.axial>old.axial+1e-8||
      i.seatError>old.seatError+1e-8||i.angle>old.angle+1e-9||(i.rollError??0)>(old.rollError??0)+1e-9||
      (old.directionMatches&&!i.directionMatches)
  })
  const checked=moved.length?createAssembly(result.parts,result.links,{belts}):null
  const accepted=checked?new Set(checked.connections.map(connectionKey)):null
  const safe=(!checked||(checked.connections.length===links.length&&result.links.every(l=>accepted.has(connectionKey(l)))&&checked.belts.length===belts.length))&&!worsened&&before.checked===after.checked&&before.unknown===after.unknown&&
    before.skipped===after.skipped&&result.links.length===links.length&&
    after.issues.every(i=>previous.has(connectionKey(i)))
  return {before,after,result,moved,resolved,safe,applicable:safe&&moved.length>0&&resolved.size>0}
}

export function openPrecisionInspector({language,signal,document:d,parts,links,belts,hidden,fixed,importIssues=[],valid,onLocate,onApply}){
  if(signal.aborted||d.querySelector('dialog[open]'))return
  const ru=language==='ru',tr=(r,e)=>ru?r:e
  const report=auditPrecision(parts,links,{hidden})
  const byId=new Map(parts.map(p=>[p.id,p]))
  const make=(tag,cls,txt)=>{const n=d.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n}
  const btn=(txt,fn,cls)=>{const b=make('button',cls,txt);b.type='button';b.addEventListener('click',fn);return b}
  const fmt=n=>n===0?'0':n<.001?n.toFixed(6):n.toFixed(3)
  const dialog=make('dialog','bricklab-choice precision-inspector')
  const header=make('header','precision-header')
  const title=make('h2','',tr('Точность соединений','Connection precision'));title.id='precision-inspector-title'
  dialog.setAttribute('aria-labelledby',title.id)
  const caption=make('p','precision-eyebrow',tr('ИНЖЕНЕРНЫЕ ИНСТРУМЕНТЫ','ENGINEERING TOOLS'))
  const heading=make('div');heading.append(caption,title)
  const close=btn('×',()=>dialog.close(),'precision-close');close.setAttribute('aria-label',tr('Закрыть','Close'))
  header.append(heading,close)
  const intro=make('p','precision-intro',tr('Проверка сохранённых соединений без изменения сборки.','Inspect saved connections without changing the model.'))
  const stats=make('div','precision-stats')
  for(const [label,value] of [
    [tr('Проверено','Checked'),report.checked],
    [tr('Отклонения','Deviations'),report.issues.length],
    [tr('Макс. линейное','Max linear'),fmt(Math.max(report.maxAxial,report.maxLateral))+' LDU'],
    [tr('Макс. угловое','Max angular'),fmt(Math.max(report.maxAngle,report.maxRoll)*180/Math.PI)+'°']
  ]){const tile=make('div','precision-stat');tile.append(make('small','',label),make('strong','',String(value)));stats.append(tile)}
  const coverage=make('p','precision-coverage',tr('Скрытые связи: ','Hidden links: ')+report.skipped+' · '+tr('Непроверенные: ','Unchecked: ')+report.unknown+' · '+tr('Отклонены при импорте: ','Rejected at import: ')+importIssues.length)
  const controls=make('div','precision-controls')
  const search=make('input');search.type='search';search.placeholder=tr('Артикул, ID детали или порт','Design, part ID or port');search.setAttribute('aria-label',search.placeholder)
  const filter=make('select');filter.setAttribute('aria-label',tr('Тип отклонения','Deviation type'))
  for(const [value,label] of [['all',tr('Все отклонения','All deviations')],['axial',tr('Осевые','Axial')],['lateral',tr('Поперечные','Lateral')],['angle',tr('Угловые / направление','Angular / direction')],['repairable',tr('Исправимые (после расчёта)','Repairable (after preview)')]]){
    const option=make('option','',label);option.value=value;filter.append(option)
  }
  filter.options[4].disabled=true
  controls.append(search,filter)
  const summary=make('p','precision-result-count');summary.setAttribute('role','status')
  const list=make('div','precision-results')
  const footer=make('footer','precision-footer')
  const status=make('p','precision-plan-status');status.setAttribute('role','status')
  const actions=make('div','precision-actions')
  const preview=btn(tr('Рассчитать исправления','Preview corrections'),calculate,'precision-primary')
  const apply=btn(tr('Применить исправления','Apply corrections'),applyPlan,'precision-primary');apply.hidden=true
  const exportBtn=btn(tr('Скачать отчёт','Export report'),exportReport)
  actions.append(exportBtn,preview,apply)
  const warning=make('p','precision-note',tr('Проверяются соединительные порты, не пересечения поверхностей. Автоисправление ограничено проверенными посадками пинов, осей, втулок и System.','Checks connector ports, not surface collisions. Automatic repair is limited to supported pin, axle, bush and System seats.'))
  footer.append(status,actions,warning)
  dialog.append(header,intro,stats,coverage,controls,summary,list,footer)
  let plan=null,limit=50
  function redraw(){
    const q=search.value.trim().toLowerCase(),kind=filter.value
    const filtered=report.issues.filter(i=>{
      if(kind==='repairable'&&!plan?.resolved.has(connectionKey(i)))return false
      if(kind!=='all'&&kind!=='repairable'&&!precisionIssueKinds(i).includes(kind))return false
      return !q||[i.shaftDesign,i.socketDesign,i.shaft.part,i.socket.part,i.shaft.port,i.socket.port].some(v=>String(v).toLowerCase().includes(q))
    })
    summary.textContent=tr('Показано: ','Showing: ')+Math.min(limit,filtered.length)+' / '+filtered.length
    list.replaceChildren()
    if(!filtered.length){list.append(make('p','precision-empty',report.issues.length?tr('Нет совпадений по фильтру.','No matching deviations.'):report.checked?tr('В проверенных соединениях отклонений не обнаружено.','No deviations in checked connections.'):tr('Нет доступных соединений для проверки.','No available connections to check.')));return}
    for(const i of filtered.slice(0,limit)){
      const row=make('article','precision-issue')
      const top=make('div','precision-issue-title')
      top.append(make('strong','',i.shaftDesign+' ↔ '+i.socketDesign),btn(tr('Найти','Locate'),()=>{if(!valid())return;dialog.close();onLocate([i.shaft.part,i.socket.part].filter(id=>byId.has(id)))}))
      const names=make('p','precision-ports',i.shaft.part+' / '+i.shaft.port+' → '+i.socket.part+' / '+i.socket.port)
      const metrics=make('div','precision-metrics')
      for(const [label,v] of [[tr('Поперечное','Lateral'),fmt(i.lateral)+' LDU'],[tr('Осевое','Axial'),fmt(Math.max(i.axial,i.seatError))+' LDU'],[tr('Угол осей','Axis angle'),fmt(i.angle*180/Math.PI)+'°'],[tr('Поворот вокруг оси','Twist'),fmt((i.rollError??0)*180/Math.PI)+'°']]){
        const cell=make('div');cell.append(make('small','',label),make('span','',v));metrics.append(cell)
      }
      row.append(top,names,metrics)
      if(!i.directionMatches)row.append(make('p','precision-note',tr('Направление осей не совпадает.','Axis directions differ.')))
      if(plan)row.append(make('p',plan.safe&&plan.resolved.has(connectionKey(i))?'precision-resolved':'precision-note',plan.resolved.has(connectionKey(i))&&plan.safe?tr('Есть проверенное исправление','Validated correction available'):tr('Оставлено без автоматического изменения','Not automatically changed')))
      list.append(row)
    }
    if(filtered.length>limit)list.append(btn(tr('Показать ещё 50','Show 50 more'),()=>{limit+=50;redraw()}))
  }
  function calculate(){
    if(!valid()){status.textContent=tr('Сборка изменилась. Открой проверку заново.','Model changed. Reopen inspection.');return}
    try{
      plan=previewPrecisionRepair(parts,links,{belts,fixed,hidden})
      filter.options[4].disabled=!plan.applicable
      if(!plan.applicable&&filter.value==='repairable')filter.value='all'
      apply.hidden=!plan.applicable
      status.textContent=plan.safe?tr('Предпросмотр: деталей переместится ','Preview: parts moved ')+plan.moved.length+' · '+tr('Отклонений до / после: ','Deviations before / after: ')+report.issues.length+' / '+plan.after.issues.length:tr('План отклонён: проверка не подтвердила безопасность исправлений.','Plan rejected: validation did not confirm the corrections.')
      redraw()
    }catch(error){console.error(error);plan=null;apply.hidden=true;filter.options[4].disabled=true;filter.value='all';status.textContent=tr('Расчёт не выполнен. Сборка не изменена.','Calculation failed. Model unchanged.');redraw()}
  }
  function applyPlan(){
    if(!plan?.applicable||!valid()){apply.hidden=true;status.textContent=tr('План устарел. Открой проверку заново.','Plan expired. Reopen inspection.');return}
    if(onApply(plan.result))dialog.close()
    else{apply.hidden=true;status.textContent=tr('Исправления не применены. Сборка не изменена.','Corrections not applied. Model unchanged.')}
  }
  function exportReport(){
    const payload={format:'bricklab-precision-report',version:1,scope:'saved-visible-connectors',...report,rejectedImportRecords:importIssues,
      preview:plan?{safe:plan.safe,applicable:plan.applicable,movedPartIds:plan.moved.map(p=>p.id),after:plan.after}:null}
    const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}))
    const a=make('a');a.href=url;a.download='bricklab-precision-report.json';d.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)
  }
  search.addEventListener('input',()=>{limit=50;redraw()})
  filter.addEventListener('change',()=>{limit=50;redraw()})
  const abort=()=>dialog.remove()
  signal.addEventListener('abort',abort,{once:true})
  dialog.addEventListener('close',()=>{signal.removeEventListener('abort',abort);dialog.remove()},{once:true})
  d.body.append(dialog);redraw();dialog.showModal()
  search.focus()
}
