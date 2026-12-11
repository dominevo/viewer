import { describe, expect, it, vi } from 'vitest'
import { significantNativeOf } from '../native.js'
import { attachSignificantDelivery } from '../significant-delivery.js'

type Fix = { latitude: number; longitude: number; accuracy: number; timestamp: number }
const fix = (t: number, accuracy = 500): Fix => ({ latitude: 45, longitude: 9, accuracy, timestamp: t })

function fakeNative(queued: Fix[]) {
  const order: string[] = []
  let listener: ((f: Fix) => void) | null = null
  const native = {
    significantChangeVersion: 1,
    start: async () => undefined,
    stop: async () => undefined,
    isMonitoring: async () => true,
    addListener: (_e: 'onFix', l: (f: Fix) => void) => {
      order.push('listen')
      listener = l
      return { remove: () => undefined }
    },
    drainFixes: async () => {
      order.push('drain')
      return queued
    },
  }
  return { native, order, emit: (f: Fix) => listener?.(f) }
}

describe('significant-change delivery', () => {
  it('listens first, then drains, and reports only the newest queued fix', async () => {
    const f = fakeNative([fix(1), fix(2, -1)])
    const handle = vi.fn(async () => undefined)
    await attachSignificantDelivery(f.native, handle, vi.fn())
    expect(f.order).toEqual(['listen', 'drain'])
    expect(handle).toHaveBeenCalledTimes(1)
    expect(handle).toHaveBeenCalledWith({ latitude: 45, longitude: 9, accuracy: null, timestamp: 2 })
  })
  it('a live fix goes to the same handler', async () => {
    const f = fakeNative([])
    const handle = vi.fn(async () => undefined)
    await attachSignificantDelivery(f.native, handle, vi.fn())
    f.emit(fix(5))
    expect(handle).toHaveBeenCalledWith({ latitude: 45, longitude: 9, accuracy: 500, timestamp: 5 })
  })
  it('a failing handler is reported, not thrown', async () => {
    const f = fakeNative([fix(1)])
    const onError = vi.fn()
    await attachSignificantDelivery(f.native, async () => Promise.reject(new Error('x')), onError)
    await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(1))
  })
})

describe('the native marker gate', () => {
  const native = { significantChangeVersion: 1 } as Parameters<typeof significantNativeOf>[0]
  it('uses the module only on iOS and only with the marker', () => {
    expect(significantNativeOf(native, 'ios')).toBe(native)
    expect(significantNativeOf(native, 'android')).toBeNull()
    expect(significantNativeOf({} as Parameters<typeof significantNativeOf>[0], 'ios')).toBeNull()
    expect(significantNativeOf(null, 'ios')).toBeNull()
  })
})
