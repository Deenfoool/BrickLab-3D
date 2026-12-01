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

// Ideal symmetric open differential: equal torque at its two outputs.
// Each wheel supplies a contact torque capacity (N m, or angular impulse
// N m s if called per physics step). Ratios are wheel speed / output speed.
// A rigid common input can feed other axles if one axle loses traction.
export function allocateOpenDifferentialTorque(axles,inputBudget){
 if(!Array.isArray(axles)||!Number.isFinite(inputBudget)||inputBudget<0)return null
 const ids=new Set(),wheelIds=new Set(),rows=[]
 for(const axle of axles){
  const gain=Math.abs(axle.ratio)
  if(typeof axle.id!=='string'||ids.has(axle.id)||!Number.isFinite(gain)||gain<1e-10)return null
  ids.add(axle.id)
  const sides={left:[],right:[]}
  for(const w of axle.wheels??[]){
   if(!['left','right'].includes(w.side)||typeof w.id!=='string'||wheelIds.has(w.id)||!Number.isFinite(w.ratio)||Math.abs(w.ratio)<1e-10||!Number.isFinite(w.capacity)||w.capacity<0||!Number.isFinite(w.request)||w.request<0)return null
   wheelIds.add(w.id);sides[w.side].push({...w,ratio:Math.abs(w.ratio)})
  }
  const cap=side=>sides[side].reduce((s,w)=>s+w.capacity*w.ratio,0)
  const request=side=>sides[side].reduce((s,w)=>s+w.request*w.ratio,0)
  const max=Math.min(cap('left'),cap('right'))*2*gain
  const demand=(request('left')+request('right'))*gain
  if(!Number.isFinite(max)||!Number.isFinite(demand))return null
  rows.push({axle,gain,sides,max,demand,allocated:0})
 }
 // Weighted water-fill: demand proportions until a branch reaches its limit.
 let remaining=inputBudget,active=rows.filter(r=>r.max>0&&r.demand>0)
 for(let pass=0;pass<=rows.length&&remaining>1e-12&&active.length;pass++){
  const weight=active.reduce((s,r)=>s+r.demand,0)
  if(!(weight>0))break
  let used=0
  for(const r of active){
   const amount=Math.min(r.max-r.allocated,Math.max(0,remaining*r.demand/weight))
   r.allocated+=amount;used+=amount
  }
  if(!(used>1e-12))break
  remaining=Math.max(0,remaining-used)
  active=active.filter(r=>r.max-r.allocated>1e-12)
 }
 const wheels=new Map(),outputs=new Map()
 for(const r of rows){
  const torque=r.allocated/(2*r.gain)
  outputs.set(r.axle.id,{left:torque,right:torque,input:r.allocated})
  for(const side of ['left','right']){
   const total=r.sides[side].reduce((s,w)=>s+w.capacity*w.ratio,0)
   for(const w of r.sides[side])wheels.set(w.id,total?torque*w.capacity/total:0)
  }
 }
 return {wheels,outputs,unused:remaining}
}
