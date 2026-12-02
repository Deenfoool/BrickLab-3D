import {recoverVehicleConnections} from './vehicle-recovery.js?v=stage2-differential-1'
import {alignVehicleWheelSeats} from './vehicle-wheel-seats.js?v=stage2-differential-1'
import {alignImportedPistons} from './vehicle-piston-seats.js?v=stage2-differential-1'
import {alignImportedBallLinks} from './vehicle-ball-links.js?v=stage2-differential-1'
import {alignImportedKeyedParts} from './vehicle-keyed-seats.js?v=stage2-differential-1'
import {alignImportedThinBeamSeats} from './vehicle-thin-beam-seats.js'

// First restore exact contacts. This protects already-mounted parts and
// discovers tyre/rim pairs even when an imported document has no saved links.
export async function prepareVehicleConnections(parts,links,{repair=true,progress=()=>{},...options}={}){
 const first=await recoverVehicleConnections(parts,links,{...options,progress:p=>progress({...p,phase:'exact'})})
 const wheel=repair?await alignVehicleWheelSeats(parts,first.links,{...options,progress:p=>progress({...p,phase:'wheel'})}):{parts,links:first.links,repairs:[],skipped:[]}
 const keyed=repair?await alignImportedKeyedParts(wheel.parts,wheel.links,{...options,progress:p=>progress({...p,phase:'keyed'})}):{...wheel,repairs:[],skipped:[],limited:false}
 const thin=repair?await alignImportedThinBeamSeats(keyed.parts,keyed.links,{...options,progress:p=>progress({...p,phase:'thin-beam'})}):{...keyed,repairs:[],skipped:[],limited:false}
 const ball=repair?await alignImportedBallLinks(thin.parts,thin.links,{...options,progress:p=>progress({...p,phase:'ball'})}):{parts:keyed.parts,links:keyed.links,repairs:[],skipped:[],limited:false}
 const piston=repair?await alignImportedPistons(ball.parts,ball.links,{...options,progress:p=>progress({...p,phase:'piston'})}):{parts:ball.parts,links:ball.links,repairs:[],skipped:[],limited:false}
 const moved=wheel.repairs.length+keyed.repairs.length+thin.repairs.length+ball.repairs.length+piston.repairs.length
 const result=moved?await recoverVehicleConnections(piston.parts,piston.links,{...options,progress:p=>progress({...p,phase:'final'})}):first
 return {...result,parts:piston.parts,added:result.links.length-links.length,tested:first.tested+(moved?result.tested:0),
  thinBeamSeats:{repairs:thin.repairs,skipped:thin.skipped,limited:thin.limited},
  pistonSeats:{repairs:piston.repairs,skipped:piston.skipped,limited:piston.limited},
  ballSeats:{repairs:ball.repairs,skipped:ball.skipped,limited:ball.limited},
  wheelSeats:{repairs:wheel.repairs,skipped:wheel.skipped},
  keyedSeats:{repairs:keyed.repairs,skipped:keyed.skipped,limited:keyed.limited}}
}
