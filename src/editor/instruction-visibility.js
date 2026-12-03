// Real surface visibility: ID-color render passes, without lighting or antialias.
// Compare visible pixels to the same part rendered alone from the same camera.
// Black occluders still write depth. Each target has a distinct 24-bit ID.
export function countInstructionPixels(pixels,count){
 const hits=new Uint32Array(count+1)
 for(let i=0;i<pixels.length;i+=4){const id=pixels[i]+256*pixels[i+1]+65536*pixels[i+2];if(id>0&&id<=count)hits[id]++}
 return hits
}
export function instructionVisibilityScore(visible,isolated){
 let sum=0,worst=1,n=0,area=0
 for(let i=1;i<isolated.length;i++){if(!isolated[i])continue;const ratio=Math.min(1,visible[i]/isolated[i]);sum+=ratio;worst=Math.min(worst,ratio);area+=visible[i];n++}
 return n?4*worst+3*sum/n+.12*Math.log1p(area/n):-Infinity
}
