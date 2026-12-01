export function timelapseStore(scope){
 return {
  async timelapseRole(uid){return scope(uid,async tx=>(await tx`select bricklab.timelapse_studio_role() as role`)[0].role)},
  async timelapseGrants(uid){return scope(uid,async tx=>(await tx`select bricklab.timelapse_studio_list() as grants`)[0].grants)},
  async timelapseSet(uid,username,allowed){return scope(uid,tx=>tx`select bricklab.timelapse_studio_set(${username},${allowed}::boolean)`)}
 }
}
