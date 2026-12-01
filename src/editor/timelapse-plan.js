// Replays use saved instruction order where present, otherwise document order.
// They are presentation animations, not a physical insertion or collision solver.
export function orderedReplayParts(doc,hidden=new Set()){
 const visible=doc.parts.filter(p=>!hidden.has(p.id))
 const byId=new Map(visible.map(p=>[p.id,p])),seen=new Set(),ordered=[]
 function add(id){if(byId.has(id)&&!seen.has(id)){seen.add(id);ordered.push(byId.get(id))}}
 const steps=Array.isArray(doc.customInstructions)?doc.customInstructions:[]
 for(const step of steps)for(const id of Array.isArray(step?.ids)?step.ids:[])add(id)
 for(const part of visible)add(part.id)
 return ordered
}
export function replayFrame(time,duration,count){
 const d=Math.max(15,Math.min(120,Number(duration)||60)),n=Math.max(0,Math.floor(count)||0)
 const t=Math.max(0,Math.min(d,Number(time)||0)),hold=Math.min(8,d*.16)
 const build=d-hold,moving=Math.min(.35,build*.045),window=build-moving
 const started=t>=window?n:Math.min(n,Math.floor(Math.min(1,t/window)*n))
 const completed=t>=build?n:Math.max(0,Math.min(started,Math.floor(Math.max(0,t-moving)/window*n)))
 return {time:t,started,completed,build,hold,progress:t/d,done:t>=d,offset(index){if(index>=started)return 1;if(index<completed||t>=build)return 0;const age=t-(index+1)*window/Math.max(1,n);const p=Math.max(0,Math.min(1,age/moving));return (1-p)**3}}
}
