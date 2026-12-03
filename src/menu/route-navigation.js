// The URL is the route source of truth. Programmatic navigation must not
// depend on delivery of a later hashchange event.
export function createRouteNavigation({readHash,writeHash,applyRoute}){
 let renderedHash=null
 let applying=false
 function markRendered(hash){renderedHash=hash}
 function sync({force=false}={}){
  const next=readHash()
  if(applying||(!force&&next===renderedHash))return false
  const previous=renderedHash??''
  applying=true
  try{
   applyRoute(previous,next)
   // render() marks the actual route, which may redirect to another hash.
   return true
  }finally{applying=false}
 }
 function open(hash){
  const previous=readHash()
  if(previous!==hash)writeHash(hash)
  if(readHash()!==hash)return false
  return sync({force:previous===hash})
 }
 return {markRendered,sync,open}
}
