// Pure timing functions. Motion returns to the source pose at every loop.
export const LOOP=20
const ease=t=>{t=Math.max(0,Math.min(1,t));return t*t*(3-2*t)}
export function showcasePose(seconds){
 const t=((seconds%LOOP)+LOOP)%LOOP
 const separation=t<6?0:t<10?ease((t-6)/4):t<15?1:1-ease((t-15)/5)
 return {separation,orbit:2*Math.PI*t/LOOP,wheel:4*Math.PI*t/LOOP,gear:12*Math.PI*t/LOOP,axle:Math.sin(t*Math.PI)*.035*separation}
}
export function staticShowcase({reducedMotion=false,saveData=false,cores,deviceMemory,narrow=false}={}){
 return Boolean(reducedMotion||saveData||narrow||(Number.isFinite(cores)&&cores<=2)||(Number.isFinite(deviceMemory)&&deviceMemory<=2))
}
