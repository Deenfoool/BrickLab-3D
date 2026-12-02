#!/usr/bin/env node
// Offline reference-model inspection; files are private and never uploaded.
import {readFile,writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {registerHooks} from 'node:module'
const args=process.argv.slice(2)
if(args.length!==2){console.error('Usage: node scripts/audit-vehicle.mjs input.bricklab output-prefix');process.exit(2)}
const input=resolve(args[0]),prefix=resolve(args[1])
if(input===prefix+'.bricklab')throw Error('refuse_overwrite_input')
registerHooks({resolve(specifier,context,next){
 if(specifier==='three')return next(new URL('../vendor/three/build/three.module.min.js',import.meta.url).href,context)
 if(specifier.startsWith('three/addons/'))return next(new URL(specifier.replace('three/addons/','../vendor/three/examples/jsm/'),import.meta.url).href,context)
 return next(specifier,context)
}})
globalThis.fetch=async url=>{
 const parsed=new URL(url)
 if(parsed.protocol!=='file:')throw Error('offline_only')
 return new Response(await readFile(parsed))
}
const {parseProject}=await import('../src/projects/documents.js')
const {parts:catalog,loadPartModel}=await import('../src/editor/parts.js')
const {portsFor}=await import('../src/mechanics/catalog.js')
const {validateStudioGeometry}=await import('../src/editor/studio-geometry.js')
const {registerStudioProfiles}=await import('../src/mechanics/studio-profiles.js')
const {normalizeDocumentDesigns,loadPartIndex}=await import('../src/catalog/part-resolver.js')
const {prepareVehicleConnections}=await import('../src/editor/vehicle-prepare.js')
const {auditVehicle}=await import('../src/editor/vehicle-preflight.js')
const {auditVehicleConflicts}=await import('../src/editor/vehicle-conflict-audit.js')
await loadPartIndex()
const doc=normalizeDocumentDesigns(parseProject(await readFile(input,'utf8')),catalog)
if(doc.studioGeometry)await registerStudioProfiles(validateStudioGeometry(doc.studioGeometry),{needed:new Set(doc.parts.map(p=>p.design))})
const result=await prepareVehicleConnections(doc.parts,doc.connections,{belts:doc.belts??[],progress:p=>process.stderr.write('\r'+p.phase+' '+(p.tested??p.done)+' / '+(p.added??p.repairs)+'   ')})
process.stderr.write('\n')
const models=new Map(),unloaded=[]
for(const design of new Set(doc.parts.map(p=>p.design))){
 if(!catalog[design]||!portsFor(design).some(p=>['rim-seat','tyre-seat'].includes(p.role))&&!/^Wheel\s+\d/i.test(catalog[design].en??''))continue
 try{models.set(design,await loadPartModel(catalog[design]))}catch(error){unloaded.push({design,reason:error.message})}
}
const report=await auditVehicle(result.parts,result.assembly,models,catalog,{heading:doc.testDrive?.heading??0,progress:p=>process.stderr.write('\r'+p.phase+' '+p.done+'/'+p.total+'   ')})
process.stderr.write('\n')
report.wheelSeats=result.wheelSeats
report.keyedSeats=result.keyedSeats
report.ballSeats=result.ballSeats
report.pistonSeats=result.pistonSeats
report.connectionAudit=auditVehicleConflicts(result.parts,result.assembly,{designs:['6632']})
report.recovery={added:result.added,tested:result.tested,unsupported:result.unsupported,unconnected:result.unconnected,unloaded}
await writeFile(prefix+'.audit.json',JSON.stringify(report,null,2)+'\n',{flag:'wx'})
await writeFile(prefix+'.bricklab',JSON.stringify({...doc,parts:result.parts,connections:result.links})+'\n',{flag:'wx'})
console.log(JSON.stringify({parts:report.parts,links:report.links,added:result.added,wheels:report.wheels.length,axles:report.axles.map(a=>a.wheels.length),rolling:new Set(report.rolling.flatMap(g=>g.wheels)).size,steering:report.candidates.slice(0,5).map(c=>({id:c.id,design:c.design,wheels:c.wheels.length,axles:c.axles})),unmatched:report.unmatched.length,seatRepairs:{wheel:result.wheelSeats.repairs.length,keyed:result.keyedSeats.repairs.length,ball:result.ballSeats.repairs.length,ballSkipped:result.ballSeats.skipped,piston:result.pistonSeats.repairs.length,pistonSkipped:result.pistonSeats.skipped,skipped:result.keyedSeats.skipped},ballLinks:report.ballLinks.map(l=>({id:l.part,design:l.design,status:l.status,lengthErrorLdu:l.lengthErrorLdu})),solverErrors:report.solverErrors.length,connectionConflicts:report.connectionAudit.conflicts.length,isolated:report.connectionAudit.isolated.length,connectionAuditLimited:report.connectionAudit.limited,unsupported:result.unsupported},null,2))
