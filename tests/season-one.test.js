import {test} from 'node:test'
import assert from 'node:assert/strict'
import {seasonOne,seasonPhase,scoreEntry,compareEntries} from '../src/menu/season-one.js'
import {createSeasonPages} from '../server/season-pages.js'
import {createBrickLabServer} from '../server/http.js'
import {fileURLToPath} from 'node:url'

test('season remains a draft even after planned start or result date',()=>{
 for(const stamp of ['2026-12-01','2026-12-07T00:00:00+03:00','2026-12-31','2027-01-11'])assert.equal(seasonPhase(Date.parse(stamp)),'draft')
 const approved={...seasonOne,approved:true}
 assert.equal(seasonPhase(Date.parse('2026-12-06T23:59:59+03:00'),approved),'scheduled')
 assert.equal(seasonPhase(Date.parse(seasonOne.start),approved),'submissions')
 assert.equal(seasonPhase(Date.parse(seasonOne.close),approved),'review')
})
test('scores are bounded and tie-breaking never depends on likes or Plus',()=>{
 const scores={functionality:400,complexity:250,originality:200,appearance:150}
 assert.equal(scoreEntry(scores),1000)
 for(const value of [null,{}, {...scores,functionality:401},{...scores,appearance:-1},{...scores,originality:1.5},{...scores,complexity:'250'},{...scores,likes:100}])assert.throws(()=>scoreEntry(value),/invalid_scores/)
 const a={scores:{...scores,functionality:350,complexity:200},submittedAt:'2026-12-08T10:00:00Z',likes:10000}
 const b={scores:{...scores,functionality:400,complexity:150},submittedAt:'2026-12-09T10:00:00Z',likes:0}
 assert.equal(scoreEntry(a.scores),scoreEntry(b.scores))
 assert.ok(compareEntries(a,b)>0)
 assert.ok(compareEntries({...a,scores:b.scores},b)<0)
})
test('draft page is noindex, bilingual and has no signup or checkout',async()=>{
 const get=createSeasonPages()
 for(const path of ['/championships/season-01','/championships/season-01/en','/championships/season-01/rules','/championships/season-01/rules/en']){
  const page=await get(path)
  assert.match(page.body,/noindex,follow/)
  assert.match(page.body,/draft|проект|Проект|В ПОДГОТОВКЕ/)
  assert.doesNotMatch(page.body,/<form|checkout|metrika/)
 }
 assert.match((await get('/showcase')).body,/demo=gearbox#examples/)
 assert.equal(await get('/api/championships/submit'),null)
})
test('share pages respect the publication switch and author visibility, escape all metadata',async()=>{
 const id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',authorId='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
 const row={id,authorId,title:'<script>alert(1)</script>',description:'" unsafe <img>',author:'Builder',partCount:123,imageCount:1}
 let calls=0,visible=true
 const store={listPublicBuilds:async()=>[row],getPublicBuild:async()=>{calls++;return row},getPublicCard:async()=>visible?{id:authorId}:null}
 const disabled=createSeasonPages({store})
 assert.equal(await disabled('/showcase/build/'+id),null)
 assert.equal(calls,0)
 const get=createSeasonPages({store,publicBuilds:true})
 const page=await get('/showcase/build/'+id)
 assert.match(page.body,/&lt;script&gt;/)
 assert.doesNotMatch(page.body,/<script>alert/)
 assert.match(page.body,new RegExp('/api/community/build/'+id+'/image/0'))
 assert.match(page.body,/noindex,follow/)
 assert.match((await get('/showcase')).body,new RegExp('/showcase/build/'+id))
 visible=false
 assert.equal(await get('/showcase/build/'+id),null)
 assert.doesNotMatch((await get('/showcase')).body,new RegExp(id))
})
test('HTTP serves direct season links without enabling a write endpoint',async t=>{
 const server=createBrickLabServer({root:fileURLToPath(new URL('../',import.meta.url))})
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 t.after(()=>new Promise(resolve=>server.close(resolve)))
 const origin='http://127.0.0.1:'+server.address().port
 const page=await fetch(origin+'/championships/season-01')
 assert.equal(page.status,200)
 assert.match(await page.text(),/В ПОДГОТОВКЕ/)
 const head=await fetch(origin+'/showcase',{method:'HEAD'})
 assert.equal(head.status,200);assert.equal(await head.text(),'')
 const post=await fetch(origin+'/api/championships/submit',{method:'POST'})
 assert.equal(post.status,405)
})
