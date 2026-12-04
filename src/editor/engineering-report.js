// Export a reproducible, local-only engineering snapshot. No project geometry or account data.
export function engineeringReport({name,driver,parts,connections,belts,hidden,importIssues=[],motion,drive,motorBench,mobility=null,collisions=null}){
 const spins=[...(motion?.spins??motion?.rotation?.spins??[])].map(([id,s])=>({id,ratio:Number.isFinite(s.ratio)?s.ratio:null,nonlinear:typeof s.angleAt==='function'}))
 // Legacy collision inspection payloads are not the static audit format.
 // Export only diagnostic identifiers and counts, never mesh/contact geometry.
 const audit=collisions&&typeof collisions.complete==='boolean'&&Array.isArray(collisions.contacts)&&Array.isArray(collisions.missing)
  ? {complete:collisions.complete,contacts:collisions.contacts.map(c=>({kind:c.kind,ids:c.ids,sections:c.sections})),missing:[...collisions.missing],stop:collisions.stop?{kind:collisions.stop.kind,ids:collisions.stop.ids}:null}
  : null
 const recommendations=[]
 if(audit&&!audit.complete)recommendations.push('Static collision audit incomplete: review missing geometry or work limits.')
 if(audit?.contacts.length)recommendations.push('Review detected static intersections; connector exemptions are approximate.')
 if(mobility&&!mobility.complete)recommendations.push('Mobility is partial; review unsupported joints and transmission couplings.')
 if(importIssues.length)recommendations.push('Review rejected import records; they describe the original load, not the current model.')
 if(motion&&!motion.ok)recommendations.push('Review the solver constraint and connector alignment before applying power.')
 if(drive?.stalled)recommendations.push('Reduce assumed resistance or select a lower output speed ratio. Check motor power and efficiency.')
 if(drive&&!drive.sourceAvailable)recommendations.push('Check the selected motor supply and power, or manual source assumptions.')

 return {format:'bricklab-engineering-report',version:1,createdAt:new Date().toISOString(),name,driver:driver??null,scope:{parts,connections,belts,hidden},importIssues,
  kinematics:motion?{ok:motion.ok===true,kind:motion.kind??'rotation',reason:motion.reason??null,range:motion.range??null,unit:motion.unit??'degree',spins}:null,
  driveEstimate:drive??null,motorBench:motorBench??null,mobility,collisions:audit,recommendations,
  limitations:['Approximate single-source steady-state model, with user-assumed loads and efficiency.','Motor bench uses approximate native joints, cuboid colliders and conditional contact filtering; gears/belts are not dynamically driven.','No physical strength, safety, fatigue, or load certification.']}
}
export function downloadEngineeringReport(report){
 const blob=new Blob([JSON.stringify(report,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a')
 a.href=url;a.download='bricklab-engineering-report.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)
}
