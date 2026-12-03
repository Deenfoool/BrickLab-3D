// Local technical history; mechanical fixture capture is a separate explicit opt-in.
const kinds=['state','selection','mode','motion','collision','save','undo','redo']
const modes=['build','paint','kinematics','testDrive']
const contacts=['contact','locked','budget','missing-geometry','solver']
const num=v=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=1000000?v:null
const count=v=>Number.isSafeInteger(v)&&v>=0&&v<=1000000?v:null
const design=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,32}$/.test(v)?v:null
const port=v=>typeof v==='string'&&/^[a-zA-Z0-9_.:-]{1,100}$/.test(v)?v:null
const vector=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(x=>num(x)!==null)?v.slice():null
const pose=p=>{const d=design(p?.design),position=vector(p?.position,3),rotation=vector(p?.rotation,4);return d&&position&&rotation&&Math.abs(Math.hypot(...rotation)-1)<.01?{design:d,position,rotation,mirrored:p.mirrored===true}:null}
function observation(v){
 if(!v||!Number.isSafeInteger(v.at)||v.at<0||!kinds.includes(v.kind))return null
 return {at:v.at,kind:v.kind,mode:modes.includes(v.mode)?v.mode:null,parts:count(v.parts),connections:count(v.connections),design:design(v.design),blocked:typeof v.blocked==='boolean'?v.blocked:null,contact:contacts.includes(v.contact)?v.contact:null}
}
export function normalizeFixture(v){
 if(!v||v.version!==1||!['rotation','hinge'].includes(v.kind)||!Array.isArray(v.parts)||!v.parts.length||v.parts.length>48||!Array.isArray(v.links)||v.links.length>96)return null
 const parts=v.parts.map(pose)
 if(parts.some(p=>!p)||!Number.isInteger(v.selected)||v.selected<0||v.selected>=parts.length)return null
 const endpoint=e=>Number.isInteger(e?.part)&&e.part>=0&&e.part<parts.length&&port(e.port)?{part:e.part,port:e.port}:null
 const links=v.links.map(l=>{
  const shaft=endpoint(l?.shaft),socket=endpoint(l?.socket),p=l?.placement
  if(!shaft||!socket||!p||num(p.offset)===null||num(p.roll)===null||![1,-1].includes(p.direction)||!['start','end'].includes(p.side))return null
  return {shaft,socket,placement:{offset:p.offset,roll:p.roll,direction:p.direction,side:p.side}}
 })
 if(links.some(l=>!l)||num(v.target)===null||num(v.axis)===null||!v.expected||typeof v.expected.ok!=='boolean'||count(v.expected.moved)===null)return null
 const expectedPoses=v.expected.poses
 if(!Array.isArray(expectedPoses)||expectedPoses.length>96||expectedPoses.length!==v.expected.moved||(!v.expected.ok&&expectedPoses.length))return null
 const output=expectedPoses.map(p=>{const clean=pose(p);return clean&&Number.isInteger(p.part)&&p.part>=0&&p.part<parts.length?{part:p.part,...clean}:null})
 if(output.some(p=>!p))return null
 let collision
 if(v.collision!==undefined){
  const c=v.collision
  if(!c||num(c.from)===null||num(c.to)===null||num(c.value)===null||num(c.maxStep)===null||c.maxStep<=0||typeof c.linear!=='boolean'||typeof c.blocked!=='boolean'||!(c.contact===null||contacts.includes(c.contact))||!Array.isArray(c.fixed)||c.fixed.length>parts.length||c.fixed.some(i=>!Number.isInteger(i)||i<0||i>=parts.length)||!Array.isArray(c.contactParts)||c.contactParts.length>2||c.contactParts.some(i=>!Number.isInteger(i)||i<0||i>=parts.length)||new Set(parts.map(p=>p.design)).size>12)return null
  collision={from:c.from,to:c.to,value:c.value,maxStep:c.maxStep,linear:c.linear,blocked:c.blocked,contact:c.contact,fixed:[...new Set(c.fixed)].sort((a,b)=>a-b),contactParts:[...new Set(c.contactParts)].sort((a,b)=>a-b)}
 }
 return {version:1,kind:v.kind,parts,links,selected:v.selected,target:v.target,axis:v.axis,expected:{ok:v.expected.ok,moved:v.expected.moved,poses:output},...(collision?{collision}:{})}
}
export function createMotionFixture({parts,links,belts,selected,kind,target,axis,poses,collision}){
 // Only ordinary rigid catalog parts. Unsupported mechanisms are never silently simplified.
 if(collision===true||!Array.isArray(parts)||!Array.isArray(links)||parts.length>48||links.length>96||belts?.length||parts.some(p=>p.flexibleAxle||p.electric||p.actuatorExtension!==undefined||p.actuatorInputPhase!==undefined||p.studioGeometry||p.geometry))return null
 const ids=new Map(parts.map((p,i)=>[p.id,i]))
 if(ids.size!==parts.length)return null
 const c=collision&&typeof collision==='object'?{...collision,fixed:(collision.fixed??[]).map(id=>ids.get(id)),contactParts:(collision.contactParts??[]).map(id=>ids.get(id))}:undefined
 return normalizeFixture({version:1,kind,parts,links:links.map(l=>({shaft:{part:ids.get(l.shaft.part),port:l.shaft.port},socket:{part:ids.get(l.socket.part),port:l.socket.port},placement:l.placement})),selected:ids.get(selected),target,axis,expected:{ok:Array.isArray(poses),moved:poses?.length??0,poses:Array.isArray(poses)?poses.map(p=>({part:ids.get(p.id),...pose(p)})):[]},...(c?{collision:c}:{})})
}
export function normalizeBlackBox(v,now){
 if(!v||v.version!==1||!Array.isArray(v.events))return null
 return {version:1,events:v.events.slice(-40).map(observation).filter(e=>e&&e.at<=now&&now-e.at<=1800000),...(normalizeFixture(v.fixture)?{fixture:normalizeFixture(v.fixture)}:{})}
}
export function createBlackBox({clock=Date.now}={}){
 let events=[],armed=false,fixture=null,lastMotion=-Infinity
 return {
  clear(){events=[];armed=false;fixture=null;lastMotion=-Infinity},
  begin(){events=[];fixture=null;lastMotion=-Infinity},
  arm(value){armed=value===true;fixture=null},
  get armed(){return armed},
  get hasFixture(){return !!fixture},
  record(kind,data={}){
   try{const at=clock();if(kind==='motion'&&at-lastMotion<500)return
    if(kind==='motion')lastMotion=at
    const e=observation({at,kind,...data});if(e){events.push(e);if(events.length>40)events.shift()}
   }catch{}
  },
  capture(input){if(!armed||fixture)return;try{fixture=createMotionFixture(input);if(fixture)armed=false}catch{}},
  snapshot(includeFixture=false){return normalizeBlackBox({version:1,events,...(includeFixture&&fixture?{fixture}:{})},clock())}
 }
}
export const blackBox=createBlackBox()
