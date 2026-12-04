import {createAssembly} from './model.js?v=catch-51149-1'
import {auditPrecision,connectionKey,precisionLinear,precisionAngle,precisionSamePose} from './precision.js?v=catch-51149-1'
import {auditGearRows,previewGearAlignment} from './precision-gears.js?v=catch-51149-1'
import {auditFrameSeats,previewFrameAlignment} from './precision-frame.js?v=catch-51149-1'
import {previewCadRepair} from './cad-repair.js?v=motion-native-2'
import {planLocalPrecision,previewGeometryAlignment} from './precision-practical.js?v=catch-51149-1'
import {inspectConstraintGraph,inspectRejectedConnections,previewImportRecovery} from './precision-recovery.js?v=catch-51149-1'

export function precisionIssueKinds(issue){
  const kinds=[]
  if(issue.lateral>precisionLinear)kinds.push('lateral')
  if(Math.max(issue.axial,issue.seatError)>precisionLinear)kinds.push('axial')
  if(Math.max(issue.angle,issue.rollError??0)>precisionAngle||!issue.directionMatches)kinds.push('angle')
  return kinds
}

export function previewPrecisionRepair(parts,links,options={}){
  // Establish the supporting frame before solving the transmission.
  const stageDiagnostics=[]
  const guard=(name,p,l,plan)=>{
    if(!options.validateCollision||!plan.applicable)return plan
    const native=createAssembly(p,l,{belts:options.belts??[]})
    const hit=options.validateCollision(p,native.connections,plan.result.parts,{hidden:options.hidden??new Set(),fixed:options.fixed??new Set()})
    if(!hit)return plan
    stageDiagnostics.push({name,reason:'collision-validation',contact:hit})
    return {...plan,result:{parts:p,links:l},applicable:false,moved:[],resolved:0,protectedIds:new Set(),preserveSeats:new Set()}
  }
  const frame=guard('frame',parts,links,previewFrameAlignment(parts,links,options))
  const gear=guard('gear',frame.result.parts,frame.result.links,previewGearAlignment(frame.result.parts,frame.result.links,{...options,preserveSeats:frame.preserveSeats}))
  const local=guard('local',gear.result.parts,gear.result.links,planLocalPrecision(gear.result.parts,gear.result.links,{...options,fixed:new Set([...(options.fixed??[]),...frame.protectedIds,...gear.protectedIds])}))
  const cad=previewCadRepair(local.result.parts,local.result.links,{...options,fixed:new Set([...(options.fixed??[]),...frame.protectedIds,...gear.protectedIds])})
  const before=auditPrecision(parts,links,options),after=cad.after
  const remaining=new Set(after.issues.map(connectionKey))
  const resolved=new Set(before.issues.filter(i=>!remaining.has(connectionKey(i))).map(connectionKey))
  const moved=cad.result.parts.filter((p,i)=>!precisionSamePose(p,parts[i]))
  const frameAfter=auditFrameSeats(cad.result.parts,cad.result.links,options)
  const finalOffsets=new Map(cad.result.links.map(l=>[connectionKey(l),l.placement.offset]))
  const frameResolved=frame.before.issues.filter(i=>Math.abs(finalOffsets.get(i.key)-i.nominal)<=precisionLinear).length
  const gearAfter=auditGearRows(cad.result.parts,cad.result.links,options)
  return {...local,result:cad.result,before,after,resolved,moved,stageDiagnostics,cadDiagnostics:cad.diagnostics,cadEvaluations:cad.evaluations,cadBlockedParts:cad.blockedParts,cadScope:cad.scope,frameBefore:frame.before,frameAfter,frameResolved,frameDiagnostics:frame.diagnostics,
    gearBefore:gear.before,gearAfter,gearDiagnostics:gear.diagnostics,gearResolved:gear.resolved,
    protectedIds:new Set([...frame.protectedIds,...gear.protectedIds]),limited:local.limited||frame.limited||cad.limited,applicable:local.applicable||gear.applicable||frame.applicable||cad.applicable}
}

