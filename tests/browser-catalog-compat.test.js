import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {loadCatalogJson,fetchCatalogJson} from '../src/catalog/load-json.js'
test('loads the same catalog data from file URLs used by Node tests',async()=>{
 const url=new URL('../catalog/inline-engine-parts.json?v=test',import.meta.url)
 const expected=JSON.parse(await readFile(url,'utf8'))
 const first=loadCatalogJson(url);assert.equal(first,loadCatalogJson(url));assert.deepEqual(await first,expected)
})
test('browser loader reads JSON without import attributes and reports HTTP and parsing failures',async()=>{
 const url=new URL('https://bricklab.example/catalog/test.json?v=1')
 assert.deepEqual(await fetchCatalogJson(url,async (href,options)=>{assert.equal(href,url.href);assert.equal(options.credentials,'same-origin');return {ok:true,json:async()=>({a:1})}}),{a:1})
 await assert.rejects(fetchCatalogJson(url,async()=>({ok:false,status:404})),/HTTP 404/)
 await assert.rejects(fetchCatalogJson(url,async()=>({ok:true,json:async()=>{throw Error('bad')}})),/Invalid catalog JSON/)
})
test('editor catalog entry points contain no JSON import attributes or toReversed',async()=>{
 for(const name of ['editor/parts-data.js','mechanics/catalog.js','sets/catalog.js','sets/instruction-sources.js','sets/instruction-theme.js']){
  const source=await readFile(new URL('../src/'+name,import.meta.url),'utf8')
  assert.doesNotMatch(source,/\bwith\s*\{\s*type\s*:\s*['"]json/);assert.doesNotMatch(source,/\.toReversed\(/)
 }
})
