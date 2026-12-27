/** The two tracks of an app over the copies on the phone (planning#909). One `createHeldBuilds` is one run of the app. */
import { describe, expect, it } from 'vitest'

import { createHeldBuilds, type HeldBuilds, type IndexStorage } from '../held-builds.js'
import { createMemoryPluginCache } from '../plugin-cache.js'

const F = 'hub1|media|app:media'
const OLD = 'hub1|media|native.js'

function phone(on = true) {
  const cache = createMemoryPluginCache()
  let text: string | null = null
  const follows = { beta: on }
  const storage: IndexStorage = { read: async () => text, write: async (next) => { text = next } }
  return {
    cache,
    follows,
    start: (): HeldBuilds => createHeldBuilds({ cache, storage, followsBeta: async () => follows.beta }),
    files: async () => [...(await cache.keys())].sort(),
  }
}

/** The stable copy stayed up, a beta waits beside it. */
async function betaWaits(p: ReturnType<typeof phone>): Promise<HeldBuilds> {
  const held = p.start()
  await held.store(F, 's', 'stable', '0.2.3')
  await held.proved(F, 's')
  await held.store(F, 'b', 'beta', '0.3.0', true)
  return held
}

describe('turning beta off', () => {
  it('a beta that waits is not told any more, and does not open at the next start', async () => {
    const p = phone()
    const held = await betaWaits(p)
    expect(await held.inspect(F)).toMatchObject({ running: 's', next: 'b', nextBeta: true })
    p.follows.beta = false
    const now = await held.inspect(F)
    expect(now).toMatchObject({ running: 's', next: null })
    expect(now.nextBeta).toBeUndefined()
    expect((await p.start().candidates(F))[0]).toBe('s')
  })

  it('leaves the beta that is open alone; the next start opens the stable copy still held', async () => {
    const p = phone()
    await betaWaits(p)
    const second = p.start()
    expect((await second.candidates(F))[0]).toBe('b')
    p.follows.beta = false
    expect((await second.candidates(F))[0]).toBe('b')
    expect(await second.inspect(F)).toMatchObject({ running: 'b', runningBeta: true })
    expect((await p.start().candidates(F))[0]).toBe('s')
  })

  it('a beta that is all the phone has still opens: the last good copy is better than none', async () => {
    const p = phone()
    const held = p.start()
    await held.store(F, 'b', 'beta', '0.3.0', true)
    await held.proved(F, 'b')
    p.follows.beta = false
    expect(await p.start().candidates(F)).toEqual(['b'])
  })

  it('a beta still on its way is not kept', async () => {
    const p = phone(false)
    expect(await p.start().store(F, 'b', 'beta', '0.3.0', true)).toBe(false)
    expect(await p.files()).toEqual([])
  })
})

describe('the hub', () => {
  it('promotes the beta the phone runs: the same copy is the stable one, and nothing is missing', async () => {
    const p = phone()
    const held = p.start()
    await held.store(F, 'b', 'beta', '0.3.0', true)
    await held.proved(F, 'b')
    expect(await held.want(F, 'b', '0.3.0', false)).toBe('held')
    const now = await held.inspect(F)
    expect(now).toMatchObject({ running: 'b', next: null })
    expect(now.runningBeta).toBeUndefined()
    p.follows.beta = false
    expect(await p.start().candidates(F)).toEqual(['b'])
  })

  it('withdraws a beta that waits: what runs is wanted again, and the file goes', async () => {
    const p = phone()
    const held = await betaWaits(p)
    expect(await held.want(F, 's', '0.2.3')).toBe('held')
    expect(await held.inspect(F)).toMatchObject({ running: 's', next: null })
    expect(await p.files()).toEqual([`${F}@s`])
  })
})

describe('copies kept under the name of their file', () => {
  it('belong to the app from now on, with what is known of them', async () => {
    const p = phone()
    const before = p.start()
    await before.store(OLD, '1', 'one', '0.1.0')
    await before.proved(OLD, '1')
    await before.store(OLD, '2', 'two', '0.2.0')
    // The last run ended while the newer one was opening.
    await before.opening(OLD, '2')

    const held = p.start()
    await held.rehome(OLD, F)
    expect(await p.files()).toEqual([`${F}@1`, `${F}@2`])
    expect(await held.candidates(F)).toEqual(['1', '2'])
    expect(await held.mayOpenByItself(F, null)).toBe(false)
    expect(held.version(F, '1')).toBe('0.1.0')
    expect(await p.start().candidates(OLD)).toEqual([])
  })

  it('never take the place of what the app already has', async () => {
    const p = phone()
    const held = p.start()
    await held.store(F, '2', 'two')
    await held.store(OLD, '1', 'one')
    await held.rehome(OLD, F)
    expect(await p.files()).toEqual([`${F}@1`, `${F}@2`])
    expect((await held.candidates(F))[0]).toBe('2')
  })
})
