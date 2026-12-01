import test from 'node:test'
import assert from 'node:assert/strict'
import {createSpatialIndex} from '../src/editor/spatial-index.js'
const box=(min,max)=>({min:{toArray:()=>min},max:{toArray:()=>max},isEmpty:()=>min.some((v,i)=>v>max[i]),intersectsBox(other){const a=other.min.toArray(),b=other.max.toArray();return !this.isEmpty()&&!other.isEmpty()&&min.every((v,i)=>v<=b[i]&&max[i]>=a[i])}})
test('grid queries preserve exact overlap, source order and deduplication',()=>{
 const items=[box([-41,-1,-1],[-40,1,1]),box([-40,0,0],[40,40,40]),box([41,0,0],[42,1,1]),box([-1e6,-1e6,-1e6],[1e6,1e6,1e6]),box([1,1,1],[0,0,0])]
 const index=createSpatialIndex(items,x=>x,{maxCells:16})
 for(const query of [box([-40,0,0],[-40,0,0]),box([0,0,0],[40,40,40]),box([-1000,-1000,-1000],[1000,1000,1000]),box([1,1,1],[0,0,0])]){
  assert.deepEqual(index.query(query),items.filter(x=>query.intersectsBox(x)))
 }
})
test('sparse 6000-part fixture matches brute force with negative coordinates',()=>{
 const items=Array.from({length:6000},(_,i)=>{const a=[(i%30-15)*42,(Math.floor(i/30)%20-10)*42,(Math.floor(i/600)-5)*42];return {id:i,box:box(a,a.map(v=>v+20))}})
 const index=createSpatialIndex(items,x=>x.box)
 for(let i=0;i<items.length;i+=79){
  const a=items[i].box.min.toArray().map(v=>v-13),query=box(a,a.map(v=>v+55))
  assert.deepEqual(index.query(query).map(x=>x.id),items.filter(x=>query.intersectsBox(x.box)).map(x=>x.id))
 }
})
test('invalid configuration fails rather than entering unbounded cell loops',()=>{
 assert.throws(()=>createSpatialIndex([],x=>x,{cellSize:0}),/invalid_spatial_index/)
 assert.throws(()=>createSpatialIndex([],x=>x,{maxCells:0}),/invalid_spatial_index/)
})