export function openPrecisionInspector({language,signal,document:d,parts,links,belts,hidden,fixed,importIssues=[],rejectedConnections=[],selected=[],valid,onLocate,onHighlight,onApply,validateCollision}){
  if(signal.aborted||d.querySelector('dialog[open]'))return
  const ru=language==='ru',tr=(r,e)=>ru?r:e
  const report=auditPrecision(parts,links,{hidden})
  const gearReport=auditGearRows(parts,links,{hidden})
  const frameReport=auditFrameSeats(parts,links,{hidden})
  const byId=new Map(parts.map(p=>[p.id,p]))
  const graph=inspectConstraintGraph(parts.filter(p=>!hidden.has(p.id)),links,report)
  const loops=graph.filter(g=>g.loops>0)
  const diagnostics=inspectRejectedConnections(parts,links,rejectedConnections,{belts,hidden}).filter(i=>i.reason!=='already-restored')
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
  const structure=make('details','precision-extra')
  structure.append(make('summary','',tr('Замкнутые конструкции','Closed structures')+' · '+loops.length))
  structure.append(make('p','precision-note',tr('Цикл связей сам по себе не ошибка. Проверяются геометрические отклонения его компонента; свободные шарниры не блокируются.','A connection cycle is not itself an error. Deviations are measured within its component; free joints are not locked.')))
  for(const g of loops.slice(0,30)){
    const row=make('div','precision-extra-row')
    row.append(make('span','',tr('Деталей: ','Parts: ')+g.partIds.length+' · '+tr('Независимых циклов: ','Independent cycles: ')+g.loops+' · '+tr('Отклонений в компоненте: ','Component deviations: ')+g.deviations),
      btn(tr('Найти','Locate'),()=>{if(!valid())return;dialog.close();onLocate(g.partIds)}))
    structure.append(row)
  }
  if(loops.length>30)structure.append(make('p','precision-note',tr('Первые 30 компонентов; остальные в отчёте.','First 30 components; remaining in report.')))
  const frameSection=make('details','precision-extra')
  const frameSummary=make('summary','',tr('Несущие балки и рамы','Structural beams and frames')+' · '+frameReport.issues.length)
  const frameList=make('div')
  frameSection.append(frameSummary,make('p','precision-note',tr('Выравнивание по посадкам пинов. Точные крепления переносятся вместе, свободные оси не округляются. Автокоррекция до 0,5 LDU; замкнутые конфликтующие группы остаются без изменений.','Pin-seat alignment. Exact joints move together; free axles are not rounded. Automatic correction up to 0.5 LDU; conflicting closed groups stay unchanged.')),frameList)
  frameSection.hidden=!frameReport.issues.length
  frameSection.open=frameReport.issues.length>0
  const frameReasons={
    'rigid-cycle':tr('Замкнутый контур не допускает такое перемещение','Closed loop prevents this translation'),
    locked:tr('Опоры закреплены','Supports locked'),
    'group-limit':tr('Группа превышает лимит расчёта','Group exceeds calculation limit'),
    'movement-budget':tr('Превышено допустимое перемещение','Movement budget exceeded'),
    'frame-validation':tr('Не удалось сохранить точность соседних креплений','Neighbouring frame seats would lose precision'),
    'incompatible-seats':tr('Несовместимые посадки','Incompatible seats'),
    'connection-validation':tr('Не удалось сохранить соединения','Connections could not all be preserved'),
    'mesh-validation':tr('Изменилось зацепление','Gear mesh changed'),
    'existing-invalid-links':tr('Есть недопустимые связи','Existing invalid links'),
    'invalid-seat':tr('Некорректная исходная посадка','Invalid initial seat')
  }
  const gearSection=make('details','precision-extra')
  const gearSummary=make('summary','',tr('Ряды шестерён и муфты','Gear rows and clutches')+' · '+gearReport.issues.length)
  const gearList=make('div')
  gearSection.append(gearSummary,make('p','precision-note',tr('Проверяются соосные посадки и общая плоскость соседних шестерён с двухсторонней муфтой. Для перемещения валов и муфт выбери всю сборку.','Checks the axial seating and shared plane of adjacent double-clutch gears. Select whole assembly to move shafts and selectors.')),gearList)
  gearSection.hidden=!gearReport.rows.length
  gearSection.open=gearReport.issues.length>0
  const gearReasons={
    locked:tr('Детали закреплены','Parts locked'),
    'group-limit':tr('Слишком большая связанная группа','Connected group exceeds limit'),
    'incompatible-seats':tr('Посадки не позволяют выровнять ряд в пределах 3 LDU','Seats prevent alignment within 3 LDU'),
    'existing-invalid-links':tr('Есть недопустимые связи','Existing invalid links'),
    'connection-validation':tr('Не удалось сохранить все соединения','Connections could not all be preserved'),
    'mesh-validation':tr('Изменилось зубчатое зацепление','Gear mesh changed'),
    'row-validation':tr('Общая плоскость не достигнута','Shared plane not achieved'),
    'invalid-seat':tr('Некорректная исходная посадка','Invalid initial seat'),
    'unknown-port':tr('Неизвестный порт','Unknown port')
  }
  const recovery=make('details','precision-extra')
  recovery.append(make('summary','',tr('Отклонённые связи импорта','Rejected import connections')+' · '+diagnostics.length))
  recovery.append(make('p','precision-note',tr('Восстанавливаются только связи исходного файла с доступными портами. При неоднозначности или конфликте геометрия остаётся неизменной.','Only original file connections with available ports can be restored. Ambiguity or conflict leaves geometry unchanged.')))
  const reasonLabels={
    'invalid-endpoint':tr('Нет детали или порта','Missing part or port'),
    'hidden-endpoint':tr('Деталь скрыта','Hidden part'),
    'invalid-placement':tr('Некорректная запись','Invalid placement'),
    'non-coaxial-ports':tr('Оси не совпадают','Non-coaxial ports'),
    'placement-pose-mismatch':tr('Глубина или направление не совпадают','Placement mismatch'),
    'invalid-rotation':tr('Несовместимый поворот','Invalid rotation'),
    'socket-occupied':tr('Отверстие занято','Socket occupied'),
    'shaft-occupied':tr('Участок оси занят','Shaft occupied'),
    'incompatible-family':tr('Несовместимые типы портов','Incompatible connector families'),
    'profile-interference':tr('Несовместимые профили','Profile interference'),
    'exact-candidate':tr('Подходит без перемещения','Fits without movement')
  }
  for(const i of diagnostics.slice(0,50)){
    const row=make('div','precision-extra-row')
    row.append(make('span','',String(i.shaft?.part??'—')+' / '+String(i.shaft?.port??'—')+' → '+String(i.socket?.part??'—')+' / '+String(i.socket?.port??'—')+' · '+(reasonLabels[i.reason]??i.reason)),
      btn(tr('Найти','Locate'),()=>{const ids=[i.shaft?.part,i.socket?.part].filter(id=>byId.has(id)&&!hidden.has(id));if(!valid()||!ids.length)return;dialog.close();onLocate(ids)}))
    recovery.append(row)
  }
  const scope=make('select')
  scope.setAttribute('aria-label',tr('Область исправления','Repair scope'))
  for(const [value,label] of [['all',tr('Вся сборка','Whole assembly')],['selected',tr('Только выделенные детали','Selected parts')+' · '+selected.length]]){
    const option=make('option','',label);option.value=value;scope.append(option)
  }
  scope.options[1].disabled=!selected.length
  scope.value='all' // Selection alone must not silently lock the rest of the model.
  const repairScope=()=>({belts,fixed,hidden,validateCollision,signal,selected:scope.value==='selected'?selected:[]})
  const controls=make('div','precision-controls')
  const search=make('input');search.type='search';search.placeholder=tr('Артикул, ID детали или порт','Design, part ID or port');search.setAttribute('aria-label',search.placeholder)
  const filter=make('select');filter.setAttribute('aria-label',tr('Тип отклонения','Deviation type'))
  for(const [value,label] of [['all',tr('Все отклонения','All deviations')],['axial',tr('Осевые','Axial')],['lateral',tr('Поперечные','Lateral')],['angle',tr('Угловые / направление','Angular / direction')],['repairable',tr('Исправимые (после расчёта)','Repairable (after preview)')]]){
    const option=make('option','',label);option.value=value;filter.append(option)
  }
  filter.options[4].disabled=true
  controls.append(search,filter,scope)
  const summary=make('p','precision-result-count');summary.setAttribute('role','status')
  const list=make('div','precision-results')
  const footer=make('footer','precision-footer')
  const status=make('p','precision-plan-status');status.setAttribute('role','status')
  const actions=make('div','precision-actions')
  const preview=btn(tr('Рассчитать исправления','Preview corrections'),calculate,'precision-primary')
  const apply=btn(tr('Применить исправления','Apply corrections'),applyPlan,'precision-primary');apply.hidden=true
  const locateIssues=btn(tr('Выделить детали с отклонениями','Select parts with deviations'),()=>{
    if(!valid())return
    const ids=[...new Set(report.issues.flatMap(i=>[i.shaft.part,i.socket.part]))].filter(id=>!hidden.has(id))
    if(ids.length){dialog.close();onLocate(ids)}
  })
  locateIssues.disabled=!report.issues.length
  const highlightIssues=btn(tr('Подсветить отклонения на сцене','Highlight deviations in scene'),()=>{
    if(!valid()||!onHighlight)return
    const ids=[...new Set(report.issues.flatMap(i=>[i.shaft.part,i.socket.part]))].filter(id=>!hidden.has(id))
    dialog.close();onHighlight(ids)
  })
  highlightIssues.disabled=!report.issues.length||!onHighlight
  const exportBtn=btn(tr('Скачать отчёт','Export report'),exportReport)
  const recover=btn(tr('Рассчитать восстановление','Preview import recovery'),calculateRecovery)
  recover.hidden=!diagnostics.length
  const discover=btn(tr('Найти и выровнять связи','Find and align connections'),calculateGeometry)
  actions.append(exportBtn,locateIssues,highlightIssues,recover,discover,preview,apply)
  const warning=make('p','precision-note',tr('Проверяются порты, а не поверхности. Локальные исправления и перемещения связанных групп ограничены допустимой геометрией.','Checks ports, not surfaces. Local and rigid group corrections are bounded by validated connector geometry.'))
  footer.append(status,actions,warning)
  dialog.append(header,intro,stats,coverage,frameSection,gearSection,structure,recovery,controls,summary,list,footer)
  let plan=null,importPlan=null,geometryPlan=null,limit=50
  function redraw(){
    frameList.replaceChildren()
    const finalOffsets=plan?new Map(plan.result.links.map(l=>[connectionKey(l),l.placement.offset])):null
    for(const i of frameReport.issues.slice(0,40)){
      const row=make('div','precision-extra-row')
      const diagnostic=plan?.frameDiagnostics?.find(d=>d.keys.includes(i.key)&&!d.reason)??plan?.frameDiagnostics?.find(d=>d.keys.includes(i.key))
      const remaining=finalOffsets?Math.abs(finalOffsets.get(i.key)-i.nominal):null
      const resolved=remaining!==null&&Number.isFinite(remaining)&&remaining<=precisionLinear
      const body=make('div')
      body.append(make('strong','',i.shaftDesign+' ↔ '+i.socketDesign+' · '+fmt(i.error)+' LDU'+(remaining!==null&&Number.isFinite(remaining)?' → '+fmt(remaining)+' LDU':'')))
      if(plan)body.append(make('p',resolved?'precision-resolved':'precision-note',resolved?tr('Посадка выровнена','Seat aligned'):diagnostic?.reason?(frameReasons[diagnostic.reason]??diagnostic.reason):tr('Оставлено без автоматического изменения','Not automatically changed')))
      row.append(body,btn(tr('Найти','Locate'),()=>{if(!valid())return;dialog.close();onLocate([i.shaft.part,i.socket.part])}))
      frameList.append(row)
    }
    gearList.replaceChildren()
    const afterRows=new Map((plan?.gearAfter?.rows??[]).map(r=>[r.id,r]))
    for(const g of gearReport.issues.slice(0,40)){
      const row=make('div','precision-extra-row'),next=afterRows.get(g.id)
      const result=plan?.gearDiagnostics?.find(d=>d.rows.includes(g.id))
      const label=g.design+' · '+g.partIds.length+' '+tr('шт.','parts')+' · '+fmt(g.spread)+' LDU'+(next?' → '+fmt(next.spread)+' LDU':'')
      const body=make('div')
      body.append(make('strong','',label))
      if(result)body.append(make('p',result.reason?'precision-note':'precision-resolved',result.reason?(gearReasons[result.reason]??result.reason):tr('Проверено: все зацепления и соединения сохранены','Validated: all meshes and connections preserved')))
      row.append(body,btn(tr('Найти','Locate'),()=>{if(!valid())return;dialog.close();onLocate(g.partIds)}))
      gearList.append(row)
    }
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
      importPlan=null;geometryPlan=null
      apply.textContent=tr('Применить исправления','Apply corrections')
      plan=previewPrecisionRepair(parts,links,repairScope())
      filter.options[4].disabled=!plan.applicable
      if(!plan.applicable&&filter.value==='repairable')filter.value='all'
      apply.hidden=!plan.applicable
      status.textContent=plan.safe?tr('Предпросмотр: деталей переместится ','Preview: parts moved ')+plan.moved.length+' · '+tr('Отклонений до / после: ','Deviations before / after: ')+report.issues.length+' / '+plan.after.issues.length:tr('План отклонён: проверка не подтвердила безопасность исправлений.','Plan rejected: validation did not confirm the corrections.')
      if(plan.frameBefore?.issues.length)status.textContent+=' · '+tr('Посадки рамы исправлены: ','Frame seats corrected: ')+plan.frameResolved+' / '+plan.frameBefore.issues.length
      if(plan.gearBefore?.issues.length)status.textContent+=' · '+tr('Ряды шестерён до / после: ','Gear rows before / after: ')+plan.gearBefore.issues.length+' / '+plan.gearAfter.issues.length
      if(!plan.applicable)status.textContent+= ' · '+tr('Безопасное локальное исправление не найдено. Проверь закрепления или запусти поиск связей.','No validated local repair. Check locks or run connection discovery.')
      if(plan.cadScope?.anchors)status.textContent+=' · '+tr('Закреплено для CAD: ','CAD anchors: ')+plan.cadScope.anchors+' · '+tr('Затронутых закреплено: ','Affected anchors: ')+(plan.cadBlockedParts?.length??0)
      if(plan.cadDiagnostics?.length)status.textContent+=' · '+tr('CAD-групп исправлено: ','CAD groups solved: ')+plan.cadDiagnostics.filter(g=>g.reason==='solved').length+'/'+plan.cadDiagnostics.length
      if(plan.stageDiagnostics?.length)status.textContent+=' · '+tr('Этапы отклонены коллизиями: ','Stages rejected by collision check: ')+plan.stageDiagnostics.length
      if(plan.limited)status.textContent+=' · '+tr('Достигнут лимит расчёта; доступные исправления сохранены.','Calculation limit reached; validated corrections retained.')
      redraw()
    }catch(error){console.error(error);plan=null;apply.hidden=true;filter.options[4].disabled=true;filter.value='all';status.textContent=tr('Расчёт не выполнен. Сборка не изменена.','Calculation failed. Model unchanged.');redraw()}
  }
  function calculateRecovery(){
    if(!valid())return
    plan=null;geometryPlan=null;filter.options[4].disabled=true;filter.value='all';apply.hidden=true
    try{
      const chosen=new Set(repairScope().selected)
      const anchors=new Set([...fixed,...(chosen.size?parts.filter(p=>!chosen.has(p.id)).map(p=>p.id):[])])
      const records=chosen.size?rejectedConnections.filter(l=>chosen.has(l?.shaft?.part)||chosen.has(l?.socket?.part)):rejectedConnections
      importPlan=previewImportRecovery(parts,links,records,{belts,fixed:anchors,hidden})
      apply.hidden=!importPlan.applicable
      apply.textContent=tr('Восстановить связи','Restore connections')
      status.textContent=importPlan.applicable?tr('Будет восстановлено связей: ','Connections to restore: ')+importPlan.restored+' · '+tr('Деталей переместится: ','Parts moved: ')+importPlan.moved:tr('Безопасный план восстановления не найден. Сборка не изменена.','No validated recovery plan. Model unchanged.')
    }catch(error){console.error(error);importPlan=null;status.textContent=tr('Расчёт восстановления не выполнен.','Recovery calculation failed.')}
    redraw()
  }
  function calculateGeometry(){
    if(!valid())return
    plan=null;importPlan=null;geometryPlan=null;apply.hidden=true
    filter.options[4].disabled=true;filter.value='all'
    try{
      geometryPlan=previewGeometryAlignment(parts,links,repairScope())
      apply.hidden=!geometryPlan.applicable
      apply.textContent=tr('Применить выравнивание','Apply alignment')
      status.textContent=geometryPlan.applicable?tr('Новых связей: ','New connections: ')+geometryPlan.added+' · '+tr('Деталей переместится: ','Parts moved: ')+geometryPlan.moved.length+' · '+tr('Оставшиеся отклонения: ','Remaining deviations: ')+geometryPlan.after.issues.length:geometryPlan.reason?tr('Проверка отклонила выравнивание: существующие связи или геометрия не сохранены.','Validation rejected alignment: existing links or geometry were not preserved.'):tr('Однозначных новых связей или выравниваний не найдено.','No unambiguous new connections or adjustments found.')
    }catch(error){console.error(error);geometryPlan=null;status.textContent=tr('Поиск не выполнен. Сборка не изменена.','Search failed. Model unchanged.')}
    redraw()
  }
  function applyPlan(){
    const active=geometryPlan??importPlan??plan
    if(!active?.applicable||!valid()){apply.hidden=true;status.textContent=tr('План устарел. Открой проверку заново.','Plan expired. Reopen inspection.');return}
    if(onApply(active.result))dialog.close()
    else{apply.hidden=true;status.textContent=tr('Исправления не применены. Сборка не изменена.','Corrections not applied. Model unchanged.')}
  }
  function exportReport(){
    const payload={format:'bricklab-precision-report',version:1,scope:'saved-visible-connectors',...report,frameSeats:frameReport,gearRows:gearReport,rejectedImportRecords:importIssues,graph,importDiagnostics:diagnostics,importRecovery:importPlan?{restored:importPlan.restored,moved:importPlan.moved,applicable:importPlan.applicable}:null,
      geometryPreview:geometryPlan?{applicable:geometryPlan.applicable,reason:geometryPlan.reason,added:geometryPlan.added,movedPartIds:geometryPlan.moved.map(p=>p.id)}:null,
      preview:plan?{safe:plan.safe,applicable:plan.applicable,attempts:plan.attempts,limited:plan.limited,movedPartIds:plan.moved.map(p=>p.id),after:plan.after,frameAfter:plan.frameAfter,frameDiagnostics:plan.frameDiagnostics,gearAfter:plan.gearAfter,gearDiagnostics:plan.gearDiagnostics,cadDiagnostics:plan.cadDiagnostics,cadEvaluations:plan.cadEvaluations,cadBlockedParts:plan.cadBlockedParts,cadScope:plan.cadScope,stageDiagnostics:plan.stageDiagnostics,scope:repairScope().selected.length?'selected':'all',resolved:plan.resolved.size,metrics:{before:{count:plan.before.issues.length,maxLateral:plan.before.maxLateral,maxAxial:plan.before.maxAxial,maxAngle:plan.before.maxAngle,maxRoll:plan.before.maxRoll},after:{count:plan.after.issues.length,maxLateral:plan.after.maxLateral,maxAxial:plan.after.maxAxial,maxAngle:plan.after.maxAngle,maxRoll:plan.after.maxRoll}}}:null}
    const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}))
    const a=make('a');a.href=url;a.download='bricklab-precision-report.json';d.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)
  }
  scope.addEventListener('change',()=>{plan=null;geometryPlan=null;importPlan=null;apply.hidden=true;filter.options[4].disabled=true;filter.value='all';status.textContent='';redraw()})
  search.addEventListener('input',()=>{limit=50;redraw()})
  filter.addEventListener('change',()=>{limit=50;redraw()})
  const abort=()=>dialog.remove()
  signal.addEventListener('abort',abort,{once:true})
  dialog.addEventListener('close',()=>{signal.removeEventListener('abort',abort);dialog.remove()},{once:true})
  d.body.append(dialog);redraw();dialog.showModal()
  search.focus()
}
