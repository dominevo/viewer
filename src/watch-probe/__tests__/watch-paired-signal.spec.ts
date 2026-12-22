import { describe, expect, it, vi } from 'vitest'
import { notifyWatchPaired, onWatchPaired } from '../watch-paired-signal.js'

describe('watch paired signal', () => {
  it('reaches every listener once per notification and stops after unsubscribe', () => {
    const a = vi.fn()
    const b = vi.fn()
    const offA = onWatchPaired(a)
    const offB = onWatchPaired(b)
    notifyWatchPaired()
    offA()
    notifyWatchPaired()
    offB()
    notifyWatchPaired()
    expect(a).toHaveBeenCalledTimes(1)
    expect(b).toHaveBeenCalledTimes(2)
  })
})
