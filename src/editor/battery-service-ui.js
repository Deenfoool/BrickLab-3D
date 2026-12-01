import * as THREE from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {loadServiceComponents,partMesh} from './parts.js?v=service-1'
import {createWorkbench} from './workbench-environment.js?v=table-1'
import {isRoomEnvironment} from './workbench-options.js?v=gallery-1'
import {loadWorkbenchAsset,prepareBattery,prepareScrewdriver,disposeWorkbenchAsset} from './workbench-models.js?v=table-1'
import {startService,serviceAction,serviceComplete,finishService,batteryVoltage} from '../mechanics/battery-service.js?v=service-1'

const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z)
const ease=t=>t*t*(3-2*t)
const toolIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="m15 4 5 5-9 9-5-5zM6 13l-4 4 5 5 4-4M14 5l5 5"/></svg>'
const cellIcon='<svg viewBox="0 0 32 20"><rect x="2" y="3" width="25" height="14" rx="3" fill="#687a83"/><path d="M27 7h3v6h-3M20 3v14" fill="#d2af62"/><path d="M6 10h6M22 8v4M20 10h4" stroke="white"/></svg>'
const screwIcon='<svg viewBox="0 0 32 20"><path d="M3 5h8v10H3zM11 8h17l3 2-3 2H11z" fill="#a5a9ae"/><path d="m14 7 3 6m2-6 3 6m2-6 3 6" stroke="#525961"/></svg>'
const icons={cell:cellIcon,screw:screwIcon,lid:'<svg viewBox="0 0 32 20"><rect x="2" y="3" width="28" height="14" rx="3" fill="#697178"/><path d="M8 7h16M8 10h16M8 13h16" stroke="#343a40"/></svg>',tray:'<svg viewBox="0 0 32 20"><path d="M2 4h28l-3 12H5z" fill="#6f767d"/><path d="M11 5v10M21 5v10" stroke="#343a40"/></svg>'}
function mesh(g,m,x=0,y=0,z=0){const o=new THREE.Mesh(g,m);o.position.set(x,y,z);return o}
function cellMesh(){
 const g=new THREE.Group(),shell=new THREE.MeshStandardMaterial({color:0x536d78,roughness:.43}),metal=new THREE.MeshStandardMaterial({color:0xc2c5c6,metalness:.7,roughness:.32}),band=new THREE.MeshStandardMaterial({color:0xcba65b,metalness:.35,roughness:.46})
 for(const [radius,height,x,m] of [[17.5,118,0,shell],[17.55,18,49,band],[17,2,-60,metal],[17,2,60,metal],[5,4,63,metal]]){
  const o=mesh(new THREE.CylinderGeometry(radius,radius,height,32),m,x);o.rotation.z=-Math.PI/2;g.add(o)
 }
 return g
}
function screwdriverMesh(){
 const g=new THREE.Group(),steel=new THREE.MeshStandardMaterial({color:0xbfc6ce,metalness:.8,roughness:.25}),handle=new THREE.MeshStandardMaterial({color:0xd9a82d,roughness:.5}),rubber=new THREE.MeshStandardMaterial({color:0x283038,roughness:.7})
 g.add(mesh(new THREE.CylinderGeometry(2.4,2.4,65,16),steel,0,34))
 g.add(mesh(new THREE.CylinderGeometry(10,12,44,24),handle,0,87))
 g.add(mesh(new THREE.CylinderGeometry(11,11,26,24),rubber,0,87))
 const tip=mesh(new THREE.ConeGeometry(3,5,4),steel,0,0);tip.rotation.x=Math.PI;g.add(tip)
 return g
}
function disposeTree(root,materials=false){
 const geometries=new Set(),mats=new Set()
 root.traverse(o=>{if(o.geometry)geometries.add(o.geometry);if(materials&&o.material)for(const m of Array.isArray(o.material)?o.material:[o.material])mats.add(m)})
 for(const g of geometries)g.dispose();for(const m of mats)m.dispose()
}

