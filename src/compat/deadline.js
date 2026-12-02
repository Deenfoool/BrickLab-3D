// Time limits apply to callers even when a third-party loader ignores abort.
export function withDeadline(task, ms, {onTimeout=()=>{},message='Operation timed out'}={}) {
 let timer
 const timeout=new Promise((_,reject)=>{
  timer=setTimeout(()=>{try{onTimeout()}finally{reject(new Error(message))}},ms)
 })
 return Promise.race([Promise.resolve().then(task),timeout]).finally(()=>clearTimeout(timer))
}
export async function optionalStartup(task, ms=5000) {
 try {await withDeadline(task,ms);return true}
 catch {return false}
}
