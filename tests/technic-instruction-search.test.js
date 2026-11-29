import {test} from 'node:test'
import assert from 'node:assert/strict'
import {technicThemes, instructionTheme, isTechnicTheme, matchesInstructionTheme, instructionSets} from '../src/sets/instruction-theme.js'
import {filterSetItems} from '../src/sets/filters.js'
import {createRebrickableHandler} from '../server/rebrickable.js'

test('instruction search permits the Technic root and its real descendants only',()=>{
  assert.equal(instructionTheme(undefined),'1')
  assert.equal(instructionTheme('52'),'1')
  assert.equal(instructionTheme(4),'4')
  assert.ok(isTechnicTheme(1))
  assert.ok(isTechnicTheme('4'))
  assert.ok(!isTechnicTheme(453)) // Unrelated theme with the same name.
  assert.ok(!isTechnicTheme(null))
  assert.ok(!technicThemes.some(row=>row[0]===453))
  assert.equal(matchesInstructionTheme(4,'1'),true)
  assert.equal(matchesInstructionTheme(1,'4'),false)
  const items=[
    {number:'8845-1',name:'Dune Buggy',themeId:1,year:1981,numParts:178},
    {number:'old-1',name:'Expert Builder',themeId:4,year:1980,numParts:100},
    {number:'other-1',name:'City',themeId:52,year:2025,numParts:100},
    {number:'unknown-1',name:'Unknown',year:2025,numParts:100}
  ]
  assert.deepEqual(filterSetItems(instructionSets(items,'1'),'',{themeId:''}).map(x=>x.number),['8845-1','old-1'])
  assert.deepEqual(instructionSets(items,'4').map(x=>x.number),['old-1'])
})

function fixture(){
  const requested=[]
  const handler=createRebrickableHandler({apiKey:'fixture',spacing:0,fetcher:async url=>{
    requested.push(new URL(url))
    if(url.pathname.endsWith('/sets/other-1/'))return Response.json({set_num:'other-1',theme_id:52})
    const page=url.searchParams.get('page')
    return Response.json({count:3,results:[{set_num:'8845-1',theme_id:1},{set_num:'old-1',theme_id:4},{set_num:'city-1',theme_id:52}],next:page?'': 'https://rebrickable.com/api/v3/lego/sets/?page=2&theme_id=52'})
  }})
  async function get(path){
    let status,body
    const res={writeHead(s){status=s},end(b){body=b}}
    assert.equal(await handler({method:'GET',url:path},res,new URL(path,'http://localhost').pathname),true)
    return {status,data:JSON.parse(body)}
  }
  return {get,requested}
}
test('server pins missing or unrelated themes, removes leaked results and preserves pagination scope',async()=>{
  const {get,requested}=fixture()
  const first=await get('/api/rebrickable/lego/sets/?search=buggy')
  assert.equal(first.status,200)
  assert.equal(requested[0].searchParams.get('theme_id'),'1')
  assert.deepEqual(first.data.results.map(x=>x.set_num),['8845-1','old-1'])
  assert.match(first.data.next,/theme_id=1/)
  await get(first.data.next)
  assert.equal(requested[1].searchParams.get('theme_id'),'1')
  await get('/api/rebrickable/lego/sets/?theme_id=52')
  assert.equal(requested.at(-1).searchParams.get('theme_id'),'1')
  const child=await get('/api/rebrickable/lego/sets/?theme_id=4')
  assert.equal(requested.at(-1).searchParams.get('theme_id'),'4')
  assert.deepEqual(child.data.results.map(x=>x.set_num),['old-1'])
  assert.match(child.data.next,/theme_id=4/)
  const detail=await get('/api/rebrickable/lego/sets/other-1/')
  assert.equal(detail.status,200)
  assert.equal(detail.data.theme_id,52)
})
