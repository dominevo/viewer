import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { whenIdle } from '../when-idle.js'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

describe('work nobody waits for', () => {
  it('waits its time, then for the browser to be idle', () => {
    const waiting: (() => void)[] = []
    vi.stubGlobal('requestIdleCallback', (run: () => void) => waiting.push(run))
    const run = vi.fn()
    whenIdle(run, 1000)
    vi.advanceTimersByTime(999)
    expect(waiting).toHaveLength(0)
    vi.advanceTimersByTime(1)
    expect(waiting).toHaveLength(1)
    expect(run).not.toHaveBeenCalled()
    waiting[0]?.()
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('where there is no idle callback, the time is enough', () => {
    vi.stubGlobal('requestIdleCallback', undefined)
    const run = vi.fn()
    whenIdle(run, 1000)
    vi.advanceTimersByTime(1000)
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('cancelled while it waits, on either wait, it never runs', () => {
    const cancelIdle = vi.fn()
    vi.stubGlobal('requestIdleCallback', () => 7)
    vi.stubGlobal('cancelIdleCallback', cancelIdle)
    const run = vi.fn()
    whenIdle(run, 1000)()
    vi.advanceTimersByTime(5000)
    expect(cancelIdle).not.toHaveBeenCalled()
    const cancel = whenIdle(run, 1000)
    vi.advanceTimersByTime(1000)
    cancel()
    expect(cancelIdle).toHaveBeenCalledWith(7)
    expect(run).not.toHaveBeenCalled()
  })
})
