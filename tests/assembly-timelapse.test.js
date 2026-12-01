import test from 'node:test'
import assert from 'node:assert/strict'
import {orderedReplayParts,replayFrame} from '../src/editor/timelapse-plan.js'
import {validateStudioGeometry,studioModelText} from '../src/editor/studio-geometry.js'
test('source order and 2833 parts finish within one minute',()=>{
 const parts=Array.from({length:2833},(_,i)=>({id:String(i)}))
 assert.equal(orderedReplayParts({parts}).length,2833)
 assert.deepEqual(orderedReplayParts({parts,customInstructions:[{ids:['5','5','3','missing']}]},new Set(['3'])).slice(0,2).map(p=>p.id),['5','0'])
 assert.equal(replayFrame(0,60,2833).started,0)
 assert.equal(replayFrame(52,60,2833).completed,2833)
 assert.equal(replayFrame(59,60,2833).done,false)
 assert.equal(replayFrame(60,60,2833).done,true)
})
const pack=()=>({version:1,parts:{'studio-demo':{file:'a.dat',sourceDesign:'demo'}},files:{'a.dat':'0 BFC CERTIFY CCW\n1 16 0 0 0 1 0 0 0 1 0 0 0 1 b.dat','b.dat':'3 16 0 0 0 10 0 0 0 10 0'}})
test('closed geometry pack emits an embedded model',()=>{const p=validateStudioGeometry(pack());assert.match(studioModelText(p,'studio-demo'),/0 FILE b.dat/)})
test('reject external references and cycles',()=>{const p=pack();p.files['b.dat']='1 16 0 0 0 1 0 0 0 1 0 0 0 1 external.dat';assert.throws(()=>validateStudioGeometry(p));p.files['b.dat']='1 16 0 0 0 1 0 0 0 1 0 0 0 1 a.dat';assert.throws(()=>validateStudioGeometry(p))})
test('reject invalid coordinates, excessive expansion, and arbitrary directives',()=>{const p=pack();p.files['b.dat']='3 16 Infinity 0 0 0 1 0 0 0 1';assert.throws(()=>validateStudioGeometry(p));p.files['b.dat']='0 !TEXMAP START PLANAR https://invalid.example/a\n3 16 0 0 0 10 0 0 0 10 0';assert.doesNotMatch(studioModelText(validateStudioGeometry(p),'studio-demo'),/TEXMAP/)})

test('last part lands before the final hold',()=>{const f=replayFrame(51.99,60,2833);assert.equal(f.started,2833);assert.ok(f.offset(2832)<.01);assert.equal(replayFrame(52,60,2833).offset(2832),0)})

test('Studio accepts canonical LDraw commands and mixed line endings without weakening field counts',()=>{
 const p=pack()
 p.files['b.dat']='0 BFC CERTIFY CCW\r2 24 0 0 0 10 0 0\r\n3 16 0 0 0 10 0 0 0 10 0\n4 16 0 0 0 10 0 0 10 10 0 0 10 0\r5 24 0 0 0 10 0 0 0 10 0 10 10 0'
 const validated=validateStudioGeometry(p)
 assert.equal(validated.files['b.dat'].split('\n').length,5)
 p.files['b.dat']+='\n3 16 0 0 0 10 0 0 0 10'
 assert.throws(()=>validateStudioGeometry(p),/invalid_studio_geometry \(b\.dat:6; type 3; expected 11 fields; got 10\)/)
})
