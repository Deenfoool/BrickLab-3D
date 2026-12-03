import test from 'node:test'
import assert from 'node:assert/strict'
import {supportFaq,supportGreeting} from '../src/menu/support-faq.js'
test('each support category has localized questions and answers',()=>{
 for(const category of ['editor','account','payment','other']){
  const ru=supportFaq(category,'ru'),en=supportFaq(category,'en')
  assert.ok(ru.length>=2);assert.equal(ru.length,en.length)
  for(const [i,item] of ru.entries()){assert.ok(item.question&&item.answer);assert.ok(en[i].question&&en[i].answer);assert.notEqual(item.question,en[i].question)}
 }
 assert.deepEqual(supportFaq('__proto__'),[])
 assert.deepEqual(supportFaq('unknown'),[])
})
test('welcome asks for issue details and optional attachments without pretending to be an operator',()=>{
 assert.match(supportGreeting('ru'),/автоматический помощник/)
 assert.match(supportGreeting('ru'),/скриншот/)
 assert.match(supportGreeting('en'),/automatic assistant/)
 assert.match(supportGreeting('en'),/screenshot/)
})
