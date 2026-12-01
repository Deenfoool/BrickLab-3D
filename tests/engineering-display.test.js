import test from 'node:test'
import assert from 'node:assert/strict'
import {publicBuildCover,contestCover,resultValues} from '../src/menu/engineering-display.js'
test('covers only use same-origin public build IDs',()=>{
 const id='12345678-1234-1234-1234-123456789abc'
 assert.equal(publicBuildCover(id),'/api/community/build/'+id+'/image/0')
 for(const invalid of [null,undefined,'https://evil.invalid','../private','a'.repeat(36)])assert.equal(publicBuildCover(invalid),null)
})
test('standings display only validated scores and finalized ranks',()=>{
 const item={rank:1,title:'Test',author:'Builder',functionality:400,complexity:250,originality:200,appearance:150}
 assert.deepEqual(resultValues(item),[1,'Test','Builder',400,250,200,150,1000])
 assert.deepEqual(resultValues({...item,rank:null,appearance:null}),[null,'Test','Builder',400,250,200,null,null])
 assert.equal(resultValues({...item,complexity:251}).at(-1),null)
})

test('contest cover takes precedence, with public build fallback only when available',()=>{
 const id='12345678-1234-1234-1234-123456789abc'
 assert.equal(contestCover({id,coverAvailable:true,buildId:id,buildImages:1}),'/api/championships/season-01/entries/'+id+'/cover')
 assert.equal(contestCover({id:'invalid',coverAvailable:true,buildId:id,buildImages:1}),publicBuildCover(id))
 assert.equal(contestCover({id,coverAvailable:false,buildId:id,buildImages:0}),null)
})
