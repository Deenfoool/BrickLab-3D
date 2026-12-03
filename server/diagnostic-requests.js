import { randomBytes } from 'node:crypto'

// Fixed route names: never put raw URLs, queries, cookies, IPs or bodies in this log.
export function diagnosticRoute(pathname) {
 if(pathname==='/api/rebrickable/config')return 'catalog.config'
 if(pathname==='/api/rebrickable/lego/sets/')return 'catalog.list'
 if(/^\/api\/rebrickable\/lego\/sets\/[0-9]{3,8}-[0-9]{1,2}\/$/.test(pathname))return 'catalog.set'
 if(/^\/api\/rebrickable\/lego\/sets\/[0-9]{3,8}-[0-9]{1,2}\/parts\/$/.test(pathname))return 'catalog.parts'
 return ({'/api/instructions/books':'books.lookup','/api/instructions/pdf':'pdf.document','/api/commerce/instruction-access':'pdf.access','/api/commerce/instruction-regions':'pdf.regions'})[pathname]??null
}
export function attachDiagnosticRequest(req,res,pathname,logger=console,{clock=Date.now,makeId=()=>randomBytes(16).toString('hex')}={}) {
 if(req.method!=='GET')return null
 const route=diagnosticRoute(pathname)
 if(!route)return null
 const requestId=makeId(),start=clock()
 res.setHeader('X-BrickLab-Request-Id',requestId)
 let logged=false
 function record(outcome){
  if(logged)return
  logged=true
  try {
   const entry={requestId,route,outcome,status:outcome==='finished'||res.headersSent?res.statusCode:null,ms:Math.max(0,clock()-start)}
   const log=logger.info??logger.log
   if(typeof log==='function')log.call(logger,'[BrickLab request] '+JSON.stringify(entry))
  }catch{/* Observability must not affect HTTP responses. */}
 }
 res.once('finish',()=>record('finished'))
 res.once('close',()=>record(res.writableFinished?'finished':'closed'))
 return requestId
}
