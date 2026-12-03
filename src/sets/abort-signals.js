// Native AbortSignal.any is missing in Chromium 114 and older WebViews.
export function combineSignals(signals) {
  if (typeof AbortSignal.any === 'function') return AbortSignal.any(signals)
  const controller = new AbortController()
  const sources = [...new Set(signals)]
  const listeners = new Map()
  function abort(source) {
    for (const [signal, listener] of listeners) {
      signal.removeEventListener('abort', listener)
    }
    listeners.clear()
    controller.abort(source.reason)
  }
  for (const signal of sources) {
    if (signal.aborted) {
      abort(signal)
      return controller.signal
    }
    const listener = () => abort(signal)
    listeners.set(signal, listener)
    signal.addEventListener('abort', listener, { once: true })
  }
  return controller.signal
}

export function timeoutSignal(milliseconds) {
  if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(milliseconds)
  const controller = new AbortController()
  setTimeout(() => controller.abort(new DOMException('The operation timed out', 'TimeoutError')), milliseconds)
  return controller.signal
}
