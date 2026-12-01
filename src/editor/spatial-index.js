// Exact AABB intersection with a bounded broad-phase grid.
// Large boxes are kept in a fallback list rather than expanded into millions
// of cells. Results retain original order so snap tie-breaking is unchanged.
export function createSpatialIndex(items,bounds,{cellSize=40,maxCells=512}={}){
 if(!Number.isFinite(cellSize)||cellSize<=0||!Number.isInteger(maxCells)||maxCells<1)throw Error('invalid_spatial_index')
 const cells=new Map(),oversized=[],entries=[]
 const range=box=>{
  if(!box||box.isEmpty())return null
  const lo=box.min.toArray().map(v=>Math.floor(v/cellSize)),hi=box.max.toArray().map(v=>Math.floor(v/cellSize))
  if([...lo,...hi].some(v=>!Number.isSafeInteger(v)))return {large:true}
  const count=lo.reduce((n,v,i)=>n*(hi[i]-v+1),1)
  return {lo,hi,large:count>maxCells}
 }
 function* keys({lo,hi}){
  for(let x=lo[0];x<=hi[0];x++)for(let y=lo[1];y<=hi[1];y++)for(let z=lo[2];z<=hi[2];z++)yield x+':'+y+':'+z
 }
 for(const item of items){
  const box=bounds(item),span=range(box)
  if(!span)continue
  const index=entries.length
  entries.push({item,box})
  if(span.large){oversized.push(index);continue}
  for(const key of keys(span)){
   let bucket=cells.get(key)
   if(!bucket){bucket=[];cells.set(key,bucket)}
   bucket.push(index)
  }
 }
 return {
  query(box){
   const span=range(box)
   if(!span)return []
   if(span.large)return entries.filter(e=>box.intersectsBox(e.box)).map(e=>e.item)
   const found=new Set(oversized)
   for(const key of keys(span))for(const index of cells.get(key)??[])found.add(index)
   return [...found].sort((a,b)=>a-b).filter(i=>box.intersectsBox(entries[i].box)).map(i=>entries[i].item)
  }
 }
}
