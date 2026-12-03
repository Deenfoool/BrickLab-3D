import test from 'node:test'
import assert from 'node:assert/strict'
import {Readable} from 'node:stream'
import {createPresence,createControlCenterHandler,validateSupportAttachment,crmFilters} from '../server/control-center.js'
test('presence deduplicates tabs and accounts, expires inactive visitors, and counts kinematics',()=>{
 let now=1000000;const p=createPresence({clock:()=>now,max:3})
 p.beat('g:a','','home');p.beat('g:a','','sets');assert.equal(p.snapshot().online,1)
 p.beat('u:a','a','kinematics','g:a');p.beat('u:a','a','kinematics','g:b')
 assert.deepEqual(p.snapshot(),{online:1,registered:1,guests:0,editor:1,sets:0,kinematics:1})
 assert.deepEqual(p.users(['a','b']),['a'])
 now+=90000;assert.equal(p.snapshot().online,0)
})
test('control API enforces same-origin, admin and bounded validation',async()=>{
 const origin='https://bricklab-3d.ru',token='a'.repeat(64),uid='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
 let calls=0,registryCalls=0,admin=false
 const handler=createControlCenterHandler({origin,store:{getSession:async()=>({id:uid,admin}),supportControl:async()=>{calls++;return {items:[]}},controlDiagnosticReports:async()=>{registryCalls++;return []},controlCrmList:async(actor,filters,online)=>({actor,filters,online,items:[]})}})
 async function request(route,data,headers={}){
  const req=Readable.from([Buffer.from(JSON.stringify(data))]);req.url='/api/control/'+route;req.method='POST';req.headers={origin,'content-type':'application/json','user-agent':'Mozilla/5.0',...headers}
  let status,result,head;await handler(req,{writeHead(s,h){status=s;head=h},end(d){result=JSON.parse(d)}},req.url)
  return {status,result,head}
 }
 assert.equal((await request('support',{action:'list'},{origin:'https://evil.example'})).status,403)
 assert.equal((await request('admin',{action:'admin_list'})).status,401)
 const cookie={cookie:'__Host-bricklab_session='+token}
 assert.equal((await request('admin',{action:'admin_list'},cookie)).status,403)
 assert.equal((await request('support',{action:'admin_list'},cookie)).status,400)
 assert.equal(calls,0)
 const r=await request('support',{action:'list'});assert.equal(r.status,200);assert.match(r.head['Set-Cookie'],/HttpOnly/);assert.equal(calls,1)
 assert.equal((await request('admin',{action:'crm_list'},cookie)).status,403)
 assert.equal((await request('admin',{action:'diagnostic_registry',days:30},cookie)).status,403)
 assert.equal((await request('support',{action:'diagnostic_registry',days:30},cookie)).status,400)
 assert.equal(registryCalls,0)
 admin=true;assert.equal((await request('admin',{action:'admin_list'},cookie)).status,200)
 assert.equal((await request('admin',{action:'diagnostic_registry',days:999},cookie)).status,400)
 assert.equal((await request('admin',{action:'diagnostic_registry',days:30},cookie)).result.groupCount,0)
 assert.equal(registryCalls,1)
 assert.equal((await request('support',{action:'send',id:'invalid',body:'hi'},cookie)).status,400)
 assert.equal((await request('admin',{action:'crm_list',sort:'bad'},cookie)).status,400)
 const crm=await request('admin',{action:'crm_list',status:'blocked',offset:30},cookie);assert.equal(crm.status,200);assert.equal(crm.result.filters.status,'blocked');assert.equal(crm.result.filters.offset,30);assert.equal(crm.result.actor,uid)
})

test('attachments accept only bounded screenshots and BrickLab JSON documents',()=>{
 const data=Buffer.from(JSON.stringify({format:'bricklab-3d',version:1,name:'test',parts:[],connections:[]})).toString('base64')
 assert.equal(validateSupportAttachment({name:'test.bricklab',mime:'application/json',data}),true)
 assert.equal(validateSupportAttachment({name:'../test.bricklab',mime:'application/json',data}),false)
 assert.equal(validateSupportAttachment({name:'test.html',mime:'text/html',data}),false)
 assert.equal(validateSupportAttachment({name:'fake.png',mime:'image/png',data}),false)
})

test('CRM filters validate combinations, sort and pagination',()=>{
 assert.deepEqual(crmFilters({status:'blocked',plan:'plus',presence:'offline',sort:'activity',q:' test ',offset:30,limit:30}),{q:'test',offset:30,limit:30,status:'blocked',plan:'plus',presence:'offline',verification:'all',telegram:'all',sort:'activity'})
 for(const d of [{sort:'sql'},{limit:1000},{offset:-1},{q:42},{q:'a\u0000b'},{presence:'unknown'}])assert.equal(crmFilters(d),null)
})
