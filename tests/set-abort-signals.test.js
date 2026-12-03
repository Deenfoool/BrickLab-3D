import test from 'node:test'
import assert from 'node:assert/strict'
import { combineSignals, timeoutSignal } from '../src/sets/abort-signals.js'

test('legacy browser combines signals without AbortSignal.any', () => {
  const descriptor = Object.getOwnPropertyDescriptor(AbortSignal, 'any')
  Object.defineProperty(AbortSignal, 'any', { configurable: true, value: undefined })
  try {
    const parent = new AbortController()
    const dialog = new AbortController()
    const combined = combineSignals([parent.signal, dialog.signal])
    assert.equal(combined.aborted, false)
    const reason = new Error('dialog closed')
    dialog.abort(reason)
    assert.equal(combined.aborted, true)
    assert.equal(combined.reason, reason)
    parent.abort(new Error('later'))
    assert.equal(combined.reason, reason)
    const already = combineSignals([parent.signal, dialog.signal])
    assert.equal(already.reason, parent.signal.reason)
    assert.equal(combineSignals([]).aborted, false)
    const next = new AbortController()
    const second = combineSignals([next.signal, new AbortController().signal])
    next.abort()
    assert.equal(second.aborted, true)
  } finally {
    if (descriptor) Object.defineProperty(AbortSignal, 'any', descriptor)
    else delete AbortSignal.any
  }
})

test('legacy browser has a timeout fallback', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(AbortSignal, 'timeout')
  Object.defineProperty(AbortSignal, 'timeout', { configurable: true, value: undefined })
  try {
    const signal = timeoutSignal(5)
    assert.equal(signal.aborted, false)
    await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }))
    assert.equal(signal.reason.name, 'TimeoutError')
  } finally {
    if (descriptor) Object.defineProperty(AbortSignal, 'timeout', descriptor)
    else delete AbortSignal.timeout
  }
})
