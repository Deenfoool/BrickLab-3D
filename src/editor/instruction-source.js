// Read instruction hints from a matching source model, not an arbitrary
// geometry import. Never mutate the BrickLab project or invent part IDs.
const identity=[1,0,0,0,1,0,0,0,1]
const flip=[1,0,0,0,-1,0,0,0,-1]
const mul=(a,b)=>Array.from({length:9},(_,i)=>{const r=Math.floor(i/3),c=i%3;return a[r*3]*b[c]+a[r*3+1]*b[c+3]+a[r*3+2]*b[c+6]})
const mv=(a,b)=>[0,1,2].map(i=>a[i*3]*b[0]+a[i*3+1]*b[1]+a[i*3+2]*b[2])
const plus=(a,b)=>a.map((v,i)=>v+b[i])
const name=s=>s.trim().replaceAll('\\','/').toLowerCase()
function rotation(p){
 let [x,y,z,w]=p.rotation,n=Math.hypot(x,y,z,w);if(!n)throw Error('invalid_source_pose');x/=n;y/=n;z/=n;w/=n
 const m=[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w),2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w),2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]
 if(p.mirrored)for(const i of [0,3,6])m[i]*=-1
 return m
}
export function readInstructionSource(text,build,{catalog={}}={}){
 if(typeof text!=='string'||text.length>5000000||!build.parts.length||build.parts.length>2000)throw Error('instruction_source_limit')
 const sections=new Map(),plain=[];let current=plain,root=null
 for(const raw of text.split(/\r?\n/)){
  const line=raw.trim(),file=line.match(/^0\s+FILE\s+(.+)$/i)
  if(file){
   const key=name(file[1]);if(!key||sections.has(key)||sections.size>=4096)throw Error('invalid_source_sections')
   current=[];sections.set(key,current);root??=key
  }else if(/^0\s+NOFILE\b/i.test(line))current=plain
  else current.push(line)
 }
 const parts=new Map(),used=new Set(),steps=[],groups=[]
 for(const p of build.parts){const d=name(p.design);if(!parts.has(d))parts.set(d,[]);parts.get(d).push({p,rotation:rotation(p)})}
 let scanned=0
 function walk(lines,transform,position,stack,scopeName){
  if(stack.length>32)throw Error('source_depth')
  let pending=[],all=[]
  const flush=()=>{if(pending.length){steps.push(pending);pending=[]}}
  for(const line of lines){
   if(/^0\s+(STEP|ROTSTEP)(?:\s|$)/i.test(line)){flush();continue}
   if(!/^1\s/.test(line))continue
   if(++scanned>16000)throw Error('source_reference_limit')
   const tokens=line.split(/\s+/),vals=tokens.slice(2,14).map(Number),ref=name(tokens.slice(14).join(' '))
   if(vals.length!==12||!vals.every(Number.isFinite)||!ref)throw Error('invalid_source_reference')
   const matrix=mul(transform,vals.slice(3)),pos=plus(position,mv(transform,vals.slice(0,3)))
   if(sections.has(ref)&&!ref.endsWith('.dat')){
    if(stack.includes(ref))throw Error('source_cycle')
    flush();all.push(...walk(sections.get(ref),matrix,pos,[...stack,ref],ref));continue
   }
   if(!ref.endsWith('.dat'))throw Error('unknown_source_submodel')
   const design=ref.slice(0,-4),color=/^0x2[0-9a-f]{6}$/i.test(tokens[1])?'#'+tokens[1].slice(3).toLowerCase():null
   const candidates=(parts.get(design)??[]).filter(({p,rotation:r})=>!used.has(p.id)&&p.position.every((v,i)=>Math.abs(v-pos[i])<=.1)&&r.every((v,i)=>Math.abs(v-matrix[i])<=.005)&&(!color||String(p.color??catalog[p.design]?.color??'').toLowerCase()===color))
   if(candidates.length!==1)throw Error(candidates.length?'ambiguous_source_part':'source_model_mismatch')
   const id=candidates[0].p.id;used.add(id);pending.push(id);all.push(id)
   if(used.size>2000)throw Error('instruction_source_limit')
  }
  flush()
  if(scopeName&&stack.length>1&&all.length>=2)groups.push({id:'source-'+groups.length,name:scopeName.replace(/\.(ldr|mpd)$/i,'').slice(0,80),partIds:all})
  return all
 }
 walk(root?sections.get(root):plain,flip,[0,0,0],root?[root]:['root'],null)
 if(used.size!==build.parts.length||steps.flat().length!==used.size)throw Error('source_model_mismatch')
 return {steps,groups,partCount:used.size}
}
