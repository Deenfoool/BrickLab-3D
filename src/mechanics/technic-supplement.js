// Native supplemental connectors, in the coordinates of the library LDraw
// models. Imported Studio meshes use their independently verified datums.
const ends=['start','end']
const round=(radius,length)=>({shape:'R',radius,length})
const keyed=length=>[{shape:'A',radius:6,length}]
const bore=(id,start,axis=[0,1,0])=>({id,role:'bearing',gender:'F',openings:ends,start,axis,sections:[round(8,2),round(6,16),round(8,2)]})
const axle=(start=[10,0,0])=>({id:'7244-axle',role:'axle',gender:'M',openings:ends,start,axis:[1,0,0],reference:[0,1,0],sections:keyed(20)})
export const camDiskPorts=()=>[{id:'studio-cam-axle-hole',role:'key',gender:'F',openings:ends,start:[0,0,-10],axis:[0,0,1],reference:[1,0,0],camTrack:{center:[0,-4,0],radius:21},sections:keyed(20)}]
export const camPistonPorts=()=>[
 {id:'studio-piston-guide',role:'cam-follower',gender:'M',openings:ends,start:[-30,0,0],axis:[1,0,0],reference:[0,0,1],follower:{datum:[-41,0,0],forkAxis:[0,0,1]},sections:[round(3.38625,20.1)]},
 {id:'piston-stud',role:'stud',gender:'M',openings:ends,start:[0,0,0],axis:[1,0,0],reference:[0,0,1],sections:[round(6,4)]},
]
// The three downward-facing pin holes have a round bore and a 2 LDU
// counterbore at the external face. The two end sockets are cross-keyed.
// The embedded Studio panel's origin is 10 LDU below the LDraw origin.
export function curvedPanelPorts(y=0){
 return [
  ...[-20,0,20].map(z=>({id:'7101-pin-'+z,role:'bearing',gender:'F',openings:['end'],start:[0,y-8,z],axis:[0,1,0],sections:[round(6,16),round(8,2)]})),
  ...[-50,32].map(z=>({id:'7101-key-'+z,role:'key',gender:'F',openings:ends,start:[0,y,z],axis:[0,0,1],reference:[0,1,0],sections:keyed(18)}))
 ]
}
export const nativeBeamAxle=()=>axle()
export const studioBeamPorts=()=>[
 bore('shadow-601b0cdc5561',[-10.5,-20,-10]),
 bore('shadow-b3026a1fd3f6',[-10.5,-20,10]),
 axle([-.5,-10,0])
]
export const supplementalPorts={
 '4368':camDiskPorts(),
 '4369':camPistonPorts(),
 '7101':curvedPanelPorts(),
 // 30699: bead radius 38, Z=-18..18. 56904's bead seat starts at Z=-20.
 '30699':[{id:'30699-tyre-seat',role:'tyre-seat',gender:'F',openings:ends,start:[0,0,-18],axis:[0,0,1],design:'30699',sections:[{shape:'T',radius:38,length:36}]}],
}
