import { createHash } from 'node:crypto'
import { validSupportReport, diagnosticLimit } from '../src/feedback/support-diagnostics.js'
import { analyzeSupportReport } from '../src/feedback/diagnostic-analysis.js'

export const registryReportLimit=250
export const registryGroupLimit=100
export const registryPeriods=[1,7,30]
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
const fingerprint=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const byFrequency=map=>[...map].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,8).map(([name,count])=>({name,count}))
function increment(map,value){if(value)map.set(value,(map.get(value)??0)+1)}
function decode(row){
 if(!row||!uuid.test(row.caseId??'')||!uuid.test(row.attachmentId??'')||!/^\d{1,20}$/.test(row.caseNumber??'')||typeof row.data!=='string'||row.data.length>90000)return null
 try{
  const bytes=Buffer.from(row.data,'base64')
  if(bytes.length>diagnosticLimit)return null
  const report=JSON.parse(bytes.toString('utf8'))
  return validSupportReport(report)?report:null
 }catch{return null}
}
export function buildDiagnosticRegistry(rows,days){
 if(!registryPeriods.includes(days))throw Error('invalid_period')
 const groups=new Map(),seen=new Set(),cases=new Set(),errorCases=new Set()
 let reports=0,invalid=0,occurrences=0,reportErrors=0
 const input=Array.isArray(rows)?rows:[]
 for(const row of input.slice(0,registryReportLimit)){
  const report=decode(row)
  if(!report){invalid++;continue}
  const reportAt=new Date(row.createdAt).getTime()
  if(!Number.isFinite(reportAt)){invalid++;continue}
  reports++;cases.add(row.caseId)
  let hasError=false
  for(const event of report.events){
   const f=analyzeSupportReport({events:[event]})[0]
   if(!f)continue
   hasError=true
   // Exact repeated snapshots within one case should not inflate occurrence counts.
   // Counts are observations, not unique people or verified incidents.
   const eventId=fingerprint([row.caseId,event])
   const duplicate=seen.has(eventId)
   const id=fingerprint([f.kind,f.stage,f.code,f.http,event.error,f.frame])
   let g=groups.get(id)
   if(!g){g={id,kind:f.kind,confidence:f.confidence,stage:f.stage,code:f.code,http:f.http,error:event.error,frame:f.frame,count:0,firstAt:reportAt,lastAt:reportAt,cases:new Set(),reports:new Set(),browsers:new Map(),versions:new Map(),sets:new Map(),examples:[]};groups.set(id,g)}
   if(!duplicate){seen.add(eventId);occurrences++;errorCases.add(row.caseId);g.count++;increment(g.sets,event.set)}
   g.firstAt=Math.min(g.firstAt,reportAt);g.lastAt=Math.max(g.lastAt,reportAt)
   g.cases.add(row.caseId)
   if(!g.reports.has(row.attachmentId)){
    g.reports.add(row.attachmentId)
    increment(g.browsers,report.environment.browser);increment(g.versions,report.appVersion)
    if(g.examples.length<8&&!g.examples.some(x=>x.caseId===row.caseId))g.examples.push({caseId:row.caseId,caseNumber:row.caseNumber,attachmentId:row.attachmentId,createdAt:row.createdAt,requestId:event.requestId??null})
   }
  }
  if(hasError)reportErrors++
 }
 const items=[...groups.values()].sort((a,b)=>b.cases.size-a.cases.size||b.count-a.count||b.lastAt-a.lastAt||a.id.localeCompare(b.id)).slice(0,registryGroupLimit).map(g=>({
  id:g.id,kind:g.kind,confidence:g.confidence,stage:g.stage,code:g.code,http:g.http,error:g.error,frame:g.frame,count:g.count,caseCount:g.cases.size,reportCount:g.reports.size,firstAt:g.firstAt,lastAt:g.lastAt,browsers:byFrequency(g.browsers),versions:byFrequency(g.versions),sets:byFrequency(g.sets),examples:g.examples
 }))
 return {days,reports,invalid,reportErrors,caseCount:cases.size,errorCaseCount:errorCases.size,occurrences,groupCount:groups.size,reportLimit:registryReportLimit,groupLimit:registryGroupLimit,truncated:input.length>registryReportLimit,groupsTruncated:groups.size>registryGroupLimit,items}
}
