import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
const three=new URL('../vendor/three/build/three.module.min.js',import.meta.url).href
registerHooks({resolve(specifier,context,next){return next(specifier==='three'?three:specifier,context)}})
const {repairLooseGearSeats}=await import('../src/editor/loose-gear-seats.js')
const {createAssembly,connectPlaced,gearPoses,rotationMotion}=await import('../src/editor/model.js')
const {evaluateGearMesh}=await import('../src/mechanics/gears.js')
const part=(id,design,position,rotation)=>({id,design,position,rotation})
function fixture(){
 const parts=[
 part('motorAxle','87083',[268.8958273330925,222.8255579419567,-73.0619910394928],[.7071067811865475,1.1371144305660282e-16,.7071067811865476,4.329780281177469e-17]),
 part('white16','94925',[268.8958273330925,222.8255579419567,-63.061991039492796],[4.9789962505147957e-17,-1,1.1102230246251564e-16,-1.1102230246251565e-16]),
 part('red','55013',[289.3458273330925,262.42123064617584,-13.16579230168702],[-.7071067811865475,-4.3297802811774677e-17,.7071067811865477,-4.3297802811774664e-17]),
 part('clutch16','18946',[289.34582733309253,262.42123064617584,-2.760846464370516],[1,-1.7853747920922162e-32,-2.2204460492503126e-16,3.209581542163983e-48]),
 part('blue12','69778',[289.34582733309253,262.42123064617584,36.56456624925778],[.7071067811865476,-.7071067811865476,-1.570092458683775e-16,1.570092458683775e-16]),
 part('white20','69779',[289.2360620293779,262.46443626490105,-63.15265864312278],[1,0,0,6.123233995736766e-17])]
 const link=(a,ap,b,bp,offset,direction,side,roll,keyStep)=>({shaft:{part:a,port:ap},socket:{part:b,port:bp},placement:{offset,direction,side,roll,keyStep}})
 const links=[link('motorAxle','shadow-72230510380d','white16','shadow-2cd46f6f575a',60,-1,'start',0,Math.PI/2),link('red','shadow-ad8663d7cdec','clutch16','shadow-822c8e6a0934',-59.59505416268351,1,'end',Math.PI/2,null),link('red','shadow-ad8663d7cdec','blue12','shadow-2cd46f6f575a',-20.269641449055214,1,'end',0,Math.PI/2)]
 return {parts,links}
}
test('Volvo white 20T seats on red stopped 8L axle while preserving existing 16T mesh and mounted gears',()=>{
 const {parts,links}=fixture(),original=JSON.stringify({parts,links})
 const initial=createAssembly(parts,links);assert.equal(initial.connections.length,3)
 const initialGears=new Map(gearPoses(parts).map(g=>[g.part,g]))
 assert.equal(evaluateGearMesh(initialGears.get('white20'),initialGears.get('white16')).ok,true)
 const result=repairLooseGearSeats(parts,links)
 assert.equal(result.repairs.length,1,JSON.stringify(result.skipped))
 assert.equal(result.repairs[0].id,'white20')
 assert.ok(Math.abs(result.repairs[0].translationLdu-.11796248297228659)<1e-8)
 assert.equal(result.links.length,4)
 assert.deepEqual(result.links.slice(0,3),links)
 const added=result.links[3];assert.equal(added.shaft.part,'red');assert.equal(added.socket.part,'white20')
 const assembly=createAssembly(result.parts,result.links);assert.equal(assembly.connections.length,4)
 assert.equal(assembly.connections.find(l=>l.socket.part==='white20').fit.motion.rotation,'locked')
 const gears=new Map(gearPoses(result.parts).map(g=>[g.part,g]))
 assert.equal(evaluateGearMesh(gears.get('white20'),gears.get('white16')).ok,true)
 assert.equal(JSON.stringify({parts,links}),original)
 assert.deepEqual(result.parts.filter(p=>p.id!=='white20'),parts.filter(p=>p.id!=='white20'))
 const motion=rotationMotion('motorAxle',result.parts,assembly)
 assert.ok(motion?.ok,motion?.reason)
 assert.ok(Math.abs(Math.abs(motion.spins.get('red').ratio)-.8)<1e-8)
 assert.equal(repairLooseGearSeats(result.parts,result.links).repairs.length,0)
})
test('competing gear seats, locked gear and excessive lateral error are not repaired',()=>{
 const {parts,links}=fixture(),gear=parts.at(-1)
 assert.equal(repairLooseGearSeats(parts,links,{fixed:new Set(['white20'])}).repairs.length,0)
 assert.equal(repairLooseGearSeats([...parts,{...gear,id:'competitor'}],links).repairs.length,0)
 const displaced=parts.map(p=>p===gear?{...p,position:[p.position[0]+2,...p.position.slice(1)]}:p)
 assert.equal(repairLooseGearSeats(displaced,links).repairs.length,0)
})
