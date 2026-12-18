import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createLiveCaptureWait } from '../live-capture-wait.js'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('createLiveCaptureWait (planning#1337)', () => {
  it('a clip still arriving past the idle window is not a timeout', async () => {
    const wait = createLiveCaptureWait(1000)
    // Chunks keep landing for 5 x the idle window: the old fixed deadline
    // from the stop command would have rejected at 1000 ms.
    for (let i = 0; i < 5; i += 1) {
      await vi.advanceTimersByTimeAsync(900)
      wait.touch()
    }
    wait.resolve({ mime: 'video/mp4', base64: 'AAAA' })
    await expect(wait.promise).resolves.toEqual({ mime: 'video/mp4', base64: 'AAAA' })
  })

  it('rejects only after the embed has been silent for the idle window', async () => {
    const onTimeout = vi.fn()
    const wait = createLiveCaptureWait(1000, onTimeout)
    const settled = wait.promise.catch((e: Error) => e.message)
    await vi.advanceTimersByTimeAsync(1001)
    await expect(settled).resolves.toBe('capture timeout')
    expect(onTimeout).toHaveBeenCalledTimes(1)
  })

  it('a settled wait ignores a late touch and a second settle', async () => {
    const wait = createLiveCaptureWait(1000)
    wait.resolve({ mime: 'm', base64: 'b' })
    wait.touch()
    wait.reject(new Error('late'))
    await vi.advanceTimersByTimeAsync(5000)
    await expect(wait.promise).resolves.toEqual({ mime: 'm', base64: 'b' })
  })
})
