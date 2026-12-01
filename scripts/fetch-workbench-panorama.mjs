// Kiara Interior by Greg Zaal, Poly Haven, CC0.
// https://polyhaven.com/a/kiara_interior
import { mkdir, mkdtemp, writeFile, rm, rename } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
const source='https://dl.polyhaven.org/file/ph-assets/HDRIs/extra/Tonemapped%20JPG/kiara_interior.jpg'
const output=resolve(process.argv[2]??'assets/environments/kiara-interior.jpg')
await mkdir(dirname(output),{recursive:true})
const temp=await mkdtemp(join(tmpdir(),'bricklab-room-'))
const staged=output+'.tmp.jpg'
try{
 let bytes
 for(let attempt=1;attempt<=3;attempt++){
  try{
   const response=await fetch(source,{signal:AbortSignal.timeout(45000)})
   if(!response.ok)throw Error('HTTP '+response.status)
   bytes=Buffer.from(await response.arrayBuffer())
   if(bytes.length<10000||bytes.length>20*1024*1024||bytes[0]!==255||bytes[1]!==216)throw Error('Unexpected panorama file')
   break
  }catch(error){bytes=undefined;if(attempt===3)throw error;console.warn('Panorama download attempt '+attempt+' failed:',error.message)}
 }
 const original=join(temp,'source.jpg')
 await writeFile(original,bytes)
 const dimensions=execFileSync('identify',['-format','%w %h',original],{encoding:'utf8'}).trim().split(/\s+/).map(Number)
 if(dimensions.length!==2||dimensions[0]!==2*dimensions[1]||dimensions[0]<4096)throw Error('Expected a 2:1 equirectangular panorama at least 4096 pixels wide')
 execFileSync('convert',[original,'-resize','4096x2048','-strip','-quality','88',staged],{stdio:'inherit'})
 await rename(staged,output)
 console.log('Room panorama ready:',output)
}finally{
 await rm(temp,{recursive:true,force:true})
 await rm(staged,{force:true})
}
