// Preview-only conflict resolution. Same seated interval tolerance and slot
// namespaces as Assembly.previewInsertion. Final acceptance remains native.
const tolerance=.01
const compare=(a,b)=>a<b?-1:a>b?1:0
export function selectRecoveryCandidates(input,{maxGroup=16,maxComparisons=1000000,maxSearchNodes=2000000}={}){
 const items=[...input].sort((a,b)=>compare(a.key,b.key))
 const neighbors=items.map(()=>new Set()),buckets=new Map()
 for(let i=0;i<items.length;i++)for(const resource of items[i].resources){
  const [lo,hi]=resource.interval
  if(!Number.isFinite(lo)||!Number.isFinite(hi)||hi<lo)throw Error('invalid_candidate_interval')
  if(!buckets.has(resource.key))buckets.set(resource.key,[])
  buckets.get(resource.key).push({i,lo,hi})
 }
 let comparisons=0
 for(const entries of buckets.values()){
  entries.sort((a,b)=>a.lo-b.lo||a.hi-b.hi||a.i-b.i)
  for(let i=0;i<entries.length;i++)for(let j=i+1;j<entries.length&&entries[j].lo<entries[i].hi;j++){
   if(++comparisons>maxComparisons)throw Error('recovery_conflict_limit')
   const a=entries[i],b=entries[j]
   if(a.i!==b.i&&Math.min(a.hi,b.hi)-Math.max(a.lo,b.lo)>tolerance){
    neighbors[a.i].add(b.i);neighbors[b.i].add(a.i)
   }
  }
 }
 // A clutch engagement is independent evidence only if its own occupied
 // intervals are uncontested. It cannot settle another ambiguous group.
 const supported=new Set(items.filter((c,i)=>c.supportTarget&&!neighbors[i].size).map(c=>c.supportTarget))
 const seen=new Set(),selected=[]
 let ambiguous=0,limited=0,work=0
 const unresolved=[],rejected=[]
 for(let i=0;i<items.length;i++){
  if(seen.has(i))continue
  const group=[i];seen.add(i)
  for(const j of group)for(const k of neighbors[j])if(!seen.has(k)){seen.add(k);group.push(k)}
  if(group.length===1){selected.push(items[i]);continue}
  // Do not guess in exceptionally large or ambiguous components.
  if(group.length>Math.min(16,maxGroup)){limited+=group.length;unresolved.push(...group.map(n=>items[n]));continue}
  const index=new Map(group.map((n,j)=>[n,j]))
  const masks=group.map(n=>[...neighbors[n]].reduce((m,k)=>m|(1<<index.get(k)),0))
  const weights=group.map(n=>items[n].solid?group.length+2:1)
  // Primary objective (solid before flexible and maximum compatible count)
  // is unchanged. For rival seats on the SAME rigid axle, prefer an ordinary
  // supporting bore over an alternatively clutch-supported gear, then the
  // greater installed engagement. All other equal solutions remain ambiguous.
  const axle=items[group[0]].axleSeat
  const comparable=Boolean(axle)&&group.every(n=>items[n].axleSeat===axle)
  const secondary=group.map(n=>comparable&&items[n].alternateSupports?.some(k=>supported.has(k))?1:0)
  const engagement=group.map(n=>comparable?items[n].engagement??0:0)
  let best=-1,bestSecondary=Infinity,bestEngagement=-1,common=0,possible=0,exhausted=false
  function visit(j,mask,score,alternate,length){
   if(exhausted)return
   if(++work>maxSearchNodes){exhausted=true;return}
   if(j===group.length){
    if(score>best||score===best&&(alternate<bestSecondary||alternate===bestSecondary&&length>bestEngagement)){
     best=score;bestSecondary=alternate;bestEngagement=length;common=possible=mask
    }else if(score===best&&alternate===bestSecondary&&length===bestEngagement){common&=mask;possible|=mask}
    return
   }
   visit(j+1,mask,score,alternate,length)
   if(!(mask&masks[j]))visit(j+1,mask|(1<<j),score+weights[j],alternate+secondary[j],length+engagement[j])
  }
  visit(0,0,0,0,0)
  if(exhausted){limited+=group.length;unresolved.push(...group.map(n=>items[n]));continue}
  for(let j=0;j<group.length;j++){
   if(common&(1<<j))selected.push(items[group[j]])
   else if(possible&(1<<j)){ambiguous++;unresolved.push(items[group[j]])}
   else rejected.push(items[group[j]])
  }
 }
 selected.sort((a,b)=>compare(a.key,b.key))
 return {selected,ambiguous,limited,unresolved,rejected,work,comparisons}
}
