import {test} from 'node:test'
import assert from 'node:assert/strict'
import {commerceEventTemplate,receiptTemplate,renderMail} from '../server/mail-templates.js'
import {createCommerceMailer,startCommerceMail} from '../server/commerce-mail.js'
import {createReceiptMailer} from '../server/receipt-delivery.js'
import {createMailer} from '../server/mail.js'

const order={event_id:'8',event:'succeeded',order_number:8,sku:'supporter',title:'Supporter <img src=x onerror=alert(1)>',amount_kopecks:4900,email:'buyer@example.invalid',occurred_at:'2026-11-29T14:00:00Z'}
const env={BRICKLAB_MAIL_USER:'test',BRICKLAB_MAIL_KEY:'test',BRICKLAB_MAIL_FROM:'shop@example.invalid'}
const receipt='https://lknpd.nalog.ru/api/v1/receipt/000000000000/fixture123/print'

test('customer mail safely escapes product titles, includes order, price and plain text',()=>{
 const m=commerceEventTemplate(order)
 assert.match(m.subject,/BL-000008/)
 assert.match(m.html,/49\.00 ₽/)
 assert.ok(m.html.includes('&lt;img'))
 assert.ok(!m.html.includes('<img src=x'))
 assert.ok(m.text.includes('49.00 ₽'))
 assert.match(m.html,/role="presentation"/)
 assert.throws(()=>renderMail({heading:'Test',action:{url:'https://example.invalid/',label:'bad'}}))
})
test('Plus, Founder and refund templates describe the correct event',()=>{
 assert.match(commerceEventTemplate({...order,sku:'plus-1'}).html,/BRICKLAB PLUS/)
 assert.match(commerceEventTemplate({...order,sku:'founders-club'}).html,/FOUNDER/)
 const m=commerceEventTemplate({...order,event:'refunded'})
 assert.match(m.text,/ЮKassa подтвердила полный возврат/)
 assert.match(m.text,/не означает, что деньги уже поступили/)
 assert.match(commerceEventTemplate({...order,event:'receipt_canceled'}).text,/Аннулирование чека НПД подтверждено/)
 assert.throws(()=>commerceEventTemplate({...order,event:'canceled'}))
})
test('receipt template and transport retain actual FNS link and plain-text fallback',async()=>{
 const data={...order,receipt_url:receipt}
 assert.ok(receiptTemplate(data).html.includes(receipt))
 const sent=[]
 await createReceiptMailer(env,async m=>sent.push(m))(data)
 assert.equal(sent[0].to,order.email)
 assert.ok(sent[0].text.includes(receipt))
 assert.ok(sent[0].html.includes(receipt))
 await assert.rejects(createReceiptMailer(env,async()=>{} )({...data,receipt_url:'https://evil.invalid/'}))
})
test('account security code remains in both variants and is never placed in a link',async()=>{
 const sent=[]
 await createMailer(env,async m=>sent.push(m))({email:order.email,purpose:'register',code:'123456'})
 assert.match(sent[0].text,/123-456/)
 assert.match(sent[0].html,/123-456/)
 assert.match(sent[0].html,/30 минут/)
 assert.doesNotMatch(sent[0].html,/href="[^"]*123-456/)
})
test('customer mail only acknowledges accepted sends and retries failures',async()=>{
 const sent=[],ack=[]
 let fail=true
 const store={claimCommerceCustomerMail:async()=>[order],ackCommerceCustomerMail:async id=>{ack.push(id);return true}}
 const mailer=createCommerceMailer(env,async m=>{if(fail)throw Error('offline');sent.push(m)})
 const w=startCommerceMail({store,mailer,logger:{warn(){}}})
 try{
  await w.tick();assert.deepEqual(ack,[])
  fail=false;await w.tick();assert.deepEqual(ack,['8'])
  assert.equal(sent[0].to,order.email)
 }finally{await w.stop()}
 assert.equal(createCommerceMailer({}),null)
})
