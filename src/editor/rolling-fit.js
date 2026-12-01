// Fit one angular increment for a mechanically coupled wheel group. Each
// contact contributes its required signed angular displacement and rolling
// radius; a shared shaft cannot give its tyres independent angular speeds.
// This is a longitudinal least-squares approximation, not differential torque.
export function fitRollingAdvance(angle,demands){
 if(!Number.isFinite(angle))return angle
 const active=demands.flatMap(d=>{
  if(!Number.isFinite(d.increment)||!Number.isFinite(d.radius)||d.radius<=0)return []
  const {spin}=d
  if(!spin||(!spin.angleAt&&!Number.isFinite(spin.ratio)))return []
  const at=spin.angleAt??(x=>x*spin.ratio),base=at(angle)
  return Number.isFinite(base)?[{at,base,target:d.increment,weight:d.radius*d.radius}]:[]
 })
 if(!active.length)return angle
 let next=angle
 for(let iteration=0;iteration<8;iteration++){
  let numerator=0,denominator=0
  for(const d of active){
   const value=d.at(next),gain=(d.at(next+.0001)-d.at(next-.0001))/.0002
   if(!Number.isFinite(value)||!Number.isFinite(gain)||Math.abs(gain)<1e-8)continue
   numerator+=d.weight*gain*(d.target-(value-d.base))
   denominator+=d.weight*gain*gain
  }
  if(!(denominator>1e-12)||!Number.isFinite(numerator))break
  const delta=Math.max(-1,Math.min(1,numerator/denominator))
  next+=delta
  if(Math.abs(delta)<1e-8)break
 }
 return Number.isFinite(next)?next:angle
}
