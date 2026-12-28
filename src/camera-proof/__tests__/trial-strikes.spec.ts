import { describe, expect, it } from 'vitest'

import { createTrialStrikes, type TrialStrikes } from '../trial-strikes.js'

/** One phone: what is written outlives a run of the app. */
function phone(): { readonly start: () => TrialStrikes; readonly stops: () => number } {
  let disk: string | null = null
  let stops = 0
  return {
    start: () => createTrialStrikes({ read: async () => disk, write: async (text) => { disk = text }, onStopped: () => { stops += 1 } }),
    stops: () => stops,
  }
}

describe('a trial that closes the app', () => {
  it('is stopped by the second run in a row that ended with the page open', async () => {
    const p = phone()
    await p.start().opened()
    const second = p.start()
    expect(await second.ready()).toBe('allowed')
    await second.opened()
    expect(await p.start().ready()).toBe('stopped')
    expect(p.stops()).toBe(1)
  })

  it('is not stopped when the page was closed in between', async () => {
    const p = phone()
    await p.start().opened()
    const second = p.start()
    await second.opened()
    await second.closed()
    await p.start().opened()
    expect(await p.start().ready()).toBe('allowed')
  })

  it('counts nothing for an app closed from the background', async () => {
    const p = phone()
    for (let run = 0; run < 3; run += 1) {
      const strikes = p.start()
      await strikes.opened()
      await strikes.paused()
    }
    expect(await p.start().ready()).toBe('allowed')
  })

  it('counts a page that crashed while drawing, in the same run', async () => {
    const p = phone()
    const strikes = p.start()
    await strikes.opened()
    await strikes.crashed()
    expect(await strikes.ready()).toBe('allowed')
    await strikes.opened()
    await strikes.crashed()
    expect(await strikes.ready()).toBe('stopped')
    expect(p.stops()).toBe(1)
  })

  it('starts from nothing when the person turns it on again', async () => {
    const p = phone()
    await p.start().opened()
    await p.start().opened()
    const third = p.start()
    expect(await third.ready()).toBe('stopped')
    await third.forgiven()
    expect(await third.ready()).toBe('allowed')
    await third.opened()
    expect(await p.start().ready()).toBe('allowed')
  })

  it('is allowed when the phone cannot read or write its record', async () => {
    const fail = async (): Promise<never> => { throw new Error('disk') }
    const strikes = createTrialStrikes({ read: fail, write: fail, onStopped: () => undefined })
    await strikes.opened()
    expect(await strikes.ready()).toBe('allowed')
  })
})
