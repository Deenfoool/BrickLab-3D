// Assembly connectivity is derived from actual recorded joints, never distance alone.
export function assemblyPartRole(part,catalog={}){
 const group=catalog[part.design]?.group
 return ({beams:'structure',frames:'structure',plates:'structure',baseplates:'structure',axles:'shaft',pins:'fastener',gears:'transmission',joints:'joint',wheels:'wheel',panels:'cover',power:'power',pneumatics:'actuator',flexible:'flexible'})[group]??'unknown'
}
export function assemblyGraph(build,catalog={}){
 const parts=new Map(build.parts.map(p=>[p.id,p])),adj=new Map([...parts.keys()].map(id=>[id,new Set()])),links=[]
 for(const link of build.connections??[]){
  const a=link.shaft?.part,b=link.socket?.part
  if(a===b||!parts.has(a)||!parts.has(b))continue
  links.push({a,b,link});adj.get(a).add(b);adj.get(b).add(a)
 }
 const roles=new Map(build.parts.map(p=>[p.id,assemblyPartRole(p,catalog)]))
 function component(start,allowed,skipA,skipB){
  const found=new Set(),stack=[start]
  while(stack.length){const id=stack.pop();if(found.has(id)||!allowed.has(id))continue;found.add(id);for(const n of adj.get(id))if(!((id===skipA&&n===skipB)||(id===skipB&&n===skipA)))stack.push(n)}
  return found
 }
 function connected(ids){const set=new Set(ids);return !set.size||component(set.values().next().value,set).size===set.size}
 function candidates(ids,{maxSize=128,limit=24}={}){
  const allowed=new Set(ids),out=[],seen=new Set()
  if(ids.length<4||!connected(ids))return out
  function add(raw,source,name){
   const set=new Set(raw.filter(id=>allowed.has(id)))
   if(set.size<2||set.size>maxSize||ids.length-set.size<2||!connected(set))return
   const rest=ids.filter(id=>!set.has(id));if(!connected(rest))return
   const key=JSON.stringify([...set].sort());if(seen.has(key))return
   const boundary=links.filter(e=>allowed.has(e.a)&&allowed.has(e.b)&&set.has(e.a)!==set.has(e.b))
   if(!boundary.length)return
   seen.add(key);out.push({ids:ids.filter(id=>set.has(id)),rest,source,name,boundary:boundary.length,structuralCount:[...set].filter(id=>roles.get(id)==='structure').length})
  }
  for(const g of build.sceneLayers?.groups??[])if(Array.isArray(g.partIds)&&g.partIds.every(id=>allowed.has(id)))add(g.partIds,'group',g.name)
  // A connected mechanical island may have several external joints, so it
  // is a candidate even when the graph has no single bridge at its boundary.
  const mechanical=new Set(ids.filter(id=>['shaft','transmission','joint','power','fastener'].includes(roles.get(id))))
  const scanned=new Set()
  for(const id of mechanical){
   if(scanned.has(id))continue
   const island=component(id,mechanical);for(const n of island)scanned.add(n)
   if(![...island].some(n=>['shaft','transmission','power'].includes(roles.get(n))))continue
   add([...island],'mechanical')
  }
  // Tarjan bridges on the induced graph; one graph edge can represent multiple
  // physical joints, which are all retained for motion validation.
  const visited=new Map(),low=new Map(),bridges=[];let tick=0
  function dfs(id,parent){visited.set(id,++tick);low.set(id,tick);for(const n of adj.get(id)){if(!allowed.has(n)||n===parent)continue;if(!visited.has(n)){dfs(n,id);low.set(id,Math.min(low.get(id),low.get(n)));if(low.get(n)>visited.get(id))bridges.push([id,n])}else low.set(id,Math.min(low.get(id),visited.get(n)))}}
  dfs(ids[0],null)
  for(const [a,b] of bridges){
   const side=component(a,allowed,a,b),other=ids.filter(id=>!side.has(id))
   // Prefer the smaller side; retain both for balanced splits.
   const small=side.size<=other.length?[...side]:other,big=side.size<=other.length?other:[...side]
   add(small,'bridge');if(big.length<=maxSize&&big.length<=small.length*2)add(big,'bridge')
  }
  return out.sort((a,b)=>({group:0,mechanical:1,bridge:2}[a.source]-{group:0,mechanical:1,bridge:2}[b.source])||a.boundary/a.ids.length-b.boundary/b.ids.length||a.structuralCount/a.ids.length-b.structuralCount/b.ids.length||b.ids.length-a.ids.length||a.ids[0].localeCompare(b.ids[0])).slice(0,limit)
 }
 return {parts,roles,adj,links,connected,candidates}
}
