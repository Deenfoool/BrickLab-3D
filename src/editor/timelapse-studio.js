import * as THREE from 'three'
import {partMesh,parts,previewActuatorMesh} from './parts.js?v=studio-replay-1'
import {createWorkbench} from './workbench-environment.js?v=table-1'
import {orderedReplayParts,replayFrame} from './timelapse-plan.js'
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v))
export function openTimelapseStudio({document:doc,models,hidden,language,signal}){
 const ru=language==='ru',tr=(a,b)=>ru?a:b,d=document
 const all=orderedReplayParts(doc,hidden)
 if(!all.length||all.length>6000||all.some(p=>!models.has(p.design)))throw Error('incomplete_replay_geometry')
 const el=(tag,cls,label)=>{const n=d.createElement(tag);if(cls)n.className=cls;if(label!==undefined)n.textContent=label;return n}
 const dialog=el('dialog','bricklab-studio'),header=el('header','studio-header'),stage=el('div','studio-stage'),viewport=el('div','studio-viewport'),controls=el('aside','studio-controls'),status=el('p','studio-status')
 const button=(label,fn)=>{const b=el('button','workspace-action',label);b.type='button';b.onclick=fn;return b}
 const select=(label,values,change)=>{const wrap=el('label'),s=el('select');wrap.append(el('span',null,label),s);for(const [v,t] of values)s.append(new Option(t,v));s.onchange=change;controls.append(wrap);return s}
 const duration=select(tr('Длительность','Duration'),[['30','30 s'],['45','45 s'],['60','60 s'],['90','90 s'],['120','120 s']],reset)
 duration.value='60'
 const aspect=select(tr('Формат видео','Video aspect'),[['9:16','9:16 · TikTok'],['16:9','16:9'],['1:1','1:1']],resize)
 const resolution=select(tr('Разрешение','Resolution'),[['1080','1080p'],['720','720p']],resize)
 const background=select(tr('Окружение','Environment'),[['table',tr('Мастерская','Workbench')],['dark',tr('Студия','Studio')]],changeBackground)
 const cameraMotion=select(tr('Камера','Camera'),[['orbit',tr('Плавный облёт','Slow orbit')],['fixed',tr('Фиксированная','Fixed')]],renderCurrent)
 const seek=el('input');seek.type='range';seek.min='0';seek.max='60';seek.step='.05';seek.value='0'
 const seekLabel=el('label');seekLabel.append(el('span',null,tr('Позиция видео','Timeline')),seek);controls.append(seekLabel)
 seek.oninput=()=>{if(recorder)return;stopPlayback();current=Number(seek.value);renderCurrent()}
 const hint=el('p','studio-help',doc.studioSource?.assemblyOrder==='source-file-order-not-instruction'?tr('Порядок деталей из Studio, не официальная инструкция LEGO.','Studio file order, not official LEGO instructions.'):tr('Порядок из сохранённых этапов или массива деталей. Траектории декоративные.','Saved step order or part order. Animation paths are illustrative.'))
 controls.append(hint)
 const play=button(tr('▶ Смотреть','▶ Preview'),()=>{if(playing){stopPlayback();return}if(current>=Number(duration.value))current=0;startPlayback(false)})
 const record=button(tr('● Записать видео','● Record video'),()=>void beginRecord().catch(e=>{status.textContent=tr('Запись недоступна: ','Recording unavailable: ')+e.message}))
 const cancel=button(tr('Отменить запись','Cancel recording'),()=>{cancelRecording=true;finishRecording()});cancel.hidden=true
 const close=button(tr('Назад в редактор','Back to editor'),()=>dialog.close())
 header.append(el('strong',null,'Timelapse Studio · '+doc.name),play,record,cancel,close)
 stage.append(viewport);dialog.append(header,stage,controls,status)
 const world=new THREE.Scene(),group=new THREE.Group(),camera=new THREE.PerspectiveCamera(42,9/16,1,30000)
 world.add(group,new THREE.HemisphereLight(0xe4efff,0x6a6055,2.1))
 const key=new THREE.DirectionalLight(0xffe6ce,3),fill=new THREE.DirectionalLight(0xb9d8ff,1.35)
 key.position.set(1,3,2);fill.position.set(-2,1,-1.5);world.add(key,fill)
 const output=el('canvas'),ctx=output.getContext('2d',{alpha:false})
 viewport.append(output);output.style.width='100%';output.style.height='100%';output.style.display='block'
 let renderer,observer,workbench,closed=false,playing=false,frame=0,current=0,lastDraw=-Infinity,startedAt=0,recorder,stream,chunks=[],cancelRecording=false
 const buckets=[],loose=[],templates=[],center=new THREE.Vector3(),extent=new THREE.Vector3(),bounds=new THREE.Box3()
 const matrix=new THREE.Matrix4(),composed=new THREE.Matrix4(),point=new THREE.Vector3(),quat=new THREE.Quaternion(),scale=new THREE.Vector3(1,1,1),box=new THREE.Box3()
 const byKey=new Map()
 function initMeshes(){
  for(const [index,p] of all.entries()){
   const model=models.get(p.design),color=p.color??parts[p.design]?.color??'#9ba3ad'
   if(!p.position?.every(Number.isFinite)||!p.rotation?.every(Number.isFinite))throw Error('invalid_replay_pose')
   point.fromArray(p.position);quat.fromArray(p.rotation).normalize();scale.set(p.mirrored?-1:1,1,1)
   matrix.compose(point,quat,scale);box.copy(model.bounds).applyMatrix4(matrix);bounds.union(box)
   if(p.mirrored){
    const mesh=partMesh(model,color);previewActuatorMesh(mesh,p);group.add(mesh);loose.push({index,p,mesh});templates.push(mesh);continue
   }
   const key=JSON.stringify([p.design,color,p.actuatorExtension??null,p.actuatorInputPhase??null])
   let bucket=byKey.get(key)
   if(!bucket){bucket={entries:[],model,color,p,meshes:[]};byKey.set(key,bucket);buckets.push(bucket)}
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
 }
 const floorGeometry=new THREE.PlaneGeometry(16000,16000),floorMaterial=new THREE.MeshStandardMaterial({color:0x303743,roughness:.85})
 const floor=new THREE.Mesh(floorGeometry,floorMaterial);floor.rotation.x=-Math.PI/2;floor.position.y=0;world.add(floor)
 function changeBackground(){
  if(!renderer||closed)return
  if(workbench){world.remove(workbench.group);workbench.dispose();workbench=null}
  world.background=new THREE.Color('#161b24');floor.visible=background.value==='dark'
  if(background.value==='table'){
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
  if(!renderer||closed||recorder)return
  const [a,b]=aspect.value.split(':').map(Number),short=Number(resolution.value)
  output.width=Math.round(short*a/Math.min(a,b));output.height=Math.round(short*b/Math.min(a,b))
  renderer.setSize(output.width,output.height,false);camera.aspect=output.width/output.height;camera.updateProjectionMatrix();fitPreview();renderCurrent()
 }
 function renderCurrent(){
  if(!renderer||closed)return
  const f=replayFrame(current,Number(duration.value),all.length)
  const lift=clamp(extent.length()*.18,50,260)
  for(const bucket of buckets){
   let count=0
   for(const entry of bucket.entries){
    if(entry.index>=f.started)break
    point.fromArray(entry.p.position);point.y+=lift*f.offset(entry.index)
    quat.fromArray(entry.p.rotation).normalize();scale.set(1,1,1);matrix.compose(point,quat,scale)
    for(const {mesh,local} of bucket.meshes)mesh.setMatrixAt(count,composed.multiplyMatrices(matrix,local))
    count++
   }
   for(const {mesh} of bucket.meshes){mesh.count=count;mesh.instanceMatrix.needsUpdate=true}
  }
  for(const {index,p,mesh} of loose){mesh.visible=index<f.started;mesh.position.fromArray(p.position);mesh.position.y+=lift*f.offset(index);mesh.quaternion.fromArray(p.rotation);mesh.scale.x=-1}
  const angle=.76+(cameraMotion.value==='orbit'?f.progress*1.35:0),radius=Math.max(10,extent.length()/2+lift*.25)
  const v=THREE.MathUtils.degToRad(camera.fov/2),h=Math.atan(Math.tan(v)*camera.aspect),distance=radius/Math.sin(Math.min(v,h))*1.12
  camera.position.copy(center).add(new THREE.Vector3(Math.sin(angle),.64,Math.cos(angle)).normalize().multiplyScalar(distance));camera.lookAt(center)
  renderer.render(world,camera)
  const w=output.width,hpx=output.height,pad=Math.round(w*.055),font=Math.round(w*.043)
  ctx.drawImage(renderer.domElement,0,0,w,hpx)
  const top=ctx.createLinearGradient(0,0,0,hpx*.20);top.addColorStop(0,'rgba(8,12,20,.89)');top.addColorStop(1,'rgba(8,12,20,0)');ctx.fillStyle=top;ctx.fillRect(0,0,w,hpx*.20)
  const bottom=ctx.createLinearGradient(0,hpx*.78,0,hpx);bottom.addColorStop(0,'rgba(8,12,20,0)');bottom.addColorStop(1,'rgba(8,12,20,.94)');ctx.fillStyle=bottom;ctx.fillRect(0,hpx*.78,w,hpx*.22)
  ctx.fillStyle='#eee';ctx.font='700 '+font+'px system-ui';ctx.fillText('BRICKLAB 3D',pad,pad+font,w-pad*2)
  ctx.fillStyle='#c9d2e0';ctx.font='500 '+Math.round(font*.8)+'px system-ui';ctx.fillText(doc.name,pad,pad+font*2.1,w-pad*2)
  ctx.fillStyle='#fff';ctx.font='700 '+Math.round(font*1.45)+'px system-ui';ctx.fillText(f.completed.toLocaleString(ru?'ru-RU':'en-US')+' / '+all.length.toLocaleString(ru?'ru-RU':'en-US'),pad,hpx-pad-font*.95,w-pad*2)
  ctx.fillStyle='#c9d2e0';ctx.font='500 '+Math.round(font*.76)+'px system-ui';ctx.fillText(f.started===all.length?tr('СБОРКА ЗАВЕРШЕНА','BUILD COMPLETE'):tr('СБОРКА','ASSEMBLY'),pad,hpx-pad-font*.15)
  ctx.fillStyle='#ffffff33';ctx.fillRect(pad,hpx-pad*.5,w-pad*2,Math.max(4,w*.007));ctx.fillStyle='#9f76ff';ctx.fillRect(pad,hpx-pad*.5,(w-pad*2)*f.completed/all.length,Math.max(4,w*.007))
  seek.value=String(current)
 }
 function reset(){stopPlayback();current=0;seek.max=duration.value;renderCurrent()}
 function stopPlayback(){playing=false;if(frame)cancelAnimationFrame(frame);frame=0;play.textContent=tr('▶ Смотреть','▶ Preview')}
 function tick(now){
  if(closed||!playing)return
  current=Math.min(Number(duration.value),(now-startedAt)/1000)
  if(now-lastDraw>=1000/30||current>=Number(duration.value)){lastDraw=now;renderCurrent()}
  if(current>=Number(duration.value)){stopPlayback();if(recorder)finishRecording();return}
  frame=requestAnimationFrame(tick)
 }
 function startPlayback(recording){
  stopPlayback();playing=true;lastDraw=-Infinity;startedAt=performance.now()-(recording?0:current*1000);play.textContent=tr('Ⅱ Пауза','Ⅱ Pause');frame=requestAnimationFrame(tick)
 }
 function lock(value){for(const node of controls.querySelectorAll('select,input'))node.disabled=value;play.disabled=value;record.disabled=value;cancel.hidden=!value}
 async function beginRecord(){
  if(recorder||closed)return
  if(typeof MediaRecorder!=='function'||typeof MediaRecorder.isTypeSupported!=='function'||typeof output.captureStream!=='function')throw Error('MediaRecorder unsupported')
  stopPlayback();current=0;renderCurrent();chunks=[];cancelRecording=false
  const mime=['video/mp4;codecs=avc1.420034','video/mp4','video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'].find(x=>MediaRecorder.isTypeSupported(x))
  stream=output.captureStream(30)
  try{recorder=new MediaRecorder(stream,{...(mime?{mimeType:mime}:{}),videoBitsPerSecond:9_000_000})}catch(e){stream.getTracks().forEach(t=>t.stop());stream=null;throw e}
  const active=recorder
  active.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)}
  active.onerror=()=>{cancelRecording=true;finishRecording()}
  active.onstop=()=>{
   stream?.getTracks().forEach(t=>t.stop());stream=null;recorder=null
   if(!cancelRecording&&!closed&&chunks.length){
    const type=active.mimeType||mime||'video/webm',blob=new Blob(chunks,{type}),url=URL.createObjectURL(blob),link=el('a')
    link.href=url;link.download='bricklab-timelapse.'+(type.includes('mp4')?'mp4':'webm');link.click();setTimeout(()=>URL.revokeObjectURL(url),2000)
    status.textContent=tr('Запись сохранена. Проверь видео перед публикацией.','Recording exported. Review it before publishing.')
   }else if(!closed)status.textContent=tr('Запись отменена.','Recording cancelled.')
   chunks=[];lock(false)
  }
  try{active.start(1000)}catch(e){stream.getTracks().forEach(t=>t.stop());stream=null;recorder=null;throw e}
  lock(true);status.textContent=tr('Идёт запись. Не сворачивай вкладку.','Recording. Keep this tab visible.');startPlayback(true)
 }
 function finishRecording(){stopPlayback();if(recorder&&recorder.state!=='inactive')recorder.stop()}
 function visibility(){if(d.hidden&&recorder){cancelRecording=true;finishRecording()}}
 function dispose(){
  if(closed)return;closed=true;cancelRecording=true;finishRecording();stream?.getTracks().forEach(t=>t.stop())
  observer?.disconnect();d.removeEventListener('visibilitychange',visibility)
  workbench?.dispose();for(const bucket of buckets)for(const {mesh} of bucket.meshes)mesh.dispose()
  for(const template of templates)template.userData.finish?.dispose()
  floorGeometry.dispose();floorMaterial.dispose();renderer?.dispose();dialog.remove()
  signal.removeEventListener('abort',dispose)
 }
 dialog.addEventListener('close',dispose,{once:true});signal.addEventListener('abort',dispose,{once:true})
 d.addEventListener('visibilitychange',visibility)
 try{initMeshes();floor.position.y=bounds.min.y-.5;renderer=new THREE.WebGLRenderer({antialias:true});renderer.setPixelRatio(1);renderer.outputColorSpace=THREE.SRGBColorSpace;d.body.append(dialog);dialog.showModal();observer=new ResizeObserver(fitPreview);observer.observe(stage);resize();changeBackground()}catch(e){dispose();throw e}
}
