import test from 'node:test'
import assert from 'node:assert/strict'
import {webmParts} from '../src/timelapse/webm-export.js'
const options={width:1920,height:1080,fps:30,duration:4}
const frame=(timestamp,key=false)=>({timestamp,key,data:Uint8Array.of(1,2,3,4)})
function elements(data,start=0,end=data.length){
 const result=[]
 while(start<end){
  let n=1,bit=128
  while(!(data[start]&bit)){n++;bit>>=1;if(n>4)throw Error('invalid id')}
  let id=0;for(let i=0;i<n;i++)id=id*256+data[start+i]
  start+=n;n=1;bit=128
  while(!(data[start]&bit)){n++;bit>>=1;if(n>6)throw Error('invalid size')}
  let size=data[start]&(bit-1)
  for(let i=1;i<n;i++)size=size*256+data[start+i]
  start+=n
  if(start+size>end)throw Error('invalid boundary')
  result.push({id,start,end:start+size});start+=size
 }
 return result
}
test('WebM muxer writes EBML, video track and timestamped clusters with key blocks',()=>{
 const frames=[frame(0,true),frame(33333),frame(2000000,true),frame(2033333)]
 const data=Buffer.concat(webmParts(frames,options).map(p=>Buffer.from(p)))
 const top=elements(data)
 assert.deepEqual(top.map(e=>e.id),[0x1a45dfa3,0x18538067])
 const segment=elements(data,top[1].start,top[1].end)
 assert.deepEqual(segment.map(e=>e.id),[0x1549a966,0x1654ae6b,0x1f43b675,0x1f43b675])
 for(const cluster of segment.slice(2)){
  const entries=elements(data,cluster.start,cluster.end)
  assert.deepEqual(entries.map(e=>e.id),[0xe7,0xa3,0xa3])
  assert.equal(data[entries[1].start+3],0x80)
  assert.equal(data[entries[2].start+3],0)
  assert.equal(data.readInt16BE(entries[2].start+1),33)
 }
})
test('WebM rejects missing initial keyframe, duplicate timestamps and unsupported codecs',()=>{
 assert.throws(()=>webmParts([frame(0)],options),/invalid_webm/)
 assert.throws(()=>webmParts([frame(0,true),frame(0)],options),/invalid_video_frame/)
 assert.throws(()=>webmParts([frame(0,true)],{...options,codec:'h264'}),/invalid_webm/)
})
