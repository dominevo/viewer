/** The copies of an app on the phone, and which one opens (planning#909). One `createHeldBuilds` is one run of the app. */
import { describe, expect, it } from 'vitest'

import { createHeldBuilds, type HeldBuilds, type IndexStorage } from '../held-builds.js'
import { createMemoryPluginCache } from '../plugin-cache.js'

const F = 'hub1|media|native.js'

function phone() {
  const cache = createMemoryPluginCache()
  let text: string | null = null
  const storage: IndexStorage = { read: async () => text, write: async (next) => { text = next } }
  return {
    cache,
    /** A start of the app: the copies stay, what was open does not. */
    start: (): HeldBuilds => createHeldBuilds({ cache, storage }),
    files: async () => [...(await cache.keys())].sort().map((k) => k.slice(F.length + 1)),
    breakIndex: () => { text = '{not json' },
  }
}

describe('a newer copy', () => {
  it('waits beside the one that runs, and opens at the next start', async () => {
    const p = phone()
    const first = p.start()
    await first.store(F, '1', 'one')
    expect((await first.candidates(F))[0]).toBe('1')
    await first.proved(F, '1')

    await first.store(F, '2', 'two')
    expect(await first.inspect(F)).toMatchObject({ running: '1', next: '2' })
    // Closed and opened again in the same run: still the one that ran.
    expect((await first.candidates(F))[0]).toBe('1')

    const second = p.start()
    expect(await second.inspect(F)).toMatchObject({ running: '2', next: null })
  })

  it('does not take the previous one away until its own first screen was healthy', async () => {
    const p = phone()
    const first = p.start()
    await first.store(F, '1', 'one')
    await first.proved(F, '1')
    await first.store(F, '2', 'two')

    const second = p.start()
    second.opened(F, '2')
    expect(await second.candidates(F)).toEqual(['2', '1'])
    expect(await p.files()).toEqual(['1', '2'])
    await second.proved(F, '2')
    expect(await p.files()).toEqual(['2'])
  })

  it('that is replaced by an even newer one leaves: the running and the proven copy stay', async () => {
    const p = phone()
    const first = p.start()
    await first.store(F, '1', 'one')
    await first.proved(F, '1')
    await first.store(F, '2', 'two')
    await first.store(F, '3', 'three')
    expect(await p.files()).toEqual(['1', '3'])
    expect((await p.start().candidates(F))[0]).toBe('3')
  })

  it('is no longer wanted when the hub goes back to what runs', async () => {
    const p = phone()
    const first = p.start()
    await first.store(F, '1', 'one')
    await first.proved(F, '1')
    await first.store(F, '2', 'two')
    expect(await first.want(F, '1')).toBe('held')
    expect((await first.inspect(F)).next).toBeNull()
    expect((await p.start().candidates(F))[0]).toBe('1')
  })
})

describe('what the phone holds', () => {
  it('a first copy is no update: nothing ran before it', async () => {
    const held = phone().start()
    expect(await held.want(F, '1')).toBe('missing')
    await held.store(F, '1', 'one')
    expect(await held.inspect(F)).toMatchObject({ running: '1', next: null })
  })

  it('a copy that does not open is dropped, falls back to the proven one, and is not fetched again in this run', async () => {
    const p = phone()
    const first = p.start()
    await first.store(F, '1', 'one')
    await first.proved(F, '1')
    await first.store(F, '2', 'broken')
    const second = p.start()
    expect(await second.candidates(F)).toEqual(['2', '1'])
    await second.drop(F, '2')
    expect(await second.candidates(F)).toEqual(['1'])
    expect(second.refused(F, '2')).toBe(true)
  })

  it('copies stored before there was an index, or with an unreadable one, still open', async () => {
    const p = phone()
    await p.cache.set(`${F}@1`, 'one')
    p.breakIndex()
    expect((await p.start().candidates(F))[0]).toBe('1')
  })

  it('never mixes two hubs', async () => {
    const p = phone()
    const held = p.start()
    await held.store(F, '1', 'one')
    expect(await held.candidates('hub2|media|native.js')).toEqual([])
  })
})
