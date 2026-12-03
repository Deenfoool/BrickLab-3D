// Small build-time orthographic software renderer: original LDraw triangles,
// a depth buffer and studio lighting. A transparent PNG, not concept art.
import {deflateSync} from 'node:zlib'
const mul=(a,b)=>[
 a[0]*b[0]+a[1]*b[3]+a[2]*b[6],a[0]*b[1]+a[1]*b[4]+a[2]*b[7],a[0]*b[2]+a[1]*b[5]+a[2]*b[8],
 a[3]*b[0]+a[4]*b[3]+a[5]*b[6],a[3]*b[1]+a[4]*b[4]+a[5]*b[7],a[3]*b[2]+a[4]*b[5]+a[5]*b[8],
 a[6]*b[0]+a[7]*b[3]+a[8]*b[6],a[6]*b[1]+a[7]*b[4]+a[8]*b[7],a[6]*b[2]+a[7]*b[5]+a[8]*b[8]]
const transform=(m,v,p)=>[m[0]*v[0]+m[1]*v[1]+m[2]*v[2]+p[0],m[3]*v[0]+m[4]*v[1]+m[5]*v[2]+p[1],m[6]*v[0]+m[7]*v[1]+m[8]*v[2]+p[2]]
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
const sub=(a,b)=>a.map((v,i)=>v-b[i])
const unit=a=>{const d=Math.hypot(...a);return d?a.map(v=>v/d):[0,0,0]}
const rgb=hex=>[0,2,4].map(i=>parseInt(hex.slice(i,i+2),16))
function faceReader(found,palette,normalize){
 const parsed=new Map(),colors=new Map()
 for(const m of palette.matchAll(/CODE\s+(\d+)\s+VALUE\s+#([a-f0-9]{6})/gi))colors.set(m[1],rgb(m[2]))
 function rows(name){
  if(parsed.has(name))return parsed.get(name)
  const entries=[]
  for(const row of found.get(name).split('\n')){
   const f=row.trim().split(/\s+/),kind=f[0]
   if(kind==='1'&&f.length>=15)entries.push({kind,color:f[1],p:f.slice(2,5).map(Number),m:f.slice(5,14).map(Number),name:normalize(f.slice(14).join(' '))})
   else if((kind==='3'||kind==='4')&&f.length===2+Number(kind)*3)entries.push({kind,color:f[1],points:Array.from({length:Number(kind)},(_,i)=>f.slice(2+i*3,5+i*3).map(Number))})
  }
  parsed.set(name,entries);return entries
 }
 function visit(name,p,m,inherit,callback){
  for(const row of rows(name)){
   const color=row.color==='16'?inherit:row.color
   if(row.kind==='1')visit(row.name,transform(m,row.p,p),mul(m,row.m),color,callback)
   else{
    const pts=row.points.map(v=>transform(m,v,p))
    const col=colors.get(color)??(/^0x2[0-9a-f]{6}$/i.test(color)?rgb(color.slice(3)):[143,150,158])
    callback(pts[0],pts[1],pts[2],col)
    if(pts.length===4)callback(pts[0],pts[2],pts[3],col)
   }
  }
 }
 return cb=>visit(found.keys().next().value,[0,0,0],[1,0,0,0,1,0,0,0,1],'7',cb)
}
const crcTable=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0})
function chunk(type,data){
 const body=Buffer.concat([Buffer.from(type),data]),out=Buffer.alloc(12+data.length);let crc=0xffffffff
 for(const byte of body)crc=crcTable[(crc^byte)&255]^(crc>>>8)
 out.writeUInt32BE(data.length);body.copy(out,4);out.writeUInt32BE((crc^0xffffffff)>>>0,out.length-4);return out
}
function png(width,height,rgba){
 const h=Buffer.alloc(13);h.writeUInt32BE(width);h.writeUInt32BE(height,4);h[8]=8;h[9]=6
 const scan=Buffer.alloc(height*(width*4+1))
 for(let y=0;y<height;y++)Buffer.from(rgba.buffer,rgba.byteOffset+y*width*4,width*4).copy(scan,y*(width*4+1)+1)
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',h),chunk('IDAT',deflateSync(scan)),chunk('IEND',Buffer.alloc(0))])
}
export function renderPreview(found,palette,normalize,width=720,height=520){
 const draw=faceReader(found,palette,normalize),view=unit([1,-.72,-1.25]),right=unit(cross([0,-1,0],view)),up=unit(cross(view,right))
 const project=v=>[dot(v,right),-dot(v,up),dot(v,view)]
 let loX=Infinity,loY=Infinity,hiX=-Infinity,hiY=-Infinity,faces=0
 draw((a,b,c)=>{faces++;for(const v of [a,b,c]){const [x,y]=project(v);loX=Math.min(loX,x);hiX=Math.max(hiX,x);loY=Math.min(loY,y);hiY=Math.max(hiY,y)}})
 if(!faces||![loX,loY,hiX,hiY].every(Number.isFinite)||hiX<=loX||hiY<=loY)throw Error('Invalid preview geometry')
 const margin=Math.min(width,height)*.06,scale=Math.min((width-2*margin)/(hiX-loX),(height-2*margin)/(hiY-loY)),cx=(hiX+loX)/2,cy=(hiY+loY)/2
 const raster=v=>{const [x,y,z]=project(v);return [(x-cx)*scale+width/2,(y-cy)*scale+height/2,z]}
 const depth=new Float32Array(width*height).fill(-Infinity),rgba=new Uint8ClampedArray(width*height*4),light=unit([.4,-1,-.6])
 const edge=(a,b,x,y)=>(x-a[0])*(b[1]-a[1])-(y-a[1])*(b[0]-a[0])
 draw((v0,v1,v2,color)=>{
  const a=raster(v0),b=raster(v1),c=raster(v2),area=edge(a,b,c[0],c[1])
  if(!Number.isFinite(area)||Math.abs(area)<1e-8)return
  const n=unit(cross(sub(v1,v0),sub(v2,v0))),shade=.62+.46*Math.abs(dot(n,light))
  const col=color.map(v=>Math.max(0,Math.min(255,Math.round(v*shade+7))))
  const x0=Math.max(0,Math.floor(Math.min(a[0],b[0],c[0]))),x1=Math.min(width-1,Math.ceil(Math.max(a[0],b[0],c[0])))
  const y0=Math.max(0,Math.floor(Math.min(a[1],b[1],c[1]))),y1=Math.min(height-1,Math.ceil(Math.max(a[1],b[1],c[1])))
  for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
   const u=edge(b,c,x+.5,y+.5)/area,v=edge(c,a,x+.5,y+.5)/area,w=1-u-v
   if(u<0||v<0||w<0)continue
   const z=u*a[2]+v*b[2]+w*c[2],i=y*width+x
   if(z<=depth[i])continue
   depth[i]=z;const o=i*4;rgba[o]=col[0];rgba[o+1]=col[1];rgba[o+2]=col[2];rgba[o+3]=255
  }
 })
 if(!rgba.some((v,i)=>i%4===3&&v>0))throw Error('Empty fallback render')
 return png(width,height,rgba)
}
