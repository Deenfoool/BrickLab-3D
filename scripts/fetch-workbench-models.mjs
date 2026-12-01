import {mkdir,writeFile,readFile} from 'node:fs/promises'
import {resolve,dirname,join,sep} from 'node:path'
import {createHash} from 'node:crypto'
const root=resolve(process.argv[2]??'assets/workbench')
const headers={'User-Agent':'BrickLab-3D/1.0 (https://bricklab-3d.ru)'}
const limit=64*1024*1024
async function download(url,expected={}){
 const parsed=new URL(url)
 if(parsed.protocol!=='https:'||!['api.polyhaven.com','dl.polyhaven.org','files.innerscene.com'].includes(parsed.hostname))throw Error('Unexpected asset host: '+parsed.hostname)
 for(let attempt=1;attempt<=3;attempt++){
  try{
   const response=await fetch(url,{headers,signal:AbortSignal.timeout(120000),redirect:'error'})
   if(!response.ok)throw Error('HTTP '+response.status)
   if(Number(response.headers.get('content-length'))>limit)throw Error('File too large')
   const chunks=[];let total=0
   for await(const chunk of response.body){total+=chunk.length;if(total>limit)throw Error('File too large');chunks.push(chunk)}
   const bytes=Buffer.concat(chunks,total)
   if(!bytes.length)throw Error('Empty asset')
   if(expected.size&&bytes.length!==expected.size)throw Error('Unexpected size')
   if(expected.md5&&createHash('md5').update(bytes).digest('hex')!==expected.md5)throw Error('Checksum mismatch')
   return bytes
  }catch(error){if(attempt===3)throw error;console.warn('Asset retry',attempt,parsed.hostname,error.message)}
 }
}
function target(dir,path){
 if(typeof path!=='string'||path.includes('\\')||path.includes(':')||path.startsWith('/'))throw Error('Invalid asset dependency')
 const result=resolve(dir,path)
 if(!result.startsWith(dir+sep))throw Error('Dependency outside asset directory')
 return result
}
async function save(path,data){await mkdir(dirname(path),{recursive:true});await writeFile(path,data)}
async function model(id,quality){
 const files=JSON.parse(await download('https://api.polyhaven.com/files/'+id))
 const entry=files.gltf?.[quality]?.gltf
 if(!entry?.url)throw Error('Missing glTF: '+id)
 const dir=join(root,id),main=await download(entry.url,entry)
 const doc=JSON.parse(main)
 if(doc.asset?.version!=='2.0'||!doc.meshes?.length)throw Error('Invalid glTF: '+id)
 const dependencies=new Set([...doc.buffers??[],...doc.images??[]].map(o=>o.uri).filter(uri=>uri&&!uri.startsWith('data:')))
 for(const uri of dependencies){
  const decoded=decodeURIComponent(uri)
  const info=entry.include?.[uri]??entry.include?.[decoded]
  if(!info?.url)throw Error('Missing dependency metadata: '+id+'/'+uri)
  await save(target(dir,decoded),await download(info.url,info))
 }
 await save(join(dir,'model.gltf'),main)
 console.log('Workbench asset ready:',id,quality)
}
await model('wooden_table_02','2k')
await model('screwdrivers_02','1k')
const battery=await download('https://files.innerscene.com/library/aa-battery-4dea9233/ed86b9e0cf7f088a26f7/aa-battery.glb')
if(battery.length<20||battery.toString('ascii',0,4)!=='glTF'||battery.readUInt32LE(4)!==2||battery.readUInt32LE(8)!==battery.length)throw Error('Invalid AA battery GLB')
await save(join(root,'aa-battery.glb'),battery)
console.log('Workbench asset ready: AA battery')
