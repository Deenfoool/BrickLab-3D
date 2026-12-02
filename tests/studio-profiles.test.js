import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {validateStudioGeometry} from '../src/editor/studio-geometry.js'
import {deriveStudioProfiles,registerStudioProfiles,studioPorts,softAxleTipPort,studioGeometryDigest} from '../src/mechanics/studio-profiles.js'

const row=(matrix='1 0 0 0 1 0 0 0 1',origin='-70 0 0')=>'1 16 '+origin+' '+matrix+' softaxleendtip.dat'
test('soft axle end uses the actual local transform and two physical sections',()=>{
 const straight=softAxleTipPort(row(),'tip')
 assert.deepEqual(straight.start,[-110,0,0])
 assert.deepEqual(straight.axis,[1,0,0])
 assert.deepEqual(straight.reference,[0,1,0])
 assert.deepEqual(straight.sections,[{shape:'R',radius:4,length:20},{shape:'A',radius:6,length:20}])
 assert.equal(straight.flexible,true)
 const bent=softAxleTipPort(row('0 0 -1 0 1 0 1 0 0','0 0 20'),'tip')
 assert.deepEqual(bent.start,[0,0,-20])
 assert.deepEqual(bent.axis,[0,0,1])
 for(const matrix of ['2 0 0 0 1 0 0 0 1','-1 0 0 0 1 0 0 0 1','1 .2 0 0 1 0 0 0 1','NaN 0 0 0 1 0 0 0 1'])
  assert.equal(softAxleTipPort(row(matrix),'tip'),null)
})

test('embedded design names alone cannot authorize a mechanical profile',async()=>{
 const fake={version:1,parts:{'studio-4368':{sourceDesign:'4368',file:'cam.dat'},'studio-flex-32199-2':{sourceDesign:'32199',file:'flex.dat'}},
  files:{'cam.dat':'2 16 0 0 0 1 0 0','flex.dat':row()+'\n'+row('1 0 0 0 1 0 0 0 1','70 0 0'),'softaxleendtip.dat':'2 16 0 0 0 1 0 0'}}
 const pack=validateStudioGeometry(fake)
 assert.equal((await deriveStudioProfiles(pack)).size,0)
 const first=await studioGeometryDigest(pack,'flex.dat')
 fake.files['softaxleendtip.dat']='2 16 0 0 0 2 0 0'
 const changed=validateStudioGeometry(fake)
 assert.notEqual(await studioGeometryDigest(changed,'flex.dat'),first)
 const release=await registerStudioProfiles(pack)
 assert.equal(studioPorts('studio-4368'),undefined)
 assert.equal(studioPorts('studio-flex-32199-2'),undefined)
 release()
})

// Run locally with the private reference model, never add it to the repository.
test('optional original Supra pack recognizes checked geometry and clears the session',
 {skip:!process.env.BRICKLAB_SUPRA_REFERENCE},async()=>{
 const doc=JSON.parse(await readFile(process.env.BRICKLAB_SUPRA_REFERENCE,'utf8'))
 const pack=validateStudioGeometry(doc.studioGeometry)
 const profiles=await deriveStudioProfiles(pack)
 assert.equal(profiles.get('studio-4368').length,1)
 assert.equal(profiles.get('studio-4369').length,2)
 assert.equal(profiles.get('studio-7244-part').length,3)
 assert.equal(profiles.get('studio-7101-part').length,5)
 assert.equal(profiles.get('studio-4369')[0].role,'cam-follower')
 assert.equal(doc.parts.filter(p=>p.design==='studio-4369').length,6)
 assert.deepEqual(profiles.get('studio-62821b').find(p=>p.crown).carrierAxis.start,[0,-36.25,0])
 assert.equal(doc.parts.filter(p=>p.design==='studio-4368').length,6)
 for(const id of ['studio-flex-32199-2','studio-flex-32199-5'])assert.equal(profiles.get(id).length,2)
 const release=await registerStudioProfiles(pack)
 try{
  assert.ok(studioPorts('studio-4368'))
  await assert.rejects(registerStudioProfiles(pack),/studio_profile_conflict/)
 }finally{release()}
 assert.equal(studioPorts('studio-4368'),undefined)
 assert.equal(studioPorts('studio-flex-32199-2'),undefined)
 assert.equal((await deriveStudioProfiles(pack,{needed:new Set()})).size,0)
 const forged={...pack,files:{...pack.files,'4368.dat':pack.files['4368.dat']+'\n2 16 0 0 0 0 0 1'}}
 assert.ok(!(await deriveStudioProfiles(forged)).has('studio-4368'))
})
