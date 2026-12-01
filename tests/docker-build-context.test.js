import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
const root=new URL('../',import.meta.url)
test('Docker build scripts are explicitly included in the otherwise excluded scripts directory',()=>{
 const rules=readFileSync(new URL('.dockerignore',root),'utf8').split(/\r?\n/).map(x=>x.trim()).filter(x=>x&&!x.startsWith('#'))
 const docker=readFileSync(new URL('Dockerfile',root),'utf8')
 const sources=[...docker.matchAll(/^COPY\s+(?:--\S+\s+)*(scripts\/\S+)\s+\S+/gm)].map(m=>m[1])
 assert.ok(sources.length>0)
 const exclusion=rules.lastIndexOf('scripts/*')
 assert.ok(exclusion>=0,'keep unrelated operational scripts outside the Docker context')
 for(const source of sources){
  assert.ok(existsSync(new URL(source,root)),source+' must exist')
  assert.ok(rules.lastIndexOf('!'+source)>exclusion,source+' must be explicitly allowed after scripts/*')
 }
})
