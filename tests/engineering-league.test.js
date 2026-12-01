import test from 'node:test'
import assert from 'node:assert/strict'
import {validateEntry,validateReview,createEngineeringHandler} from '../server/engineering-league.js'
const origin='https://bricklab-3d.ru', base='/api/championships/season-01'
const entry={projectId:'12345678-1234-1234-1234-123456789abc',revision:1,rulesVersion:'a'.repeat(64),description:' Original work ',acceptRules:true,adultResident:true,originalAuthor:true,publicationConsent:true}
test('entry requires exact revision, rule hash and explicit declarations',()=>{
 assert.equal(validateEntry(entry).description,'Original work')
 for(const key of ['acceptRules','adultResident','originalAuthor','publicationConsent'])assert.throws(()=>validateEntry({...entry,[key]:false}))
 assert.throws(()=>validateEntry({...entry,revision:0}))
 assert.throws(()=>validateEntry({...entry,rulesVersion:'draft'}))
 assert.throws(()=>validateReview({action:'score',note:'test',scores:{functionality:9999}}))
 assert.throws(()=>validateReview({action:'reject',note:''}))
})
async function request(handler,path,method='GET',headers={}){
 let status,data
 const req={url:path,method,headers}
 const res={writeHead(n){status=n},end(s){data=JSON.parse(s)}}
 assert.equal(await handler(req,res,path),true)
 return {status,data}
}
test('draft rejects submissions, public status is readable, admin is protected',async()=>{
 const handler=createEngineeringHandler({origin,store:{engineeringStatus:async()=>({approved:false,phase:'draft'}),getSession:async()=>({id:'member',admin:false})}})
 assert.equal((await request(handler,base)).data.approved,false)
 const cookie='__Host-bricklab_session='+'a'.repeat(64)
 assert.equal((await request(handler,base+'/submit','POST',{origin,cookie})).status,409)
 assert.equal((await request(handler,base+'/submit','POST',{origin:'https://other.invalid',cookie})).status,403)
 assert.equal((await request(handler,'/api/admin/engineering/season-01/entries','GET',{cookie})).status,403)
 assert.equal((await request(handler,base+'/mine')).status,401)
})
