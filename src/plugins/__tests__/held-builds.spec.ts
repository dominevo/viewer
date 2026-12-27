/** The copies of an app on the phone, and which one opens (planning#909). One `createHeldBuilds` is one run of the app. */
import { describe, expect, it } from 'vitest'

import { createHeldBuilds, type HeldBuilds, type IndexStorage } from '../held-builds.js'
import { STRUCK_FOR_MS } from '../held-index.js'
import { createMemoryPluginCache } from '../plugin-cache.js'

const F = 'hub1|media|native.js'

function phone() {
  const cache = createMemoryPluginCache()
  let text: string | null = null
  let clock = 1_000_000
  const storage: IndexStorage = { read: async () => text, write: async (next) => { text = next } }
  return {
    cache,
    /** A start of the app: the copies stay, what was open does not. */
    start: (): HeldBuilds => createHeldBuilds({ cache, storage, now: () => clock }),
    wait: (ms: number) => { clock += ms },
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

describe('a copy that crashes while rendering', () => {
  const twoCopies = async (p: ReturnType<typeof phone>): Promise<HeldBuilds> => {
    const first = p.start()
    await first.store(F, '1', 'one')
    await first.proved(F, '1')
    await first.store(F, '2', 'two')
    return p.start()
  }
  it('gives way to the proven one, now and at every later start, and is not wanted again', async () => {
    const p = phone()
    const second = await twoCopies(p)
    expect((await second.candidates(F))[0]).toBe('2')
    second.opened(F, '2')
    await second.crashed(F, '2')
    expect(await second.candidates(F)).toEqual(['1'])
    const third = p.start()
    expect(await third.candidates(F)).toEqual(['1'])
    expect(await third.want(F, '2')).toBe('failed')
    expect(await third.inspect(F)).toEqual({ running: '1', next: null, runningVersion: '1', nextVersion: null })
    expect(await p.files()).toEqual(['1'])
  })
  it('stays on the phone when it is all there is, said to be broken; staying up clears the mark', async () => {
    const p = phone()
    const first = p.start()
    await first.store(F, '1', 'one')
    first.opened(F, '1')
    await first.crashed(F, '1')
    expect(await first.candidates(F)).toEqual([])
    expect(await first.lastResort(F)).toEqual(['1'])
    expect(await first.inspect(F)).toMatchObject({ running: '1', broken: true })
    await first.proved(F, '1')
    expect(await p.start().candidates(F)).toEqual(['1'])
  })
  it('that once stayed up is stepped over in this run only', async () => {
    const p = phone()
    const first = p.start()
    await first.store(F, '1', 'one')
    await first.proved(F, '1')
    await first.crashed(F, '1')
    expect(await first.candidates(F)).toEqual([])
    expect(await p.start().candidates(F)).toEqual(['1'])
  })
})

describe('an opening that never finished (the process ended)', () => {
  const dies = async (held: HeldBuilds, build: string): Promise<void> => { await held.opening(F, build) }
  it('steps aside for the proven copy once, gets a second try, and fails after it; the app never opens by itself meanwhile', async () => {
    const p = phone()
    const first = p.start()
    await first.store(F, '1', 'one')
    await first.proved(F, '1')
    await first.store(F, '2', 'two')
    expect(await p.start().mayOpenByItself(F, '2')).toBe(true)
    await dies(p.start(), '2')

    const second = p.start()
    expect(await second.mayOpenByItself(F, '2')).toBe(false)
    expect(await second.candidates(F)).toEqual(['1', '2'])
    await second.proved(F, '1')

    const third = p.start()
    expect(await third.candidates(F)).toEqual(['2', '1'])
    expect(await third.mayOpenByItself(F, '2')).toBe(false)
    await dies(third, '2')

    expect(await p.start().candidates(F)).toEqual(['1'])
    expect(await p.start().mayOpenByItself(F, '2')).toBe(true)
  })
  it('two in a row are held against a copy for a day; then it gets one try, and one more unfinished opening is enough', async () => {
    const p = phone()
    const first = p.start()
    await first.store(F, '1', 'one')
    await first.proved(F, '1')
    await first.store(F, '2', 'two')
    await dies(p.start(), '2')
    await dies(p.start(), '2')
    // The day counts from the start that finds the second one.
    expect(await p.start().want(F, '2')).toBe('failed')
    p.wait(STRUCK_FOR_MS - 1)
    expect(await p.start().want(F, '2')).toBe('failed')
    p.wait(1)
    const later = p.start()
    // The other copy worked, so this one was removed: it is downloaded again.
    await later.candidates(F)
    expect(await later.want(F, '2')).not.toBe('failed')
    await later.store(F, '2', 'two')
    const again = p.start()
    expect(await again.candidates(F)).toEqual(['2', '1'])
    expect(await again.mayOpenByItself(F, '2')).toBe(false)
    await dies(again, '2')
    expect(await p.start().want(F, '2')).toBe('failed')
  })
  it('a copy that crashed while it drew stays marked, however long ago, also when it was marked by its openings before', async () => {
    for (const openings of [0, 2]) {
      const p = phone()
      const first = p.start()
      await first.store(F, '1', 'one')
      for (let i = 0; i < openings; i += 1) await dies(p.start(), '1')
      await p.start().crashed(F, '1')
      p.wait(STRUCK_FOR_MS * 2)
      expect(await p.start().candidates(F)).toEqual([])
    }
  })
  it('that was only a quit is forgotten once the copy stays up', async () => {
    const p = phone()
    const first = p.start()
    await first.store(F, '1', 'one')
    await dies(first, '1')
    const second = p.start()
    expect(await second.candidates(F)).toEqual(['1'])
    await second.opening(F, '1')
    await second.proved(F, '1')
    const third = p.start()
    expect(await third.mayOpenByItself(F, '1')).toBe(true)
    await dies(third, '1')
    // Counted from nothing: one more unfinished opening does not fail it.
    expect(await p.start().candidates(F)).toEqual(['1'])
  })
  it('an orderly end leaves no mark, and closes only its own opening', async () => {
    const p = phone()
    const first = p.start()
    await first.store(F, '1', 'one')
    const old = await first.opening(F, '1')
    const now = await first.opening(F, '1')
    await first.closed(F, old)
    expect(await p.start().mayOpenByItself(F, '1')).toBe(false)
    const again = p.start()
    await again.proved(F, '1')
    await again.closed(F, now)
    await again.opening(F, '1')
    await again.closeAll()
    expect(await p.start().mayOpenByItself(F, '1')).toBe(true)
  })
  it('with only a failed copy and a hub that does not say its build, the app does not open by itself', async () => {
    const p = phone()
    const first = p.start()
    await first.store(F, '1', 'one')
    await first.crashed(F, '1')
    expect(await p.start().mayOpenByItself(F, null)).toBe(false)
    expect(await p.start().mayOpenByItself(F, '2')).toBe(true)
    expect(await p.start().mayOpenByItself('other', null)).toBe(true)
  })
})

describe('a copy that did not reach the disk', () => {
  it('is missing, though it runs', async () => {
    const p = phone()
    const cache = { ...p.cache, set: async () => { throw new Error('no space') } }
    const held = createHeldBuilds({ cache, storage: { read: async () => null, write: async () => undefined } })
    held.opened(F, '1')
    expect(await held.store(F, '1', 'one')).toBe(false)
    expect(await held.want(F, '1')).toBe('missing')
  })
})
