import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,dirname} from 'node:path'
import {compareVersions,versionPaths} from '../src/feedback/version-inspector.js'
import {createReleaseManifest} from '../server/release-manifest.js'
import {createBlackBox,normalizeFixture} from '../src/feedback/black-box.js'
import {replayWith} from '../src/feedback/mechanics-replay.js'
import {createSupportCollector,normalizeSupportReport,validSupportReport} from '../src/feedback/support-diagnostics.js'
const origin='https://bricklab.test'
test('version comparison distinguishes old, unknown and matching observed modules',()=>{
 const manifest={version:1,release:'new',build:'ab'.repeat(32),modules:versionPaths.slice(0,3).map(path=>({path,version:'new'}))}
 const result=compareVersions(manifest,'new',[{name:origin+versionPaths[0]+'?v=old&token=SECRET'},{name:origin+versionPaths[1]+'?v=new'},{name:'https://other.test'+versionPaths[2]+'?v=new'}],origin,1000)
 assert.deepEqual(result.modules.map(m=>m.status),['mismatch','match','not-observed'])
 assert.equal(result.status,'mismatch')
 assert.equal(JSON.stringify(result).includes('SECRET'),false)
 assert.equal(compareVersions(manifest,'old',[],origin).status,'mismatch')
})
test('server manifest derives release from actual deployed files',async t=>{
 const root=await mkdtemp(join(tmpdir(),'bricklab-release-'));t.after(()=>rm(root,{recursive:true,force:true}))
 const paths=['/index.html',...versionPaths,'/src/menu/account.js','/src/menu/admin-panel.js','/src/menu/admin-control.js','/src/menu/system-check-ui.js','/src/sets/instruction-sources.js','/src/sets/instruction-parts.js','/src/sets/rebrickable.js']
 for(const p of paths){const file=join(root,p.slice(1));await mkdir(dirname(file),{recursive:true});await writeFile(file,p==='/index.html'?'<script src="./src/menu/menu.js?v=release-1"></script>':p===versionPaths[0]?"import './control-ui.js?v=ui-1'":'')}
 const m=createReleaseManifest(root);assert.equal(m.release,'release-1');assert.match(m.build,/^[a-f0-9]{64}$/);assert.equal(m.modules.find(x=>x.path===versionPaths[1]).version,'ui-1')
 await writeFile(join(root,'src/menu/control-ui.js'),'// change');assert.notEqual(createReleaseManifest(root).build,m.build)
})
const part={id:'private-id',design:'3705',position:[0,0,0],rotation:[0,0,0,1],name:'PRIVATE'}
const input={parts:[part],links:[],belts:[],selected:part.id,kind:'rotation',target:1,axis:0,poses:[{...part,position:[1,0,0]}]}
test('black box records bounded metadata and fixture requires two independent opt-ins',()=>{
 const b=createBlackBox({clock:()=>1000});b.record('selection',{design:'3705',name:'PRIVATE'});b.capture(input);assert.equal(b.hasFixture,false)
 b.arm(true);b.capture(input);assert.equal(b.hasFixture,true);assert.equal(b.armed,false)
 assert.equal(b.snapshot().fixture,undefined);const snapshot=b.snapshot(true);assert.ok(snapshot.fixture);assert.equal(JSON.stringify(snapshot).includes('private-id'),false);assert.equal(JSON.stringify(snapshot).includes('PRIVATE'),false)
 const report=normalizeSupportReport({...createSupportCollector({clock:()=>1000}).snapshot({},'diagnostics-7','editor'),blackBox:snapshot})
 assert.equal(validSupportReport(report),true);assert.equal(validSupportReport({...report,blackBox:{...snapshot,secret:'PRIVATE'}}),false)
 b.arm(true);b.capture({...input,collision:true});assert.equal(b.hasFixture,false);b.capture({...input,parts:[{...part,electric:{power:1}}]});assert.equal(b.hasFixture,false)
 b.clear();assert.deepEqual(b.snapshot().events,[])
})
test('replay detects changed poses even with identical moved count; quaternion sign is equivalent',()=>{
 const b=createBlackBox({clock:()=>1000});b.arm(true);b.capture(input);const f=b.snapshot(true).fixture
 const engine={createAssembly:()=>({connections:[]}),rotationMotion:()=>({ok:true}),rotationPoses:parts=>[{...parts[0],position:[1,0,0],rotation:[0,0,0,-1]}]}
 assert.equal(replayWith(f,engine).status,'match');engine.rotationPoses=parts=>[{...parts[0],position:[2,0,0]}]
 assert.equal(replayWith(f,engine).status,'changed');assert.equal(normalizeFixture({...f,selected:999}),null)
})

test('collision fixture records numeric endpoints and replays bounded engine outcomes',()=>{
 const b=createBlackBox({clock:()=>1000});b.arm(true)
 b.capture({...input,collision:{from:0,to:10,maxStep:2,linear:false,value:5,blocked:true,contact:'locked',fixed:[part.id],contactParts:[part.id]}})
 const f=b.snapshot(true).fixture;assert.ok(f);assert.deepEqual(f.collision.fixed,[0]);assert.deepEqual(f.collision.contactParts,[0])
 const engine={createAssembly:()=>({connections:[]}),rotationMotion:()=>({ok:true}),rotationPoses:parts=>[{...parts[0],position:[1,0,0]}]}
 const collision={createCollisionScene:(_p,_l,_m,{fixed})=>{assert.equal(fixed.has('p0'),true);return {}},limitMotion:(_s,solve)=>({value:5,poses:solve(5),blocked:true,contact:{kind:'locked',ids:['p0']}})}
 assert.equal(replayWith(f,engine).status,'unsupported')
 assert.equal(replayWith(f,engine,collision,new Map()).status,'match')
 collision.limitMotion=()=>({contact:{kind:'budget'}});assert.equal(replayWith(f,engine,collision,new Map()).status,'inconclusive')
})
