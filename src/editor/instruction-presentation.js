// Translation-equivalent leaf units only. Mirror/rotation equivalence is
// deliberately not inferred; ordered geometry, joints and verified moves agree.
const rounded=v=>Math.round(v*1e5)/1e5||0
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):typeof v==='number'?rounded(v):v
export function repeatedAssemblyUnits(operations,build){
 const byId=new Map(build.parts.map(p=>[p.id,p])),scopes=new Map(),attach=new Map()
 for(const [i,op] of operations.entries()){
  if(!scopes.has(op.scopeId))scopes.set(op.scopeId,[])
  scopes.get(op.scopeId).push({i,op})
  if(op.kind==='attach')attach.set(op.childScope,op)
 }
 const signatures=new Map(),skip=new Set(),repeats=new Map()
 for(const [scope,entries] of scopes){
  if(scope==='root'||!attach.has(scope)||entries.some(({op})=>op.kind!=='add'||op.note||op.lockedView||op.tracks.some(t=>t.kind==='manual')))continue
  const ids=entries.flatMap(({op})=>op.ids),parts=ids.map(id=>byId.get(id))
  if(parts.some(p=>!p||p.flexibleAxle||p.actuatorExtension!==undefined||p.actuatorInputPhase!==undefined))continue
  const origin=parts[0].position,index=new Map(ids.map((id,i)=>[id,i]))
  // Belts are not represented in ordinary joint signatures.
  if((build.belts??[]).some(b=>index.has(b.a?.part)||index.has(b.b?.part)))continue
  const links=(build.connections??[]).filter(l=>index.has(l.shaft?.part)&&index.has(l.socket?.part)).map(l=>canonical({shaft:[index.get(l.shaft.part),l.shaft.port],socket:[index.get(l.socket.part),l.socket.port],placement:l.placement})).map(x=>JSON.stringify(x)).sort()
  const shape=parts.map(p=>canonical({design:p.design,color:p.color??null,mirrored:!!p.mirrored,position:p.position.map((v,i)=>v-origin[i]),rotation:p.rotation}))
  const steps=entries.map(({op})=>[op.ids.length,op.tracks.map(t=>canonical([t.kind,t.from.map((v,i)=>v-t.to[i])]))])
  const sig=JSON.stringify([attach.get(scope).scopeId,shape,links,steps])
  if(!signatures.has(sig)){signatures.set(sig,entries);continue}
  const first=signatures.get(sig),firstScope=first[0].op.scopeId,info=repeats.get(first[0].i)??{count:1,scopes:[firstScope]}
  info.count++;info.scopes.push(scope)
  for(const entry of first)repeats.set(entry.i,info)
  for(const entry of entries)skip.add(entry.i)
 }
 return {skip,repeats}
}
export function assemblyPageDescriptors(operations,build,{repeatUnits=true,multiStep=true}={}){
 const repeat=repeatUnits?repeatedAssemblyUnits(operations,build):{skip:new Set(),repeats:new Map()},result=[]
 let display=0
 const simple=op=>op.kind==='add'&&op.ids.length<=3&&op.beforeIds.length+op.ids.length<=14&&!op.note&&!op.tracks.some(t=>t.kind==='manual')
 for(let i=0;i<operations.length;i++){
  if(repeat.skip.has(i))continue
  const op=operations[i],entry={kind:'step',step:i,displayStep:display++,parts:op.ids.length,repeat:repeat.repeats.get(i)}
  const next=operations[i+1]
  if(multiStep&&next&&simple(op)&&simple(next)&&op.scopeId===next.scopeId&&!entry.repeat&&!repeat.skip.has(i+1)&&!repeat.repeats.has(i+1)){
   result.push({...entry,kind:'panels',panels:[entry,{kind:'step',step:i+1,displayStep:display++,parts:next.ids.length}]});i++
  }else result.push(entry)
 }
 return result
}
// Lengths are restricted to ordinary straight cross axles with known IDs.
// The scale is physical on the PDF at Actual size / 100%, not the screen.
export const standardAxleLengths=Object.freeze({'3705':4,'3706':6,'3707':8,'3737':10})
export function instructionSizeGuides(parts){
 const found=new Map()
 for(const p of parts){const studs=standardAxleLengths[p.design];if(studs&&!p.flexibleAxle)found.set(p.design,{design:p.design,studs,mm:studs*8})}
 return [...found.values()].sort((a,b)=>a.studs-b.studs)
}
export function guidePixels(mm,width,height,paperWidth,paperHeight){
 return mm*72/25.4/Math.min(paperWidth/width,paperHeight/height)
}
