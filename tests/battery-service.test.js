import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFile} from 'node:fs/promises'
import {gunzipSync} from 'node:zlib'
import {startService,serviceAction,serviceComplete,finishService,batteryCells,batteryVoltage} from '../src/mechanics/battery-service.js'
import {motorSupply,motorTorque,supplyPortCount} from '../src/mechanics/motors.js'
import {typeOneRefs} from '../src/editor/actuator-model.js'

const part={id:'hub',design:'85825',electric:{on:true}}
const apply=(s,a)=>{const next=serviceAction(s,a);assert.ok(next,JSON.stringify(a));return next}
function opened(){
 let s=startService(part)
 for(let i=0;i<4;i++)s=apply(s,{type:'unscrew',index:i,tool:'screwdriver'})
 return apply(apply(s,{type:'removeLid'}),{type:'removeTray'})
}
function completed(s){
 s=apply(apply(s,{type:'installTray'}),{type:'installLid'})
 for(let i=0;i<4;i++)s=apply(s,{type:'screw',index:i,tool:'screwdriver'})
 return s
}
test('85825 starts closed and empty and enforces the actual disassembly sequence',()=>{
 const s=startService(part),before=JSON.stringify(s)
 assert.equal(serviceComplete(s),true)
 assert.deepEqual(s.cells,Array(6).fill(null))
 assert.equal(serviceAction(s,{type:'unscrew',index:0,tool:'hand'}),null)
 assert.equal(serviceAction(s,{type:'removeLid'}),null)
 assert.equal(serviceAction(s,{type:'removeTray'}),null)
 assert.equal(serviceAction(s,{type:'insertCell',index:0,polarity:1}),null)
 const n=apply(s,{type:'unscrew',index:0,tool:'screwdriver'})
 assert.equal(serviceComplete(n),false)
 assert.equal(serviceAction(n,{type:'unscrew',index:0,tool:'screwdriver'}),null)
 assert.equal(serviceAction(n,{type:'removeLid'}),null)
 assert.equal(finishService(part,n),null)
 assert.equal(JSON.stringify(s),before)
})
test('85825 validates polarity and six cells, retains charge and reassembles transactionally',()=>{
 let s=opened()
 const before=JSON.stringify(s),original=JSON.stringify(part)
 assert.equal(serviceAction(s,{type:'insertCell',index:0,polarity:-1}),null)
 assert.equal(serviceAction(s,{type:'insertCell',index:6,polarity:1}),null)
 assert.equal(serviceAction(s,{type:'installLid'}),null)
 assert.equal(JSON.stringify(s),before)
 for(let i=0;i<6;i++)s=apply(s,{type:'insertCell',index:i,polarity:i%2?-1:1,charge:i===2?60:100})
 assert.equal(serviceAction(s,{type:'insertCell',index:0,polarity:1}),null)
 s=apply(s,{type:'switch',index:0,value:1})
 s=apply(s,{type:'switch',index:1,value:-1})
 assert.equal(finishService(part,s),null)
 const result=finishService(part,completed(s)),next={...part,electric:result}
 assert.equal(result.battery,60)
 assert.deepEqual(result.switches,[1,-1])
 assert.equal(batteryCells(next)[2].charge,60)
 assert.ok(Math.abs(batteryVoltage(next)-8.8)<1e-10)
 assert.equal(JSON.stringify(part),original)
 const restored=startService(JSON.parse(JSON.stringify(next)))
 assert.deepEqual(restored.cells,result.cells)
 assert.deepEqual(restored.switches,[1,-1])
})
test('85825 provides independent motor directions, no phantom power and rejects nonexistent ports',()=>{
 let s=opened()
 for(let i=0;i<6;i++)s=apply(s,{type:'insertCell',index:i,polarity:i%2?-1:1,charge:100})
 s=apply(s,{type:'switch',index:0,value:1});s=apply(s,{type:'switch',index:1,value:-1})
 const hub={...part,electric:finishService(part,completed(s))}
 const motor=(id,port)=>({id,design:'u9479c01',electric:{hubId:hub.id,port,power:100,stop:'coast'}})
 const a=motor('a',0),b=motor('b',1),c=motor('c',2)
 assert.equal(supplyPortCount('85825'),2)
 assert.equal(supplyPortCount('85824'),4)
 assert.equal(motorSupply(a,[a,b,part]).powered,false)
 const forward=motorSupply(a,[a,b,hub]),backward=motorSupply(b,[a,b,hub])
 assert.equal(forward.powered,true)
 assert.equal(forward.voltage,1)
 assert.ok(forward.speed>0&&backward.speed<0)
 assert.ok(motorTorque(forward,0)>0&&motorTorque(backward,0)<0)
 assert.equal(motorSupply(c,[c,hub]).powered,false)
 assert.equal(motorSupply(a,[a,motor('duplicate',0),hub]).reason,'port')
 const off={...hub,electric:{...hub.electric,switches:[0,-1]}}
 assert.equal(motorSupply(a,[a,off]).speed,0)
 const cells=hub.electric.cells.slice();cells[2]=null
 assert.equal(motorSupply(a,[a,{...hub,electric:{...hub.electric,cells}}]).powered,false)
})
test('85825 service geometry is available as all nine original components in local LDraw packs',async()=>{
 const library=JSON.parse(await readFile(new URL('../catalog/parts-library.json',import.meta.url),'utf8'))
 const section=library.sections.find(s=>s.parts.some(p=>String(p[0])==='85825'))
 assert.ok(section,'85825 missing from local catalogue')
 const row=section.parts.find(p=>String(p[0])==='85825')
 const [, , , ,pack,commonPack='common']=row
 const load=async name=>JSON.parse(gunzipSync(await readFile(new URL('../assets/ldraw/'+section.assetPath+'/'+name+'.json.gz',import.meta.url))))
 const common=await load(commonPack||'common'),data=pack===commonPack?common:await load(pack)
 const lookup=name=>data[name]??common[name]
 const source=lookup('85825.dat')
 assert.ok(source)
 const refs=typeOneRefs(source)
 assert.deepEqual(refs.map(r=>r.file.toLowerCase()).sort(),[
 '24852c02.dat','24849.dat','24854.dat','24854.dat','80737.dat','69702.dat','69702.dat','69702.dat','69702.dat'].sort())
 const pending=refs.map(r=>r.file.toLowerCase()),seen=new Set()
 while(pending.length){
  const name=pending.pop();if(seen.has(name))continue;seen.add(name)
  const file=lookup(name);assert.ok(file,'Missing local dependency: '+name)
  for(const ref of typeOneRefs(file)){
   const lower=ref.file.replaceAll('\\','/').toLowerCase()
   pending.push(lower.startsWith('s/')?'parts/'+lower:lower.startsWith('48/')?'p/'+lower:lower)
  }
 }
 assert.equal(refs.filter(r=>r.file==='69702.dat').length,4)
 assert.equal(refs.find(r=>r.file==='24849.dat').values[1],50)
})
