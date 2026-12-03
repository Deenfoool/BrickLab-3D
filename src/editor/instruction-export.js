// Minimal binary PDF with one JPEG image per page. No external service.
export function instructionPaper({paper='A4',orientation='portrait'}={}){
 const sizes={A3:[841.89,1190.55],A4:[595.28,841.89],A5:[419.53,595.28]}
 if(!Object.hasOwn(sizes,paper)||!['portrait','landscape'].includes(orientation))throw Error('invalid_paper')
 const [w,h]=sizes[paper];return orientation==='landscape'?[h,w]:[w,h]
}
export function instructionPdf(pages,options){
 const [paperWidth,paperHeight]=instructionPaper(options)
 if(!Array.isArray(pages)||!pages.length||pages.length>200)throw Error('invalid_pages')
 const encoder=new TextEncoder(),chunks=[],offsets=[0];let length=0
 const append=value=>{const bytes=typeof value==='string'?encoder.encode(value):value;chunks.push(bytes);length+=bytes.length}
 const object=(id,body)=>{offsets[id]=length;append(id+' 0 obj\n');for(const v of body)append(v);append('\nendobj\n')}
 append('%PDF-1.4\n')
 object(1,['<< /Type /Catalog /Pages 2 0 R >>'])
 object(2,['<< /Type /Pages /Count '+pages.length+' /Kids ['+pages.map((_,i)=>(3+i*3)+' 0 R').join(' ')+'] >>'])
 for(const [i,p] of pages.entries()){
  if(!(p.jpeg instanceof Uint8Array)||!Number.isInteger(p.width)||!Number.isInteger(p.height)||p.width<1||p.height<1||p.width>3000||p.height>3000||p.jpeg[0]!==255||p.jpeg[1]!==216)throw Error('invalid_page')
  const scale=Math.min(paperWidth/p.width,paperHeight/p.height),w=p.width*scale,h=p.height*scale
  const id=3+i*3,stream='q\n'+[w.toFixed(3),0,0,h.toFixed(3),((paperWidth-w)/2).toFixed(3),((paperHeight-h)/2).toFixed(3)].join(' ')+' cm\n/Im0 Do\nQ\n'
  object(id,['<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+paperWidth+' '+paperHeight+'] /Resources << /XObject << /Im0 '+(id+1)+' 0 R >> >> /Contents '+(id+2)+' 0 R >>'])
  object(id+1,['<< /Type /XObject /Subtype /Image /Width '+p.width+' /Height '+p.height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+p.jpeg.length+' >>\nstream\n',p.jpeg,'\nendstream'])
  object(id+2,['<< /Length '+encoder.encode(stream).length+' >>\nstream\n'+stream+'endstream'])
 }
 const xref=length;append('xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n')
 return new Blob(chunks,{type:'application/pdf'})
}
export async function renderInstructionPage({name,index,total,note,inventory,blob,language,unresolved=0,orientation='portrait',style='classic',stepIndex=index,stepTotal=total}){
 const landscape=orientation==='landscape',canvas=document.createElement('canvas')
 const W=canvas.width=landscape?1754:1240,H=canvas.height=landscape?1240:1754
 const ctx=canvas.getContext('2d'),ru=language==='ru',margin=60
 if(!ctx)throw Error('page_render')
 ctx.fillStyle='#fff';ctx.fillRect(0,0,W,H)
 if(style==='technical'){ctx.fillStyle='#172334';ctx.fillRect(0,0,W,132)}
 ctx.fillStyle=style==='technical'?'#ffb448':'#172334';ctx.font='bold 27px sans-serif';ctx.fillText('BRICKLAB 3D',margin,65)
 ctx.fillStyle=style==='technical'?'#fff':'#172334';ctx.font='25px sans-serif';ctx.fillText(String(name).slice(0,120),margin,106,W-120)
 ctx.strokeStyle='#d5dce3';ctx.beginPath();ctx.moveTo(margin,132);ctx.lineTo(W-margin,132);ctx.stroke()
 ctx.fillStyle='#172334';ctx.font='bold 48px sans-serif';ctx.fillText((ru?'ШАГ ':'STEP ')+(stepIndex+1),margin,205)
 ctx.font='25px sans-serif';ctx.fillStyle='#64748b';ctx.fillText('/ '+stepTotal,margin+230,205)
 const area=landscape?{x:60,y:245,w:1030,h:850}:{x:60,y:245,w:1120,h:825}
 const bitmap=await createImageBitmap(blob)
 try{const scale=Math.min(area.w/bitmap.width,area.h/bitmap.height);ctx.drawImage(bitmap,area.x+(area.w-bitmap.width*scale)/2,area.y+(area.h-bitmap.height*scale)/2,bitmap.width*scale,bitmap.height*scale)}finally{bitmap.close()}
 const x=landscape?1120:margin,w=landscape?574:1120,top=landscape?245:1120,bottom=H-105
 ctx.fillStyle='#f0f3f6';ctx.fillRect(x,top,w,bottom-top)
 let y=top+44;const left=x+24,available=w-48
 ctx.fillStyle='#172334';ctx.font='bold 29px sans-serif';ctx.fillText(ru?'Детали этапа':'Parts in this step',left,y);y+=43
 if(unresolved){ctx.fillStyle='#92530d';ctx.font='22px sans-serif';ctx.fillText((ru?'Ручная установка: ':'Manual placement: ')+unresolved,left,y,available);y+=34}
 function wrapped(text,size,limit){
  ctx.font=size+'px sans-serif';let line=''
  for(const word of String(text).split(/\s+/)){const next=line?line+' '+word:word;if(ctx.measureText(next).width>available&&line){if(y>limit)return false;ctx.fillText(line,left,y,available);y+=size*1.35;line=word}else line=next}
  if(line){if(y>limit)return false;ctx.fillText(line,left,y,available);y+=size*1.35}return true
 }
 ctx.fillStyle='#172334';const end=bottom-20
 // Reserve a small note area only if needed. Never silently omit inventory:
 // fall back to smaller type, then mark the list as abbreviated if it cannot fit.
 const inventoryStart=y,limit=end-(note?110:0)
 let fit=false
 for(const size of [23,20,17,14]){if(size!==23){ctx.fillStyle='#f0f3f6';ctx.fillRect(left,inventoryStart-25,available,Math.max(0,limit-inventoryStart+35));ctx.fillStyle='#172334';y=inventoryStart}if(wrapped(inventory,size,limit-18)){fit=true;break}}
 if(!fit){ctx.fillStyle='#92530d';ctx.font='17px sans-serif';ctx.fillText(ru?'Список сокращён; уменьшите число деталей на шаг.':'List abbreviated; reduce parts per step.',left,limit,available)}
 y=Math.min(y+20,limit+35);ctx.fillStyle='#172334';if(note)wrapped(note,20,end)
 ctx.fillStyle='#64748b';ctx.font='20px sans-serif';ctx.fillText('bricklab-3d.ru',margin,H-42);ctx.textAlign='right';ctx.fillText((index+1)+' / '+total,W-margin,H-42)
 const jpeg=await new Promise(r=>canvas.toBlob(r,'image/jpeg',.9));if(!jpeg)throw Error('page_render')
 return {jpeg:new Uint8Array(await jpeg.arrayBuffer()),width:W,height:H}
}

export async function renderInstructionExtraPage({name,index,total,kind,rows=[],blob,partCount,stepCount,language,orientation='portrait',style='classic'}){
 const landscape=orientation==='landscape',canvas=document.createElement('canvas'),W=canvas.width=landscape?1754:1240,H=canvas.height=landscape?1240:1754
 const ctx=canvas.getContext('2d'),ru=language==='ru',margin=60
 if(!ctx)throw Error('page_render')
 ctx.fillStyle='#fff';ctx.fillRect(0,0,W,H)
 if(style==='technical'){ctx.fillStyle='#172334';ctx.fillRect(0,0,W,132)}
 ctx.fillStyle=style==='technical'?'#ffb448':'#172334';ctx.font='bold 27px sans-serif';ctx.fillText('BRICKLAB 3D',margin,65)
 ctx.fillStyle=style==='technical'?'#fff':'#172334';ctx.font='25px sans-serif';ctx.fillText(String(name).slice(0,120),margin,106,W-120)
 ctx.strokeStyle='#d5dce3';ctx.beginPath();ctx.moveTo(margin,132);ctx.lineTo(W-margin,132);ctx.stroke()
 ctx.fillStyle='#172334'
 if(kind==='cover'){
  ctx.font='bold 56px sans-serif';ctx.fillText(String(name).slice(0,120),margin,235,W-120)
  ctx.font='30px sans-serif';ctx.fillText(ru?'Инструкция по сборке':'Assembly instructions',margin,293)
  const bitmap=await createImageBitmap(blob),y=330,h=H-525
  try{const scale=Math.min((W-120)/bitmap.width,h/bitmap.height);ctx.drawImage(bitmap,(W-bitmap.width*scale)/2,y+(h-bitmap.height*scale)/2,bitmap.width*scale,bitmap.height*scale)}finally{bitmap.close()}
  ctx.font='bold 28px sans-serif';ctx.fillText(partCount+(ru?' деталей · ':' parts · ')+stepCount+(ru?' этапов':' steps'),margin,H-130)
 }else if(kind==='inventory'){
  ctx.font='bold 44px sans-serif';ctx.fillText(ru?'Список деталей':'Parts inventory',margin,205)
  ctx.font='25px sans-serif';ctx.fillText((ru?'Всего деталей: ':'Total parts: ')+partCount,margin,250)
  const rowHeight=landscape?38:43
  let y=290
  for(const [i,row] of rows.entries()){
   if(i%2===0){ctx.fillStyle='#f0f3f6';ctx.fillRect(margin,y,W-120,rowHeight)}
   ctx.fillStyle='#172334';ctx.font='bold 23px sans-serif';ctx.fillText(row.count+' ×',margin+12,y+27,95)
   ctx.font='22px sans-serif';ctx.fillText(row.label,margin+120,y+27,W-265);y+=rowHeight
  }
 }else throw Error('invalid_page_kind')
 ctx.fillStyle='#64748b';ctx.font='20px sans-serif';ctx.fillText('bricklab-3d.ru',margin,H-42);ctx.textAlign='right';ctx.fillText((index+1)+' / '+total,W-margin,H-42)
 const jpeg=await new Promise(r=>canvas.toBlob(r,'image/jpeg',.9));if(!jpeg)throw Error('page_render')
 return {jpeg:new Uint8Array(await jpeg.arrayBuffer()),width:W,height:H}
}
