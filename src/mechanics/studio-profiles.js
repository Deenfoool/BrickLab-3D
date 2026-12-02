// A session-scoped registry for checked embedded geometry. Never infer a
// mechanical profile from a user-controlled Studio design name alone.
const active = new Map()
const CAM_HASH = '0c723e6c1dbd14a8d8cd3f7c4425c7d90381cdc6599e32d9cd6328480899232e'
const TIP_HASH = 'bf77dae17546af9464d5f9991f753c4fb9000be68cae40a3631d9fb921ec9107'
const tipFile = 'softaxleendtip.dat'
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
    start:[tx,ty,tz].map((n,k)=>n-40*x[k]),axis,reference:unit(y),flexible:true,
    sections:[{shape:'R',radius:4,length:20},{shape:'A',radius:6,length:20}]}
}

export async function deriveStudioProfiles(pack,{needed=new Set(Object.keys(pack.parts))}={}) {
  const profiles=new Map()
  let tipVerified
  for(const [id,spec] of Object.entries(pack.parts)){
    if(!needed.has(id)||!/^studio-[a-z0-9][a-z0-9_-]{0,62}$/.test(id))continue
    if(spec.sourceDesign==='4368'&&await studioGeometryDigest(pack,spec.file)===CAM_HASH){
      // The exact axlehol5.dat transform places the cross bore on local Z.
      profiles.set(id,[{id:'studio-cam-axle-hole',role:'key',gender:'F',openings:['start','end'],
        start:[0,0,-10],axis:[0,0,1],reference:[1,0,0],sections:[{shape:'A',radius:6,length:20}]}])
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
