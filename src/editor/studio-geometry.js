import {verifiedStudioSurfaceDesign} from '../mechanics/studio-profiles.js'
import {repairVerifiedSurface} from './studio-surface.js'
// Local, closed LDraw geometry packs from Studio. No arbitrary external refs,
// texture/data commands, global part-catalog overrides or unbounded expansion.
const filename=/^(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.dat$/
const designId=/^studio-[a-z0-9][a-z0-9_-]{0,62}$/
const identifier=/^[a-z0-9][a-z0-9_-]{0,50}$/
const own=(o,k)=>Object.hasOwn(o,k)
const plain=o=>o&&typeof o==='object'&&!Array.isArray(o)
export function validateStudioGeometry(pack){
 if(!plain(pack)||pack.version!==1||!plain(pack.parts)||!plain(pack.files))throw Error('invalid_studio_pack')
 const names=Object.keys(pack.files),designs=Object.keys(pack.parts)
 if(!names.length||names.length>400||!designs.length||designs.length>64)throw Error('studio_pack_limit')
 let bytes=0
 const files=Object.create(null),graph=new Map()
 for(const name of names){
  const body=pack.files[name]
  if(!filename.test(name)||name.length>100||typeof body!=='string')throw Error('invalid_studio_file')
  bytes+=body.length;if(bytes>1_500_000)throw Error('studio_pack_limit')
  const rows=[],refs=[];let faces=0
  let line=0
  for(const raw of body.split(/\r\n|\n|\r/)){
   line++
   const invalid=(code,detail='')=>{throw Error(code+' ('+name+':'+line+(detail?'; '+detail:'')+')')}
   const row=raw.trim();if(!row)continue
   if(row.length>1200)invalid('studio_line_limit')
   const f=row.split(/\s+/),kind=Number(f[0])
   if(f[0]==='0'){
    if(/^0 BFC (?:CERTIFY(?: CCW| CW)?|NOCERTIFY|CLIP(?: CCW| CW)?|NOCLIP|CCW|CW|INVERTNEXT)$/.test(row))rows.push(row)
    continue
   }
   if(!/^[1-5]$/.test(f[0])||!['16','24'].includes(f[1]))invalid('invalid_studio_geometry','unsupported command or colour')
   const expected=({1:15,2:8,3:11,4:14,5:14})[kind]
   if(f.length!==expected)invalid('invalid_studio_geometry','type '+kind+'; expected '+expected+' fields; got '+f.length)
   const values=f.slice(2,kind===1?14:undefined).map(Number)
   if(values.some(v=>!Number.isFinite(v)||Math.abs(v)>100000))invalid('invalid_studio_coordinates')
   if(kind===1){
    const target=f[14]
    if(!filename.test(target)||!own(pack.files,target))invalid('external_studio_reference')
    refs.push(target)
   }else faces+=kind===4?2:1
   rows.push(f.join(' '))
  }
  files[name]=rows.join('\n')
  graph.set(name,{refs,faces})
 }
 const memo=new Map(),active=new Set()
 function cost(name,depth=0){
  if(depth>32||active.has(name))throw Error('cyclic_studio_geometry')
  if(memo.has(name))return memo.get(name)
  active.add(name)
  const {refs,faces}=graph.get(name)
  let count=faces+1
  for(const ref of refs){count+=cost(ref,depth+1);if(count>120000)throw Error('studio_expansion_limit')}
  active.delete(name);memo.set(name,count);return count
 }
 for(const name of names)cost(name)
 const parts=Object.create(null)
 for(const id of designs){
  const part=pack.parts[id]
  if(!designId.test(id)||!plain(part)||!identifier.test(part.sourceDesign??'')||!own(files,part.file)||cost(part.file)<2)throw Error('invalid_studio_design')
  parts[id]={file:part.file,sourceDesign:part.sourceDesign}
 }
 return {parts,files,graph}
}
export function studioModelText(pack,id){return buildStudioText(pack,id,false)}
function buildStudioText(pack,id,repair){
 const part=pack.parts[id];if(!part)throw Error('unknown_studio_design')
 const pending=[part.file],seen=new Set(),sections=[]
 while(pending.length){
  const name=pending.pop();if(seen.has(name))continue;seen.add(name)
  sections.push('0 FILE '+name+'\n0 !LDRAW_ORG '+(name===part.file?'Part':'Subpart')+'\n'+ (repair?repairVerifiedSurface(pack.files[name]):pack.files[name])+'\n')
  pending.push(...pack.graph.get(name).refs)
 }
 return '0 FILE bricklab-studio-root.ldr\n1 16 0 0 0 1 0 0 0 1 0 0 0 1 '+part.file+'\n'+sections.join('')
}

// Render-only view: leave the original validated pack and digest intact.
export async function studioRenderAsset(pack,id){
 const design=await verifiedStudioSurfaceDesign(pack,id)
 return {text:buildStudioText(pack,id,Boolean(design)),design}
}
