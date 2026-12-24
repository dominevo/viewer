import { describe, expect, it, vi } from 'vitest'
import type { ReportTrigger } from '../cadence.js'
import { createReportLoop, MAX_FOLLOW_UPS, MAX_RETRIES } from '../report-loop.js'
import type { ReportOutcome } from '../reporter.js'

const sent = (left = 0): ReportOutcome => ({ kind: 'sent', left, carried: 1, longestWaitMs: 0 })

function setup(outcomes: readonly ReportOutcome[], waiting = true) {
  const order: string[] = []
  const queue = [...outcomes]
  const release: (() => void)[] = []
  let held = false
  const begin = vi.fn()
  const request = createReportLoop({
    begin,
    run: async (trigger: ReportTrigger) => {
      order.push(trigger)
      if (held) await new Promise<void>((resolve) => release.push(resolve))
      return queue.shift() ?? sent()
    },
    spacing: async () => {
      order.push('wait')
    },
    waiting: async () => waiting,
  })
  return { request, order, begin, hold: () => (held = true), free: () => { held = false; release.splice(0).forEach((go) => go()) } }
}

describe('the report loop', () => {
  it('a crossing and fixes during a report lead to ONE more, spaced, and the crossing wins', async () => {
    const t = setup([])
    t.hold()
    const first = t.request('foreground')
    void t.request('location-update')
    void t.request('region')
    void t.request('location-update')
    t.free()
    await first
    expect(t.order).toEqual(['foreground', 'wait', 'region'])
  })

  it('a fix that the running report carried already asks for nothing more', async () => {
    const t = setup([], false)
    t.hold()
    const first = t.request('foreground')
    void t.request('location-update')
    t.free()
    await first
    expect(t.order).toEqual(['foreground'])
  })

  it('a foreground joins the report already running', async () => {
    const t = setup([])
    t.hold()
    const first = t.request('location-update')
    void t.request('foreground')
    t.free()
    await first
    expect(t.order).toEqual(['wait', 'location-update'])
  })

  it('a setup during a report gets its own afterwards, even with nothing waiting, and wins over a crossing', async () => {
    const t = setup([], false)
    t.hold()
    const first = t.request('foreground')
    void t.request('setup')
    void t.request('region')
    t.free()
    await first
    expect(t.order).toEqual(['foreground', 'wait', 'setup'])
  })

  it('a setup right after a report waits the spacing out instead of being refused', async () => {
    const t = setup([])
    await t.request('setup')
    expect(t.order).toEqual(['wait', 'setup'])
  })

  it('says when a run begins, once for all its reports', async () => {
    const t = setup([sent(20)])
    await t.request('foreground')
    expect(t.begin).toHaveBeenCalledTimes(1)
    await t.request('foreground')
    expect(t.begin).toHaveBeenCalledTimes(2)
  })

  it('sends the rest of a long trail, the smaller batches of a refused one, and a new registration at once', async () => {
    const t = setup([sent(20), { kind: 'split', dropped: 0 }, { kind: 'registered-again' }, sent()])
    await t.request('foreground')
    expect(t.order).toEqual(['foreground', 'wait', 'rest-of-trail', 'wait', 'rest-of-trail', 'wait', 'setup'])
  })

  it.each<ReportOutcome>([
    { kind: 'refused', reason: 'too-soon' },
    { kind: 'refused', reason: 'a-reason-of-tomorrow' },
    { kind: 'failed', reason: 'unreachable', retry: true },
  ])('tries again a few times after %o, not for ever', async (outcome) => {
    const t = setup(Array.from({ length: 20 }, () => outcome))
    expect(await t.request('foreground')).toEqual(outcome)
    expect(t.order.filter((step) => step !== 'wait')).toHaveLength(1 + MAX_RETRIES)
  })

  it('does not try again what will not pass by itself', async () => {
    const t = setup([{ kind: 'failed', reason: 'unauthorized', retry: false }])
    await t.request('foreground')
    expect(t.order).toEqual(['foreground'])
  })

  it('is bounded', async () => {
    const t = setup(Array.from({ length: 50 }, () => sent(1)))
    await t.request('foreground')
    expect(t.order.filter((step) => step !== 'wait')).toHaveLength(1 + MAX_FOLLOW_UPS)
  })

  it('runs again after a run that threw', async () => {
    const run = vi.fn(async (): Promise<ReportOutcome> => sent()).mockRejectedValueOnce(new Error('x'))
    const request = createReportLoop({ begin: () => undefined, run, spacing: async () => undefined, waiting: async () => false })
    await expect(request('foreground')).rejects.toThrow('x')
    expect(await request('foreground')).toEqual(sent())
  })
})
