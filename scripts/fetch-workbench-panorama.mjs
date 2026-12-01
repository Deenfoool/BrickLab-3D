// Original CC0 tonemapped JPG panoramas from Poly Haven.
import {mkdir,mkdtemp,writeFile,rm,rename,stat} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {roomOptions} from '../src/editor/workbench-options.js'
const root=resolve(process.argv[2]??'assets/environments')
const limit=64*1024*1024
await mkdir(root,{recursive:true})
const dimensions=path=>execFileSync('identify',['-format','%w %h',path],{encoding:'utf8'}).trim().split(/\s+/).map(Number)
for(const option of roomOptions){
 const output=join(root,option.file)
 const source='https://dl.polyhaven.org/file/ph-assets/HDRIs/extra/Tonemapped%20JPG/'+option.asset+'.jpg'
 const temp=await mkdtemp(join(tmpdir(),'bricklab-room-'))
 const staged=output+'.tmp.jpg'
 try{
  let bytes
  for(let attempt=1;attempt<=3;attempt++){
   try{
    const response=await fetch(source,{signal:AbortSignal.timeout(120000)})
    if(!response.ok)throw Error('HTTP '+response.status)
    if(Number(response.headers.get('content-length'))>limit){await response.body?.cancel();throw Error('Panorama too large')}
    const chunks=[];let size=0
    for await(const chunk of response.body){size+=chunk.length;if(size>limit)throw Error('Panorama too large');chunks.push(chunk)}
    bytes=Buffer.concat(chunks,size)
    if(bytes.length<10000||bytes[0]!==255||bytes[1]!==216)throw Error('Unexpected panorama file')
    break
   }catch(error){bytes=undefined;if(attempt===3)throw error;console.warn(option.id+' download attempt '+attempt+' failed:',error.message)}
  }
  const original=join(temp,'source.jpg')
  await writeFile(original,bytes)
  const [w,h]=dimensions(original)
  if(w!==2*h||w<4096)throw Error('Expected 2:1 panorama at least 4096 pixels wide: '+option.id)
  execFileSync('convert',[original,'-resize','4096x2048','-strip','-quality','88',staged],{stdio:'inherit'})
  const [ow,oh]=dimensions(staged)
  if(ow!==4096||oh!==2048)throw Error('Unexpected optimized dimensions: '+option.id)
  await rename(staged,output)
  console.log('Room panorama ready:',option.id,(await stat(output)).size,'bytes')
 }finally{
  await rm(temp,{recursive:true,force:true})
  await rm(staged,{force:true})
 }
}
