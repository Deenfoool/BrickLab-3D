// Only link an already-public model. Never expose a private contest snapshot.
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
export function publicBuildCover(buildId){
 return typeof buildId==='string'&&uuid.test(buildId)?'/api/community/build/'+buildId+'/image/0':null
}
export function contestCover(entry){
 if(entry.coverAvailable===true&&typeof entry.id==='string'&&uuid.test(entry.id))return '/api/championships/season-01/entries/'+entry.id+'/cover'
 return entry.buildImages>0?publicBuildCover(entry.buildId):null
}
export function resultValues(entry){
 const fields=[['functionality',400],['complexity',250],['originality',200],['appearance',150]]
 const scores=fields.map(([key,max])=>Number.isInteger(entry[key])&&entry[key]>=0&&entry[key]<=max?entry[key]:null)
 const total=scores.every(n=>n!==null)?scores.reduce((sum,n)=>sum+n,0):null
 return [Number.isInteger(entry.rank)&&entry.rank>0?entry.rank:null,entry.title,entry.author,...scores,total]
}
