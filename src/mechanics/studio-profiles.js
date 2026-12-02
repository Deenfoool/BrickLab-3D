// A session-scoped registry for checked embedded geometry. Never infer a
// mechanical profile from a user-controlled Studio design name alone.
import {camDiskPorts,camPistonPorts,curvedPanelPorts,studioBeamPorts} from './technic-supplement.js'
const active = new Map()
const BEAM_HASH = '84890e35341cfad83290eb6d1f8b7b91fdf04b8570564ac7897e708f57206f56'
const PANEL_HASH = '88906613c26481638873b6d9a00971207516d2c09764f02a72f78a7bb3f6ab86'
const CAM_HASH = '0c723e6c1dbd14a8d8cd3f7c4425c7d90381cdc6599e32d9cd6328480899232e'
const PISTON_HASH = '28da70dfbb2b0ea5d226f28e0e3dc25e55fc6e5a41537237a482056bcf754c25'
const DIFFERENTIAL_HASH = '476fdeabb9a3335ed4f3a0b227ed00d588cfcd8b37255dac7ff9783be67e3720'
const TIP_HASH = 'bf77dae17546af9464d5f9991f753c4fb9000be68cae40a3631d9fb921ec9107'
const tipFile = 'softaxleendtip.dat'
const surfaceHashes=Object.freeze({'4368':CAM_HASH,'4369':PISTON_HASH,'7101':PANEL_HASH})
// Only exact, transitive geometry already checked for mechanics may use
// restored winding metadata. A claimed Studio source ID is not sufficient.
export async function verifiedStudioSurfaceDesign(pack,id){
 const spec=pack.parts[id]
 if(!spec||!Object.hasOwn(surfaceHashes,spec.sourceDesign))return null
 return await studioGeometryDigest(pack,spec.file)===surfaceHashes[spec.sourceDesign]?spec.sourceDesign:null
}
const dot = (a,b) => a.reduce((sum,v,i) => sum+v*b[i],0)
const norm = v => Math.hypot(...v)
const unit = v => v.map(x=>x/norm(v))
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]

// Include every transitive subfile, not just the root's filename or lines.
export async function studioGeometryDigest(pack,root) {
  const pending=[root],seen=new Set()
  while(pending.length){
    const name=pending.pop()
    if(seen.has(name))continue
    const node=pack.graph.get(name)
    if(!node||typeof pack.files[name]!=='string')throw Error('invalid_studio_profile_geometry')
    seen.add(name);pending.push(...node.refs)
  }
  const bytes=new TextEncoder().encode(JSON.stringify([...seen].sort().map(name=>[name,pack.files[name]])))
  const hash=await crypto.subtle.digest('SHA-256',bytes)
  return [...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,'0')).join('')
}

// Verified soft-axle tip: local X from -40 to -20 is a round rod,
// -20 to 0 is the cross axle. A curved centre is not a straight axle.
export function softAxleTipPort(row,id) {
  const f=row.trim().split(/\s+/)
  if(f.length!==15||f[0]!=='1'||f[14]!==tipFile)return null
  const v=f.slice(2,14).map(Number)
  if(v.some(x=>!Number.isFinite(x)))return null
  const [tx,ty,tz,a,b,c,d,e,g,h,i,j]=v
  const x=[a,d,h],y=[b,e,i],z=[c,g,j]
  if([x,y,z].some(col=>Math.abs(norm(col)-1)>1e-5)||
    [dot(x,y),dot(x,z),dot(y,z)].some(value=>Math.abs(value)>1e-5)||
    Math.abs(dot(cross(x,y),z)-1)>1e-5)return null
  const axis=unit(x)
  return {id,role:'axle',gender:'M',openings:['start','end'],
    start:[tx,ty,tz].map((n,k)=>n-40*x[k]),axis,reference:unit(y),flexible:true,flexTipRanges:[[0,20]],
    sections:[{shape:'R',radius:4,length:20},{shape:'A',radius:6,length:20}]}
}

export async function deriveStudioProfiles(pack,{needed=new Set(Object.keys(pack.parts))}={}) {
  const profiles=new Map()
  let tipVerified
  for(const [id,spec] of Object.entries(pack.parts)){
    if(!needed.has(id)||!/^studio-[a-z0-9][a-z0-9_-]{0,62}$/.test(id))continue
    if(spec.sourceDesign==='4368'&&await studioGeometryDigest(pack,spec.file)===CAM_HASH){
      // The exact axlehol5.dat transform places the cross bore on local Z.
      profiles.set(id,camDiskPorts())
    }else if(spec.sourceDesign==='4369'&&await studioGeometryDigest(pack,spec.file)===PISTON_HASH){
      // The tapered stem slides in a Technic hole; the fork follows the cam's
      // eccentric ring. A loose guide is not a keyed axle or a crank wrist.
      profiles.set(id,camPistonPorts())
    }else if(spec.sourceDesign==='7244'&&await studioGeometryDigest(pack,spec.file)===BEAM_HASH){
      profiles.set(id,studioBeamPorts())
    }else if(spec.sourceDesign==='7101'&&await studioGeometryDigest(pack,spec.file)===PANEL_HASH){
      profiles.set(id,curvedPanelPorts(-10))
    }else if(spec.sourceDesign==='62821b'&&await studioGeometryDigest(pack,spec.file)===DIFFERENTIAL_HASH){
      // The embedded mesh is not the native LDraw coordinate system. Its
      // ring center is (0,-36.25,0), and its satellite support points along X.
      const origin=[0,-36.25,0]
      profiles.set(id,[
        ...[['differential-bearing-left',-30],['differential-bearing-right',22]].map(([key,z])=>({
          id:key,role:'bearing',gender:'F',openings:['start','end'],
          start:[0,-36.25,z],axis:[0,0,1],sections:[{shape:'R',radius:6,length:8}]})),
        {id:'differential-satellite-support',role:'rod',gender:'M',openings:['start','end'],
          start:[20,-36.25,0],axis:[-1,0,0],satelliteSupport:true,sections:[{shape:'R',radius:4,length:10}]},
        {id:'differential-crown-28',role:'gear',gender:'M',openings:[],
          start:[0,-36.25,21],axis:[0,0,1],sections:[{shape:'G',radius:35,length:8,teeth:28}],
          bevelFace:-1,crown:true,carrierAxis:{start:origin,axis:[0,0,1]}}
      ])
    }else if(spec.sourceDesign==='32199'){
      const rows=pack.files[spec.file].split('\n').filter(row=>row.startsWith('1 ')&&row.endsWith(' '+tipFile))
      if(rows.length!==2)continue
      tipVerified??=await studioGeometryDigest(pack,tipFile)===TIP_HASH
      if(!tipVerified)continue
      // Stable IDs follow the source geometry order. Each end has its own axis.
      const ends=rows.map((row,i)=>softAxleTipPort(row,'studio-flex-end-'+(i+1)))
      if(ends.some(p=>!p)||norm(ends[0].start.map((v,i)=>v-ends[1].start[i]))<40)continue
      profiles.set(id,ends)
    }
  }
  return profiles
}

export function studioPorts(design){return active.get(design)}
export async function registerStudioProfiles(pack,options){
  const profiles=await deriveStudioProfiles(pack,options)
  for(const id of profiles.keys())if(active.has(id))throw Error('studio_profile_conflict')
  for(const [id,ports] of profiles)active.set(id,ports)
  return ()=>{for(const [id,ports] of profiles)if(active.get(id)===ports)active.delete(id)}
}
