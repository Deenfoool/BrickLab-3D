import {ProjectError} from '../projects.js'
const translate=e=>{const m={42501:[403,'ineligible'],P0002:[404,'not_found'],22023:[400,'invalid_referral'],23505:[409,'claim_exists'],55000:[409,'referral_closed']};if(m[e.code])throw new ProjectError(...m[e.code]);throw e}
export function referralStore(sql,scope){
 const run=(uid,fn)=>scope(uid,fn).catch(translate)
 return {
  async referralStatus(){return (await sql`select bricklab.referral_status() as data`)[0].data},
  async referralMine(uid){return run(uid,async tx=>(await tx`select bricklab.referral_mine() as data`)[0].data)},
  async referralCode(uid){return run(uid,async tx=>(await tx`select bricklab.referral_create_code() as code`)[0].code)},
  async referralClaim(uid,p){return run(uid,async tx=>(await tx`select bricklab.referral_claim(${p.code},${p.rulesVersion},true) as id`)[0].id)},
  async referralWithdraw(uid){return run(uid,async tx=>{await tx`select bricklab.referral_withdraw()`})},
  async referralAdminList(uid,offset){return run(uid,async tx=>(await tx`select bricklab.referral_admin_list(${offset}::integer) as data`)[0].data)},
  async referralReview(uid,id,p){return run(uid,async tx=>{await tx`select bricklab.referral_review(${id}::uuid,${p.approve},${p.note})`})}
 }
}
