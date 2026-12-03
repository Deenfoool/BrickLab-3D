// Orthographic visibility scoring uses transformed world bounds, not a GPU.
export const instructionViews=Object.freeze({
 iso:[1.35,.92,1.6],front:[0,.3,1],side:[1,.25,0],left:[-1,.25,0],rear:[-1.35,.92,-1.6],top:[.01,1,.01],
 'iso-left':[-1.35,.92,1.6],'iso-back-right':[1.35,.92,-1.6],'back':[0,.3,-1],
 'high-front':[0,1.4,1],'high-back':[0,1.4,-1],'high-right':[1,1.4,0],'high-left':[-1,1.4,0],
 'low-front':[0,-.55,1],'low-back':[0,-.55,-1],'low-right':[1,-.55,0],'low-left':[-1,-.55,0],
 bottom:[.01,-1,.01]
})
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const unit=a=>{const n=Math.hypot(...a);return n?a.map(x=>x/n):[0,0,0]}
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
function projection(b,v){
 let lo=0,hi=0
 for(const [i,k] of ['x','y','z'].entries()){const a=b.min[k]*v[i],c=b.max[k]*v[i];lo+=Math.min(a,c);hi+=Math.max(a,c)}
 return [lo,hi]
}
function rect(box,view){
 const right=unit(cross([0,1,0],view)),up=cross(view,right)
 const [x0,x1]=projection(box,right),[y0,y1]=projection(box,up),[z0,z1]=projection(box,view)
 return {x0,x1,y0,y1,z0,z1,depth:(z0+z1)/2,area:Math.max(.01,(x1-x0)*(y1-y0))}
}
export function rankInstructionViews(boxes,visibleIds,newIds,tracks=[],previous='iso',budget={remaining:1500000}){
 const targets=new Set(newIds),ids=visibleIds.filter(id=>boxes.get(id))
 if(!ids.some(id=>targets.has(id)))return [previous]
 const scores=[]
 // Fixed ordering gives reproducible results. On budget exhaustion keep the
 // previous complete comparison rather than favoring partially scored views.
 if(budget.remaining<ids.length*newIds.length*Object.keys(instructionViews).length*10)return [previous]
 for(const [angle,direction] of Object.entries(instructionViews)){
  const view=unit(direction),projected=ids.map(id=>({id,...rect(boxes.get(id),view)}))
  let sum=0,worst=1,count=0,area=0
  for(const a of projected.filter(p=>targets.has(p.id))){
   const blockers=projected.filter(b=>{budget.remaining--;return b.id!==a.id&&b.depth>a.depth+.15&&b.x1>a.x0&&b.x0<a.x1&&b.y1>a.y0&&b.y0<a.y1})
   let seen=0
   for(const u of [.2,.5,.8])for(const v of [.2,.5,.8]){
    const x=a.x0+(a.x1-a.x0)*u,y=a.y0+(a.y1-a.y0)*v
    if(!blockers.some(b=>{budget.remaining--;return x>b.x0&&x<b.x1&&y>b.y0&&y<b.y1}))seen++
   }
   const fraction=seen/9;sum+=fraction;worst=Math.min(worst,fraction);count++;area+=Math.sqrt(a.area)*fraction
  }
  let arrow=0,n=0
  for(const t of tracks){if(t.kind==='manual')continue;const dir=unit(t.from.map((v,i)=>v-t.to[i]));arrow+=Math.sqrt(Math.max(0,1-dot(dir,view)**2));n++}
  const value=4*worst+3*sum/Math.max(1,count)+.35*(n?arrow/n:0)+.025*Math.log1p(area/Math.max(1,count))+(angle===previous?.16:0)+(angle==='iso'?.05:0)
  scores.push({angle,value})
 }
 return scores.sort((a,b)=>b.value-a.value).map(x=>x.angle)
}
export function chooseInstructionView(...args){return rankInstructionViews(...args)[0]??'iso'}
