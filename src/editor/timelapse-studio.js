import {observeSize} from '../compat/browser.js?v=1'
import * as THREE from 'three'
import {partMesh,parts,previewActuatorMesh} from './parts.js?v=studio-replay-1'
import {createWorkbench} from './workbench-environment.js?v=table-1'
import {orderedReplayParts} from './timelapse-plan.js'
import {normalizeScenario,replayNodes,orderByNodes,directorFrame,nodeCompletion,resolveShots,sampleShot} from '../timelapse/director.js'
import {mountDirectorControls} from '../timelapse/director-ui.js'
import {createFocusPass} from '../timelapse/focus-pass.js'
import {exportOfflineVideo} from '../timelapse/webm-export.js'
import {createAssembly,rotationMotion,rotationPoses} from './model.js?v=stage2-crown-2'
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v))
export function openTimelapseStudio({document:doc,models,hidden,language,signal,scenarioKey,onClose=()=>{},verifyAccess=async()=>{}}){
 const ru=language==='ru',tr=(a,b)=>ru?a:b,d=document
 const original=orderedReplayParts(doc,hidden)
 const nodes=replayNodes(doc,original),targets=new Set(nodes.map(n=>n.id))
 if(nodes.length===1&&original.length>12){for(let i=0;i<4;i++){const id='batch:'+i;nodes.push({id,name:tr('Этап ','Stage ')+(i+1),ids:original.slice(Math.floor(i*original.length/4),Math.floor((i+1)*original.length/4)).map(p=>p.id)});targets.add(id)}}
 const storageKey=scenarioKey?'bricklab.timelapse.scenario.v1:'+scenarioKey:null
 let scenario=normalizeScenario({},targets)
 try{if(storageKey){const saved=JSON.parse(localStorage.getItem(storageKey)||'null');if(saved?.version===1)scenario=normalizeScenario(saved,targets)}}catch{}
 let all=orderByNodes(original,nodes,scenario.order),completion=nodeCompletion(nodes,all,scenario),shots=resolveShots(scenario,completion),ui,mechanismPlan,mechanismId
 if(!all.length||all.length>6000||all.some(p=>!models.has(p.design)))throw Error('incomplete_replay_geometry')
 const el=(tag,cls,label)=>{const n=d.createElement(tag);if(cls)n.className=cls;if(label!==undefined)n.textContent=label;return n}
 const dialog=el('dialog','bricklab-studio'),header=el('header','studio-header'),stage=el('div','studio-stage'),viewport=el('div','studio-viewport'),controls=el('aside','studio-controls'),status=el('p','studio-status')
 const button=(label,fn)=>{const b=el('button','workspace-action',label);b.type='button';b.onclick=fn;return b}
 const timeline=el('section','ts-timeline')
 const settingsButton=button(tr('Настройки','Settings'),()=>{dialog.classList.toggle('ts-hide-inspector');fitPreview()})
 const hint=el('p','studio-help',doc.studioSource?.assemblyOrder==='source-file-order-not-instruction'?tr('Порядок деталей из Studio, не официальная инструкция LEGO.','Studio file order, not official LEGO instructions.'):tr('Порядок из сохранённых этапов или массива деталей. Траектории декоративные.','Saved step order or part order. Animation paths are illustrative.'))
 controls.append(hint)
 const play=button(tr('▶ Смотреть','▶ Preview'),()=>{if(playing){stopPlayback();return}if(current>=scenario.duration)current=0;startPlayback(false)})
 const record=button(tr('● Записать видео','● Record video'),()=>void beginRecord().catch(e=>{status.textContent=tr('Запись недоступна: ','Recording unavailable: ')+e.message}))
 const offline=button(tr('Экспорт по кадрам','Frame export'),()=>void beginOffline());offline.hidden=typeof VideoEncoder!=='function'||typeof VideoFrame!=='function'
 const cancel=button(tr('Отменить запись','Cancel recording'),()=>{if(offlineTask){offlineTask.abort();return}cancelRecording=true;finishRecording()});cancel.hidden=true
 const close=button(tr('К списку сборок','Back to builds'),()=>dialog.close())
 header.append(el('strong',null,'TIMELAPSE STUDIO · '+doc.name),play,record,offline,cancel,settingsButton,close)
 stage.append(viewport);dialog.append(header,stage,controls,timeline,status)
 const world=new THREE.Scene(),group=new THREE.Group(),camera=new THREE.PerspectiveCamera(42,9/16,1,30000)
 const ambient=new THREE.HemisphereLight(0xe4efff,0x6a6055,2.1)
 world.add(group,ambient)
 const key=new THREE.DirectionalLight(0xffe6ce,3),fill=new THREE.DirectionalLight(0xb9d8ff,1.35)
 key.position.set(1,3,2);fill.position.set(-2,1,-1.5);world.add(key,fill)
 const output=el('canvas'),ctx=output.getContext('2d',{alpha:false})
 viewport.append(output);output.style.width='100%';output.style.height='100%';output.style.display='block'
 record.hidden=typeof MediaRecorder!=='function'||typeof MediaRecorder.isTypeSupported!=='function'||typeof output.captureStream!=='function'
 if(record.hidden)controls.append(el('p','studio-help',offline.hidden?tr('Экспорт видео недоступен в этом браузере. Предпросмотр остаётся доступен.','Video export is unavailable in this browser. Preview is still available.'):tr('Запись со звуком недоступна. Используй экспорт по кадрам без звука.','Recording with audio is unavailable. Use video-only frame export.')))
 let renderer,focusPass,observer,workbench,offlineTask,recordPending=false,closed=false,playing=false,frame=0,current=0,lastDraw=-Infinity,lastRendered=-Infinity,startedAt=0,recorder,stream,chunks=[],cancelRecording=false
 const buckets=[],loose=[],templates=[],center=new THREE.Vector3(),extent=new THREE.Vector3(),bounds=new THREE.Box3()
 const matrix=new THREE.Matrix4(),composed=new THREE.Matrix4(),point=new THREE.Vector3(),quat=new THREE.Quaternion(),scale=new THREE.Vector3(1,1,1),box=new THREE.Box3()
 const byKey=new Map(),partBounds=new Map(),nodeBounds=new Map()
 let audioContext,audioBuffer,audioSource,audioGain,audioDest,audioBus,lastClick=0,lastCompleted=0,musicGeneration=0,previewShot,recordFailure=''
 const cool=new THREE.Color(0xb9d8ff),warm=new THREE.Color(0xffc48a),neutral=new THREE.Color(0xffffff)
 function soundGraph(){
  if(audioContext)return
  const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)throw Error('Web Audio unsupported')
  audioContext=new Audio();audioBus=audioContext.createGain();audioDest=audioContext.createMediaStreamDestination();audioBus.connect(audioContext.destination);audioBus.connect(audioDest)
  audioGain=audioContext.createGain();audioGain.connect(audioBus)
 }
 async function chooseMusic(file){
  const generation=++musicGeneration
  if(!file){audioBuffer=null;stopSound();ui?.refresh();status.textContent=tr('Музыка удалена','Music removed');return}
  try{if(file.size>25*1024*1024)throw Error('Audio file too large');soundGraph();await audioContext.resume();const buffer=await audioContext.decodeAudioData(await file.arrayBuffer());if(closed||generation!==musicGeneration)return;if(buffer.duration>600)throw Error('Audio must be under 10 minutes');audioBuffer=buffer;ui?.refresh();status.textContent=tr('Музыка загружена: ','Audio loaded: ')+file.name}catch(e){status.textContent=e.message}
 }
 function stopSound(){try{audioSource?.stop()}catch{}audioSource=null}
 function startSound(){if(!audioContext)return;stopSound();audioGain.gain.value=scenario.musicVolume;lastClick=0;lastCompleted=directorFrame(current,scenario,all.length).completed;if(audioBuffer&&current<audioBuffer.duration){audioSource=audioContext.createBufferSource();audioSource.buffer=audioBuffer;audioSource.connect(audioGain);audioSource.start(0,current)}}
 function clickSound(f){if(!audioContext||!playing||!scenario.clicks||f.completed<=lastCompleted)return;lastCompleted=f.completed;const at=audioContext.currentTime;if(at-lastClick<.095)return;lastClick=at;const osc=audioContext.createOscillator(),gain=audioContext.createGain();osc.type='triangle';osc.frequency.setValueAtTime(930,at);osc.frequency.exponentialRampToValueAtTime(180,at+.035);gain.gain.setValueAtTime(.035,at);gain.gain.exponentialRampToValueAtTime(.0001,at+.045);osc.connect(gain);gain.connect(audioBus);osc.start(at);osc.stop(at+.05)}
 function initMeshes(){
  for(const [index,p] of all.entries()){
   const model=models.get(p.design),color=p.color??parts[p.design]?.color??'#9ba3ad'
   if(!p.position?.every(Number.isFinite)||!p.rotation?.every(Number.isFinite))throw Error('invalid_replay_pose')
   point.fromArray(p.position);quat.fromArray(p.rotation).normalize();scale.set(p.mirrored?-1:1,1,1)
   matrix.compose(point,quat,scale)
   if(p.mirrored||p.flexibleAxle){
    const mesh=partMesh(model,color);previewActuatorMesh(mesh,p);group.add(mesh);loose.push({index,p,mesh});templates.push(mesh)
    box.copy(mesh.userData.flexBounds??model.bounds).applyMatrix4(matrix);bounds.union(box);partBounds.set(p.id,box.clone());continue
   }
   box.copy(model.bounds).applyMatrix4(matrix);bounds.union(box);partBounds.set(p.id,box.clone())
   const key=JSON.stringify([p.design,color,p.actuatorExtension??null,p.actuatorInputPhase??null])
   let bucket=byKey.get(key)
   if(!bucket){bucket={entries:[],model,color,p,meshes:[],settled:new Set()};byKey.set(key,bucket);buckets.push(bucket)}
   bucket.entries.push({index,p})
  }
  for(const bucket of buckets){
   const template=partMesh(bucket.model,bucket.color);previewActuatorMesh(template,bucket.p);templates.push(template)
   for(const child of template.children){
    child.updateMatrix()
    const mesh=new THREE.InstancedMesh(child.geometry,child.material,bucket.entries.length)
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);mesh.frustumCulled=false;mesh.count=0
    group.add(mesh);bucket.meshes.push({mesh,local:child.matrix.clone()})
   }
  }
  if(bounds.isEmpty())throw Error('empty_replay')
  bounds.getCenter(center);bounds.getSize(extent)
  for(const node of nodes){const b=new THREE.Box3();for(const id of node.ids){const local=partBounds.get(id);if(local)b.union(local)}if(!b.isEmpty())nodeBounds.set(node.id,{center:b.getCenter(new THREE.Vector3()),radius:Math.max(10,b.getSize(new THREE.Vector3()).length()/2)})}
 }
 const floorGeometry=new THREE.PlaneGeometry(16000,16000),floorMaterial=new THREE.MeshStandardMaterial({color:0x303743,roughness:.85})
 const floor=new THREE.Mesh(floorGeometry,floorMaterial);floor.rotation.x=-Math.PI/2;floor.position.y=0;world.add(floor)
 function changeBackground(){
  if(!renderer||closed)return
  if(workbench){world.remove(workbench.group);workbench.dispose();workbench=null}
  world.background=new THREE.Color('#161b24');floor.visible=scenario.background==='dark'
  if(scenario.background==='table'){
   const width=Math.max(6000,extent.x*2.5),depth=Math.max(3500,extent.z*2.5)
   workbench=createWorkbench({environment:'table',width,depth,onBackgroundReady:()=>{if(workbench&&!closed){world.background=workbench.sky;if(!playing)renderCurrent()}}})
   workbench.group.position.set(center.x,bounds.min.y,center.z);world.add(workbench.group);world.background=workbench.sky
  }
  renderCurrent()
 }
 function fitPreview(){
  const ratio=output.width/output.height
  const w=Math.max(1,Math.min(stage.clientWidth-24,(stage.clientHeight-24)*ratio))
  viewport.style.width=w+'px';viewport.style.height=w/ratio+'px'
 }
 function resize(){
  if(!renderer||closed||recorder||offlineTask)return
  const [a,b]=scenario.aspect.split(':').map(Number),requested=scenario.resolution
  const max=renderer.capabilities.maxTextureSize,short=Math.min(requested,Math.floor(max*Math.min(a,b)/Math.max(a,b)))
  if(short<requested)status.textContent=tr('Разрешение ограничено GPU: ','Resolution limited by GPU: ')+short
  output.width=Math.round(short*a/Math.min(a,b));output.height=Math.round(short*b/Math.min(a,b))
  renderer.setSize(output.width,output.height,false);camera.aspect=output.width/output.height;camera.updateProjectionMatrix();fitPreview();renderCurrent()
 }
 function recompute(next){
  if(recorder||offlineTask||closed)return
  const previous=scenario;scenario=normalizeScenario(next,targets);stopPlayback();previewShot=null;current=clamp(current,0,scenario.duration)
  all=orderByNodes(original,nodes,scenario.order);const indices=new Map(all.map((p,i)=>[p.id,i]));for(const bucket of buckets){bucket.settled.clear();for(const entry of bucket.entries)entry.index=indices.get(entry.p.id);bucket.entries.sort((a,b)=>a.index-b.index)}for(const entry of loose)entry.index=indices.get(entry.p.id)
  completion=nodeCompletion(nodes,all,scenario);shots=resolveShots(scenario,completion)
  if(mechanismId!==scenario.mechanism){mechanismId=scenario.mechanism;mechanismPlan=null;if(mechanismId){try{const ids=new Set(all.map(p=>p.id)),links=doc.connections.filter(l=>ids.has(l.shaft?.part)&&ids.has(l.socket?.part)),belts=(doc.belts??[]).filter(l=>ids.has(l.a?.part)&&ids.has(l.b?.part));const plan=rotationMotion(mechanismId,all,createAssembly(all,links,{belts}));if(plan?.ok&&!plan.actuators&&plan.unit!=='linear')mechanismPlan=plan;else throw Error('Unsupported motion')}catch(e){status.textContent=tr('Механизм не подтверждён: ','Mechanism unavailable: ')+e.message}}}
  if(previous.aspect!==scenario.aspect||previous.resolution!==scenario.resolution)resize()
  if(previous.background!==scenario.background)changeBackground()
  renderCurrent()
 }
 function applyEntry(p,index,f,lift){const pose=p;point.fromArray(pose.position);const offset=f.offset(index)*lift;if(scenario.entry==='rise')point.y+=offset;else if(scenario.entry==='side')point.x+=offset;else if(scenario.entry==='radial'){const direction=point.clone().sub(center);if(direction.lengthSq()<1e-8)direction.set(0,1,0);point.addScaledVector(direction.normalize(),offset)}}
 function renderCurrent(){
  if(!renderer||closed)return
  const f=directorFrame(current,scenario,all.length)
  let finale=new Map();if(mechanismPlan&&current>=f.build&&scenario.hold>0){const progress=clamp((current-f.build)/scenario.hold,0,1),angle=progress*scenario.mechanismTurns*Math.PI*2;try{const poses=rotationPoses(all,mechanismPlan,angle);if(poses)finale=new Map(poses.map(p=>[p.id,p]))}catch{mechanismPlan=null}}
  const lift=clamp(extent.length()*.18,50,260)
  for(const bucket of buckets){
   let count=0,dirty=false
   for(const entry of bucket.entries){
    if(entry.index>=f.started)break
    const settled=entry.index<f.completed&&!finale.has(entry.p.id)
    if(settled&&bucket.settled.has(entry.p.id)){count++;continue}
    if(settled)bucket.settled.add(entry.p.id);else bucket.settled.delete(entry.p.id)
    dirty=true
    const pose=finale.get(entry.p.id)??entry.p;applyEntry(pose,entry.index,f,lift)
    quat.fromArray(pose.rotation).normalize();scale.set(1,1,1);matrix.compose(point,quat,scale)
    for(const {mesh,local} of bucket.meshes)mesh.setMatrixAt(count,composed.multiplyMatrices(matrix,local))
    count++
   }
   for(const {mesh} of bucket.meshes){mesh.count=count;if(dirty)mesh.instanceMatrix.needsUpdate=true}
  }
  for(const {index,p,mesh} of loose){const pose=finale.get(p.id)??p;mesh.visible=index<f.started;applyEntry(pose,index,f,lift);mesh.position.copy(point);mesh.quaternion.fromArray(pose.rotation);mesh.scale.x=-1}
  const shot=previewShot??sampleShot(current,shots),from=nodeBounds.get(shot.from.target)??nodeBounds.get('all'),to=nodeBounds.get(shot.to.target)??nodeBounds.get('all')
  const target=from.center.clone().lerp(to.center,shot.blend),radius=THREE.MathUtils.lerp(from.radius,to.radius,shot.blend)
  target.add(new THREE.Vector3(shot.panX,shot.panY,shot.panZ).multiplyScalar(radius))
  const angle=THREE.MathUtils.degToRad(shot.azimuth),height=THREE.MathUtils.degToRad(shot.elevation)
  camera.fov=shot.fov;camera.updateProjectionMatrix()
  const v=THREE.MathUtils.degToRad(camera.fov/2),h=Math.atan(Math.tan(v)*camera.aspect),distance=Math.max(2,radius/Math.sin(Math.min(v,h))*1.12/shot.zoom)
  camera.position.copy(target).add(new THREE.Vector3(Math.sin(angle)*Math.cos(height),Math.sin(height),Math.cos(angle)*Math.cos(height)).multiplyScalar(distance));camera.lookAt(target)
  ambient.intensity=2.1*shot.light;key.intensity=3*shot.light;fill.intensity=1.35*shot.light
  key.color.copy(neutral).lerp(shot.warmth>=0?warm:cool,Math.abs(shot.warmth));fill.color.copy(neutral).lerp(shot.warmth>=0?cool:warm,Math.abs(shot.warmth)*.5)
  if(shot.depth>.001){focusPass??=createFocusPass(renderer);focusPass.render(world,camera,distance,shot.depth,output.width,output.height)}else renderer.render(world,camera)
  const w=output.width,hpx=output.height,pad=Math.round(w*.055),font=Math.round(w*.043)
  ctx.drawImage(renderer.domElement,0,0,w,hpx)
  if(scenario.overlay||scenario.watermark){
  const top=ctx.createLinearGradient(0,0,0,hpx*.20);top.addColorStop(0,'rgba(8,12,20,.89)');top.addColorStop(1,'rgba(8,12,20,0)');ctx.fillStyle=top;ctx.fillRect(0,0,w,hpx*.20)
  const bottom=ctx.createLinearGradient(0,hpx*.78,0,hpx);bottom.addColorStop(0,'rgba(8,12,20,0)');bottom.addColorStop(1,'rgba(8,12,20,.94)');ctx.fillStyle=bottom;ctx.fillRect(0,hpx*.78,w,hpx*.22)
  ctx.fillStyle='#eee';ctx.font='700 '+font+'px system-ui';if(scenario.watermark)ctx.fillText('BRICKLAB 3D',pad,pad+font,w-pad*2)
  ctx.fillStyle='#c9d2e0';ctx.font='500 '+Math.round(font*.8)+'px system-ui';if(scenario.overlay)ctx.fillText(scenario.title||doc.name,pad,pad+font*2.1,w-pad*2)
  if(scenario.overlay&&scenario.subtitle)ctx.fillText(scenario.subtitle,pad,pad+font*3,w-pad*2)
  if(scenario.overlay){
  ctx.fillStyle='#fff';ctx.font='700 '+Math.round(font*1.45)+'px system-ui';ctx.fillText(f.completed.toLocaleString(ru?'ru-RU':'en-US')+' / '+all.length.toLocaleString(ru?'ru-RU':'en-US'),pad,hpx-pad-font*.95,w-pad*2)
  ctx.fillStyle='#c9d2e0';ctx.font='500 '+Math.round(font*.76)+'px system-ui';ctx.fillText(f.completed===all.length?tr('СБОРКА ЗАВЕРШЕНА','BUILD COMPLETE'):tr('СБОРКА','ASSEMBLY'),pad,hpx-pad-font*.15)
  ctx.fillStyle='#ffffff33';ctx.fillRect(pad,hpx-pad*.5,w-pad*2,Math.max(4,w*.007));ctx.fillStyle='#9f76ff';ctx.fillRect(pad,hpx-pad*.5,(w-pad*2)*f.completed/all.length,Math.max(4,w*.007))
  }}
  ui?.at(current,f);clickSound(f)
 }
 function seekTo(value){if(recorder||offlineTask)return;previewShot=null;stopPlayback();current=clamp(value,0,scenario.duration);renderCurrent()}
 function stopPlayback(){stopSound();playing=false;if(frame)cancelAnimationFrame(frame);frame=0;play.textContent=tr('▶ Смотреть','▶ Preview')}
 function tick(now){
  if(closed||!playing)return
  current=Math.min(scenario.duration,(now-startedAt)/1000)
  if(now-lastDraw>=1000/scenario.fps-.5||current>=scenario.duration){
   if(recorder&&Number.isFinite(lastRendered)&&now-lastRendered>250){recordFailure=tr('Запись прервана: пропуск кадров. Уменьши разрешение или FPS.','Recording stopped: dropped frames. Lower resolution or FPS.');cancelRecording=true;finishRecording();return}
   const interval=1000/scenario.fps;lastDraw=Number.isFinite(lastDraw)&&now-lastDraw<interval*3?lastDraw+interval:now;lastRendered=now;renderCurrent()
  }
  if(current>=scenario.duration){stopPlayback();if(recorder)finishRecording();return}
  frame=requestAnimationFrame(tick)
 }
 function startPlayback(recording){
  stopPlayback();if(scenario.clicks||audioBuffer){try{soundGraph();void audioContext.resume()}catch{}}playing=true;startSound();lastDraw=-Infinity;lastRendered=-Infinity;startedAt=performance.now()-(recording?0:current*1000);play.textContent=tr('Ⅱ Пауза','Ⅱ Pause');frame=requestAnimationFrame(tick)
 }
 function lock(value){ui?.lock(value);play.disabled=value;record.disabled=value;offline.disabled=value;cancel.hidden=!value}
 async function beginOffline(){
  if(offlineTask||recorder||recordPending||closed)return
  if(audioBuffer||scenario.clicks){status.textContent=tr('Экспорт по кадрам пока без звука. Для музыки и щелчков используй обычную запись.','Frame export is currently video only. Use real-time recording for audio.');return}
  const task=new AbortController();offlineTask=task;stopPlayback();lock(true)
  const frozen=structuredClone(scenario),before=current
  try{
   await verifyAccess();task.signal.throwIfAborted()
   const blob=await exportOfflineVideo({canvas:output,scenario:frozen,signal:task.signal,render:t=>{current=t;renderCurrent()},progress:(i,n)=>{status.textContent=tr('Экспорт кадра ','Export frame ')+i+' / '+n}})
   await verifyAccess();task.signal.throwIfAborted();if(closed)return
   const url=URL.createObjectURL(blob),link=el('a');link.href=url;link.download='bricklab-timelapse-fixed.webm';link.click();setTimeout(()=>URL.revokeObjectURL(url),2000)
   status.textContent=tr('Экспорт по кадрам завершён','Frame export complete')
  }catch(e){if(!closed)status.textContent=e.name==='AbortError'?tr('Экспорт отменён','Export cancelled'):tr('Экспорт недоступен: ','Export unavailable: ')+e.message}
  finally{offlineTask=null;if(!closed){current=before;lock(false);renderCurrent()}}
 }
 async function beginRecord(){
  if(recorder||offlineTask||recordPending||closed)return
  recordPending=true;record.disabled=true
  try{await recordVideo()}finally{recordPending=false;if(!recorder&&!closed)record.disabled=false}
 }
 async function recordVideo(){
  if(typeof MediaRecorder!=='function'||typeof MediaRecorder.isTypeSupported!=='function'||typeof output.captureStream!=='function')throw Error('MediaRecorder unsupported')
  await verifyAccess();if(closed)return
  stopPlayback();current=0;renderCurrent();chunks=[];cancelRecording=false;recordFailure=''
  if(audioBuffer||scenario.clicks){soundGraph();await audioContext.resume()}
  if(closed)return
  const mime=['video/mp4;codecs=avc1.420034','video/mp4','video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'].find(x=>MediaRecorder.isTypeSupported(x))
  stream=output.captureStream(scenario.fps)
  if(audioBuffer||scenario.clicks)for(const track of audioDest.stream.getAudioTracks())stream.addTrack(track.clone())
  try{recorder=new MediaRecorder(stream,{...(mime?{mimeType:mime}:{}),videoBitsPerSecond:Math.round(scenario.bitrate*1_000_000)})}catch(e){stream.getTracks().forEach(t=>t.stop());stream=null;throw e}
  const active=recorder
  active.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)}
  active.onerror=()=>{cancelRecording=true;finishRecording()}
  active.onstop=()=>{
   stream?.getTracks().forEach(t=>t.stop());stream=null;recorder=null
   if(!cancelRecording&&!closed&&chunks.length){
    const type=active.mimeType||mime||'video/webm',blob=new Blob(chunks,{type}),url=URL.createObjectURL(blob),link=el('a')
    link.href=url;link.download='bricklab-timelapse.'+(type.includes('mp4')?'mp4':'webm');link.click();setTimeout(()=>URL.revokeObjectURL(url),2000)
    status.textContent=tr('Запись сохранена. Проверь видео перед публикацией.','Recording exported. Review it before publishing.')
   }else if(!closed)status.textContent=recordFailure||tr('Запись отменена.','Recording cancelled.')
   chunks=[];lock(false)
  }
  try{active.start(1000)}catch(e){stream.getTracks().forEach(t=>t.stop());stream=null;recorder=null;throw e}
  lock(true);status.textContent=tr('Идёт запись. Не сворачивай вкладку.','Recording. Keep this tab visible.');startPlayback(true)
 }
 function finishRecording(){stopPlayback();if(recorder&&recorder.state!=='inactive')recorder.stop()}
 function visibility(){if(d.hidden&&recorder){cancelRecording=true;finishRecording()}}
 function dispose(){
  if(closed)return;closed=true;offlineTask?.abort();cancelRecording=true;finishRecording();stream?.getTracks().forEach(t=>t.stop())
  observer?.disconnect();d.removeEventListener('visibilitychange',visibility)
  workbench?.dispose();for(const bucket of buckets)for(const {mesh} of bucket.meshes)mesh.dispose()
  for(const template of templates)template.userData.finish?.dispose()
  floorGeometry.dispose();floorMaterial.dispose();focusPass?.dispose();renderer?.dispose();audioContext?.close().catch(()=>{});dialog.remove();onClose()
  signal.removeEventListener('abort',dispose)
 }
 dialog.addEventListener('close',dispose,{once:true});signal.addEventListener('abort',dispose,{once:true})
 d.addEventListener('visibilitychange',visibility)
 try{initMeshes();floor.position.y=bounds.min.y-.5;renderer=new THREE.WebGLRenderer({antialias:true});renderer.setPixelRatio(1);renderer.outputColorSpace=THREE.SRGBColorSpace;d.body.append(dialog);dialog.showModal();observer=observeSize(stage,fitPreview);
  const mechanismOptions=all.filter(p=>p.design==='62821'||/axle|gear|motor|crank|shaft/i.test(parts[p.design]?.en??'')).slice(0,500).map(p=>[p.id,(parts[p.design]?.[language]??p.design)+' · '+p.id]);
  ui=mountDirectorControls({controls,timeline,doc,nodes,read:()=>scenario,change:recompute,seek:seekTo,time:()=>current,shots:()=>shots,completion:()=>completion,save:()=>{if(!storageKey)throw Error('No scenario storage');localStorage.setItem(storageKey,JSON.stringify(scenario))},load:recompute,chooseMusic,hasMusic:()=>Boolean(audioBuffer),mechanismOptions,tr,status:message=>status.textContent=message});
  recompute(scenario);resize();changeBackground();
  let drag
  output.addEventListener('pointerdown',event=>{if(recorder||offlineTask||recordPending||playing||event.button!==0)return;ui.addFrame();drag={x:event.clientX,y:event.clientY,key:ui.selected()};output.setPointerCapture(event.pointerId)})
  function dragged(event){const k=drag.key;return {...k,azimuth:clamp(k.azimuth+(event.clientX-drag.x)*.35,-720,720),elevation:clamp(k.elevation-(event.clientY-drag.y)*.25,-10,85)}}
  output.addEventListener('pointermove',event=>{if(!drag||recorder||offlineTask)return;const k=dragged(event);previewShot={...k,from:k,to:k,blend:0};renderCurrent()})
  output.addEventListener('pointerup',event=>{if(!drag)return;const k=dragged(event),changed=Math.hypot(event.clientX-drag.x,event.clientY-drag.y)>2;drag=null;previewShot=null;if(changed)ui.editFrame({azimuth:k.azimuth,elevation:k.elevation});else renderCurrent()})
  output.addEventListener('pointercancel',()=>{drag=null;previewShot=null;renderCurrent()})
  output.addEventListener('wheel',event=>{if(recorder||offlineTask||recordPending||playing)return;event.preventDefault();ui.addFrame();ui.editFrame({zoom:ui.selected().zoom*Math.exp(-event.deltaY*.001)})},{passive:false})
 }catch(e){dispose();throw e}
}
