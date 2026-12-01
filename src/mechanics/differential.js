// All three angles are expressed about the SAME oriented carrier axis.
// This is an ideal symmetric open differential, not a torque/friction model.
export function differentialAngles(carrier,split=0){
 if(!Number.isFinite(carrier)||!Number.isFinite(split))return null
 return {carrier,left:carrier+split,right:carrier-split,planet:split}
}

// Fit signed angular increments in carrier coordinates. Twin tyres on
// one output contribute to the same unknown, never independent shafts.
// An optional prescribed carrier increment models a driven input.
export function fitDifferentialAdvance(demands,{carrier}={}){
 if(carrier!==undefined&&!Number.isFinite(carrier))return null
 const sums={left:0,right:0},weights={left:0,right:0}
 for(const d of demands){
  if(!['left','right'].includes(d.side)||!Number.isFinite(d.increment)||!Number.isFinite(d.radius)||d.radius<=0||![1,-1].includes(d.direction??1))continue
  const w=d.radius*d.radius
  if(!Number.isFinite(w))continue
  sums[d.side]+=w*d.increment*(d.direction??1);weights[d.side]+=w
 }
 const l=weights.left?sums.left/weights.left:null,r=weights.right?sums.right/weights.right:null
 if(carrier===undefined){
  if(l===null&&r===null)return differentialAngles(0)
  // Without a second contact or prescribed input the split is undetermined.
  if(l===null||r===null)return null
  carrier=(l+r)/2
 }
 const total=weights.left+weights.right
 const split=total?(sums.left-sums.right-carrier*(weights.left-weights.right))/total:0
 const result=differentialAngles(carrier,split)
 return result&&Object.values(result).every(Number.isFinite)?result:null
}

// Validate three independent coaxial rotary plans before combining them.
// No rigid body or downstream transmission may belong to two branches.
export function differentialBranches(carrier,left,right){
 const plans=[carrier,left,right]
 if(plans.some(p=>!p?.ok||!p.spins?.size||p.solve||p.tracks?.length||p.cardans?.size||p.actuators))return null
 const ids=new Set()
 for(const p of plans)for(const id of p.spins.keys()){
  if(ids.has(id))return null
  ids.add(id)
 }
 return {carrier,left,right}
}

// A common input angle drives several carriers through verified signed ratios.
// Each open differential has its own independent split. Eliminate the split
// analytically, then fit the common input using both sides of each axle.
// A single grounded side cannot determine the input of an open differential.
export function fitCoupledDifferentials(axles,{input}={}){
 if(!Array.isArray(axles)||!axles.length||input!==undefined&&!Number.isFinite(input))return null
 const ids=new Set(),rows=[]
 for(const axle of axles){
  if(typeof axle.id!=='string'||ids.has(axle.id)||!Number.isFinite(axle.ratio)||Math.abs(axle.ratio)<1e-10)return null
  ids.add(axle.id)
  const sums={left:0,right:0},weights={left:0,right:0}
  for(const d of axle.demands??[]){
   if(!['left','right'].includes(d.side)||!Number.isFinite(d.increment)||!Number.isFinite(d.radius)||d.radius<=0||![1,-1].includes(d.direction??1))continue
   const w=d.radius*d.radius
   if(!Number.isFinite(w))continue
   sums[d.side]+=w*d.increment*(d.direction??1);weights[d.side]+=w
  }
  const l=weights.left,r=weights.right
  const mean=l&&r?(sums.left/l+sums.right/r)/2:0
  const weight=l&&r?4*l*r/(l+r):0
  rows.push({axle,mean,weight})
 }
 if(input===undefined){
  const denominator=rows.reduce((s,r)=>s+r.weight*r.axle.ratio**2,0)
  if(!(denominator>1e-12)||!Number.isFinite(denominator))return null
  input=rows.reduce((s,r)=>s+r.weight*r.axle.ratio*r.mean,0)/denominator
 }
 if(!Number.isFinite(input))return null
 const outputs=new Map()
 for(const {axle} of rows){
  const angles=fitDifferentialAdvance(axle.demands??[],{carrier:input*axle.ratio})
  if(!angles)return null
  outputs.set(axle.id,angles)
 }
 return {input,outputs}
}
