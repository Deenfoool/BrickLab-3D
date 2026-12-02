// Shared-axis hinges may have several independent bearings on the same
// line. Cut only the free rotary links; preserve every rigid attachment,
// off-axis joint, and unrelated part. No model-specific IDs or angles.
export function compoundHingeCut(selected, ids, edges, {chosen,auto=true}={}) {
 const all=new Set(ids)
 if(!all.has(selected))return null
 const adjacency=new Map([...all].map(id=>[id,[]]))
 for(const e of edges){if(!all.has(e.a)||!all.has(e.b))continue;adjacency.get(e.a).push(e);adjacency.get(e.b).push(e)}
 const walk=(blocked=new Set())=>{
  const moving=new Set([selected]),queue=[selected]
  for(const id of queue)for(const e of adjacency.get(id)){
   if(blocked.has(e))continue
   const other=e.a===id?e.b:e.a
   if(!moving.has(other)){moving.add(other);queue.push(other)}
  }
  return moving
 }
 const component=walk()
 if(component.size<4)return null
 const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0)
 const aligned=(a,b)=>{
  if(Math.abs(dot(a.axis,b.axis))<.99999)return false
  const delta=a.start.map((v,i)=>v-b.start[i]),along=dot(delta,b.axis)
  return Math.hypot(...delta.map((v,i)=>v-along*b.axis[i]))<.01
 }
 const candidates=edges.filter(e=>e.motion==='continuous'&&e.start&&e.axis&&component.has(e.a))
 const groups=[]
 for(const e of candidates){const g=groups.find(g=>aligned(e,g[0]));if(g)g.push(e);else groups.push([e])}
 const answers=[]
 for(const group of groups){
  if(chosen&&!group.some(e=>e.link===chosen))continue
  if(group.length<2)continue
  const blocked=new Set(group),moving=walk(blocked)
  if(moving.size===component.size||moving.size<1)continue
  // In auto mode, only open the smaller body using multiple friction-pin
  // seats (panels/doors/lids); do not steal ordinary shaft rotation.
  if(auto&&(moving.size<3||moving.size*2>=component.size))continue
  const boundary=group.filter(e=>moving.has(e.a)!==moving.has(e.b))
  if(boundary.length<2||chosen&&!boundary.some(e=>e.link===chosen))continue
  if(auto&&boundary.filter(e=>e.friction).length<2)continue
  if(new Set(boundary.map(e=>moving.has(e.a)?e.b:e.a)).size<2)continue
  const line=chosen?boundary.find(e=>e.link===chosen):boundary[0]
  answers.push({moving,axis:line.axis,start:line.start,boundary})
 }
 // Avoid selecting an arbitrary axis on an ambiguous multi-axis assembly.
 if(answers.length!==1)return null
 return answers[0]
}
