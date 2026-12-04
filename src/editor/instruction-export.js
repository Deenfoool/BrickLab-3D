import {guidePixels} from './instruction-presentation.js?v=assembly-3'
// Minimal binary PDF with one JPEG image per page. No external service.
export function instructionPaper({paper='A4',orientation='portrait'}={}){
 const sizes={A3:[841.89,1190.55],A4:[595.28,841.89],A5:[419.53,595.28]}
 if(!Object.hasOwn(sizes,paper)||!['portrait','landscape'].includes(orientation))throw Error('invalid_paper')
 const [w,h]=sizes[paper];return orientation==='landscape'?[h,w]:[w,h]
}
export function instructionPdf(pages,options){
 const [paperWidth,paperHeight]=instructionPaper(options)
 if(!Array.isArray(pages)||!pages.length||pages.length>4096)throw Error('invalid_pages')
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

export function instructionPartsLayout(count,width,height){
 const n=Math.max(1,count),cols=Math.min(n,Math.max(1,Math.floor(width/126)))
 const rows=Math.ceil(n/cols),cellWidth=width/cols,cellHeight=Math.min(146,height/rows)
 return {cols,rows,cellWidth,cellHeight,height:rows*cellHeight}
}
export async function renderInstructionPage({name,index,total,note,inventoryRows=[],includeIds=true,blob,language,unresolved=0,orientation='portrait',style='classic',stepIndex=index,stepTotal=total,operationLabel='',inventoryTitle,repeatCount=1,rotationHint=false,viewLabel=''}){
 const landscape=orientation==='landscape',canvas=document.createElement('canvas'),W=canvas.width=landscape?1754:1240,H=canvas.height=landscape?1240:1754
 const ctx=canvas.getContext('2d'),ru=language==='ru',margin=48
 if(!ctx)throw Error('page_render')
 ctx.fillStyle='#fff';ctx.fillRect(0,0,W,H)
 if(style==='technical'){ctx.fillStyle='#172334';ctx.fillRect(0,0,W,100)}
 ctx.fillStyle=style==='technical'?'#ffb448':'#172334';ctx.font='bold 24px sans-serif';ctx.fillText('BRICKLAB 3D',margin,42)
 ctx.fillStyle=style==='technical'?'#fff':'#64748b';ctx.font='22px sans-serif';ctx.fillText(String(operationLabel||name).slice(0,120),margin,76,W-2*margin)
 ctx.fillStyle='#172334';ctx.font='bold 62px sans-serif';ctx.fillText(String(stepIndex+1),margin,177)
 if(repeatCount>1){ctx.font='bold 30px sans-serif';ctx.fillText(repeatCount+'×',margin,211)}
 if(rotationHint){ctx.font='bold 16px sans-serif';ctx.fillText(ru?'↻ Ракурс':'↻ View',margin,repeatCount>1?240:211,130)}
 if(viewLabel){ctx.font='15px sans-serif';ctx.fillText(viewLabel,margin,repeatCount>1?259:rotationHint?230:207,130)}
 const panelX=margin+138,panelY=119,panelW=W-panelX-margin,panelInner=panelW-24
 const maxPanel=Math.min(H*.38,460),layout=instructionPartsLayout(inventoryRows.length,panelInner,maxPanel-46)
 const panelH=layout.height+40
 ctx.fillStyle='#f4f6f8';ctx.fillRect(panelX,panelY,panelW,panelH)
 ctx.strokeStyle='#7d8996';ctx.lineWidth=2;ctx.strokeRect(panelX,panelY,panelW,panelH)
 ctx.fillStyle='#172334';ctx.font='bold 20px sans-serif';ctx.fillText(inventoryTitle??(ru?'Детали шага':'Parts for this step'),panelX+12,panelY+25,panelW-24)
 for(const [i,row] of inventoryRows.entries()){
  const x=panelX+12+(i%layout.cols)*layout.cellWidth,y=panelY+34+Math.floor(i/layout.cols)*layout.cellHeight
  const w=layout.cellWidth,h=layout.cellHeight,quantityH=Math.min(25,h*.25),idH=includeIds?Math.min(18,h*.19):0
  if(row.image){
   const bitmap=await createImageBitmap(row.image)
   try{const bw=Math.max(1,w-10),bh=Math.max(1,h-quantityH-idH-6),scale=Math.min(bw/bitmap.width,bh/bitmap.height);ctx.drawImage(bitmap,x+(w-bitmap.width*scale)/2,y+(bh-bitmap.height*scale)/2,bitmap.width*scale,bitmap.height*scale)}finally{bitmap.close()}
  }
  ctx.fillStyle='#172334';ctx.textAlign='center';ctx.font='bold '+Math.min(23,Math.max(10,quantityH-2))+'px sans-serif';ctx.fillText(row.count+'×',x+w/2,y+h-idH-3,w-6)
  if(includeIds){ctx.fillStyle='#475569';ctx.font=Math.min(16,Math.max(8,idH-2))+'px sans-serif';ctx.fillText(row.design,x+w/2,y+h+1,w-8)}
  ctx.textAlign='left'
 }
 const top=Math.max(repeatCount>1?275:rotationHint?245:225,panelY+panelH+22),footer=note?154:unresolved?108:70
 const area={x:margin,y:top,w:W-2*margin,h:Math.max(120,H-top-footer)}
 const bitmap=await createImageBitmap(blob)
 try{const scale=Math.min(area.w/bitmap.width,area.h/bitmap.height);ctx.drawImage(bitmap,area.x+(area.w-bitmap.width*scale)/2,area.y+(area.h-bitmap.height*scale)/2,bitmap.width*scale,bitmap.height*scale)}finally{bitmap.close()}
 let y=H-footer+26
 if(unresolved){ctx.fillStyle='#92530d';ctx.font='21px sans-serif';ctx.fillText((ru?'Проверить установку: ':'Review placement: ')+unresolved,margin,y,W-2*margin);y+=29}
 if(note){ctx.fillStyle='#172334';ctx.font='20px sans-serif';let line='';for(const word of String(note).split(/\s+/)){const next=line?line+' '+word:word;if(ctx.measureText(next).width>W-2*margin&&line){if(y>H-65)break;ctx.fillText(line,margin,y);y+=24;line=word}else line=next}if(line&&y<=H-65)ctx.fillText(line,margin,y,W-2*margin)}
 ctx.fillStyle='#64748b';ctx.font='18px sans-serif';ctx.fillText('bricklab-3d.ru',margin,H-27);ctx.textAlign='right';ctx.fillText((index+1)+' / '+total,W-margin,H-27)
 const jpeg=await new Promise(r=>canvas.toBlob(r,'image/jpeg',.92));if(!jpeg)throw Error('page_render')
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

export async function renderInstructionPanels(panels,{orientation='portrait',index,total,language}){
 const canvas=document.createElement('canvas'),landscape=orientation==='landscape',W=canvas.width=landscape?1754:1240,H=canvas.height=landscape?1240:1754,ctx=canvas.getContext('2d')
 if(!ctx||panels.length!==2)throw Error('page_render')
 ctx.fillStyle='#fff';ctx.fillRect(0,0,W,H)
 const cellW=landscape?W/2:W,cellH=landscape?H-35:(H-35)/2
 for(const [i,p] of panels.entries()){
  const bitmap=await createImageBitmap(new Blob([p.jpeg],{type:'image/jpeg'}))
  try{
   const scale=Math.min((cellW-20)/bitmap.width,(cellH-20)/bitmap.height),x=(landscape?i*cellW:0)+(cellW-bitmap.width*scale)/2,y=(landscape?0:i*cellH)+(cellH-bitmap.height*scale)/2
   ctx.drawImage(bitmap,x,y,bitmap.width*scale,bitmap.height*scale)
  }finally{bitmap.close()}
 }
 ctx.strokeStyle='#bac4cd';ctx.beginPath()
 if(landscape){ctx.moveTo(W/2,20);ctx.lineTo(W/2,H-42)}else{ctx.moveTo(24,cellH);ctx.lineTo(W-24,cellH)}
 ctx.stroke();ctx.fillStyle='#64748b';ctx.font='18px sans-serif';ctx.textAlign='right';ctx.fillText((index+1)+' / '+total,W-30,H-12)
 const jpeg=await new Promise(r=>canvas.toBlob(r,'image/jpeg',.92));if(!jpeg)throw Error('page_render')
 return {jpeg:new Uint8Array(await jpeg.arrayBuffer()),width:W,height:H}
}
export async function renderInstructionGuides({rows,paper='A4',orientation='portrait',language,index,total}){
 const canvas=document.createElement('canvas'),landscape=orientation==='landscape',W=canvas.width=landscape?1754:1240,H=canvas.height=landscape?1240:1754,ctx=canvas.getContext('2d'),ru=language==='ru'
 if(!ctx)throw Error('page_render')
 const [pw,ph]=instructionPaper({paper,orientation}),px=mm=>guidePixels(mm,W,H,pw,ph)
 ctx.fillStyle='#fff';ctx.fillRect(0,0,W,H);ctx.fillStyle='#172334';ctx.font='bold 38px sans-serif';ctx.fillText(ru?'Длина осей · 1:1':'Axle length · 1:1',52,80)
 ctx.font='23px sans-serif';ctx.fillText(ru?'Печатать в масштабе 100%, без подгонки к странице.':'Print at Actual size / 100%, without fit to page.',52,130,W-104)
 ctx.fillText(ru?'Линейка длины, не контур детали.':'Length reference, not a part silhouette.',52,164,W-104)
 let y=245
 for(const row of rows){
  const length=px(row.mm),x=52
  if(x+length>W-52)throw Error('guide_does_not_fit')
  ctx.font='bold 24px sans-serif';ctx.fillStyle='#172334';ctx.fillText(row.studs+'L · '+row.mm+' mm · '+row.design,x,y)
  ctx.strokeStyle='#172334';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(x,y+42);ctx.lineTo(x+length,y+42)
  for(let n=0;n<=row.studs;n++){const at=x+px(n*8);ctx.moveTo(at,y+27);ctx.lineTo(at,y+57)}
  ctx.stroke();y+=125
 }
 const x=52;ctx.font='23px sans-serif';ctx.fillText(ru?'Контроль: 40 мм':'Calibration: 40 mm',x,y+20)
 ctx.strokeStyle='#172334';ctx.beginPath();ctx.moveTo(x,y+50);ctx.lineTo(x+px(40),y+50);ctx.moveTo(x,y+40);ctx.lineTo(x,y+60);ctx.moveTo(x+px(40),y+40);ctx.lineTo(x+px(40),y+60);ctx.stroke()
 ctx.fillStyle='#64748b';ctx.font='18px sans-serif';ctx.textAlign='right';ctx.fillText((index+1)+' / '+total,W-30,H-25)
 const jpeg=await new Promise(r=>canvas.toBlob(r,'image/jpeg',.92));if(!jpeg)throw Error('page_render')
 return {jpeg:new Uint8Array(await jpeg.arrayBuffer()),width:W,height:H}
}
