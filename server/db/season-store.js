import {ProjectError} from '../projects.js'
function translate(error){
 const mapped={42501:[403,'admin_required'],P0002:[404,'not_found'],22023:[400,'invalid_rehearsal'],54000:[409,'rehearsal_limit'],55000:[409,'entry_closed']}
 const item=mapped[error.code]
 if(item)throw new ProjectError(...item)
 throw error
}
export function seasonStore(scope){
 const run=(uid,fn)=>scope(uid,fn).catch(translate)
 return {
  async seasonRehearsalList(uid){return run(uid,async tx=>(await tx`select bricklab.season_rehearsal_list() as entries`)[0].entries)},
  async seasonRehearsalSubmit(uid,p){return run(uid,async tx=>(await tx`select bricklab.season_rehearsal_submit(${p.projectId}::uuid,${p.revision}::integer,${p.rulesVersion}) as id`)[0].id)},
  async seasonRehearsalSnapshot(uid,id){return run(uid,async tx=>(await tx`select bricklab.season_rehearsal_snapshot(${id}::uuid) as document`)[0].document)},
  async seasonRehearsalReview(uid,id,p){
   const s=p.scores??{}
   return run(uid,async tx=>{await tx`select bricklab.season_rehearsal_review(${id}::uuid,${p.action},${s.functionality??null}::integer,${s.complexity??null}::integer,${s.originality??null}::integer,${s.appearance??null}::integer,${p.note})`})
  }
 }
}
