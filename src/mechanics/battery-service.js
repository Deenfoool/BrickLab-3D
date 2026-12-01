// A service session is separate from the build. Only a closed, complete
// assembly can be committed. All transitions are pure and undoable as one edit.
export const serviceDesign='85825'
export const screwCount=4,cellCount=6
const clamp=v=>Number.isFinite(v)?Math.max(0,Math.min(100,v)):100
export function batteryCells(part){
 const raw=part?.electric?.cells
 return Array.from({length:6},(_,i)=>raw?.length===6?
  raw[i]&&typeof raw[i]==='object'?{charge:clamp(raw[i].charge)}:null:
  {charge:clamp(part?.electric?.battery)})
}
export function batterySwitches(part){
 return Array.from({length:2},(_,i)=>[-1,0,1].includes(part?.electric?.switches?.[i])?part.electric.switches[i]:0)
}
export function batteryVoltage(part){
 const cells=batteryCells(part)
 return cells.every(Boolean)&&cells.every(c=>c.charge>0)?cells.reduce((v,c)=>v+1+c.charge*.005,0):0
}
export function startService(part){
 if(part?.design!==serviceDesign)throw Error('unsupported service part')
 return {screws:Array(4).fill(true),lid:true,tray:true,cells:batteryCells(part),switches:batterySwitches(part)}
}
export const serviceComplete=s=>s.lid&&s.tray&&s.screws.every(Boolean)
export function serviceAction(s,a){
 const index=a.index
 const valid=(n)=>Number.isInteger(index)&&index>=0&&index<n
 const next=()=>({...s,screws:[...s.screws],cells:[...s.cells],switches:[...s.switches]})
 let n
 switch(a.type){
 case 'unscrew':
  if(a.tool!=='screwdriver'||!valid(4)||!s.lid||!s.screws[index])return null
  n=next();n.screws[index]=false;return n
 case 'screw':
  if(a.tool!=='screwdriver'||!valid(4)||!s.lid||s.screws[index])return null
  n=next();n.screws[index]=true;return n
 case 'removeLid':
  if(!s.lid||s.screws.some(Boolean))return null
  return {...s,lid:false}
 case 'installLid':
  if(s.lid||!s.tray)return null
  return {...s,lid:true}
 case 'removeTray':
  if(s.lid||!s.tray)return null
  return {...s,tray:false}
 case 'installTray':
  if(s.lid||s.tray)return null
  return {...s,tray:true}
 case 'insertCell':
  if(s.tray||!valid(6)||s.cells[index]||a.polarity!==((index%2===0)?1:-1))return null
  n=next();n.cells[index]={charge:clamp(a.charge)};return n
 case 'removeCell':
  if(s.tray||!valid(6)||!s.cells[index])return null
  n=next();n.cells[index]=null;return n
 case 'switch':
  if(!valid(2)||![-1,0,1].includes(a.value))return null
  n=next();n.switches[index]=a.value;return n
 default:return null
 }
}
export function finishService(part,s){
 if(!serviceComplete(s))return null
 return {...part.electric,cells:s.cells.map(c=>c?{...c}:null),switches:[...s.switches],
  battery:s.cells.every(Boolean)?Math.min(...s.cells.map(c=>c.charge)):0,on:true}
}
