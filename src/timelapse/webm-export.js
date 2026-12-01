// Video-only offline WebM export. Audio-enabled recordings use the existing
// real-time recorder. No external muxer or upload is required.
const LIMIT=384*1024*1024
const bytes=(...v)=>Uint8Array.from(v)
function sizeVint(n){
 if(!Number.isSafeInteger(n)||n<0)throw Error('invalid_ebml_size')
 for(let w=1;w<=6;w++)if(n<2**(7*w)-1){
  const out=new Uint8Array(w);let x=n
  for(let i=w-1;i>=0;i--){out[i]=x%256;x=Math.floor(x/256)}
  out[0]|=1<<(8-w);return out
 }
 throw Error('ebml_size_limit')
}
function uint(n){
 if(!Number.isSafeInteger(n)||n<0)throw Error('invalid_ebml_uint')
 const out=[];do{out.unshift(n%256);n=Math.floor(n/256)}while(n)
 return Uint8Array.from(out)
}
function float64(n){const data=new Uint8Array(8);new DataView(data.buffer).setFloat64(0,n);return data}
const str=x=>new TextEncoder().encode(x)
const length=p=>p.reduce((sum,v)=>sum+v.byteLength,0)
const elem=(id,...parts)=>[bytes(...id),sizeVint(length(parts)),...parts]
const u=(id,n)=>elem(id,uint(n))
const s=(id,v)=>elem(id,str(v))
function block(frame,base){
 const offset=Math.round(frame.timestamp/1000)-base
 if(offset<0||offset>32767)throw Error('webm_cluster_time')
 return elem([0xa3],bytes(0x81,offset>>8,offset&255,frame.key?0x80:0),frame.data)
}
export function webmParts(frames,{width,height,fps,duration,codec='vp8'}){
 if(!frames.length||!frames[0].key||!Number.isInteger(width)||width<1||!Number.isInteger(height)||height<1||![24,30,60].includes(fps)||!Number.isFinite(duration)||duration<=0||!['vp8','vp09.00.10.08'].includes(codec))throw Error('invalid_webm')
 const header=elem([0x1a,0x45,0xdf,0xa3],...u([0x42,0x86],1),...u([0x42,0xf7],1),...u([0x42,0xf2],4),...u([0x42,0xf3],8),...s([0x42,0x82],'webm'),...u([0x42,0x87],4),...u([0x42,0x85],2))
 const info=elem([0x15,0x49,0xa9,0x66],...u([0x2a,0xd7,0xb1],1000000),...s([0x4d,0x80],'BrickLab Studio'),...s([0x57,0x41],'BrickLab Studio'),...elem([0x44,0x89],float64(duration*1000)))
 const video=elem([0xe0],...u([0xb0],width),...u([0xba],height))
 const tracks=elem([0x16,0x54,0xae,0x6b],...elem([0xae],...u([0xd7],1),...u([0x73,0xc5],1),...u([0x83],1),...s([0x86],codec==='vp8'?'V_VP8':'V_VP9'),...u([0x23,0xe3,0x83],Math.round(1e9/fps)),...video))
 const clusters=[];let base=0,cluster=[],previous=-1,total=0
 function flush(){if(cluster.length){clusters.push(...elem([0x1f,0x43,0xb6,0x75],...u([0xe7],base),...cluster));cluster=[]}}
 for(const f of frames){
  if(!Number.isSafeInteger(f.timestamp)||f.timestamp<0||f.timestamp<=previous||!(f.data instanceof Uint8Array)||!f.data.length)throw Error('invalid_video_frame')
  previous=f.timestamp;total+=f.data.byteLength;if(total>LIMIT)throw Error('video_memory_limit')
  const ms=Math.round(f.timestamp/1000)
  if(!cluster.length||f.key&&ms-base>=1000||ms-base>30000){flush();base=ms}
  cluster.push(...block(f,base))
 }
 flush()
 return [...header,...elem([0x18,0x53,0x80,0x67],...info,...tracks,...clusters)]
}
export async function exportOfflineVideo({canvas,render,signal,scenario,progress=()=>{}}){
 if(typeof VideoEncoder!=='function'||typeof VideoFrame!=='function')throw Error('WebCodecs unavailable')
 const {fps,bitrate,duration}=scenario,width=canvas.width,height=canvas.height
 let config
 for(const codec of ['vp8','vp09.00.10.08']){
  try{const candidate={codec,width,height,bitrate:Math.round(bitrate*1e6),framerate:fps,latencyMode:'quality'};if((await VideoEncoder.isConfigSupported(candidate)).supported){config=candidate;break}}catch{}
 }
 if(!config)throw Error('No supported offline VP8/VP9 encoder')
 signal?.throwIfAborted()
 const frames=[];let failed,total=0
 const encoder=new VideoEncoder({output(chunk){if(failed)return;total+=chunk.byteLength;if(total>LIMIT){failed=Error('video_memory_limit');return}const data=new Uint8Array(chunk.byteLength);chunk.copyTo(data);frames.push({timestamp:chunk.timestamp,key:chunk.type==='key',data})},error:e=>{failed=e}})
 const count=Math.ceil(duration*fps)
 try{
  encoder.configure(config)
  for(let i=0;i<count;i++){
   signal?.throwIfAborted();if(failed)throw failed
   render(i/(count-1)*duration)
   const stamp=Math.round(i*1e6/fps),next=Math.round((i+1)*1e6/fps)
   const frame=new VideoFrame(canvas,{timestamp:stamp,duration:next-stamp})
   try{encoder.encode(frame,{keyFrame:i%(fps*2)===0})}finally{frame.close()}
   if(encoder.encodeQueueSize>=6)await encoder.flush()
   if(i%4===0){progress(i+1,count);await new Promise(r=>setTimeout(r,0))}
  }
  await encoder.flush();signal?.throwIfAborted();if(failed)throw failed
  frames.sort((a,b)=>a.timestamp-b.timestamp)
  if(frames.length!==count)throw Error('offline_encoder_dropped_frames')
  progress(count,count)
  return new Blob(webmParts(frames,{width,height,fps,duration:count/fps,codec:config.codec}),{type:'video/webm'})
 }finally{if(encoder.state!=='closed')encoder.close()}
}
