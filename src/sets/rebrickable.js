import { recordDiagnostic, diagnosticFetch } from '../feedback/support-diagnostics.js?v=7'
import { setSearchParams } from './filters.js'
import { instructionTheme, matchesInstructionTheme } from './instruction-theme.js'
import { knownBooks, validateSet } from './data.js?v=browser-recognition'
const endpoint = '/api/rebrickable/'
let enabled = false
export async function initRebrickable(signal) {
  enabled = false
  try {
    const response = await diagnosticFetch('catalog.config',endpoint+'config', {signal,credentials:'same-origin',redirect:'error'})
    if(response.ok) enabled=(await response.json()).enabled===true
  }catch{}
  return enabled
}
export const hasRebrickable = () => enabled
async function request(path, signal) {
  if (!enabled) throw Error('catalog-disabled')
  const url = new URL(path, new URL(endpoint,location.origin))
  if(url.origin!==location.origin || !url.pathname.startsWith(endpoint))throw Error('invalid-page')
  const response = await diagnosticFetch(url.pathname.includes('/parts/')?'catalog.parts':/\/sets\/[^/]+\/$/.test(url.pathname)?'catalog.set':'catalog.list',url,{signal,credentials:'same-origin',redirect:'error'},{set:url.pathname.match(/\/sets\/([^/]+)\//)?.[1]})
  if (!response.ok) throw Error('api-'+response.status)
  return response.json()
}
export async function loadSetPage(query, signal, next, filters) {
  const selected=instructionTheme(filters?.themeId)
  const params = setSearchParams(query, {...filters,themeId:selected})
  const path=new URL(next ?? `lego/sets/?${params}`,new URL(endpoint,location.origin))
  if(path.origin!==location.origin||path.pathname!==endpoint+'lego/sets/')throw Error('invalid-page')
  path.searchParams.set('theme_id',selected)
  const data = await request(path.href, signal)
  return {
    next: data.next ?? null,
    items: data.results.filter(set=>matchesInstructionTheme(set.theme_id,selected)).map((set) => ({
      number: set.set_num,
      name: set.name,
      year: set.year,
      numParts: set.num_parts,
      themeId: set.theme_id,
      image: set.set_img_url,
    })),
  }
}
export async function searchSets(query, signal) {
  const page = await loadSetPage(query, signal)
  return page.items
}
export async function importSet(number, signal) {
  const info = await request(`lego/sets/${encodeURIComponent(number)}/`, signal)
  const inventory = []
  let next = `lego/sets/${encodeURIComponent(number)}/parts/?page_size=1000&inc_part_details=1`
  while (next) {
    const page = await request(next, signal)
    for (const row of page.results)
      inventory.push({
        partNum: row.part.part_num,
        name: row.part.name,
        colorId: String(row.color.id),
        colorName: row.color.name,
        color: `#${row.color.rgb}`,
        quantity: row.quantity,
        spare: row.is_spare,
        image: row.part.part_img_url,
        elementId: row.element_id,
        ldraw: row.part.external_ids?.LDraw ?? [],
      })
    next = page.next
  }
  return validateSet({
    number: info.set_num,
    name: info.name,
    year: info.year,
    themeId: info.theme_id,
    image: info.set_img_url,
    inventory,
    books: knownBooks[info.set_num] ?? [],
  })
}
