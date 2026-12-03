import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {sections,closure,packText,normalize} from '../scripts/build-auth-vehicle.mjs'
import {renderPreview} from '../scripts/render-auth-vehicle.mjs'
import {showcasePose,staticShowcase,LOOP} from '../src/menu/auth-vehicle-motion.js'
test('showcase returns to exact assembled transforms',()=>{
 assert.equal(showcasePose(0).separation,0)
 assert.equal(showcasePose(8).separation,.5)
 assert.equal(showcasePose(12).separation,1)
 assert.equal(showcasePose(17.5).separation,.5)
 assert.deepEqual(showcasePose(LOOP),showcasePose(0))
 assert.equal(staticShowcase({reducedMotion:true}),true)
 assert.equal(staticShowcase({cores:2}),true)
 assert.equal(staticShowcase({deviceMemory:8,cores:8}),false)
})
test('dependency closure preserves transforms and reports missing geometry',()=>{
 const local=sections('0 FILE Main.ldr\n1 16 0 0 0 1 0 0 0 1 0 0 0 1 S\\Part.DAT\n0 FILE s\\part.dat\n3 16 0 0 0 20 0 0 0 20 0\n')
 const r=closure('main.ldr',local);assert.equal(r.missing.size,0)
 assert.match(packText(r.found),/1 16 0 0 0 1 0 0 0 1 0 0 0 1 parts\/s\/part.dat/)
 local.delete('parts/s/part.dat')
 assert.deepEqual([...closure('main.ldr',local).missing],['parts/s/part.dat'])
})
test('fallback is a transparent PNG rendered from triangles',()=>{
 const local=sections('0 FILE main.ldr\n3 25 0 0 0 40 0 0 0 40 10\n')
 const img=renderPreview(local,'0 !COLOUR Orange CODE 25 VALUE #FF8000',normalize,64,64)
 assert.equal(img.subarray(1,4).toString(),'PNG');assert.equal(img.readUInt32BE(16),64);assert.equal(img.readUInt32BE(20),64)
})
test('the original model and its attribution are retained',()=>{
 const raw=readFileSync(new URL('../assets/startup/42099-1.mpd',import.meta.url),'utf8'),data=sections(raw)
 assert.equal(data.size,97)
 assert.match(raw,/Philippe Hurbain \[Philo\]/)
 assert.match(raw,/Redistributable under CCAL version 2.0/)
 const main=data.get('42099 - main.ldr')
 assert.equal(main.split('\n').filter(l=>l.endsWith('15038.dat')).length,4)
 assert.equal(main.split('\n').filter(l=>l.endsWith('23798.dat')).length,4)
 assert.ok(data.has('42099 - frontaxle.ldr')&&data.has('42099 - rearaxle.ldr'))
})

test('equivalent duplicate MPD sections are accepted, conflicting ones rejected',()=>{
 const first='0 FILE a.dat\n2 24 0 0 0 1 1 1\n'
 const duplicate='0 FILE A.DAT\n\n2 24  0 0 0 1 1 1\n'
 assert.equal(sections(first+duplicate).size,1)
 assert.throws(()=>sections(first+'0 FILE a.dat\n2 24 0 0 0 2 2 2\n'),/Conflicting MPD section/)
})
test('actual bundled Technic MPD parses including repeated high resolution primitives',()=>{
 const raw=readFileSync(new URL('../assets/ldraw/technic.mpd',import.meta.url),'utf8')
 const data=sections(raw)
 assert.ok(data.has('p/48/1-4edge.dat'))
 assert.ok(data.has('p/48/1-4cyli.dat'))
})
