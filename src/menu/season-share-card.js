import {bricklabQR,paintQR} from './bricklab-qr.js?v=1'
const en=document.documentElement.lang==='en'
const t=(ru,eng)=>en?eng:ru
const canonical=location.origin+location.pathname
const allowed=/^\/(?:championships\/season-01(?:\/en)?|showcase(?:\/en|\/build\/[a-f0-9-]{36}(?:\/en)?)?)$/i
function fitText(ctx,text,x,y,maxWidth,lineHeight,maxLines){
 const chars=Array.from(text.trim()),lines=[]
 let line=''
 for(const ch of chars){
  if(ctx.measureText(line+ch).width>maxWidth&&line){
   lines.push(line.trimEnd());line=ch.trimStart()
   if(lines.length===maxLines)break
  }else line+=ch
 }
 if(lines.length<maxLines&&line)lines.push(line)
 if(lines.length===maxLines&&lines.join('').length<chars.length){
  let last=lines.at(-1);while(last&&ctx.measureText(last+'…').width>maxWidth)last=last.slice(0,-1);lines[lines.length-1]=last+'…'
 }
 lines.forEach((value,i)=>ctx.fillText(value,x,y+i*lineHeight))
}
async function localImage(){
 const candidate=document.querySelector('meta[property="og:image"]')?.content
 if(!candidate)return null
 try{
  const url=new URL(candidate,location.origin)
  if(url.origin!==location.origin)return null
  const image=new Image()
  image.decoding='async'
  const ready=new Promise(resolve=>{
   const timer=setTimeout(()=>resolve(null),5000)
   image.onload=()=>{clearTimeout(timer);resolve(image)}
   image.onerror=()=>{clearTimeout(timer);resolve(null)}
  })
  image.src=url.href
  return await ready
 }catch{return null}
}
function saveCanvas(canvas,filename){
 return new Promise((resolve,reject)=>{
  canvas.toBlob(blob=>{
   if(!blob){reject(Error('export_failed'));return}
   const url=URL.createObjectURL(blob),a=document.createElement('a')
   a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);resolve()
  },'image/png')
 })
}
async function createCard(){
 const canvas=document.createElement('canvas');canvas.width=1080;canvas.height=1080
 const ctx=canvas.getContext('2d');if(!ctx)throw Error('canvas_unavailable')
 const bg=ctx.createLinearGradient(0,0,1080,1080);bg.addColorStop(0,'#2c241b');bg.addColorStop(.55,'#171a22');bg.addColorStop(1,'#11141b')
 ctx.fillStyle=bg;ctx.fillRect(0,0,1080,1080)
 ctx.strokeStyle='#c9a15d';ctx.lineWidth=3;ctx.strokeRect(26,26,1028,1028)
 ctx.fillStyle='#e7c37b';ctx.font='bold 34px system-ui, sans-serif';ctx.fillText('BRICKLAB 3D',65,94)
 ctx.fillStyle='#c1b6a4';ctx.font='22px system-ui, sans-serif';ctx.fillText(location.pathname.startsWith('/championships')?'ENGINEERING LEAGUE / SEASON 01':'BUILD / SHOWCASE',65,137)
 const image=await localImage()
 if(image?.naturalWidth&&image.naturalHeight){
  const w=950,h=510,scale=Math.min(w/image.naturalWidth,h/image.naturalHeight),iw=image.naturalWidth*scale,ih=image.naturalHeight*scale
  ctx.drawImage(image,65+(w-iw)/2,170+(h-ih)/2,iw,ih)
 }else{
  ctx.strokeStyle='#c9a15d66';ctx.lineWidth=4
  for(let i=0;i<5;i++){ctx.beginPath();ctx.roundRect(185+i*120,300+(i%2)*70,96,96,14);ctx.stroke();ctx.beginPath();ctx.arc(233+i*120,348+(i%2)*70,17,0,Math.PI*2);ctx.stroke()}
  ctx.fillStyle='#e7c37b';ctx.font='bold 48px system-ui,sans-serif';ctx.fillText('BRICKLAB',180,535)
 }
 ctx.fillStyle='#f8efdf';ctx.font='bold 48px system-ui,sans-serif'
 fitText(ctx,document.querySelector('h1')?.textContent||'BrickLab 3D',65,744,680,57,3)
 ctx.fillStyle='#c9b998';ctx.font='24px system-ui,sans-serif';ctx.fillText(t('Открой в браузере','Open in your browser'),65,966)
 ctx.font='bold 30px system-ui,sans-serif';ctx.fillStyle='#edc677';ctx.fillText(location.hostname,65,1011)
 paintQR(ctx,bricklabQR(canonical),785,780,5)
 return canvas
}
if(allowed.test(location.pathname)){
 for(const box of document.querySelectorAll('.season-share')){
  const status=box.querySelector('[data-share-status]')
  const qr=document.createElement('button'),card=document.createElement('button'),preview=document.createElement('div')
  qr.type=card.type='button';qr.className=card.className='season-button secondary';qr.textContent=t('QR-код','QR code');card.textContent=t('Скачать карточку PNG','Download PNG card')
  preview.className='season-qr-preview';preview.hidden=true
  qr.setAttribute('aria-expanded','false')
  qr.onclick=()=>{
   if(!preview.hidden){preview.hidden=true;qr.setAttribute('aria-expanded','false');return}
   try{
    if(!preview.firstElementChild){const canvas=document.createElement('canvas');canvas.width=canvas.height=270;canvas.setAttribute('role','img');canvas.setAttribute('aria-label',t('QR-код ссылки на эту страницу','QR code for this page'));paintQR(canvas.getContext('2d'),bricklabQR(canonical),0,0,6);preview.append(canvas)}
    preview.hidden=false;qr.setAttribute('aria-expanded','true')
   }catch{status.textContent=t('Не удалось создать QR-код.','Could not create QR code.')}
  }
  card.onclick=async()=>{if(card.disabled)return;card.disabled=true;status.textContent=t('Создаём карточку…','Creating card…');try{await saveCanvas(await createCard(),'bricklab-share.png');status.textContent=t('Карточка подготовлена.','Card prepared.')}catch{status.textContent=t('Не удалось экспортировать карточку.','Could not export card.')}finally{card.disabled=false}}
  box.insertBefore(qr,status);box.insertBefore(card,status);box.append(preview)
 }
}
