import {loadCatalogJson} from '../catalog/load-json.js?v=1'
import {flexibleAxleProfiles} from '../mechanics/flexible-axles.js'

import { sectionsFor } from './library-data.js?v=system-tiles'


const [library, buggyParts, engineParts] = await Promise.all([
  loadCatalogJson(new URL("../../catalog/parts-library.json?v=system-complete", import.meta.url)),
  loadCatalogJson(new URL("../../catalog/dune-buggy-parts.json?v=8845", import.meta.url)),
  loadCatalogJson(new URL("../../catalog/inline-engine-parts.json", import.meta.url)),
])

export const curated = {
  32316: { ru: 'Балка 5L', en: 'Beam 5L', color: '#8094ac' },
  32278: { ru: 'Балка 15L', en: 'Beam 15L', color: '#8094ac' },
  43093: { ru: 'Штифт-ось 2L с трением', en: 'Friction axle pin 2L', color: '#626975' },
  6558: { ru: 'Длинный штифт 3L с трением', en: 'Long friction pin 3L', color: '#626975' },
  11214: { ru: 'Длинный штифт-ось 3L', en: 'Long axle pin 3L', color: '#626975' },
  30374: { ru: 'Стержень 4L', en: 'Bar 4L', color: '#aeb7c2' },
  3666: { color: '#202124' },
  88738: { color: '#202124' },
  99010: { color: '#202124', ru: 'Поворотная платформа 28T, верх' },
  3700: { ru: 'Кирпич Technic 1×2', en: 'Technic brick 1×2', color: '#bfc5cc' },
  3737: { ru: 'Крестовая ось 10L', en: 'Cross axle 10L', color: '#6b7480' },
  3705: { ru: 'Крестовая ось 4L', en: 'Cross axle 4L', color: '#aeb7c2' },
  3706: { ru: 'Крестовая ось 6L', en: 'Cross axle 6L', color: '#aeb7c2' },
  3707: { ru: 'Крестовая ось 8L', en: 'Cross axle 8L', color: '#aeb7c2' },
  3673: { ru: 'Гладкий штифт', en: 'Frictionless pin', color: '#aeb7c2' },
  2780: { ru: 'Штифт с трением', en: 'Friction pin', color: '#626975' },
  41679: { ru: 'Балка шарнира с фиксацией', en: 'Detent hinge arm', color: '#8094ac' },
  41680: { ru: 'Кольцо шарнира с фиксацией', en: 'Detent hinge ring', color: '#626975' },
  3713: { ru: 'Втулка 1L', en: 'Bush 1L', color: '#e4b047' },
  6538: { ru: 'Соединитель осей', en: 'Axle connector', color: '#aeb7c2' },
  10928: { ru: 'Шестерня 8T', en: '8T gear', color: '#e7ac3c' },
  3648: { ru: 'Шестерня 24T', en: '24T gear', color: '#b6bfca' },
}
export const partOrder = ['3700', '3705', '3706', '3707', '3737', '3673', '2780', '3713', '6538', '10928', '3648', '41679', '41680', '30374', '32316', '32278', '43093', '6558', '11214']
export const sections = sectionsFor(library, curated, partOrder)
export const parts = Object.assign(Object.create(null), ...sections.slice().reverse().map(section =>
  Object.fromEntries(section.parts.map(part => [part.design, part]))))
// Supplementary designs needed to edit the complete downloadable examples.
for (const [assetPath, registry, revision] of [
  ['dune-buggy', buggyParts, '8845'],
  ['inline-engine', engineParts, '858'],
]) {
  for (const [design, { en, ru }] of Object.entries(registry)) {
    if (parts[design]) continue
    parts[design] = { design, en, ru, assetPath, pack: 'common', revision, color: '#9ba3ad' }
  }
}
const technicSection = sections.find(section => section.id === 'technic')
technicSection.groups=[...technicSection.groups,['flexible','Гибкие детали','Flexible parts']]
for(const p of technicSection.parts)if(Object.hasOwn(flexibleAxleProfiles,p.design))p.group='flexible'
// Add only genuinely missing designs; existing official catalog entries win.
for (const [design,group,en,ru] of [
 ['4368','gears','Engine Crank Disk','Эксцентриковый кулачок двигателя'],
 ['4369','gears','Engine Piston with Stud','Поршень двигателя со штифтом'],
 ['7101','panels','Panel Curved 5 x 2 x 1','Изогнутая панель 5×2×1'],
]) {
 if(parts[design])continue
 const part={design,group,en,ru,searchableTitle:en,color:group==='gears'?'#d6a652':'#c97456',assetPath:'technic-supplement',pack:'supra',commonPack:'supra',revision:'1',previewFile:design+'.svg',aliases:[]}
 parts[design]=part
 technicSection.parts.push(part)
}
for (const design of ['4254', '4255', '8845-spring']) {
  if (technicSection.parts.some(part => part.design === design)) continue
  const part = parts[design]
  Object.assign(part, {
    group: 'joints', preview: technicSection.parts.length, previewAssetPath: technicSection.parts[0].assetPath,
    previewRevision: technicSection.parts[0].revision,
  })
  technicSection.parts.push(part)
}
