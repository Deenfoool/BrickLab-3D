import {loadCatalogJson} from '../catalog/load-json.js?v=1'
const themes = await loadCatalogJson(new URL('../../catalog/sets/themes.json', import.meta.url))

// Temporary scope of the instruction catalog, not the editor's part library.
// Use the actual Technic root, never other themes that happen to share its name.
export const technicThemeId = '1'
const allowed = new Set([technicThemeId])
for (let changed = true; changed;) {
  changed = false
  for (const [id, , parent] of themes) {
    if (allowed.has(String(parent)) && !allowed.has(String(id))) {
      allowed.add(String(id))
      changed = true
    }
  }
}
export const isTechnicTheme = id => allowed.has(String(id))
export const technicThemes = themes.filter(row => isTechnicTheme(row[0]))
export const instructionTheme = id => isTechnicTheme(id) ? String(id) : technicThemeId
export const matchesInstructionTheme = (id, selected = technicThemeId) =>
  isTechnicTheme(id) && (instructionTheme(selected) === technicThemeId || String(id) === instructionTheme(selected))
export const instructionSets = (items, selected) =>
  items.filter(item => matchesInstructionTheme(item.themeId, selected))
