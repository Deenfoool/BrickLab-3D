import test from 'node:test'
import assert from 'node:assert/strict'
import {auditPackedCatalogs,auditRepository} from '../scripts/audit-shadow-library.mjs'
const source='a'.repeat(40),shadow='b'.repeat(40)
const catalog=()=>({name:'fixture',source,shadow,ldraw:'test',types:[['gear','M',0,[['G',20,10,16]],null,null,false,false]],locations:[[[0,0,0,0,0,1],null]],parts:{'1':[['123456789abc',0,0]]}})
const index={sections:[{id:'technic',parts:[['1'],['2']]}]}
test('packed audit accepts non-insertable gear profiles and reports coverage gaps',()=>{
 const r=auditPackedCatalogs([catalog()],index)
 assert.deepEqual(r.issues,[]);assert.equal(r.ports,1);assert.deepEqual(r.coverage[0].notPacked,['2'])
})
test('packed audit detects invalid references, duplicate IDs and malformed axes',()=>{
 const c=catalog();c.locations[0][0][5]=0;c.parts['1'].push(['123456789abc',9,0])
 const codes=auditPackedCatalogs([c],index).issues.map(i=>i.code)
 for(const code of ['invalid-axis','duplicate-id','invalid-endpoint'])assert.ok(codes.includes(code),code)
})
test('all five repository packed catalogs pass structural audit',async()=>{
 const r=await auditRepository()
 assert.deepEqual(r.issues,[])
 assert.equal(r.summary.length,5)
 assert.ok(r.uniqueDesigns>10000);assert.ok(r.ports>200000)
 // Runtime exceptions are reported by the CLI and reviewed separately.
 assert.equal(r.runtime.length,2)
})
