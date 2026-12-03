// Deterministic local analysis of reports. Not a global error registry.
// Confidence describes evidence in the report, not a proven root cause.
const compatibility=new Set(['abort-any-missing','abort-timeout-missing','promise-with-resolvers-missing'])
function finding(e){
 if(e.state!=='error'&&!(e.state==='abort'&&e.code==='timeout'))return null
 if(e.http===429)return ['rate-limit','high']
 if(e.http>=500)return ['server-http','high']
 if(e.http>=400)return ['client-http','high']
 if(compatibility.has(e.code))return ['missing-browser-api','high']
 if(e.code==='quota'||e.error==='QuotaExceededError')return ['storage-quota','high']
 if(e.stage==='webgl.lost')return ['webgl-context-lost','high']
 if(e.code==='webgl-init')return ['webgl-init','high']
 if(e.code==='timeout'||e.error==='TimeoutError')return ['timeout','high']
 if(e.code==='module-load-failed')return ['module-load','medium']
 if(e.code==='fetch-failed'||e.error==='NetworkError')return ['network-or-browser','medium']
 if(e.error==='TypeError'||e.error==='ReferenceError'||e.error==='SyntaxError')return ['javascript','medium']
 if(e.stage.startsWith('system.'))return ['system-check-failure','high']
 if(e.stage.startsWith('pdf.'))return ['pdf-failure','low']
 return ['unclassified','low']
}
const ranks={high:3,medium:2,low:1}
export function analyzeSupportReport(report){
 const groups=new Map()
 for(const e of report?.events??[]){
  const result=finding(e)
  if(!result)continue
  const [kind,confidence]=result
  const frame=e.frames?.[0]?.replace(/:\d+:\d+$/,'')??''
  // Group by component, error class and module, ignoring release-dependent line numbers.
  const key=[kind,e.stage,e.http??'',e.code??'',e.error??'',frame].join('|')
  let g=groups.get(key)
  if(!g){g={kind,confidence,stage:e.stage,code:e.code??null,http:e.http??null,frame:frame||null,count:0,latestAt:e.at,requestIds:[],evidence:[]};groups.set(key,g)}
  g.count++;g.latestAt=Math.max(g.latestAt,e.at)
  if(e.requestId&&!g.requestIds.includes(e.requestId))g.requestIds.push(e.requestId)
  g.evidence.push({at:e.at,set:e.set??null,page:e.page??null})
 }
 return [...groups.values()].sort((a,b)=>ranks[b.confidence]-ranks[a.confidence]||b.latestAt-a.latestAt||b.count-a.count)
}
