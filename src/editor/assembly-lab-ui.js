// Standalone lab dialog; the normal auto-connect command is unchanged.
import {runAssemblyLab} from './assembly-lab.js?v=motion-native-2'
export function openAssemblyLab({d,language,signal,parts,links,belts,hidden,fixed,valid,collisionCheck,onDownload,onReport}){
 if(signal.aborted||d.querySelector('dialog[open]'))return
 const tr=(r,e)=>language==='ru'?r:e
 const el=(tag,text)=>{const n=d.createElement(tag);if(text!==undefined)n.textContent=text;return n}
 const dialog=el('dialog');dialog.className='bricklab-choice'
 const title=el('h2','UCE LAB / Experimental')
 const intro=el('p',tr('Полигон: независимое восстановление соединений и глобальный расчёт. Исходная сборка не изменяется. Результат может содержать ошибки.','Lab: independent connector reconstruction and global solve. Original is unchanged. Candidate may contain errors.'))
 const mode=el('select');for(const [v,t] of [['keep',tr('Сохранить проверенные связи','Keep verified links')],['rebuild',tr('Перестроить связи по геометрии','Rebuild links from geometry')]]){const o=el('option',t);o.value=v;mode.append(o)}
 const status=el('p');status.setAttribute('role','status')
 const body=el('pre');body.style.cssText='max-height:42vh;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere'
 const button=(label,fn)=>{const b=el('button',label);b.type='button';b.onclick=fn;return b}
 const aborter=new AbortController();let output=null
 const run=button(tr('Запустить эксперимент','Run experiment'),async()=>{
  if(!valid()||aborter.signal.aborted)return
  run.disabled=true;mode.disabled=true;download.disabled=true;report.disabled=true;output=null;body.textContent=''
  try{
   output=await runAssemblyLab(parts,links,{belts,hidden,fixed,rebuild:mode.value==='rebuild',collisionCheck,signal:aborter.signal,progress:p=>status.textContent=({topology:tr('Восстановление связей','Reconstructing links'),'global-solve':tr('Глобальная коррекция','Global correction'),validation:tr('Проверка результата','Validating result')})[p]})
   if(aborter.signal.aborted||!valid())return
   const r=output.report
   status.textContent=tr('Эксперимент завершён. Оригинал не изменён.','Experiment complete. Original unchanged.')
   body.textContent=JSON.stringify({before:r.before,after:r.after,moved:r.moved.length,recovered:r.reconstruction.retained,missing:r.reconstruction.missing.length,newLinks:r.reconstruction.newLinks.length,ambiguous:r.reconstruction.ambiguous,validCandidate:r.validCandidate,collision:r.collision,solver:r.solver&&{evaluations:r.solver.evaluations,limited:r.solver.limited,groups:r.solver.groups.map(({ids,...g})=>({size:ids?.length,...g}))},elapsedMs:Math.round(r.elapsedMs)},null,2)
   download.disabled=!r.validCandidate;report.disabled=false
  }catch(e){if(!aborter.signal.aborted){status.textContent=String(e);console.error(e)}}
  finally{run.disabled=false;mode.disabled=false}
 })
 const download=button(tr('Скачать экспериментальную сборку','Download experimental assembly'),()=>{if(output?.report.validCandidate&&valid())onDownload(output.result)})
 const report=button(tr('Скачать полный отчёт','Download full report'),()=>{if(output)onReport(output.report)})
 download.disabled=true;report.disabled=true
 const close=button(tr('Закрыть','Close'),()=>dialog.close())
 const stop=()=>{aborter.abort();dialog.remove()}
 dialog.addEventListener('close',()=>{signal.removeEventListener('abort',stop);stop()},{once:true});signal.addEventListener('abort',stop,{once:true})
 dialog.append(title,intro,mode,run,status,body,download,report,close);d.body.append(dialog);dialog.showModal()
}
