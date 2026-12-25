/** A binary with, and one without, the upload by the system (planning#1317). */
import { describe, expect, it, vi } from 'vitest'
import type { SignificantLocationModule } from '../native.js'
import { attachSignificantDelivery } from '../significant-delivery.js'
import { trailUploadNativeOf } from '../trail-upload-native.js'

const older = (): NonNullable<SignificantLocationModule> => ({
  significantChangeVersion: 1,
  start: async () => undefined,
  stop: async () => undefined,
  isMonitoring: async () => true,
  drainFixes: async () => [{ latitude: 1, longitude: 2, accuracy: 5, timestamp: 9 }],
  addListener: () => ({ remove: () => undefined }),
})
const functions = {
  beginWork: async () => 1,
  endWork: async () => undefined,
  releaseWake: async () => undefined,
  startUpload: async () => true,
  readUpload: async () => null,
  cancelUpload: async () => undefined,
}

describe('trailUploadNativeOf', () => {
  it('is there with the marker and every function', () => {
    expect(trailUploadNativeOf({ ...older(), ...functions, backgroundUploadVersion: 1 })).not.toBeNull()
  })
  it('is not there on an older binary, without the marker, with a function missing, or without the module', () => {
    expect(trailUploadNativeOf(older())).toBeNull()
    expect(trailUploadNativeOf({ ...older(), ...functions })).toBeNull()
    expect(trailUploadNativeOf({ ...older(), ...functions, cancelUpload: undefined, backgroundUploadVersion: 1 })).toBeNull()
    expect(trailUploadNativeOf(null)).toBeNull()
  })
})

describe('the hold native code took for a position', () => {
  const handlers = (order: string[]) => ({
    keep: async () => {
      order.push('keep')
      return true
    },
    send: async () => void order.push('send'),
    onError: vi.fn(),
  })

  it('is given back once its report is done, also when there was nothing in the queue or the report threw', async () => {
    const order: string[] = []
    const native = { ...older(), ...functions, backgroundUploadVersion: 1, releaseWake: async () => void order.push('release') }
    await attachSignificantDelivery(native, handlers(order))
    expect(order).toEqual(['keep', 'send', 'release'])
    await attachSignificantDelivery({ ...native, drainFixes: async () => [] }, handlers([]))
    expect(order.filter((step) => step === 'release')).toHaveLength(2)
    await attachSignificantDelivery(native, { ...handlers([]), send: async () => Promise.reject(new Error('x')) })
    expect(order.filter((step) => step === 'release')).toHaveLength(3)
  })

  it('a live position gives it back too', async () => {
    const order: string[] = []
    let emit: (() => void) | null = null
    await attachSignificantDelivery(
      {
        ...older(),
        ...functions,
        backgroundUploadVersion: 1,
        releaseWake: async () => void order.push('release'),
        drainFixes: async () => [],
        addListener: (_event: string, listener: (fix: { latitude: number; longitude: number; accuracy: number; timestamp: number }) => void) => {
          emit = () => listener({ latitude: 1, longitude: 2, accuracy: 5, timestamp: 9 })
          return { remove: () => undefined }
        },
      },
      handlers(order),
    )
    order.length = 0
    if (emit !== null) Reflect.apply(emit, null, [])
    await vi.waitFor(() => expect(order).toEqual(['keep', 'send', 'release']))
  })

  it('an older binary has none, and works as before', async () => {
    const order: string[] = []
    const h = handlers(order)
    await attachSignificantDelivery(older(), h)
    expect(order).toEqual(['keep', 'send'])
    expect(h.onError).not.toHaveBeenCalled()
  })
})
