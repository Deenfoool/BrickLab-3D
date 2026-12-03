// Per-tab, bounded technical checkpoints only. Never read or save project content.
export const recoveryKey='bricklab.diagnostics.recovery.v1'
const ttl=30*60*1000
const phases=new Set(['loading','ready','failed','webgl-lost'])
const issues=new Set(['mount-error','mount-timeout','webgl-lost','frame-stall'])
const integer=(v,max)=>Number.isSafeInteger(v)&&v>=0&&v<=max
function checkpoint(v){
 if(!v||!phases.has(v.phase)||!integer(v.at,8640000000000000)||typeof v.clean!=='boolean')return null
 return {phase:v.phase,at:v.at,clean:v.clean,issue:issues.has(v.issue)?v.issue:null,ms:integer(v.ms,600000)?v.ms:null}
}
export function normalizeRecovery(v,now){
 if(!v||v.version!==1||typeof v.safeMode!=='boolean')return null
 const recent=x=>{const c=checkpoint(x);return c&&c.at<=now&&now-c.at<=ttl?c:null}
 return {version:1,previous:recent(v.previous),current:recent(v.current),safeMode:v.safeMode}
}
export function createCrashRecovery({storage,clock=Date.now}={}){
 let current=null,previous=null,safeMode=false,lastStall=0
 const recent=v=>normalizeRecovery({version:1,previous:v,current:null,safeMode:false},clock())?.previous
 try{
  const raw=storage?.getItem(recoveryKey)
  if(typeof raw==='string'&&raw.length<=1024){const old=recent(JSON.parse(raw));if(old&&(!old.clean||old.issue))previous=old}
  storage?.removeItem(recoveryKey)
 }catch{}
 function persist(){
  try{if(current)storage?.setItem(recoveryKey,JSON.stringify(current));else storage?.removeItem(recoveryKey)}catch{}
 }
 function set(phase,issue=null,ms=null){
  current=checkpoint({phase,at:clock(),clean:false,issue,ms})
  persist()
 }
 return {
  loading(){lastStall=0;set('loading')},
  ready(){if(current?.phase==='webgl-lost')return;set('ready',current?.issue==='frame-stall'?current.issue:null,current?.issue==='frame-stall'?current.ms:null)},
  fail(timedOut=false){set('failed',timedOut?'mount-timeout':'mount-error')},
  lost(){if(current)set('webgl-lost','webgl-lost')},
  restored(){if(current?.phase==='webgl-lost')set('ready')},
  stall(ms){
   if(current?.phase!=='ready'||!Number.isFinite(ms)||ms<1000||ms>600000)return
   if(lastStall&&clock()-lastStall<10000)return
   lastStall=clock();set('ready','frame-stall',Math.round(ms))
  },
  leave(){if(current?.issue){current={...current,clean:true};persist()}else{current=null;persist()}},
  pageHide(){if(current){current={...current,clean:true};persist()}},
  pageShow(){if(current){current={...current,clean:false,at:clock()};persist()}},
  clear(){previous=null;current=null;safeMode=false;lastStall=0;persist()},
  dismiss(){previous=null},
  setSafeMode(value){safeMode=value===true},
  get safeMode(){return safeMode},
  snapshot(){
   const result=normalizeRecovery({version:1,previous,current,safeMode},clock())
   return result&&(result.previous||result.current||safeMode)?result:null
  }
 }
}
let storage
try{if(typeof window!=='undefined')storage=window.sessionStorage}catch{}
export const crashRecovery=createCrashRecovery({storage})
if(typeof window!=='undefined'){
 window.addEventListener('pagehide',()=>crashRecovery.pageHide())
 window.addEventListener('pageshow',e=>{if(e.persisted)crashRecovery.pageShow()})
}
