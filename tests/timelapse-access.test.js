import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {createBrickLabServer} from '../server/http.js'
import {createTimelapseHandler} from '../server/timelapse-access.js'
const origin='https://bricklab-3d.ru',tokens={owner:'a'.repeat(64),editor:'b'.repeat(64),outsider:'c'.repeat(64)}
const hash=x=>createHash('sha256').update(x).digest('hex')
test('page, protected modules and grants require server-side access; only owner manages grants',async t=>{
 const root=await mkdtemp(join(tmpdir(),'bricklab-studio-'))
 await mkdir(join(root,'src/timelapse'),{recursive:true});await mkdir(join(root,'src/editor'),{recursive:true})
 await writeFile(join(root,'src/timelapse/page.js'),'export const privateStudio=true')
 await writeFile(join(root,'src/editor/timelapse-studio.js'),'export const privateEditor=true')
 const grants=new Set(['editor'])
 const store={
  async getSession(token){const id=Object.keys(tokens).find(id=>hash(tokens[id])===token);return id?{id,username:id,displayName:id}:null},
  async timelapseRole(id){return id==='owner'?'owner':grants.has(id)?'editor':'none'},
  async timelapseGrants(id){assert.equal(id,'owner');return [...grants].map(username=>({username}))},
  async timelapseSet(id,username,allowed){assert.equal(id,'owner');allowed?grants.add(username):grants.delete(username)}
 }
 const server=createBrickLabServer({root,timelapse:createTimelapseHandler({store,origin,loadPage:async()=>'<h1>Private studio</h1>'})})
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true})})
 const base='http://127.0.0.1:'+server.address().port
 const request=(path,id,options={})=>fetch(base+path,{...options,headers:{...(id?{cookie:'__Host-bricklab_session='+tokens[id]}:{}),...options.headers}})
 for(const path of ['/TimelapseStudio','/TimelapseStudio/','/src/timelapse/page.js?v=1','/src/editor/timelapse-studio.js','/api/timelapse/access']){
  assert.equal((await request(path)).status,401,path)
  assert.equal((await request(path,'outsider')).status,403,path)
  const res=await request(path,'editor');assert.equal(res.status,200,path);assert.equal(res.headers.get('cache-control'),'private, no-store');assert.equal(res.headers.get('x-robots-tag'),'noindex, nofollow')
 }
 assert.equal((await request('/api/timelapse/grants','editor')).status,403)
 assert.equal((await request('/api/timelapse/grants','owner')).status,200)
 const post=(id,username,allowed,source=origin)=>request('/api/timelapse/grants',id,{method:'POST',headers:{Origin:source,'Content-Type':'application/json'},body:JSON.stringify({username,allowed})})
 assert.equal((await post('editor','outsider',true)).status,403)
 assert.equal((await post('owner','outsider',true,'https://evil.invalid')).status,403)
 assert.equal((await post('owner','outsider',true)).status,200)
 assert.equal((await request('/TimelapseStudio','outsider')).status,200)
 assert.equal((await post('owner','editor',false)).status,200)
 assert.equal((await request('/src/timelapse/page.js','editor')).status,403)
 assert.equal((await request('/api/timelapse/access','editor')).status,403)
})
