// Read exact catalog transforms rather than assuming XL uses 43097 subparts.
export function typeOneRefs(source){
 return source.split(/\r?\n/).filter(line=>/^\s*1\s/.test(line)).map(line=>{
  const v=line.trim().split(/\s+/),n=v.slice(2,14).map(Number)
  if(v.length<15||n.length!==12||!n.every(Number.isFinite))throw Error('Invalid LDraw actuator transform')
  return {line,color:v[1],values:n,file:v.slice(14).join(' ')}
 })
}
const same=(a,b)=>a.file.toLowerCase()===b.file.toLowerCase()&&a.color===b.color&&a.values.every((v,i)=>Math.abs(v-b.values[i])<1e-5)
export function splitXL(source,other,stroke,direction){
 const refs=typeOneRefs(source),alt=typeOneRefs(other),used=new Set(),sections=[]
 for(const ref of refs){
  const shifted={...ref,values:ref.values.map((v,i)=>i===2?v+stroke*direction:v)}
  const stable=alt.findIndex((a,i)=>!used.has(i)&&same(ref,a)),moving=alt.findIndex((a,i)=>!used.has(i)&&same(shifted,a))
  if(stable>=0&&moving>=0||stable<0&&moving<0)throw Error('Ambiguous XL actuator subpart: '+ref.file)
  const isRod=moving>=0;used.add(isRod?moving:stable)
  sections.push({...ref,section:isRod?'rod':/^(?:.*[\\/])?47157\.dat$/i.test(ref.file)?'input':'housing'})
 }
 if(used.size!==alt.length||!sections.some(r=>r.section==='rod')||!sections.some(r=>r.section==='housing'))throw Error('XL actuator variants do not share the expected stroke')
 return sections
}
export const actuatorModelSections=new Map()
