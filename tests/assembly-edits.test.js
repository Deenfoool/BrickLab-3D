import test from 'node:test'
import assert from 'node:assert/strict'
import {readAssemblyEdits,serializeAssemblyEdits,applyAssemblyEdits,assemblyFingerprint} from '../src/editor/assembly-edits.js'
const build={parts:[{id:'p',design:'3705',position:[0,0,0],rotation:[0,0,0,1]}],connections:[]}
test('operation notes and camera persist without flattening the assembly graph',()=>{
 const op={kind:'add',scopeId:'unit-1',ids:['p'],beforeIds:[],angle:'top',note:'Keep',lockedView:true}
 const plan={operations:[op],sourceUsed:false}
 const saved=serializeAssemblyEdits(build,plan,null,4)
 const edits=readAssemblyEdits({...build,customInstructions:saved})
 const target={operations:[{...op,angle:'iso',note:'',lockedView:false}]}
 applyAssemblyEdits(target,edits)
 assert.equal(target.operations[0].angle,'top');assert.equal(target.operations[0].note,'Keep');assert.equal(target.operations[0].scopeId,'unit-1')
 assert.deepEqual(target.operations[0].ids,['p'])
 assert.equal(readAssemblyEdits({...build,parts:[{...build.parts[0],position:[1,0,0]}],customInstructions:saved}),null)
})
test('source hints only persist when accepted by the plan',()=>{
 const source={steps:[['p']],groups:[]}
 assert.equal(serializeAssemblyEdits(build,{operations:[],sourceUsed:false},source).source,null)
 const saved=serializeAssemblyEdits(build,{operations:[],sourceUsed:true},source)
 assert.deepEqual(readAssemblyEdits({...build,customInstructions:saved}).source,source)
 assert.equal(assemblyFingerprint(build),assemblyFingerprint(structuredClone(build)))
})
