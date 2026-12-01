// Local byte-mode QR encoder for canonical BrickLab URLs, version 5-L, mask 0.
// ISO QR layout: 37 modules, 108 data words, one 26-word RS block, 7 remainder bits.
export function bricklabQR(text){
 if(typeof text!=='string'||!/^[\x21-\x7e]{1,106}$/.test(text))throw Error('invalid_qr_payload')
 const n=37,data=[],bits=[]
 const push=(v,count)=>{for(let i=count-1;i>=0;i--)bits.push((v>>>i)&1)}
 push(4,4);push(text.length,8);for(let i=0;i<text.length;i++)push(text.charCodeAt(i),8)
 push(0,Math.min(4,864-bits.length));while(bits.length%8)bits.push(0)
 for(let i=0;i<bits.length;i+=8)data.push(bits.slice(i,i+8).reduce((a,b)=>(a<<1)|b,0))
 for(let i=0;data.length<108;i++)data.push(i%2?17:236)
 const multiply=(a,b)=>{let r=0;while(b){if(b&1)r^=a;b>>>=1;a<<=1;if(a&256)a^=285}return r}
 let generator=[1],root=1
 for(let i=0;i<26;i++){
  const next=Array(generator.length+1).fill(0)
  generator.forEach((v,j)=>{next[j]^=v;next[j+1]^=multiply(v,root)})
  generator=next;root=multiply(root,2)
 }
 const remainder=[...data,...Array(26).fill(0)]
 for(let i=0;i<data.length;i++){const lead=remainder[i];for(let j=0;j<generator.length;j++)remainder[i+j]^=multiply(generator[j],lead)}
 const words=[...data,...remainder.slice(-26)],m=Array.from({length:n},()=>Array(n).fill(false)),fixed=Array.from({length:n},()=>Array(n).fill(false))
 const set=(x,y,d)=>{if(x>=0&&x<n&&y>=0&&y<n){m[y][x]=!!d;fixed[y][x]=true}}
 for(const [cx,cy] of [[3,3],[n-4,3],[3,n-4]])for(let dy=-4;dy<=4;dy++)for(let dx=-4;dx<=4;dx++){const d=Math.max(Math.abs(dx),Math.abs(dy));set(cx+dx,cy+dy,d!==2&&d!==4)}
 for(let i=8;i<n-8;i++){set(i,6,i%2===0);set(6,i,i%2===0)}
 for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)set(30+dx,30+dy,Math.max(Math.abs(dx),Math.abs(dy))!==1)
 const formatData=8;let bch=formatData
 for(let i=0;i<10;i++)bch=(bch<<1)^((bch>>>9)*0x537)
 const format=((formatData<<10)|bch)^0x5412,bit=i=>(format>>>i)&1
 for(let i=0;i<=5;i++)set(8,i,bit(i))
 set(8,7,bit(6));set(8,8,bit(7));set(7,8,bit(8))
 for(let i=9;i<15;i++)set(14-i,8,bit(i))
 for(let i=0;i<8;i++)set(n-1-i,8,bit(i))
 for(let i=8;i<15;i++)set(8,n-15+i,bit(i))
 set(8,n-8,true)
 let index=0,up=true
 for(let right=n-1;right>=1;right-=2){
  if(right===6)right--
  for(let vertical=0;vertical<n;vertical++){
   const y=up?n-1-vertical:vertical
   for(let j=0;j<2;j++){const x=right-j;if(fixed[y][x])continue;const value=index<words.length*8?(words[index>>>3]>>>(7-index%8))&1:0;index++;m[y][x]=Boolean(value^Number((x+y)%2===0))}
  }
  up=!up
 }
 if(index!==1079)throw Error('qr_layout_error')
 return m
}
export function paintQR(ctx,m,x,y,scale){
 const size=(m.length+8)*scale
 ctx.fillStyle='#fff';ctx.fillRect(x,y,size,size)
 ctx.fillStyle='#101216';for(let row=0;row<m.length;row++)for(let col=0;col<m.length;col++)if(m[row][col])ctx.fillRect(x+(col+4)*scale,y+(row+4)*scale,scale,scale)
}
