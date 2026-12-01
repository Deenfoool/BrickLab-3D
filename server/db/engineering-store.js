import {ProjectError} from '../projects.js'
const season='season-01'
function translate(error){
 const mapped={42501:[403,'ineligible'],P0002:[404,'not_found'],22023:[400,'invalid_entry'],23505:[409,'entry_exists_or_duplicate'],55000:[409,'season_action_closed']}
 if(mapped[error.code])throw new ProjectError(...mapped[error.code])
 throw error
}
export function engineeringStore(sql,scope){
 const run=(uid,fn)=>scope(uid,fn).catch(translate)
 return {
  async engineeringStatus(){return (await sql`select bricklab.engineering_status(${season}) as data`)[0].data},
  async engineeringGallery(offset){return (await sql`select bricklab.engineering_gallery(${season},${offset}::integer) as data`)[0].data},
  async engineeringMine(uid){return run(uid,async tx=>(await tx`select bricklab.engineering_mine(${season}) as data`)[0].data)},
  async engineeringSubmit(uid,p){return run(uid,async tx=>(await tx`select bricklab.engineering_submit_public(${season},${p.projectId}::uuid,${p.revision}::integer,${p.rulesVersion},${p.description},${p.attested},${p.telegramConsent===true},${p.cover??null}::bytea) as id`)[0].id)},
  async engineeringCover(id){return (await sql`select bricklab.engineering_public_cover(${season},${id}::uuid) as data`)[0].data},
  async engineeringAdminCover(uid,id){return run(uid,async tx=>(await tx`select bricklab.engineering_admin_cover(${season},${id}::uuid) as data`)[0].data)},
  async engineeringAdmit(uid,id){return run(uid,async tx=>{await tx`select bricklab.engineering_admit(${season},${id}::uuid)`})},
  async engineeringParticipantAction(uid,p){return run(uid,async tx=>{await tx`select bricklab.engineering_participant_action(${season},${p.action},${p.note})`})},
  async engineeringAdminList(uid,offset){return run(uid,async tx=>(await tx`select bricklab.engineering_admin_list(${season},${offset}::integer) as data`)[0].data)},
  async engineeringSnapshot(uid,id){return run(uid,async tx=>(await tx`select bricklab.engineering_snapshot(${season},${id}::uuid) as data`)[0].data)},
  async engineeringReview(uid,id,p){const s=p.scores??{};return run(uid,async tx=>{await tx`select bricklab.engineering_review(${season},${id}::uuid,${p.action},${s.functionality??null}::integer,${s.complexity??null}::integer,${s.originality??null}::integer,${s.appearance??null}::integer,${p.note},${p.appealReply??null})`})},
  async engineeringFinalize(uid){return run(uid,async tx=>{await tx`select bricklab.engineering_finalize(${season})`})},
  async engineeringRecordPayment(uid,note){return run(uid,async tx=>{await tx`select bricklab.engineering_record_payment(${season},${note})`})}
 }
}
