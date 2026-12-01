import {test} from 'node:test'
import assert from 'node:assert/strict'
import {bricklabQR} from '../src/menu/bricklab-qr.js'
function digest(matrix){let h=2166136261;for(const bit of matrix.flat())h=Math.imul(h^(bit?49:48),16777619)>>>0;return h.toString(16)}
test('QR byte mode matches independent version 5-L mask 0 reference matrices',()=>{
 const samples=[['https://bricklab-3d.ru/championships/season-01','b3ea06bb'],['https://bricklab-3d.ru/showcase/build/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/en','a58b5bf']]
 for(const [url,expected] of samples){const qr=bricklabQR(url);assert.equal(qr.length,37);assert.ok(qr.every(row=>row.length===37));assert.equal(digest(qr),expected)}
 assert.throws(()=>bricklabQR('a'.repeat(107)));assert.throws(()=>bricklabQR('Привет'))
})
