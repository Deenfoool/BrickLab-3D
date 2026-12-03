// Compare fixed module URL versions, not arbitrary URLs or browser history.
export const versionPaths=Object.freeze(['/src/menu/menu.js','/src/menu/control-ui.js','/src/editor/editor.js','/src/editor/scene.js','/src/sets/catalog.js','/src/sets/instructions.js','/src/sets/instruction-pdf.js','/src/feedback/support-diagnostics.js','/src/feedback/crash-recovery.js','/src/feedback/performance-inspector.js'])
const token=v=>typeof v==='string'&&/^[a-zA-Z0-9._-]{1,60}$/.test(v)?v:null
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)?v:null
export function normalizeVersionCheck(v){
 if(!v||v.version!==1||!Number.isSafeInteger(v.at)||v.at<0||!token(v.client)||!token(v.server)||!hash(v.build)||!Array.isArray(v.modules))return null
 const modules=versionPaths.flatMap(path=>{
  const m=v.modules.find(x=>x?.path===path)
  if(!m||!token(m.expected)||!Array.isArray(m.loaded))return []
  const loaded=[...new Set(m.loaded.map(token).filter(Boolean))].slice(0,4)
  return [{path,expected:m.expected,loaded,status:loaded.length?(loaded.every(x=>x===m.expected)?'match':'mismatch'):'not-observed'}]
 })
 return {version:1,at:v.at,client:v.client,server:v.server,build:v.build,status:v.client!==v.server||modules.some(m=>m.status==='mismatch')?'mismatch':'no-mismatch-observed',modules}
}
export function compareVersions(manifest,client,resources,origin,at=Date.now()){
 if(manifest?.version!==1||!Array.isArray(manifest.modules))throw Error('invalid_version_manifest')
 const seen=new Map()
 for(const entry of resources??[]){
  try{const u=new URL(entry.name,origin);if(u.origin!==origin||!versionPaths.includes(u.pathname))continue
   const version=token(u.searchParams.get('v'))??'unversioned'
   if(!seen.has(u.pathname))seen.set(u.pathname,new Set())
   seen.get(u.pathname).add(version)
  }catch{}
 }
 const result=normalizeVersionCheck({version:1,at,client,server:manifest.release,build:manifest.build,modules:manifest.modules.map(m=>({path:m.path,expected:m.version,loaded:[...(seen.get(m.path)??[])]}))})
 if(!result)throw Error('invalid_version_manifest')
 return result
}
let latest=null,epoch=0
export const clearVersionCheck=()=>{epoch++;latest=null}
export const versionSnapshot=()=>latest&&Date.now()-latest.at<=1800000?latest:null
export async function inspectVersions(win,client,signal){
 const generation=epoch
 const r=await win.fetch('/api/diagnostics/version',{cache:'no-store',credentials:'omit',redirect:'error',signal})
 if(!r.ok)throw Error('version_unavailable')
 const result=compareVersions(await r.json(),client,win.performance?.getEntriesByType?.('resource')??[],win.location.origin)
 if(generation===epoch&&!signal?.aborted)latest=result
 return result
}
