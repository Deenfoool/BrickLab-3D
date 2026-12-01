import assert from 'node:assert/strict'
import {test} from 'node:test'
import {environmentOptions,environmentIds,roomOptions,normalizeEnvironment,roomOption,isRoomEnvironment} from '../src/editor/workbench-options.js'
import {readPreference,writePreference,resetPreferences} from '../src/menu/preferences.js'

test('all four CC0 panoramas have unique stable names and local paths',()=>{
 assert.deepEqual(environmentIds,['studio','table','comfy-cafe','poly-haven-studio','brown-photostudio-03'])
 assert.deepEqual(roomOptions.map(o=>o.asset),['kiara_interior','comfy_cafe','poly_haven_studio','brown_photostudio_03'])
 assert.deepEqual(roomOptions.map(o=>o.file),['kiara-interior.jpg','comfy-cafe.jpg','poly-haven-studio.jpg','brown-photostudio-03.jpg'])
 assert.equal(new Set(environmentOptions.map(o=>o.id)).size,5)
 assert.equal(new Set(roomOptions.map(o=>o.file)).size,4)
 for(const option of roomOptions){
  assert.equal(normalizeEnvironment(option.id),option.id)
  assert.equal(roomOption(option.id),option)
  assert.equal(isRoomEnvironment(option.id),true)
 }
 assert.equal(isRoomEnvironment('studio'),false)
 assert.equal(isRoomEnvironment('unknown'),false)
 assert.equal(normalizeEnvironment('unknown'),'studio')
 assert.equal(normalizeEnvironment(null),'studio')
})

test('old and new environment settings persist and invalid choices fall back to studio',()=>{
 const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
 const storage=new Map()
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  getItem:key=>storage.get(key)??null,
  setItem:(key,value)=>storage.set(key,String(value)),
  removeItem:key=>storage.delete(key)
 }})
 try{
  assert.equal(readPreference('editorEnvironment'),'studio')
  for(const id of environmentIds){
   assert.equal(writePreference('editorEnvironment',id),true)
   assert.equal(readPreference('editorEnvironment'),id)
  }
  assert.equal(writePreference('editorEnvironment','invalid'),false)
  assert.equal(readPreference('editorEnvironment'),'brown-photostudio-03')
  storage.set('bricklab.editor.environment','invalid')
  assert.equal(readPreference('editorEnvironment'),'studio')
  assert.equal(resetPreferences(),true)
  assert.equal(readPreference('editorEnvironment'),'studio')
 }finally{
  if(previous)Object.defineProperty(globalThis,'localStorage',previous)
  else delete globalThis.localStorage
 }
})
