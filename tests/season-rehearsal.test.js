import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createSeasonRehearsalHandler,validateRehearsalSubmit,validateRehearsalReview,rehearsalRanking} from '../server/season-rehearsal.js'
import {createBrickLabServer} from '../server/http.js'
import {fileURLToPath} from 'node:url'
const id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const other='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
const scores={functionality:400,complexity:250,originality:200,appearance:150}
const submit={projectId:id,revision:1,rulesVersion:'draft-1',acknowledgeRehearsal:true}
test('rehearsal validates exact rules version, acknowledgement and integer scores',()=>{
 assert.deepEqual(validateRehearsalSubmit(submit),{projectId:id,revision:1,rulesVersion:'draft-1'})
 for(const bad of [{...submit,acknowledgeRehearsal:false},{...submit,revision:1.5},{...submit,projectId:'bad'},{...submit,rulesVersion:'wrong'}])assert.throws(()=>validateRehearsalSubmit(bad),/invalid_rehearsal/)
 assert.deepEqual(validateRehearsalReview({action:'score',scores,note:' ok '}),{action:'score',scores,note:'ok'})
 for(const bad of [{action:'score',scores:{...scores,appearance:151},note:''},{action:'reject',note:''},{action:'withdraw',scores,note:''}])assert.throws(()=>validateRehearsalReview(bad))
})
test('only scored entries appear in rehearsal ranking, equal totals use declared priorities',()=>{
 const rows=[{id,state:'scored',title:'A',scores:{...scores,functionality:390},submittedAt:'2026-12-01T10:00:00Z'},{id:other,state:'scored',title:'B',scores:{...scores,appearance:140},submittedAt:'2026-12-01T11:00:00Z'},{id:'hidden',state:'withdrawn'}]
 assert.deepEqual(rehearsalRanking(rows),[{id:other,title:'B',total:990,position:1},{id,title:'A',total:990,position:2}])
})
test('rehearsal routes require administrator and same-origin writes; public contest stays closed',async t=>{
 let role='user',writes=0,readCalls=0
 const doc={format:'bricklab-3d',version:1,name:'Original',parts:[{id:'p',design:'3702'}],connections:[]}
 const store={
  getSession:async()=>({id,admin:role==='admin'}),
  getProject:async()=>({document:doc}),
  seasonRehearsalList:async()=>{readCalls++;return []},
  seasonRehearsalSubmit:async()=>{writes++;return other},
  seasonRehearsalSnapshot:async()=>doc,
  seasonRehearsalReview:async()=>{writes++}
 }
 const root=fileURLToPath(new URL('../',import.meta.url))
 const origin='http://localhost:8080',base='/api/admin/season-01/rehearsal'
 const server=createBrickLabServer({root,seasonRehearsal:createSeasonRehearsalHandler({store,origin})})
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 t.after(()=>new Promise(resolve=>server.close(resolve)))
 const url='http://127.0.0.1:'+server.address().port
 const cookie='bricklab_session='+ 'a'.repeat(64)
 const get=(path,headers={})=>fetch(url+path,{headers})
 const post=(path,input,requestOrigin=origin)=>fetch(url+path,{method:'POST',headers:{cookie,origin:requestOrigin,'Content-Type':'application/json'},body:JSON.stringify(input)})
 assert.equal((await get(base)).status,401)
 assert.equal((await get(base,{cookie})).status,403)
 assert.equal(readCalls,0)
 role='admin'
 assert.equal((await post(base+'/entries',submit,'https://evil.invalid')).status,403)
 assert.equal((await post(base+'/entries',{...submit,acknowledgeRehearsal:false})).status,400)
 assert.equal(writes,0)
 assert.equal((await post(base+'/entries',submit)).status,200)
 assert.equal(writes,1)
 const res=await get(base,{cookie})
 assert.equal(res.headers.get('cache-control'),'private, no-store')
 assert.equal((await res.json()).publicEntriesOpen,false)
 assert.deepEqual((await (await get(base+'/entries/'+other+'/snapshot',{cookie})).json()).document,doc)
 assert.equal((await post(base+'/entries/'+other+'/review',{action:'score',scores,note:''})).status,200)
 assert.equal(writes,2)
 assert.equal((await post('/api/championships/submit',submit)).status,405)
})
