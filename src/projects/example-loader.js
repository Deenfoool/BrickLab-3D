import {withDeadline} from '../compat/deadline.js?v=1'
import {parseProject} from './documents.js'

// XHR text avoids the Fetch Response body reader on older WebKit. Both
// transports have an independent deadline, including consumption of the body.
function xhrText(url,timeout,makeXHR){
 let request
 return withDeadline(()=>new Promise((resolve,reject)=>{
  request=makeXHR()
  request.open('GET',url.href,true)
  request.responseType='text'
  request.timeout=timeout
  request.onload=()=>{
   if(request.status>=200&&request.status<300)resolve(request.responseText)
   else reject(Error('Example HTTP '+request.status))
  }
  request.onerror=()=>reject(Error('Example XHR network error'))
  request.ontimeout=()=>reject(Error('Example XHR timeout'))
  request.onabort=()=>reject(Error('Example XHR aborted'))
  request.send()
 }),timeout,{onTimeout:()=>request?.abort(),message:'Example XHR deadline'})
}

async function fetchText(url,timeout,fetcher){
 const controller=new AbortController()
 return withDeadline(async()=>{
  const response=await fetcher(url.href,{signal:controller.signal})
  if(!response.ok)throw Error('Example HTTP '+response.status)
  return response.text()
 },timeout,{onTimeout:()=>controller.abort(),message:'Example Fetch deadline'})
}

export async function loadExampleDocument(url,{
 timeout=15000,makeXHR=()=>new XMLHttpRequest(),fetcher=globalThis.fetch,stage=()=>{}
}={}){
 let text
 stage('xhr')
 try{text=await xhrText(url,timeout,makeXHR)}
 catch{
  stage('fetch-fallback')
  text=await fetchText(url,timeout,fetcher)
 }
 stage('parse')
 const document=parseProject(text)
 stage('loaded')
 return document
}
