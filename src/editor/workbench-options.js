// Environment identifiers are stable preference values. All panorama assets are
// CC0 tonemapped equirectangular photographs from https://polyhaven.com.
export const environmentOptions=Object.freeze([
 Object.freeze({id:'studio',ru:'Студия',en:'Studio'}),
 Object.freeze({id:'table',ru:'Кухня / деревянный стол',en:'Kitchen / wooden table',asset:'kiara_interior',file:'kiara-interior.jpg'}),
 Object.freeze({id:'comfy-cafe',ru:'Уютное кафе',en:'Comfy Café',asset:'comfy_cafe',file:'comfy-cafe.jpg'}),
 Object.freeze({id:'poly-haven-studio',ru:'Домашний офис',en:'Poly Haven Studio',asset:'poly_haven_studio',file:'poly-haven-studio.jpg'}),
 Object.freeze({id:'brown-photostudio-03',ru:'Фотостудия Brown',en:'Brown Photostudio 03',asset:'brown_photostudio_03',file:'brown-photostudio-03.jpg'}),
])
export const environmentIds=Object.freeze(environmentOptions.map(option=>option.id))
export const roomOptions=Object.freeze(environmentOptions.filter(option=>option.asset))
export function normalizeEnvironment(value){return environmentIds.includes(value)?value:'studio'}
export function roomOption(value){return roomOptions.find(option=>option.id===value)}
export function isRoomEnvironment(value){return Boolean(roomOption(value))}
