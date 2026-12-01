import {recoverVehicleConnections} from './vehicle-recovery.js'
import {alignVehicleWheelSeats} from './vehicle-wheel-seats.js'
import {alignImportedKeyedParts} from './vehicle-keyed-seats.js'

// First restore exact contacts. This protects already-mounted parts and
// discovers tyre/rim pairs even when an imported document has no saved links.
export async function prepareVehicleConnections(parts,links,{repair=true,progress=()=>{},...options}={}){
 const first=await recoverVehicleConnections(parts,links,{...options,progress:p=>progress({...p,phase:'exact'})})
 const wheel=repair?await alignVehicleWheelSeats(parts,first.links,{...options,progress:p=>progress({...p,phase:'wheel'})}):{parts,links:first.links,repairs:[],skipped:[]}
 const keyed=repair?await alignImportedKeyedParts(wheel.parts,wheel.links,{...options,progress:p=>progress({...p,phase:'keyed'})}):{...wheel,repairs:[],skipped:[],limited:false}
 const moved=wheel.repairs.length+keyed.repairs.length
 const result=moved?await recoverVehicleConnections(keyed.parts,keyed.links,{...options,progress:p=>progress({...p,phase:'final'})}):first
 return {...result,parts:keyed.parts,added:result.links.length-links.length,tested:first.tested+(moved?result.tested:0),
  wheelSeats:{repairs:wheel.repairs,skipped:wheel.skipped},
  keyedSeats:{repairs:keyed.repairs,skipped:keyed.skipped,limited:keyed.limited}}
}
