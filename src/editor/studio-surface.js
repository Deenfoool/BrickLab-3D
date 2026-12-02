// Restore missing BFC metadata only for geometry already verified by the
// caller (the three Studio-derived supplement assets, or a full pack digest).
// The source coordinates, subfile transformations, existing INVERTNEXT
// directives and mechanical profile hashes remain unchanged.
export function repairVerifiedSurface(source) {
 const rows=source.split(/\r?\n/)
 // Explicit certification and winding policy always take precedence.
 if(rows.some(row=>/^\s*0\s+BFC\s+(?:CERTIFY|NOCERTIFY|CW|CCW|CLIP|NOCLIP)\b/.test(row)))return source
 const seen=new Set(),out=['0 BFC CERTIFY CCW']
 for(const row of rows){
  const f=row.trim().split(/\s+/)
  if(f[0]==='3'&&f.length===11){
   const v=[2,5,8].map(i=>f.slice(i,i+3).map(Number))
   if(v.flat().every(Number.isFinite)){
    // Only identical oriented triangles, including cyclic vertex order.
    // Never collapse opposite faces or distinct colors.
    const keys=v.map(p=>p.join(','))
    const key=f[1]+':'+[0,1,2].map(i=>[keys[i],keys[(i+1)%3],keys[(i+2)%3]].join('|')).sort()[0]
    if(seen.has(key))continue
    seen.add(key)
   }
  }
  out.push(row)
 }
 return out.join('\n')
}
export const surfaceSupplementDesigns=new Set(['7101','4368','4369'])