export async function openBatteryService({part,catalogPart,language,signal,environment='studio',onFinish}){
 const ru=language==='ru',tr=(a,b)=>ru?a:b
 let state=startService(part),busy=true,closed=false,tool=false,selected=null,polarity=1,flipped=false,frame=0,drag=null,soundContext
 const dialog=document.createElement('dialog');dialog.className='bricklab-service'
 dialog.innerHTML=`<header class="service-header"><div><strong>BrickLab · Service Mode</strong><small>85825 · Powered Up 2 Port · 3D assets: Poly Haven / Innerscene</small></div><span data-progress></span><button type="button" data-cancel>${tr('Отмена','Cancel')} ×</button></header>
 <aside class="service-inventory"><h3>${tr('Инвентарь','Inventory')}</h3><small>${tr('Перетащи компонент на место или выбери его и нажми на подсвеченную точку.','Drag a component into place or select it and click its highlighted target.')}</small><div data-inventory></div><button data-polarity type="button"></button><button data-flip type="button" hidden>${tr('Перевернуть держатель','Flip holder')}</button><div data-cells class="service-cells"></div></aside>
 <div class="service-stage"><div data-viewport class="service-viewport"></div><div class="service-instruction"><span data-message role="status">${tr('Загрузка компонентов…','Loading components…')}</span></div><footer><button data-finish type="button" disabled>${tr('Завершить обслуживание','Finish service')}</button><div class="service-tools"><button data-hand type="button" aria-pressed="true">✋ <span>${tr('Рука','Hand')}</span></button><button data-tool type="button" aria-pressed="false">${toolIcon}<span>${tr('Отвёртка','Screwdriver')}</span></button></div><small>${tr('ЛКМ — действие · ПКМ — вращение · колесо — масштаб','Left click — action · Right drag — orbit · Wheel — zoom')}</small></footer></div>`
 const el=n=>dialog.querySelector('[data-'+n+']')
 document.body.append(dialog);dialog.showModal()
 const local=new AbortController(),on=(node,event,fn)=>node.addEventListener(event,fn,{signal:local.signal})
 let renderer,controls,observer,workbench,world,cam,resolveAnimation
 const serviceAssets=[],assetVisuals=[]
 const releaseAssets=()=>{for(const visual of assetVisuals)visual.removeFromParent();for(const source of serviceAssets)disposeWorkbenchAsset(source);assetVisuals.length=0;serviceAssets.length=0}
 const objects=new Map(),slots=[],guides=[],batteries=[],animated=new THREE.Group()
 const close=()=>{if(closed)return;closed=true;local.abort();signal?.removeEventListener('abort',close);cancelAnimationFrame(frame);resolveAnimation?.();observer?.disconnect();controls?.dispose();releaseAssets();if(world){if(workbench){world.remove(workbench.group);workbench.dispose()};for(const o of objects.values()){o.userData.finish?.dispose();disposeTree(o)};disposeTree(animated,true);for(const g of guides)disposeTree(g,true);for(const g of slots)disposeTree(g,true);for(const g of batteries)disposeTree(g,true)}renderer?.dispose();soundContext?.close().catch(()=>{});dialog.close();dialog.remove()}
 signal?.addEventListener('abort',close,{once:true});on(dialog,'cancel',e=>{e.preventDefault();close()});on(el('cancel'),'click',close)
 if(signal?.aborted){close();return}
 try{
 const components=await loadServiceComponents(catalogPart)
 if(closed){for(const c of components)for(const g of c.model.meshes)g.dispose();return}
 world=new THREE.Scene();world.background=new THREE.Color('#161b22')
 cam=new THREE.PerspectiveCamera(42,1,1,14000);cam.position.set(350,isRoomEnvironment(environment)?220:390,490)
 renderer=new THREE.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(1.6,window.devicePixelRatio||1));renderer.outputColorSpace=THREE.SRGBColorSpace
 const host=el('viewport');host.append(renderer.domElement)
 controls=new OrbitControls(cam,renderer.domElement);controls.target.set(40,40,0);controls.mouseButtons={LEFT:null,MIDDLE:THREE.MOUSE.PAN,RIGHT:THREE.MOUSE.ROTATE};controls.minDistance=95;controls.maxDistance=isRoomEnvironment(environment)?8500:1400;controls.update()
 observer=new ResizeObserver(()=>{const w=host.clientWidth,h=host.clientHeight;if(!w||!h)return;renderer.setSize(w,h,false);cam.aspect=w/h;cam.updateProjectionMatrix();draw()});observer.observe(host)
 world.add(new THREE.HemisphereLight(0xfff1de,0x535e73,2.2))
 for(const [x,y,z,p] of [[220,360,200,2.6],[-160,180,-260,1.3]]){const light=new THREE.DirectionalLight(0xfff3e5,p);light.position.set(x,y,z);world.add(light)}
 const root=new THREE.Group();world.add(root,animated)
 const bounds=new THREE.Box3()
 for(const c of components){
  const o=partMesh(c.model,part.color??'#343a42');o.position.fromArray(c.position);o.userData.service=c;o.userData.pick=c.id;objects.set(c.id,o);root.add(o)
  bounds.union(c.model.bounds.clone().translate(o.position))
 }
 root.position.y=-bounds.min.y+2
 if(isRoomEnvironment(environment)){workbench=createWorkbench({environment,onBackgroundReady:()=>{if(!closed){world.background=workbench.sky;draw()}}});world.add(workbench.group);world.background=workbench.sky;world.fog=null}
 else{const grid=new THREE.GridHelper(900,45,0x4a5261,0x303743);world.add(grid);guides.push(grid)}
 const tray=objects.get('tray-0'),lid=objects.get('lid-0'),trayBase=tray.position.clone(),lidBase=lid.position.clone()
 const trayBox=tray.userData.service.model.bounds
 // AA dimensions in LDU; the simplified LDraw holder has two banks of
 // three cells across X, with their long axes along Z. Expose both sides with an explicit tray flip control.
 const bankY=[trayBox.max.y-18,trayBox.min.y+18],midZ=(trayBox.min.z+trayBox.max.z)/2,midX=(trayBox.min.x+trayBox.max.x)/2
 const trayOut=trayBase.clone().add(V(185,Math.max(0, -trayBox.min.y-trayBase.y+8-root.position.y),0))
 const slotMat=new THREE.MeshBasicMaterial({color:0x62b58c,transparent:true,opacity:.18,depthWrite:false})
 for(let i=0;i<6;i++){
  const alongX=trayBox.max.x-trayBox.min.x>=trayBox.max.z-trayBox.min.z
  const pitch=Math.max(35,Math.min(38,((alongX?trayBox.max.z-trayBox.min.z:trayBox.max.x-trayBox.min.x)-35)/2))
  const p=V(midX+(alongX?0:(i%3-1)*pitch),bankY[Math.floor(i/3)],midZ+(alongX?(i%3-1)*pitch:0))
  const battery=cellMesh();battery.position.copy(p);battery.rotation.y=(alongX?0:-Math.PI/2)+(i%2?Math.PI:0);battery.userData.pick='cell-'+i;tray.add(battery);batteries.push(battery)
  const slot=mesh(new THREE.BoxGeometry(alongX?130:35,35,alongX?35:130),slotMat.clone());slot.position.copy(p);slot.userData.pick='slot-'+i;tray.add(slot);slots.push(slot)
 }
 for(let i=0;i<4;i++){const o=objects.get('screw-'+i),g=mesh(new THREE.CylinderGeometry(7,7,2,24),new THREE.MeshBasicMaterial({color:0x77ca9d,transparent:true,opacity:.55}));g.position.copy(o.position).add(V(0,3,0));g.userData.pick='hole-'+i;root.add(g);guides.push(g)}
 slotMat.dispose()
 const screwdriver=screwdriverMesh();screwdriver.visible=false;animated.add(screwdriver)
 // Imported visuals leave the interactive roots, slot coordinates, and animations unchanged.
 function replaceVisual(root,visual){disposeTree(root,true);root.clear();root.add(visual);assetVisuals.push(visual)}
 loadWorkbenchAsset('aa-battery.glb').then(source=>{
  if(closed){disposeWorkbenchAsset(source);return}
  try{const visual=prepareBattery(source);serviceAssets.push(source);for(const battery of batteries)replaceVisual(battery,visual.clone(true));draw()}
  catch(error){if(!serviceAssets.includes(source))disposeWorkbenchAsset(source);console.warn('BrickLab AA asset fallback',error)}
 }).catch(error=>{if(!closed)console.warn('BrickLab AA asset fallback',error)})
 loadWorkbenchAsset('screwdrivers_02/model.gltf').then(source=>{
  if(closed){disposeWorkbenchAsset(source);return}
  try{const visual=prepareScrewdriver(source);if(!visual)throw Error('Phillips screwdriver could not be isolated confidently');serviceAssets.push(source);replaceVisual(screwdriver,visual);draw()}
  catch(error){if(!serviceAssets.includes(source))disposeWorkbenchAsset(source);console.warn('BrickLab screwdriver asset fallback',error)}
 }).catch(error=>{if(!closed)console.warn('BrickLab screwdriver asset fallback',error)})
 const ray=new THREE.Raycaster(),pointer=new THREE.Vector2()
 function draw(){if(!closed)renderer.render(world,cam)}
 controls.addEventListener('change',draw)
 function screenPoint(clientX,clientY,anchor){
  const r=renderer.domElement.getBoundingClientRect();pointer.set((clientX-r.left)/r.width*2-1,-(clientY-r.top)/r.height*2+1);ray.setFromCamera(pointer,cam)
  const plane=new THREE.Plane().setFromNormalAndCoplanarPoint(cam.getWorldDirection(V()),anchor)
  return ray.ray.intersectPlane(plane,V())??anchor.clone()
 }
 function destination(node,anchor){
  const r=node.getBoundingClientRect();return screenPoint(r.x+r.width/2,r.y+r.height/2,anchor)
 }
 function pick(event){
  const r=renderer.domElement.getBoundingClientRect();pointer.set((event.clientX-r.left)/r.width*2-1,-(event.clientY-r.top)/r.height*2+1);ray.setFromCamera(pointer,cam)
  const candidates=[...objects.values(),...guides.filter(g=>g.userData.pick)].filter(o=>o.visible)
  for(const hit of ray.intersectObjects(candidates,true)){
   let o=hit.object,visible=true,id
   while(o){if(!o.visible){visible=false;break}if(o.userData.pick&&!id)id=o.userData.pick;o=o.parent}
   if(visible&&id)return id
  }
  return null
 }
 function sound(f=180){try{soundContext??=new AudioContext();if(soundContext.state==='suspended')soundContext.resume();const o=soundContext.createOscillator(),g=soundContext.createGain(),now=soundContext.currentTime;o.type='triangle';o.frequency.setValueAtTime(f,now);o.frequency.exponentialRampToValueAtTime(f*.55,now+.09);g.gain.setValueAtTime(.035,now);g.gain.exponentialRampToValueAtTime(.0001,now+.1);o.connect(g);g.connect(soundContext.destination);o.start();o.stop(now+.11)}catch{}}
 function tween(duration,fn){return new Promise(resolve=>{if(closed){resolve();return}resolveAnimation=resolve;let start;function tick(t){if(closed){resolve();return}start??=t;const k=Math.min(1,(t-start)/duration);fn(ease(k),k);draw();if(k<1)frame=requestAnimationFrame(tick);else {resolveAnimation=null;resolve()}}frame=requestAnimationFrame(tick)})}
 const pos=(o,p,duration=380)=>{const a=o.position.clone();return tween(duration,t=>o.position.copy(a).lerp(p,t))}
 function message(a,b){el('message').textContent=tr(a,b)}
 function inventoryButton(type,index,label,available=true){
  const button=document.createElement('button');button.type='button';button.className='service-item';button.dataset.item=type+'-'+index;button.draggable=available&&!busy;button.disabled=!available||busy
  button.innerHTML=(icons[type]??'')+'<span>'+label+'</span>';button.setAttribute('aria-pressed',String(selected===button.dataset.item))
  button.onclick=()=>{selected=button.dataset.item;tool=type==='screw';render()}
  button.ondragstart=e=>{selected=button.dataset.item;e.dataTransfer.setData('text/plain',selected);e.dataTransfer.effectAllowed='move'}
  return button
 }
 function render(){
  if(closed)return
  const n=state.screws.filter(Boolean).length,count=state.cells.filter(Boolean).length
  for(let i=0;i<2;i++){const o=objects.get('switch-'+i);o.position.fromArray(o.userData.service.position);o.position.z+=state.switches[i]*4*(i?-1:1)}
  el('progress').textContent=tr('Винты: ','Screws: ')+n+'/4 · AA '+count+'/6 · '+batteryVoltage({electric:{cells:state.cells}}).toFixed(1)+' V'
  const inventory=el('inventory');inventory.replaceChildren(inventoryButton('cell',0,tr('Новая батарейка AA','New AA cell')+' ×'+(6-count),count<6),
   ...state.screws.flatMap((v,i)=>v?[]:[inventoryButton('screw',i,tr('Винт ','Screw ')+(i+1))]),
   ...(!state.lid?[inventoryButton('lid',0,tr('Крышка','Lid'))]:[]),
   ...(!state.tray?[inventoryButton('tray',0,tr('Держатель','Holder'))]:[]))
  el('polarity').textContent=tr('Полярность: ','Polarity: ')+(polarity>0?'+ →':'← +');el('polarity').disabled=busy||state.tray
  el('flip').hidden=state.tray;el('flip').disabled=busy
  el('tool').setAttribute('aria-pressed',String(tool));el('hand').setAttribute('aria-pressed',String(!tool))
  el('tool').disabled=el('hand').disabled=busy
  el('finish').disabled=busy||!serviceComplete(state)
  for(let i=0;i<4;i++){objects.get('screw-'+i).visible=state.screws[i];guides.find(g=>g.userData.pick==='hole-'+i).visible=!state.screws[i]&&state.lid}
  lid.visible=state.lid;tray.visible=true
  for(let i=0;i<6;i++){batteries[i].visible=!!state.cells[i]&&(!state.tray||!state.lid);slots[i].visible=!state.tray&&!state.cells[i]&&Math.floor(i/3)===(flipped?1:0)}
  const cellControls=el('cells');cellControls.replaceChildren()
  if(!state.tray)for(let i=0;i<6;i++){
   const b=document.createElement('button');b.type='button';b.disabled=busy||Math.floor(i/3)!==(flipped?1:0);b.textContent=(i+1)+' · '+(state.cells[i]?tr('Извлечь','Remove'):tr('Вставить','Insert'))+' '+(i%2?'−':'+');b.onclick=()=>perform({type:state.cells[i]?'removeCell':'insertCell',index:i,polarity,charge:100});cellControls.append(b)
  }
  draw()
 }
 function actionHint(){
  if(state.screws.some(Boolean)&&state.lid)message('Выбери отвёртку и нажми на винт.','Choose the screwdriver and click a screw.')
  else if(state.lid)message('Перетащи крышку в инвентарь.','Drag the lid to inventory.')
  else if(state.tray)message('Извлеки держатель батареек.','Remove the battery holder.')
  else message('Вставь батарейки, переворачивая держатель; затем собери блок.','Insert batteries, flip the holder and reassemble.')
 }
 async function perform(action){
  if(busy||closed)return
  if((action.type==='insertCell'||action.type==='removeCell')&&Math.floor(action.index/3)!==(flipped?1:0))return
  const next=serviceAction(state,action)
  if(!next){message('Действие пока недоступно: проверь инструмент, порядок сборки и полярность.','Action unavailable: check tool, assembly order and polarity.');return}
  busy=true;render()
  const i=action.index
  try{
   if(action.type==='unscrew'||action.type==='screw'){
    const o=objects.get('screw-'+i),base=V(...o.userData.service.position),worldBase=root.localToWorld(base.clone())
    const remove=action.type==='unscrew',inv=destination(el('inventory'),worldBase),home=destination(el('tool'),worldBase)
    screwdriver.visible=true;screwdriver.position.copy(home);screwdriver.rotation.y=0
    if(!remove){o.visible=true;o.position.copy(root.worldToLocal(inv.clone()));await pos(o,base.clone().add(V(0,12,0)),350)}
    await pos(screwdriver,worldBase.clone().add(V(0,remove?1:13,0)),320)
    const start=o.position.clone();await tween(850,(t,k)=>{o.position.copy(start).add(V(0,(remove?12:-12)*t,0));o.rotation.y=(remove?-1:1)*Math.PI*6*t;screwdriver.position.copy(worldBase).add(V(0,(remove?1:13)+(remove?12:-12)*t,0));screwdriver.rotation.y=(remove?-1:1)*Math.PI*6*t;if(Math.floor(k*12)!==Math.floor((k-.02)*12)&&k<1)sound(120)})
    if(remove){const a=o.position.clone(),b=screwdriver.position.clone(),target=root.worldToLocal(inv.clone());await tween(320,t=>{o.position.copy(a).lerp(target,t);screwdriver.position.copy(b).lerp(home,t)});o.visible=false}
    else await pos(screwdriver,home,320)
    o.position.copy(base);o.rotation.set(0,0,0);screwdriver.visible=false;sound(290)
   }else if(action.type==='removeLid'||action.type==='installLid'){
    const remove=action.type==='removeLid',home=root.localToWorld(lidBase.clone()),inv=root.worldToLocal(destination(el('inventory'),home)),raised=lidBase.clone().add(V(0,35,0))
    lid.visible=true;if(!remove)lid.position.copy(inv)
    await pos(lid,raised);await pos(lid,remove?inv:lidBase);lid.visible=!remove;lid.position.copy(lidBase);sound(270)
   }else if(action.type==='removeTray'||action.type==='installTray'){
    const remove=action.type==='removeTray';if(!remove&&flipped){await tween(400,t=>tray.rotation.x=Math.PI*(1-t));flipped=false}
    const raised=trayBase.clone().add(V(0,100,0)),outRaised=trayOut.clone().add(V(0,100,0))
    await pos(tray,remove?raised:outRaised);await pos(tray,remove?outRaised:raised);await pos(tray,remove?trayOut:trayBase);sound(230)
   }else if(action.type==='switch'){
    const o=objects.get('switch-'+i),target=V(...o.userData.service.position);target.z+=action.value*4*(i?-1:1);await pos(o,target,160);sound(270)
   }else if(action.type==='insertCell'||action.type==='removeCell'){
    const o=batteries[i],base=slots[i].position.clone(),remove=action.type==='removeCell',anchor=tray.localToWorld(base.clone()),inv=tray.worldToLocal(destination(el('inventory'),anchor))
    const above=base.clone().add(V(0,flipped?-40:40,0));o.visible=true
    if(!remove)o.position.copy(inv)
    await pos(o,above,260);await pos(o,remove?inv:base,260);o.position.copy(base);o.visible=!remove;sound(340)
   }
   if(closed)return
   state=next;selected=null;actionHint()
  }finally{busy=false;render()}
 }
 function activate(id){
  if(!id||busy)return
  const [type,raw]=id.split('-'),index=Number(raw)
  if(type==='switch')return perform({type:'switch',index,value:state.switches[index]===1?-1:state.switches[index]+1})
  if(type==='screw')return perform({type:'unscrew',index,tool:tool?'screwdriver':'hand'})
  if(type==='hole')return perform({type:'screw',index,tool:tool?'screwdriver':'hand'})
  if(type==='housing'&&selected==='tray-0')return perform({type:'installTray'})
  if((type==='housing'||type==='tray')&&selected==='lid-0')return perform({type:'installLid'})
  if(type==='lid')return perform({type:'removeLid'})
  if(type==='tray')return perform({type:'removeTray'})
  if(type==='cell'&&Math.floor(index/3)===(flipped?1:0))return perform({type:'removeCell',index})
  if(type==='slot'&&selected?.startsWith('cell'))return perform({type:'insertCell',index,polarity,charge:100})
 }
 const canvas=renderer.domElement
 on(canvas,'pointerdown',e=>{if(e.button===0&&!busy){drag={id:pick(e),x:e.clientX,y:e.clientY};canvas.setPointerCapture?.(e.pointerId)}})
 on(canvas,'pointerup',e=>{if(!drag)return;const d=drag;drag=null;const distance=Math.hypot(e.clientX-d.x,e.clientY-d.y);if(distance<7||['lid-0','tray-0'].includes(d.id)||d.id?.startsWith('cell-'))activate(d.id)})
 on(canvas,'pointercancel',()=>drag=null)
 on(canvas,'dragover',e=>{e.preventDefault();e.dataTransfer.dropEffect='move'})
 on(canvas,'drop',e=>{e.preventDefault();const item=e.dataTransfer.getData('text/plain'),target=pick(e);if(!item||busy)return;selected=item
  if(item==='lid-0'&&(target==='housing-0'||target==='tray-0'))perform({type:'installLid'})
  else if(item==='tray-0'&&target==='housing-0')perform({type:'installTray'})
  else if(item.startsWith('screw-')&&target==='hole-'+item.split('-')[1])perform({type:'screw',index:Number(target.split('-')[1]),tool:'screwdriver'})
  else activate(target)})
 on(el('tool'),'click',()=>{tool=true;selected=null;render()})
 on(el('hand'),'click',()=>{tool=false;selected=null;render()})
 on(el('polarity'),'click',()=>{polarity*=-1;render()})
 on(el('flip'),'click',async()=>{if(busy||state.tray)return;busy=true;render();const start=tray.rotation.x,target=flipped?0:Math.PI;await tween(450,t=>tray.rotation.x=start+(target-start)*t);flipped=!flipped;busy=false;render()})
 on(el('finish'),'click',()=>{const electric=finishService(part,state);if(!busy&&electric){const accepted=onFinish(electric);if(accepted!==false)close();else message('Сборка изменилась: отмените обслуживание и откройте его снова.','The build changed: cancel service and reopen it.')}})
 // Inventory items can also be installed with a keyboard-accessible double click.
 on(el('inventory'),'dblclick',e=>{const item=e.target.closest('[data-item]')?.dataset.item;if(item==='lid-0')perform({type:'installLid'});if(item==='tray-0')perform({type:'installTray'})})
 busy=false;actionHint();render()
 }catch(error){if(!closed){busy=false;el('message').textContent=tr('Не удалось загрузить компоненты: ','Could not load service components: ')+error.message;el('finish').disabled=true}}
}
