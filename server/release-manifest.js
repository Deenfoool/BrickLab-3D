import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { versionPaths } from '../src/feedback/version-inspector.js'
// Derive query versions from the deployed import graph, not an assumed Git SHA.
export function createReleaseManifest(root){
 try{
  const files=['/index.html',...versionPaths,'/src/menu/account.js','/src/menu/admin-panel.js','/src/menu/admin-control.js','/src/menu/system-check-ui.js','/src/sets/instruction-sources.js','/src/sets/instruction-parts.js','/src/sets/rebrickable.js']
  const content=new Map(files.map(p=>[p,readFileSync(resolve(root,p.slice(1)),'utf8')]))
  const release=content.get('/index.html').match(/src\/menu\/menu\.js\?v=([a-zA-Z0-9._-]+)/)?.[1]
  if(!release)return null
  const hash=createHash('sha256');for(const [p,s] of content)hash.update(p+'\0'+s+'\0')
  const modules=versionPaths.flatMap(path=>{
   const values=new Set()
   for(const [parent,s] of content){
    for(const m of s.matchAll(/['"]((?:\.{1,2}\/)[^'"\s?]+)\?v=([a-zA-Z0-9._-]+)['"]/g)){
     const u=new URL(m[1],'https://bricklab.invalid'+parent)
     if(u.pathname===path)values.add(m[2])
    }
   }
   if(path==='/src/menu/menu.js')values.add(release)
   return values.size===1?[{path,version:[...values][0]}]:[]
  })
  return {version:1,release,build:hash.digest('hex'),modules}
 }catch{return null}
}
