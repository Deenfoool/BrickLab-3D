import {normalizeShot,presets,autoShots,sampleShot} from './director.js'
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v))
export function mountDirectorControls({controls,timeline,doc,nodes,read,change,seek,time,shots,completion,save,load,chooseMusic,mechanismOptions,hasMusic=()=>false,tr,status}){
 const d=controls.ownerDocument
 const el=(tag,cls,label)=>{const n=d.createElement(tag);if(cls)n.className=cls;if(label!==undefined)n.textContent=label;return n}
 const button=(label,fn)=>{const b=el('button','ts-btn',label);b.type='button';b.onclick=fn;return b}
 const section=(name)=>{const s=el('section','ts-inspector-section');s.append(el('h3',null,name));controls.append(s);return s}
 const label=(parent,name,input)=>{const l=el('label','ts-field');l.append(el('span',null,name),input);parent.append(l);return input}
 const select=(parent,name,options,onChange)=>{const s=el('select');for(const [v,t] of options)s.append(new Option(t,v));s.onchange=()=>onChange(s.value);return label(parent,name,s)}
 const number=(parent,name,min,max,step,onChange)=>{const n=el('input');n.type='number';n.min=min;n.max=max;n.step=step;n.onchange=()=>{if(n.value!==''&&Number.isFinite(n.valueAsNumber))onChange(clamp(n.valueAsNumber,min,max));refresh()};return label(parent,name,n)}
 const text=(parent,name,onChange)=>{const n=el('input');n.maxLength=120;n.onchange=()=>onChange(n.value);return label(parent,name,n)}
 const check=(parent,name,onChange)=>{const n=el('input');n.type='checkbox';n.onchange=()=>onChange(n.checked);return label(parent,name,n)}
 const settings=section(tr('01 · Сценарий','01 · Scenario')), camera=section(tr('02 · Камера и свет','02 · Camera and light')), order=section(tr('03 · Сборка','03 · Assembly')), finish=section(tr('04 · Финал и оформление','04 · Finale and overlays')), exportSettings=section(tr('05 · Экспорт и звук','05 · Export and audio'))
 const nodeOptions=nodes.map(n=>[n.id,n.name+' · '+n.ids.length]),targets=new Set(nodes.map(n=>n.id))
 let selected=0,locked=false
 const update=patch=>{change({...read(),...patch});refresh()}
 const duration=number(settings,tr('Длительность, с','Duration, s'),15,120,1,v=>{const s=read(),ratio=v/s.duration;update({duration:v,hold:Math.min(v*.4,s.hold*ratio),keyframes:s.keyframes.map(k=>({...k,time:k.time*ratio}))})})
 const hold=number(settings,tr('Финальный план, с','Final hold, s'),0,48,.5,v=>update({hold:v}))
 const preset=select(settings,tr('Стиль','Preset'),[['cinematic','Cinematic'],['engineering','Engineering'],['social','Social Media'],['showcase','Showcase']],()=>{})
 settings.append(button(tr('Автоматическая режиссура','Auto direction'),()=>{const s=read(),p=presets[preset.value];update({entry:p.entry,overlay:p.overlay,keyframes:autoShots(nodes,completion(),s.duration,preset.value)});selected=0;refresh()}))
 const mode=select(settings,tr('Управление','Direction mode'),[['director',tr('Режиссёрский','Director')],['fixed',tr('Один кадр','Fixed shot')],['orbit',tr('Плавный облёт','Orbit')]],v=>{if(v==='director')return;update({keyframes:[{time:0,...normalizeShot(read().keyframes[0],targets),target:'all',orbit:v==='orbit'?120:0,untilBuilt:false}]});selected=0;refresh()})
 const storage=el('div','ts-button-row');storage.append(button(tr('Сохранить','Save'),()=>{try{save();status(tr('Сценарий сохранён в этом браузере','Scenario saved in this browser'))}catch(e){status(e.message)}}),button(tr('Скачать JSON','Export JSON'),()=>{const blob=new Blob([JSON.stringify(read(),null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=el('a');a.href=url;a.download='bricklab-scenario.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}))
 const importInput=el('input');importInput.type='file';importInput.accept='.json';importInput.hidden=true;importInput.onchange=async()=>{const file=importInput.files[0];importInput.value='';if(!file)return;try{if(file.size>500000)throw Error('Scenario too large');const v=JSON.parse(await file.text());if(v.version!==1)throw Error('Unsupported scenario');load(v);selected=0;refresh()}catch(e){status(e.message)}}
 storage.append(button(tr('Загрузить JSON','Import JSON'),()=>importInput.click()),importInput);settings.append(storage)
 const frames=el('div','ts-keyframes');camera.append(frames)
 const actions=el('div','ts-button-row')
 function editFrame(patch){const s=read(),old=s.keyframes[selected];if(!old)return;const next={...old,...patch};const list=s.keyframes.filter((k,i)=>i===selected||k.time!==next.time).map(k=>k===old?next:k);update({keyframes:list});selected=read().keyframes.findIndex(k=>Math.abs(k.time-next.time)<1e-8);if(selected<0)selected=0;refresh();seek(shots()[selected]?.time??next.time)}
 function addFrame(){const s=read(),at=Math.round(time()*100)/100,existing=s.keyframes.findIndex(k=>k.time===at);if(existing>=0){selected=existing;refresh();return}if(s.keyframes.length>=100){status(tr('Не более 100 ключей','Maximum 100 keyframes'));return}const sampled=sampleShot(at,shots()),current={...normalizeShot({...sampled,target:sampled.blend<.5?sampled.from.target:sampled.to.target},targets),orbit:0};update({keyframes:[...s.keyframes,{...current,time:at,untilBuilt:false}]});selected=read().keyframes.findIndex(k=>k.time===at);refresh()}
 actions.append(button(tr('+ Ключ в позиции','+ Key at playhead'),addFrame),button(tr('Удалить','Delete'),()=>{if(selected===0)return;update({keyframes:read().keyframes.filter((_,i)=>i!==selected)});selected=Math.max(0,selected-1);refresh()}));camera.append(actions)
 const nominal=number(camera,tr('Время ключа, с','Key time, s'),0,120,.05,v=>{if(selected!==0)editFrame({time:Math.min(read().duration,v)})})
 const target=select(camera,tr('Узел / точка фокуса','Focus target'),nodeOptions,v=>editFrame({target:v}))
 const until=check(camera,tr('Ждать завершения узла','Hold until node built'),v=>editFrame({untilBuilt:v}))
 const transition=select(camera,tr('Переход','Transition'),[['smooth',tr('Плавный','Smooth')],['linear',tr('Линейный','Linear')],['cut',tr('Склейка','Cut')]],v=>editFrame({transition:v}))
 const fields={}
 for(const [key,name,min,max,step] of [['azimuth',tr('Азимут, °','Azimuth, °'),-720,720,1],['elevation',tr('Высота, °','Elevation, °'),-10,85,1],['zoom',tr('Приближение','Zoom'),.35,4,.05],['fov','FOV, °',18,80,1],['orbit',tr('Пролёт за кадр, °','Orbit sweep, °'),-360,360,1],['light',tr('Интенсивность света','Light intensity'),.05,3,.05],['warmth',tr('Теплота света','Light warmth'),-1,1,.05],['depth',tr('Глубина резкости','Depth of field'),0,1,.05],['panX',tr('Смещение X','Target X'),-2,2,.05],['panY',tr('Смещение Y','Target Y'),-2,2,.05],['panZ',tr('Смещение Z','Target Z'),-2,2,.05]])fields[key]=number(camera,name,min,max,step,v=>editFrame({[key]:v}))
 const orderSelect=select(order,tr('Добавить узел в начало','Prioritize node'),nodeOptions.filter(([id])=>id!=='all'),()=>{})
 order.append(button(tr('+ Приоритет сборки','+ Assembly priority'),()=>{const id=orderSelect.value;if(id)update({order:[...read().order.filter(v=>v!==id),id]})}))
 const orderList=el('div','ts-keyframes');order.append(orderList)
 const entry=select(order,tr('Появление деталей','Part entry'),[['rise',tr('Сверху','From above')],['side',tr('Сбоку','From side')],['radial',tr('Из центра наружу','Radial')],['none',tr('Мгновенно','Instant')]],v=>update({entry:v}))
 const speedProgress=number(order,tr('Готовность на позиции, %','Build progress at playhead, %'),0,100,1,()=>{})
 order.append(button(tr('+ Ключ скорости','+ Speed key'),()=>{const s=read(),build=s.duration-s.hold,at=clamp(time()/Math.max(.001,build-.35),.001,.999);update({speed:[...s.speed.filter(k=>Math.abs(k.time-at)>.00001),{time:at,progress:clamp(speedProgress.valueAsNumber/100||0,0,1)}]})}),button(tr('Сброс скорости','Reset speed curve'),()=>update({speed:[]})))
 const speedList=el('div','ts-keyframes');order.append(speedList)
 const title=text(finish,tr('Название','Title'),v=>update({title:v})),subtitle=text(finish,tr('Подпись / автор','Subtitle / author'),v=>update({subtitle:v})),overlay=check(finish,tr('Счётчик и титры','Counter and titles'),v=>update({overlay:v})),watermark=check(finish,tr('Логотип BrickLab','BrickLab watermark'),v=>update({watermark:v}))
 const mechanism=select(finish,tr('Механизм в финале','Final mechanism'),[['',tr('Без движения','No motion')],...mechanismOptions],v=>update({mechanism:v||null})),turns=number(finish,tr('Обороты','Turns'),-5,5,.25,v=>update({mechanismTurns:v}))
 const aspect=select(exportSettings,tr('Кадр','Aspect'),[['9:16','9:16 · TikTok'],['16:9','16:9 · YouTube'],['1:1','1:1']],v=>update({aspect:v})),resolution=select(exportSettings,tr('Разрешение','Resolution'),[[720,'720'],[1080,'1080'],[1440,'1440'],[2160,'2160']],v=>update({resolution:Number(v)})),fps=select(exportSettings,'FPS',[[24,'24'],[30,'30'],[60,'60']],v=>update({fps:Number(v)})),bitrate=number(exportSettings,tr('Битрейт, Мбит/с','Bitrate, Mbps'),2,30,1,v=>update({bitrate:v})),background=select(exportSettings,tr('Окружение','Environment'),[['table',tr('Мастерская','Workbench')],['dark',tr('Студия','Studio')]],v=>update({background:v}))
 const music=el('input');music.type='file';music.accept='audio/*';music.onchange=()=>{const file=music.files[0];if(file)chooseMusic(file)};label(exportSettings,tr('Своя музыка (локально)','Your audio (local)'),music)
 exportSettings.append(button(tr('Удалить музыку','Remove music'),()=>{music.value='';chooseMusic(null)}))
 const volume=number(exportSettings,tr('Громкость музыки','Music volume'),0,1,.05,v=>update({musicVolume:v})),clicks=check(exportSettings,tr('Щелчки сборки','Assembly clicks'),v=>update({clicks:v}))
 const tracks=el('div','ts-tracks'),clock=el('span','ts-clock'),ruler=el('input','ts-ruler');ruler.type='range';ruler.min=0;ruler.step='.01';ruler.oninput=()=>seek(Number(ruler.value))
 timeline.append(clock,ruler,tracks)
 function lane(name,items){const row=el('div','ts-lane'),track=el('div','ts-track');row.append(el('span',null,name),track)
  for(const item of items){const b=button(item.label,()=>{if(locked)return;if(item.index!==undefined){selected=item.index;refresh()}seek(item.time)});b.classList.add('ts-marker');b.style.left=Math.min(98,item.time/read().duration*100)+'%';if(item.length)b.style.width=Math.max(1,item.length/read().duration*100)+'%';b.title=item.title??item.label;track.append(b)}tracks.append(row)}
 function renderTimeline(){const s=read(),resolved=shots();tracks.replaceChildren();lane(tr('Сборка','Assembly'),nodes.filter(n=>n.id!=='all').slice(0,40).map(n=>({time:completion().get(n.id)??0,label:n.name})));lane(tr('Камера','Camera'),resolved.map((k,i)=>({time:k.time,index:i,label:nodes.find(n=>n.id===k.target)?.name??'All',title:'Key '+(i+1)+' · '+k.time.toFixed(2)+'s',length:Math.max(0,k.end-k.time)})));lane(tr('Зум / FOV','Zoom / FOV'),resolved.map((k,i)=>({time:k.time,index:i,label:k.zoom.toFixed(2)+'× / '+k.fov+'°'})));lane(tr('Свет','Light'),resolved.map((k,i)=>({time:k.time,index:i,label:k.light.toFixed(2)+'×'})));lane(tr('Скорость','Speed'),s.speed.map(k=>({time:k.time*Math.max(.001,s.duration-s.hold-.35),label:Math.round(k.progress*100)+'%'})));lane(tr('Финал','Finale'),[{time:s.duration-s.hold,label:s.mechanism?tr('Механизм','Mechanism'):tr('Готовая модель','Final model'),length:s.hold}]);lane(tr('Звук','Audio'),[...(s.clicks?[{time:0,label:tr('Щелчки','Clicks'),length:s.duration-s.hold}]:[]),...(hasMusic()?[{time:0,label:tr('Музыка','Music'),length:s.duration}]:[])]);ruler.max=s.duration}
 function refresh(){
  const s=read();selected=Math.min(selected,s.keyframes.length-1);const k=s.keyframes[selected]
  for(const [input,value] of [[duration,s.duration],[hold,s.hold],[nominal,k.time],[target,k.target],[transition,k.transition],[entry,s.entry],[title,s.title],[subtitle,s.subtitle],[mechanism,s.mechanism??''],[turns,s.mechanismTurns],[aspect,s.aspect],[resolution,s.resolution],[fps,s.fps],[bitrate,s.bitrate],[background,s.background],[volume,s.musicVolume]])input.value=String(value)
  for(const [input,value] of [[until,k.untilBuilt],[overlay,s.overlay],[watermark,s.watermark],[clicks,s.clicks]])input.checked=Boolean(value)
  for(const [key,input] of Object.entries(fields))input.value=k[key]
  nominal.disabled=locked||selected===0
  frames.replaceChildren();s.keyframes.forEach((v,i)=>{const actual=shots()[i]?.time??v.time,b=button(v.time.toFixed(2)+'s'+(actual>v.time+.01?' → '+actual.toFixed(2)+'s':'')+' · '+(nodes.find(n=>n.id===v.target)?.name??'All'),()=>{selected=i;refresh();seek(actual)});b.setAttribute('aria-pressed',String(i===selected));frames.append(b)})
  orderList.replaceChildren();s.order.forEach((id,i)=>{const b=button((i+1)+'. '+(nodes.find(n=>n.id===id)?.name??id)+' ×',()=>update({order:s.order.filter(v=>v!==id)}));orderList.append(b)})
  speedList.replaceChildren();s.speed.filter(k=>k.time>0&&k.time<1).forEach(k=>speedList.append(button(Math.round(k.time*100)+'% → '+Math.round(k.progress*100)+'% ×',()=>update({speed:s.speed.filter(v=>v.time!==k.time)}))))
  renderTimeline()
 }
 function at(t,f){ruler.value=String(t);clock.textContent=t.toFixed(2)+' / '+read().duration.toFixed(2)+' s · '+f.completed+' / '+nodes[0].ids.length;timeline.style.setProperty('--playhead',(t/read().duration*100)+'%')}
 function lock(value){locked=value;for(const n of [...controls.querySelectorAll('input,select,button'),...timeline.querySelectorAll('input,button')])n.disabled=value;if(!value)nominal.disabled=selected===0}
 refresh()
 return {refresh,at,lock,editFrame,addFrame,selected:()=>read().keyframes[selected]}
}
