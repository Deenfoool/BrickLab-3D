// Local infinitesimal mobility from the rank of the spatial joint Jacobian.
// This is diagnostic only: a null-space direction need not integrate into
// a finite motion, especially at singular poses or travel limits.
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0)
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
const sub=(a,b)=>a.map((x,i)=>x-b[i])
const valid=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite)
const unit=v=>valid(v)&&Math.hypot(...v)>1e-10?v.map(x=>x/Math.hypot(...v)):null
const basis=[[1,0,0],[0,1,0],[0,0,1]]
function perpendicular(axis){
 const n=unit(cross(axis,basis.reduce((a,b)=>Math.abs(dot(a,axis))<Math.abs(dot(b,axis))?a:b)))
 return [n,cross(axis,n)]
}
function rank(rows,{epsilon,maxWork}){
 const pivots=new Map();let work=0
 for(const source of rows){
  const row=new Map(source)
  let norm=0;for(const value of row.values())norm=Math.max(norm,Math.abs(value))
  if(norm<=epsilon)continue
  for(const [k,v] of row)row.set(k,v/norm)
  while(row.size){
   let pivot=-1
   // Fixed column order prevents a previously eliminated pivot from being
   // reintroduced by another basis row. Scale rows before elimination.
   for(const [k,v] of row){if(++work>maxWork)return {rank:pivots.size,limited:true,work};if(Math.abs(v)>epsilon&&(pivot<0||k<pivot))pivot=k}
   if(pivot<0)break
   const other=pivots.get(pivot),value=row.get(pivot)
   if(!other){for(const [k,v] of row)row.set(k,v/value);pivots.set(pivot,row);break}
   for(const [k,v] of other){
    if(++work>maxWork)return {rank:pivots.size,limited:true,work}
    const next=(row.get(k)??0)-value*v
    if(Math.abs(next)<=epsilon)row.delete(k);else row.set(k,next)
   }
  }
 }
 return {rank:pivots.size,limited:false,work}
}
export function analyzeMobility(parts,joints,{fixed=new Set(),maxWork=4000000,maxBodies=1800,epsilon=1e-8,extraConstraints=[]}={}){
 const byId=new Map(parts.map(p=>[p.id,p])),adj=new Map(parts.map(p=>[p.id,new Set()])),invalid=[]
 const edges=[]
 for(const j of [...joints,...extraConstraints]){
  const members=j.terms?[...new Set(j.terms.map(t=>t.id))]:[j.a,j.b]
  if(members.length<2||new Set(members).size!==members.length||members.some(id=>!adj.has(id))){invalid.push(j);continue}
  for(const id of members.slice(1)){adj.get(members[0]).add(id);adj.get(id).add(members[0])}
  edges.push({...j,members})
 }
 const seen=new Set(),components=[];let remaining=maxWork
 for(const id of [...adj.keys()].sort()){
  if(seen.has(id))continue
  const ids=[id];seen.add(id)
  for(const a of ids)for(const b of adj.get(a))if(!seen.has(b)){seen.add(b);ids.push(b)}
  ids.sort();const members=new Set(ids),group=edges.filter(j=>members.has(j.members[0]))
  const anchors=ids.filter(x=>fixed.has(x));if(!anchors.length)anchors.push(ids[0])
  const anchored=new Set(anchors),variables=ids.filter(x=>!anchored.has(x)),cols=new Map(variables.map((x,i)=>[x,i*6]))
  const n=variables.length*6,rows=[],unknown=[],limits=[]
  const origin=byId.get(ids[0])?.position
  const scale=valid(origin)?Math.max(1,...ids.map(x=>valid(byId.get(x)?.position)?Math.hypot(...sub(byId.get(x).position,origin)):0)):1
  const linear=(j,normal,point)=>{
   const r=sub(point,origin).map(x=>x/scale),angular=cross(r,normal)
   row(j,[...normal,...angular])
  }
  const angular=(j,normal)=>row(j,[0,0,0,...normal])
  function row(j,coeff){
   const r=new Map()
   for(const [id,sign] of [[j.a,1],[j.b,-1]])if(cols.has(id))coeff.forEach((v,i)=>{if(Math.abs(v)>epsilon)r.set(cols.get(id)+i,sign*v)})
   if(r.size)rows.push(r)
  }
  for(const j of group){
   if(j.terms){
    const r=new Map()
    if(j.terms.some(t=>!valid(t.angular)||!Number.isFinite(t.factor??1))){unknown.push({motion:j.motion,reason:'invalid-coupling'});continue}
    for(const t of j.terms)if(cols.has(t.id))t.angular.forEach((v,i)=>{const k=cols.get(t.id)+3+i;r.set(k,(r.get(k)??0)+v*(t.factor??1))})
    if(r.size)rows.push(r)
    continue
   }
   const axis=unit(j.axis),point=j.point
   if(!valid(origin)||!valid(point)){unknown.push({a:j.a,b:j.b,motion:j.motion,reason:'invalid-frame'});continue}
   if(['spur-contact','rack-contact','belt-contact','bevel-contact'].includes(j.motion)){
    if(axis&&valid(j.pointB??point)){
     const r=new Map()
     for(const [id,p,sign] of [[j.a,point,1],[j.b,j.pointB??point,-1]])if(cols.has(id)){
      const a=cross(sub(p,origin).map(x=>x/scale),axis)
      ;[...axis,...a].forEach((v,i)=>{if(Math.abs(v)>epsilon)r.set(cols.get(id)+i,sign*v)})
     }
     if(r.size)rows.push(r)
    }else unknown.push({a:j.a,b:j.b,motion:j.motion,reason:'invalid-axis'})
    continue
   }
   if(j.motion==='ball'){for(const v of basis)linear(j,v,point);continue}
   if(!['fixed','locked','continuous','detented','slider'].includes(j.motion)||!axis){
    unknown.push({a:j.a,b:j.b,motion:j.motion,reason:'unsupported-joint'});continue
   }
   const sliding=j.motion==='slider'||Boolean(j.sliding)
   const spinning=['continuous','detented'].includes(j.motion)
   if(j.motion==='detented'||j.atLimit)limits.push({a:j.a,b:j.b,motion:j.motion})
   const transverse=perpendicular(axis)
   for(const v of sliding?transverse:basis)linear(j,v,point)
   for(const v of spinning?transverse:basis)angular(j,v)
  }
  const result=ids.length>maxBodies||remaining<=0?{rank:0,limited:true,work:0}:rank(rows,{epsilon,maxWork:remaining})
  remaining-=result.work
  const upperBound=n-result.rank
  components.push({ids,anchors,freeRigidBodyMotion:ids.some(id=>fixed.has(id))?0:6,variables:n,constraints:rows.length,rank:result.rank,redundantRows:result.limited?null:rows.length-result.rank,
   degrees:unknown.length||result.limited?null:upperBound,upperBound,unknown,limits,limited:result.limited})
 }
 return {components,invalid,degrees:invalid.length||components.some(c=>c.degrees===null)?null:components.reduce((s,c)=>s+c.degrees,0),
  upperBound:components.reduce((s,c)=>s+c.upperBound,0),freeRigidBodyMotion:components.reduce((s,c)=>s+c.freeRigidBodyMotion,0),work:maxWork-remaining,
  limitations:['Instantaneous rank, not finite motion or collision feasibility.','Unilateral stops and detents are reported separately; flexible and spring couplings are not approximated as rigid.']}
}
