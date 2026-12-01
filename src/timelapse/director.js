const clamp=(v,a,b)=>Math.max(a,Math.min(b,v))
const num=(v,f,a,b)=>Number.isFinite(v)?clamp(v,a,b):f
const mix=(a,b,t)=>a+(b-a)*t
export const presets={
 cinematic:{azimuth:40,elevation:24,zoom:1,fov:36,light:1,warmth:.65,orbit:95,entry:'rise',overlay:true},
 engineering:{azimuth:45,elevation:30,zoom:1.15,fov:40,light:1.25,warmth:0,orbit:50,entry:'side',overlay:true},
 social:{azimuth:25,elevation:20,zoom:1.1,fov:44,light:1.2,warmth:.25,orbit:140,entry:'rise',overlay:true},
 showcase:{azimuth:40,elevation:18,zoom:1,fov:32,light:1.4,warmth:-.3,orbit:75,entry:'rise',overlay:false}
}
export const defaultShot={target:'all',azimuth:44,elevation:28,zoom:1,fov:42,light:1,warmth:0,depth:0,panX:0,panY:0,panZ:0,orbit:0,transition:'smooth'}
export function normalizeShot(value,targets){
 const v=value??{},base=defaultShot
 return {target:targets.has(v.target)?v.target:'all',azimuth:num(v.azimuth,base.azimuth,-720,720),elevation:num(v.elevation,base.elevation,-10,85),zoom:num(v.zoom,base.zoom,.35,4),fov:num(v.fov,base.fov,18,80),light:num(v.light,base.light,.05,3),warmth:num(v.warmth,base.warmth,-1,1),depth:num(v.depth,0,0,1),panX:num(v.panX,0,-2,2),panY:num(v.panY,0,-2,2),panZ:num(v.panZ,0,-2,2),orbit:num(v.orbit,0,-360,360),transition:['smooth','linear','cut'].includes(v.transition)?v.transition:'smooth'}
}
export function normalizeScenario(value,targets=new Set(['all'])){
 const v=value??{},duration=num(v.duration,60,15,120),hold=num(v.hold,Math.min(8,duration*.16),0,duration*.4)
 const keyframes=(Array.isArray(v.keyframes)?v.keyframes:[]).slice(0,100).filter(k=>k&&typeof k==='object').map(k=>({...normalizeShot(k,targets),time:num(k.time,0,0,duration),untilBuilt:k.untilBuilt===true})).sort((a,b)=>a.time-b.time)
 const unique=[...new Map(keyframes.map(k=>[k.time,k])).values()]
 if(!unique.length||unique[0].time>0)unique.unshift({time:0,...defaultShot,orbit:77})
 const speed=(Array.isArray(v.speed)?v.speed:[]).slice(0,100).filter(k=>Number.isFinite(k?.time)&&Number.isFinite(k?.progress)).map(k=>({time:clamp(k.time,0,1),progress:clamp(k.progress,0,1)})).filter(k=>k.time>0&&k.time<1).sort((a,b)=>a.time-b.time)
 let prev=0
 const curve=[{time:0,progress:0},...[...new Map(speed.map(k=>[k.time,k])).values()].map(k=>({time:k.time,progress:prev=Math.max(prev,k.progress)})),{time:1,progress:1}]
 return {version:1,duration,hold,keyframes:unique,speed:curve,order:Array.isArray(v.order)?v.order.filter(x=>typeof x==='string'&&targets.has(x)&&x!=='all').slice(0,200):[],entry:['rise','side','radial','none'].includes(v.entry)?v.entry:'rise',overlay:v.overlay!==false,title:typeof v.title==='string'?v.title.slice(0,120):'',subtitle:typeof v.subtitle==='string'?v.subtitle.slice(0,120):'',watermark:v.watermark!==false,fps:[24,30,60].includes(v.fps)?v.fps:30,bitrate:num(v.bitrate,9,2,30),resolution:[720,1080,1440,2160].includes(v.resolution)?v.resolution:1080,aspect:['9:16','16:9','1:1'].includes(v.aspect)?v.aspect:'9:16',mechanism:typeof v.mechanism==='string'?v.mechanism:null,mechanismTurns:num(v.mechanismTurns,1,-5,5),background:['table','dark'].includes(v.background)?v.background:'table',depth:num(v.depth,0,0,1),clicks:v.clicks===true,musicVolume:num(v.musicVolume,.65,0,1)}
}
export function replayNodes(doc,ordered){
 const visible=new Set(ordered.map(p=>p.id)),nodes=[{id:'all',name:'Общий план',ids:[...visible]}],claimed=new Set(['all'])
 const add=(id,name,ids)=>{const valid=[...new Set(ids)].filter(x=>visible.has(x));if(!valid.length||claimed.has(id)||nodes.length>=201)return;claimed.add(id);nodes.push({id,name:String(name).slice(0,80),ids:valid})}
 for(const g of Array.isArray(doc.sceneLayers?.groups)?doc.sceneLayers.groups:[])if(typeof g?.id==='string'&&Array.isArray(g.partIds))add('group:'+g.id,g.name??g.id,g.partIds)
 for(const [i,s] of (Array.isArray(doc.customInstructions)?doc.customInstructions:[]).entries())if(Array.isArray(s?.ids))add('step:'+i,s.name??('Этап '+(i+1)),s.ids)
 return nodes
}
export function orderByNodes(parts,nodes,order){
 const byId=new Map(parts.map(p=>[p.id,p])),byNode=new Map(nodes.map(n=>[n.id,n])),seen=new Set(),out=[]
 const add=id=>{if(byId.has(id)&&!seen.has(id)){seen.add(id);out.push(byId.get(id))}}
 for(const id of order)for(const part of byNode.get(id)?.ids??[])add(part)
 for(const part of parts)add(part.id)
 return out
}
export function buildProgress(time,curve){
 const t=clamp(time,0,1)
 for(let i=1;i<curve.length;i++)if(t<=curve[i].time){const a=curve[i-1],b=curve[i];return mix(a.progress,b.progress,(t-a.time)/(b.time-a.time))}
 return 1
}
export function progressTime(progress,curve){
 const p=clamp(progress,0,1)
 if(p===0)return 0
 for(let i=1;i<curve.length;i++)if(p<=curve[i].progress){const a=curve[i-1],b=curve[i];if(b.progress===a.progress)return a.time;return mix(a.time,b.time,(p-a.progress)/(b.progress-a.progress))}
 return 1
}
export function directorFrame(time,scenario,count){
 const d=scenario.duration,t=clamp(time,0,d),build=d-scenario.hold,moving=Math.min(.35,build*.045),window=build-moving,n=Math.max(0,Math.floor(count))
 const started=t>=window?n:Math.min(n,Math.floor(buildProgress(t/window,scenario.speed)*n))
 const completed=t>=build?n:Math.min(started,Math.floor(buildProgress(Math.max(0,t-moving)/window,scenario.speed)*n))
 return {time:t,started,completed,build,progress:t/d,done:t===d,offset(i){if(i>=started)return 1;if(i<completed||t>=build)return 0;const age=t-progressTime((i+1)/Math.max(1,n),scenario.speed)*window;return (1-clamp(age/moving,0,1))**3}}
}
export function nodeCompletion(nodes,ordered,scenario){
 const index=new Map(ordered.map((p,i)=>[p.id,i+1])),build=scenario.duration-scenario.hold,moving=Math.min(.35,build*.045),window=build-moving
 return new Map(nodes.map(n=>[n.id,Math.min(build,progressTime(Math.max(0,...n.ids.map(id=>index.get(id)??0))/Math.max(1,ordered.length),scenario.speed)*window+moving)]))
}
// Preserve keyframe order even if a node takes longer than its nominal shot.
// Subsequent cues move forward until the held node has landed.
export function resolveShots(scenario,completion){
 let floor=0
 return scenario.keyframes.map((k,i)=>{
  const time=Math.min(scenario.duration,Math.max(k.time,floor))
  const end=k.untilBuilt?Math.max(time,completion.get(k.target)??time):time
  const heldUntil=Math.min(scenario.duration,end)
  floor=Math.min(scenario.duration,heldUntil+(k.untilBuilt&&i<scenario.keyframes.length-1&&scenario.keyframes[i+1].transition!=='cut'?.8:0))
  return {...k,time,end:heldUntil,duration:scenario.duration}
 })
}
export function sampleShot(time,shots){
 if(!shots.length)return {from:defaultShot,to:defaultShot,blend:0,...defaultShot}
 let i=0
 while(i+1<shots.length&&time>=shots[i+1].time)i++
 const a=shots[i],b=shots[i+1]
 if(!b)return {...a,from:a,to:a,blend:0,azimuth:a.azimuth+a.orbit*clamp((time-a.time)/Math.max(.001,a.duration-a.time),0,1)}
 const span=b.time-a.end
 let t=span>0?clamp((time-a.end)/span,0,1):0
 if(b.transition==='cut')t=0
 if(b.transition==='smooth')t=t*t*(3-2*t)
 const elapsed=clamp((time-a.time)/Math.max(.001,b.time-a.time),0,1)
 const values={}
 for(const key of ['elevation','zoom','fov','light','warmth','depth','panX','panY','panZ'])values[key]=mix(a[key],b[key],t)
 values.azimuth=mix(a.azimuth+a.orbit*elapsed,b.azimuth,t)
 return {from:a,to:b,blend:t,...values}
}
export function autoShots(nodes,completion,duration,preset='cinematic'){
 const p=presets[preset]??presets.cinematic
 const list=nodes.filter(n=>n.id!=='all').sort((a,b)=>(completion.get(a.id)??0)-(completion.get(b.id)??0)).slice(0,6)
 const shots=[{time:0,target:'all',...p,transition:'smooth',orbit:12}]
 let end=0
 for(const n of list){
  const done=completion.get(n.id)??0
  if(done<end+3||done>duration-3)continue
  shots.push({time:Math.max(end+.5,done-4),target:n.id,...p,zoom:1.15,orbit:0,untilBuilt:true,transition:'smooth'})
  shots.push({time:Math.min(duration,done+1.5),target:'all',...p,orbit:0,transition:'smooth'})
  end=done+1.5
 }
 shots.push({time:Math.max(end+.5,duration-3),target:'all',...p,orbit:25,transition:'smooth'})
 return shots
}
