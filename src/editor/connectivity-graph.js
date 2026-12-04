// Topological diagnostics only: connectivity is not collision or rigidity proof.
export function inspectConnectivity(parts,links,{belts=[],hidden=new Set()}={}){
 const byId=new Map(),duplicates=[]
 for(const p of parts){if(byId.has(p.id))duplicates.push(p.id);else byId.set(p.id,p)}
 const adj=new Map([...byId.keys()].map(id=>[id,new Set()])),edges=[],invalid=[],seen=new Set()
 function add(a,b,key,kind){
  if(!adj.has(a)||!adj.has(b)||a===b||seen.has(key)){invalid.push({a,b,key,kind});return}
  seen.add(key);adj.get(a).add(b);adj.get(b).add(a);edges.push({a,b,kind})
 }
 for(const l of links)add(l?.shaft?.part,l?.socket?.part,JSON.stringify(['port',l?.shaft?.part,l?.shaft?.port,l?.socket?.part,l?.socket?.port]),'port')
 for(const b of belts)add(b?.a?.part,b?.b?.part,JSON.stringify(['belt',b?.id,b?.a?.part,b?.b?.part]),'belt')
 const visited=new Set(),components=[],componentOf=new Map()
 for(const id of [...adj.keys()].sort()){
  if(visited.has(id))continue
  const ids=[id];visited.add(id)
  for(const a of ids)for(const b of adj.get(a))if(!visited.has(b)){visited.add(b);ids.push(b)}
  ids.sort();const c={ids,size:ids.length,visible:ids.filter(x=>!hidden.has(x)).length,links:0,loops:0}
  components.push(c);for(const x of ids)componentOf.set(x,c)
 }
 for(const e of edges)componentOf.get(e.a).links++
 for(const c of components)c.loops=c.links-c.size+1
 components.sort((a,b)=>b.size-a.size||(a.ids[0]<b.ids[0]?-1:1))
 return {parts:byId.size,connections:edges.length,components,isolated:[...adj].filter(([id,n])=>!n.size&&!hidden.has(id)).map(([id])=>id).sort(),invalid,duplicates}
}
