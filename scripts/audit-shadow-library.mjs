import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
const root=new URL('../catalog/',import.meta.url)
const read=async n=>JSON.parse(await readFile(new URL(n,root),'utf8'))
const names=['snap-profiles','system-plate-connectors','system-slope-connectors','system-tile-connectors','system-remaining-connectors']
const finite=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(Number.isFinite)
const norm=v=>Math.hypot(...v)
export function auditPackedCatalogs(catalogs,index){
 const issues=[],summary=[],coverage=new Set()
 const add=(name,code,entry)=>issues.push({name,code,entry})
 for(const c of catalogs){
  let ports=0
  if(!/^[a-f0-9]{40}$/.test(c.source)||!/^[a-f0-9]{40}$/.test(c.shadow)||!c.ldraw)add(c.name,'provenance',null)
  if(c.source!==catalogs[0].source||c.shadow!==catalogs[0].shadow||c.ldraw!==catalogs[0].ldraw)add(c.name,'mixed-source',null)
  for(const [i,t] of c.types.entries()){
   const [role,gender,ends,sections]=t
   if(typeof role!=='string'||!['M','F'].includes(gender)||![0,1,2,3].includes(ends)||(ends===0&&role!=='gear')||!sections?.length||sections.some(s=>!['R','A','Q','T','S','O','L','G','K'].includes(s[0])||!Number.isFinite(s[1])||s[1]<=0||!Number.isFinite(s[2])||s[2]<=0||(s[0]==='G'&&(!Number.isInteger(s[3])||s[3]<=0))))add(c.name,'invalid-type',i)
  }
  for(const [i,[point,ref]] of c.locations.entries()){
   if(!finite(point,6)){add(c.name,'invalid-location',i);continue}
   const axis=point.slice(3),length=norm(axis)
   if(Math.abs(length-1)>.003)add(c.name,'invalid-axis',i)
   if(ref&&(!finite(ref,3)||norm(ref)<1e-8||Math.abs(axis.reduce((n,x,k)=>n+x*ref[k],0)/length/norm(ref))>.005))add(c.name,'invalid-reference',i)
  }
  for(const [d,entries] of Object.entries(c.parts)){
   if(coverage.has(d))add(c.name,'shadowed-design',d);coverage.add(d)
   const ids=new Set()
   for(const [id,t,l] of entries){
    ports++
    if(ids.has(id))add(c.name,'duplicate-id',[d,id]);ids.add(id)
    if(!/^[a-f0-9]{12}$/.test(id)||!Number.isInteger(t)||!Number.isInteger(l)||!c.types[t]||!c.locations[l])add(c.name,'invalid-endpoint',[d,id,t,l])
   }
  }
  summary.push({name:c.name,designs:Object.keys(c.parts).length,ports,types:c.types.length,locations:c.locations.length})
 }
 return {summary,issues,uniqueDesigns:coverage.size,ports:summary.reduce((s,c)=>s+c.ports,0),
  coverage:index.sections.map(s=>({id:s.id,total:s.parts.length,packed:s.parts.filter(p=>coverage.has(p[0])).length,notPacked:s.parts.filter(p=>!coverage.has(p[0])).map(p=>p[0])}))}
}
export async function auditRepository(){
 const catalogs=[]
 for(const name of names){const c=await read(name+'.json');catalogs.push({...c,name,parts:c.parts??await read('snap-parts.json')})}
 const index=await read('parts-library.json'),report=auditPackedCatalogs(catalogs,index)
 // Runtime coverage includes curated, supplemental and synthesized ports;
 // absence is explicitly reported rather than silently fabricating a port.
 const {portsFor}=await import('../src/mechanics/catalog.js')
 report.runtime=[]
 for(const section of index.sections){
  const missing=[],invalid=[],duplicates=[];let covered=0,ports=0
  for(const [design] of section.parts){
   const ps=portsFor(design).filter(p=>!p.legacy)
   if(!ps.length){missing.push(design);continue}
   covered++;ports+=ps.length
   const ids=new Set()
   for(const p of ps){
    if(ids.has(p.id))duplicates.push([design,p.id]);ids.add(p.id)
    if(!finite(p.start,3)||!finite(p.axis,3)||Math.abs(norm(p.axis)-1)>.003||!p.sections?.length||p.sections.some(s=>!Number.isFinite(s.radius)||s.radius<=0||!Number.isFinite(s.length)||s.length<=0))invalid.push([design,p.id])
   }
  }
  report.runtime.push({id:section.id,total:section.parts.length,covered,ports,missing,invalid,duplicates})
 }
 return report
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const report=await auditRepository()
 console.log(JSON.stringify(report,null,2))
 if(report.issues.length||report.runtime.some(r=>r.invalid.length||r.duplicates.length))process.exitCode=1
}
