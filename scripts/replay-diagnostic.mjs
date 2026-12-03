// Manual regression runner. Input is a reviewed support JSON, not an executable script.
import {readFile,stat} from 'node:fs/promises'
import {registerHooks} from 'node:module'
const file=process.argv[2]
if(!file|| (await stat(file)).size>65536)throw Error('Usage: node scripts/replay-diagnostic.mjs reviewed-report.json (max 64 KiB)')
const {validSupportReport}=await import('../src/feedback/support-diagnostics.js')
const report=JSON.parse(await readFile(file,'utf8'))
if(!validSupportReport(report)||!report.blackBox?.fixture)throw Error('No valid opted-in mechanical fixture')
registerHooks({resolve(specifier,context,next){
 if(specifier==='three')return next(new URL('../vendor/three/build/three.module.min.js',import.meta.url).href,context)
 if(specifier.startsWith('three/addons/'))return next(new URL('../vendor/three/examples/jsm/'+specifier.slice('three/addons/'.length),import.meta.url).href,context)
 return next(specifier,context)
}})
const {replayMechanics}=await import('../src/feedback/mechanics-replay.js')
const result=await replayMechanics(report.blackBox.fixture)
console.log(JSON.stringify(result,null,2))
if(result.status!=='match')process.exitCode=1
