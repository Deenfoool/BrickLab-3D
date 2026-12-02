// Keep JSON catalogs as the single source of truth. Avoid import attributes,
// which older Chromium engines cannot parse even when the editor is not mounted.
const pending = new Map()
export async function fetchCatalogJson(url, fetcher = globalThis.fetch) {
  const response = await fetcher(url.href, {credentials: 'same-origin'})
  if (!response.ok) throw Error('Catalog unavailable: ' + url.pathname + ' (HTTP ' + response.status + ')')
  try { return await response.json() }
  catch { throw Error('Invalid catalog JSON: ' + url.pathname) }
}
export function loadCatalogJson(url) {
  const key = url.href
  if (!pending.has(key)) {
    const request = (async () => {
      if (url.protocol === 'file:' && typeof process !== 'undefined' && process.versions?.node) {
        const {readFile} = await import('node:fs/promises')
        return JSON.parse(await readFile(url, 'utf8'))
      }
      return fetchCatalogJson(url)
    })()
    pending.set(key, request)
    request.catch(() => { if (pending.get(key) === request) pending.delete(key) })
  }
  return pending.get(key)
}
