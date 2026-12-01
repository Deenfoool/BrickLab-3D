// Season 01 is a draft. No activation by clock, payment or client-side flag.
export const seasonOne = Object.freeze({
  id:'season-01', rulesVersion:'draft-1', approved:false,
  start:'2026-12-07T00:00:00+03:00', close:'2026-12-28T00:00:00+03:00',
  result:'2026-12-31', payout:'2027-01-10', prizeRub:1000,
  criteria:Object.freeze({functionality:400,complexity:250,originality:200,appearance:150})
})
export function seasonPhase(now=Date.now(),season=seasonOne){
  if(season.approved!==true)return 'draft'
  if(now<Date.parse(season.start))return 'scheduled'
  if(now<Date.parse(season.close))return 'submissions'
  return 'review'
}
export function scoreEntry(scores){
  if(!scores||typeof scores!=='object'||Array.isArray(scores)||Object.keys(scores).length!==4)throw Error('invalid_scores')
  let total=0
  for(const [key,max] of Object.entries(seasonOne.criteria)){
    if(!Number.isInteger(scores[key])||scores[key]<0||scores[key]>max)throw Error('invalid_scores')
    total+=scores[key]
  }
  return total
}
// Shared scoring for the private rehearsal. No public submissions or payment API.
export function compareEntries(a,b){
  const total=scoreEntry(b.scores)-scoreEntry(a.scores)
  if(total)return total
  for(const key of ['functionality','originality','complexity','appearance']){
    const diff=b.scores[key]-a.scores[key]
    if(diff)return diff
  }
  const time=Date.parse(a.submittedAt)-Date.parse(b.submittedAt)
  if(!Number.isFinite(time))throw Error('invalid_submission_time')
  return time
}
