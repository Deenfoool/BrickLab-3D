import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {seasonOne} from '../src/menu/season-one.js'
import {welcomePhase,readWelcomePreference,welcomeAllowed,mountSeasonWelcome,welcomeStorageKey} from '../src/menu/season-welcome.js'
const before=Date.parse('2026-12-01T09:00:00+03:00')
const during=Date.parse('2026-12-07T00:00:00+03:00')
const close=Date.parse(seasonOne.close)
const approved={...seasonOne,approved:true}
test('draft never transitions automatically and old announcement expires',()=>{
 assert.equal(welcomePhase(before),'draft')
 assert.equal(welcomePhase(during),'draft')
 assert.equal(welcomePhase(close),null)
 assert.equal(welcomePhase(before,approved),'scheduled')
 assert.equal(welcomePhase(during,approved),'submissions')
 assert.equal(welcomePhase(close,approved),null)
 assert.equal(welcomePhase(NaN),null)
})
test('display eligibility respects routing, startup, visibility and phase preferences',()=>{
 const eligible={phase:'draft',preference:{seen:[],never:false},home:true,ready:true,visible:true,otherDialog:false}
 assert.equal(welcomeAllowed(eligible),true)
 for(const bad of [{home:false},{ready:false},{visible:false},{otherDialog:true},{phase:null},{preference:{never:true,seen:[]}},{preference:{never:false,seen:['draft']}}])assert.equal(welcomeAllowed({...eligible,...bad}),false)
 assert.equal(welcomeAllowed({...eligible,phase:'submissions',preference:{seen:['draft','scheduled'],never:false}}),true)
 assert.deepEqual(readWelcomePreference({getItem(){throw Error('blocked')}}),{never:false,seen:[]})
 assert.deepEqual(readWelcomePreference({getItem:()=>'{invalid'}),{never:false,seen:[]})
})
function fixture({season=seasonOne,time=before,home=true,ready=true,visible=true,otherDialog=false,storage=new Map(),language='ru',failShow=false,blocked=false}={}){
 const fields=new Map(),handlers={}
 function field(name){
  if(!fields.has(name))fields.set(name,{textContent:'',hidden:false,checked:false,href:'',attrs:{},events:{},addEventListener(key,fn){this.events[key]=fn},setAttribute(key,value){this.attrs[key]=value}})
  return fields.get(name)
 }
 const dialog={isConnected:true,open:false,querySelector(selector){return field(selector.match(/"([^"]+)"/)[1])},addEventListener(key,fn){handlers[key]=fn},showModal(){if(failShow)throw Error('modal unavailable');this.open=true},close(){this.open=false;handlers.close?.()}}
 const doc={visibilityState:visible?'visible':'hidden',querySelector:()=>otherDialog?{}:null}
 const win=blocked?{get localStorage(){throw Error('blocked')}}:{localStorage:{getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value)}}
 const controller=mountSeasonWelcome({dialog,getLanguage:()=>language,isHome:()=>home,isReady:()=>ready,season,now:()=>time,doc,win})
 return {dialog,field,controller,storage,handlers}
}
test('draft hides cash, local close is remembered and a changed phase can reappear',()=>{
 const a=fixture()
 assert.equal(a.controller.maybeShow(),true)
 assert.equal(a.field('prize').hidden,true)
 assert.equal(a.field('prize-value').textContent,'')
 assert.match(a.field('status').textContent,/подготовке/)
 a.field('continue').events.click()
 assert.equal(a.dialog.open,false)
 assert.equal(a.controller.maybeShow(),false)
 assert.equal(fixture({storage:a.storage}).controller.maybeShow(),false)
 const scheduled=fixture({storage:a.storage,season:approved,language:'en'})
 assert.equal(scheduled.controller.maybeShow(),true)
 assert.equal(scheduled.field('prize').hidden,false)
 assert.equal(scheduled.field('details').href,'/championships/season-01/en')
 scheduled.field('close').events.click()
 const opened=fixture({storage:a.storage,season:approved,time:during})
 assert.equal(opened.controller.maybeShow(),true)
 assert.match(opened.field('status').textContent,/Приём работ/)
})
test('opt-out suppresses all season phases, including after Escape',()=>{
 const a=fixture()
 a.controller.maybeShow()
 a.field('never').checked=true
 a.handlers.cancel()
 a.dialog.close()
 assert.equal(JSON.parse(a.storage.get(welcomeStorageKey)).never,true)
 assert.equal(fixture({storage:a.storage,season:approved,time:during}).controller.maybeShow(),false)
})
test('blocked storage is safe, failed show does not consume preference',()=>{
 const a=fixture({blocked:true})
 assert.equal(a.controller.maybeShow(),true)
 a.dialog.close()
 assert.equal(a.controller.maybeShow(),false)
 const b=fixture({failShow:true})
 assert.equal(b.controller.maybeShow(),false)
 assert.equal(b.storage.has(welcomeStorageKey),false)
 for(const bad of [{home:false},{ready:false},{visible:false},{otherDialog:true},{time:close}])assert.equal(fixture(bad).controller.maybeShow(),false)
})
test('welcome uses native dialog, callback after startup and no inline handlers',()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8')
 const modal=html.match(/<dialog id="season-welcome"[\s\S]*?<\/dialog>/)[0]
 assert.match(modal,/aria-labelledby="season-welcome-title"/)
 assert.match(modal,/data-welcome="prize" hidden/)
 assert.match(modal,/data-welcome="never"/)
 assert.doesNotMatch(modal,/\son\w+=/)
 const menu=readFileSync(new URL('../src/menu/menu.js',import.meta.url),'utf8')
 assert.match(menu,/startStartup\(startupRoot, language, \[shell, editorRoot\], \(\) => render\(true\),\(\)=>\{/)
 assert.match(menu,/seasonWelcome\.maybeShow\(state\.approved\?state:undefined\)/)
 const css=readFileSync(new URL('../src/menu/season-one.css',import.meta.url),'utf8')
 assert.match(css,/@media\(prefers-reduced-motion:reduce\)\{dialog\.season-welcome\[open\]/)
})
