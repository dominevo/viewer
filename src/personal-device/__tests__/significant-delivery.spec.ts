import { describe, expect, it, vi } from 'vitest'
import type { RawFix } from '../fix.js'
import { significantNativeOf } from '../native.js'
import { attachSignificantDelivery } from '../significant-delivery.js'

type Fix = { latitude: number; longitude: number; accuracy: number; timestamp: number }
const fix = (t: number, accuracy = 500): Fix => ({ latitude: 10, longitude: 20, accuracy, timestamp: t })

function fakeNative(queued: Fix[], peek = false) {
  const order: string[] = []
  const discarded: number[] = []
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
    ...(peek
      ? {
          peekFixes: async () => {
            order.push('peek')
            return queued
          },
          discardFixes: async (through: number) => {
            discarded.push(through)
          },
        }
      : {}),
  }
  return { native, order, discarded, emit: (f: Fix) => listener?.(f) }
}

function handlers(kept = true) {
  const order: string[] = []
  const keep = vi.fn(async (fixes: readonly RawFix[]) => {
    order.push(`keep:${fixes.map((f) => f.timestamp).join(',')}`)
    return kept
  })
  const send = vi.fn(async () => {
    order.push('send')
  })
  return { keep, send, onError: vi.fn(), order }
}

describe('significant-change delivery', () => {
  it('listens first, then writes ALL queued fixes to disk, discards them, and asks for one report', async () => {
    const f = fakeNative([fix(5), fix(9, -1), fix(3)], true)
    const h = handlers()
    await attachSignificantDelivery(f.native, h)
    expect(f.order).toEqual(['listen', 'peek'])
    expect(h.order).toEqual(['keep:5,9,3', 'send'])
    expect(h.keep.mock.calls[0]?.[0][1]).toEqual({ latitude: 10, longitude: 20, accuracy: null, timestamp: 9 })
    expect(f.discarded).toEqual([9])
  })
  it('a live fix is on disk before a report is asked for', async () => {
    const f = fakeNative([])
    const h = handlers()
    await attachSignificantDelivery(f.native, h)
    f.emit(fix(5))
    await vi.waitFor(() => expect(h.order).toEqual(['keep:5', 'send']))
  })
  it('an older binary is drained, and every fix is kept', async () => {
    const f = fakeNative([fix(9), fix(3)])
    const h = handlers()
    await attachSignificantDelivery(f.native, h)
    expect(f.order).toEqual(['listen', 'drain'])
    expect(h.order).toEqual(['keep:9,3', 'send'])
  })
  it('an empty queue asks for nothing', async () => {
    const h = handlers()
    await attachSignificantDelivery(fakeNative([], true).native, h)
    expect(h.order).toEqual([])
  })
})

describe('the native queue is trimmed only once its fixes are on disk (planning#1317)', () => {
  it('a report that fails does not matter: they are on disk', async () => {
    const f = fakeNative([fix(1), fix(2)], true)
    const h = handlers()
    h.send.mockRejectedValue(new Error('x'))
    await attachSignificantDelivery(f.native, h)
    expect(f.discarded).toEqual([2])
    expect(h.onError).toHaveBeenCalledTimes(1)
  })
  it('keeps the whole queue when they were not written', async () => {
    const f = fakeNative([fix(1), fix(2)], true)
    await attachSignificantDelivery(f.native, handlers(false))
    expect(f.discarded).toEqual([])
  })
  it('keeps the whole queue when writing throws, and reports the error', async () => {
    const f = fakeNative([fix(1)], true)
    const h = handlers()
    h.keep.mockRejectedValue(new Error('x'))
    await attachSignificantDelivery(f.native, h)
    expect(f.discarded).toEqual([])
    expect(h.onError).toHaveBeenCalledTimes(1)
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
