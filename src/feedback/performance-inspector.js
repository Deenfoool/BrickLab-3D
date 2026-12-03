// On-demand renderer: idle time is not a frame. No extra animation loop.
const operations=['kinematics','collision','assembly']
const modes=['build','paint','kinematics','testDrive']
const duration=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=600000
const integer=(v,max=1000000000)=>Number.isSafeInteger(v)&&v>=0&&v<=max?v:null
const rounded=v=>duration(v)?Math.round(v*100)/100:null
const countFields=['calls','triangles','lines','points','geometries','textures']
const average=(sum,n)=>n?rounded(sum/n):null
const totals=()=>({count:0,sum:0,max:0})
function add(t,v){if(duration(v)){t.count++;t.sum+=v;t.max=Math.max(t.max,v)}}
const summary=t=>({count:t.count,avgMs:average(t.sum,t.count),maxMs:t.count?rounded(t.max):null})
function graphics(info){
 const r=info?.render,m=info?.memory
 return {calls:integer(r?.calls),triangles:integer(r?.triangles),lines:integer(r?.lines),points:integer(r?.points),geometries:integer(m?.geometries),textures:integer(m?.textures)}
}
export function normalizePerformance(value){
 if(!value||value.version!==1||!Array.isArray(value.windows))return null
 const windows=value.windows.slice(-12).map(w=>{
  if(!w||integer(w.at,8640000000000000)===null)return null
  const frames=integer(w.frames,100000),intervals=integer(w.intervals,100000)
  if(frames===null||intervals===null||intervals>frames)return null
  const normalizeTiming=t=>({count:integer(t?.count,100000)??0,avgMs:rounded(t?.avgMs),maxMs:rounded(t?.maxMs)})
  return {at:w.at,mode:modes.includes(w.mode)?w.mode:null,frames,intervals,activeFps:rounded(w.activeFps),frameP95Ms:rounded(w.frameP95Ms),cpuRender:normalizeTiming(w.cpuRender),...(w.scheduleWait?{scheduleWait:normalizeTiming(w.scheduleWait)}:{}),ops:Object.fromEntries(operations.map(k=>[k,normalizeTiming(w.ops?.[k])])),graphics:Object.fromEntries(countFields.map(k=>[k,integer(w.graphics?.[k])])),longTasks:normalizeTiming(w.longTasks),collisionBudget:integer(w.collisionBudget,100000)??0}
 }).filter(Boolean)
 return {version:1,windows}
}
export function createPerformanceInspector({clock=Date.now,windowMs=5000,maxWindows=12}={}){
 let buckets=[],lastFrame=null,mode=null,active=false,scene=0
 function bucket(){
  const at=Math.floor(clock()/windowMs)*windowMs
  let b=buckets[buckets.length-1]
  if(!b||b.at!==at||b.mode!==mode){
   b={at,mode,frames:0,intervals:0,intervalSum:0,samples:[],cpu:totals(),wait:totals(),ops:Object.fromEntries(operations.map(k=>[k,totals()])),graphics:graphics(),longTasks:totals(),collisionBudget:0}
   buckets.push(b);if(buckets.length>maxWindows)buckets.shift()
  }
  return b
 }
 function clear(){buckets=[];lastFrame=null}
 return {
  begin(){clear();active=true;mode='build';return ++scene},
  end(id){if(id===scene){active=false;lastFrame=null}},
  clear,
  mode(value){if(mode!==value){mode=modes.includes(value)?value:null;lastFrame=null}},
  pause(){lastFrame=null},
  frame(timestamp,cpuMs,info,id=scene,waitMs){
   if(!active||id!==scene||!duration(cpuMs)||!Number.isFinite(timestamp))return
   const b=bucket();b.frames++;add(b.cpu,cpuMs);add(b.wait,waitMs);b.graphics=graphics(info)
   if(lastFrame!==null){
    const dt=timestamp-lastFrame
    // Separate bursts from idle gaps or hidden-tab throttling. FPS is conditional.
    if(dt>0&&dt<=250){
     b.intervals++;b.intervalSum+=dt
     if(b.samples.length<600)b.samples.push(dt)
    }
   }
   lastFrame=timestamp
  },
  operation(name,ms,result){
   if(!active||!operations.includes(name)||!duration(ms))return
   const b=bucket();add(b.ops[name],ms)
   if(name==='collision'&&result?.contact?.kind==='budget')b.collisionBudget++
  },
  longTask(ms){if(active&&duration(ms))add(bucket().longTasks,ms)},
  snapshot(){
   const now=clock()
   const windows=buckets.filter(b=>now-b.at<=60000&&now>=b.at).map(b=>{
    const sorted=b.samples.slice().sort((a,c)=>a-c)
    return {at:b.at,mode:b.mode,frames:b.frames,intervals:b.intervals,activeFps:b.intervals>=2?rounded(1000*b.intervals/b.intervalSum):null,frameP95Ms:sorted.length>=2?rounded(sorted[Math.ceil(sorted.length*.95)-1]):null,cpuRender:summary(b.cpu),scheduleWait:summary(b.wait),ops:Object.fromEntries(operations.map(k=>[k,summary(b.ops[k])])),graphics:b.graphics,longTasks:summary(b.longTasks),collisionBudget:b.collisionBudget}
   })
   return windows.length?normalizePerformance({version:1,windows}):null
  }
 }
}
export const performanceInspector=createPerformanceInspector()
export function measureEditorOperation(name,fn){
 const start=globalThis.performance?.now?.()
 let result
 try{return result=fn()}
 finally{if(Number.isFinite(start)){try{performanceInspector.operation(name,globalThis.performance.now()-start,result)}catch{}}}
}
export function observeEditorLongTasks(win=globalThis){
 let observer
 try{
  if(win.PerformanceObserver?.supportedEntryTypes?.includes('longtask')){
   observer=new win.PerformanceObserver(list=>{if(!win.document?.hidden)for(const e of list.getEntries())performanceInspector.longTask(e.duration)})
   observer.observe({entryTypes:['longtask']})
  }
 }catch{observer?.disconnect();observer=null}
 return ()=>observer?.disconnect()
}
