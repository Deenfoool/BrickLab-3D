// Produce local, self-contained assets from the original LDraw MPD.
import {readFileSync,readdirSync,writeFileSync,mkdirSync,existsSync,mkdtempSync,rmSync,createWriteStream} from 'node:fs'
import {join,dirname,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {gunzipSync,deflateSync} from 'node:zlib'
import {execFileSync} from 'node:child_process'
import {Readable} from 'node:stream'
import {pipeline} from 'node:stream/promises'
import {renderPreview} from './render-auth-vehicle.mjs'
const ROOT=fileURLToPath(new URL('../',import.meta.url))
export const normalize=name=>{
 let s=name.trim().replaceAll('\\','/').toLowerCase().replace(/^ldraw\//,'').replace(/^(parts|p)\//,'')
 if(s.startsWith('s/'))s='parts/'+s
 if(/^(8|48)\//.test(s))s='p/'+s
 if(!s||s.includes('..')||s.startsWith('/')||/[\r\n]/.test(s))throw Error('Invalid LDraw filename: '+name)
 return s
}
const REF=/^\s*1((?:\s+\S+){13})\s+(.+?)\s*$/
export function sections(text){
 const result=new Map();let name=null,rows=[]
 // Some bundled MPDs repeat identical primitives, with different whitespace.
 // Deduplicate only equivalent records; never silently choose conflicting geometry.
 const canonical=body=>body.split(/\r?\n/).map(row=>row.trim().replace(/\s+/g,' ')).filter(Boolean).join('\n')
 const flush=()=>{
  if(!name)return
  const body=rows.join('\n')+'\n'
  if(result.has(name)){
   if(canonical(result.get(name))!==canonical(body))throw Error('Conflicting MPD section: '+name)
   return
  }
  result.set(name,body)
 }
 for(const row of text.replace(/\r\n/g,'\n').split('\n')){
  if(/^0 FILE /i.test(row)){flush();name=normalize(row.slice(7));rows=[]}
  else if(/^0 NOFILE\s*$/i.test(row)){flush();name=null;rows=[]}
  else if(name)rows.push(row)
 }
 flush();if(!result.size)throw Error('No MPD sections')
 return result
}
export function closure(root,local,fallback=()=>undefined){
 const found=new Map(),missing=new Set(),active=new Set()
 function visit(name){
  if(active.has(name))throw Error('Cyclic LDraw reference: '+name)
  if(found.has(name)||missing.has(name))return
  const body=local.get(name)??fallback(name)
  if(typeof body!=='string'){missing.add(name);return}
  found.set(name,body);active.add(name)
  for(const row of body.split('\n')){const m=REF.exec(row);if(m)visit(normalize(m[2]))}
  active.delete(name)
 }
 visit(root);return {found,missing}
}
export function packText(found){
 return [...found].map(([name,body])=>'0 FILE '+name+'\n'+body.split(/\r?\n/).map(row=>{
  const m=REF.exec(row);return m?'1'+m[1]+' '+normalize(m[2]):row
 }).join('\n').trimEnd()+'\n').join('\n')
}
function addDirectory(local,folder){
 if(!existsSync(folder))return
 const files=readdirSync(folder).filter(n=>/\.json(?:\.gz)?$/.test(n)).sort((a,b)=>a.startsWith('common')?-1:b.startsWith('common')?1:a.localeCompare(b))
 for(const name of files){
  const path=join(folder,name),data=JSON.parse(name.endsWith('.gz')?gunzipSync(readFileSync(path)).toString():readFileSync(path,'utf8'))
  for(const [key,value] of Object.entries(data))if(typeof value==='string'&&/\.dat$/i.test(key)){
   const id=normalize(key);if(!local.has(id))local.set(id,value)
  }
 }
}
function archiveLookup(path){
 const entries=new Map()
 for(const file of execFileSync('unzip',['-Z1',path],{maxBuffer:24_000_000,encoding:'utf8'}).split(/\r?\n/)){
  const key=file.toLowerCase().replace(/^ldraw\//,'')
  if(/^(parts|p)\/.+\.dat$/.test(key)&&!entries.has(key))entries.set(key,file)
 }
 return name=>{
  const candidates=name.startsWith('parts/')||name.startsWith('p/')?[name]:['parts/'+name,'p/'+name]
  const file=candidates.map(k=>entries.get(k)).find(Boolean)
  if(!file)return
  return execFileSync('unzip',['-p',path,file],{maxBuffer:8_000_000,encoding:'utf8'}).replace(/\r\n/g,'\n')
 }
}
async function downloadArchive(path){
 const url='https://library.ldraw.org/library/updates/complete.zip'
 console.log('Bundled library is missing exact references; using the official LDraw archive.')
 const r=await fetch(url,{signal:AbortSignal.timeout(180000)})
 if(!r.ok||!r.body)throw Error('LDraw archive HTTP '+r.status)
 let size=0
 async function* bounded(stream){for await(const chunk of stream){size+=chunk.length;if(size>350_000_000)throw Error('LDraw archive too large');yield chunk}}
 await pipeline(Readable.from(bounded(Readable.fromWeb(r.body))),createWriteStream(path))
}
export async function build(root=ROOT){
 const local=sections(readFileSync(join(root,'assets/startup/42099-1.mpd'),'utf8')),main=local.keys().next().value
 if(main!=='42099 - main.ldr')throw Error('Unexpected showcase root')
 const lib=join(root,'assets/ldraw')
 for(const d of ['technic','technic-supplement','dune-buggy','inline-engine'])addDirectory(local,join(lib,d))
 for(const [name,body] of sections(readFileSync(join(lib,'technic.mpd'),'utf8')))if(!local.has(name))local.set(name,body)
 let result=closure(main,local)
 if(result.missing.size){addDirectory(local,join(lib,'system'));result=closure(main,local)}
 let temp
 try{
  if(result.missing.size){
   if(process.env.LDRAW_ARCHIVE)result=closure(main,local,archiveLookup(process.env.LDRAW_ARCHIVE))
   else if(!process.argv.includes('--offline')){
    temp=mkdtempSync(join(tmpdir(),'bricklab-ldraw-'));const path=join(temp,'complete.zip')
    await downloadArchive(path);result=closure(main,local,archiveLookup(path))
   }
  }
  if(result.missing.size)throw Error('Missing exact LDraw references: '+[...result.missing].join(', '))
  const packed=packText(result.found),palette=readFileSync(join(lib,'material-fallbacks.ldr'),'utf8')
  const preview=renderPreview(result.found,palette,normalize)
  const target=join(root,'assets/startup');mkdirSync(target,{recursive:true})
  writeFileSync(join(target,'42099-hero.mpd'),packed);writeFileSync(join(target,'42099-hero.png'),preview)
  console.log('Auth vehicle: '+result.found.size+' resolved sections, '+Buffer.byteLength(packed)+' bytes MPD, '+preview.length+' bytes PNG')
 }finally{if(temp)rmSync(temp,{recursive:true,force:true})}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await build()
