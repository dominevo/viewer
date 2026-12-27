/**
 * The copies of an app move to the name of the app (planning#909): whatever happens half way, no copy is lost and one
 * opens. One `createHeldBuilds` is one run of the app; a KILL is a step that never ends, and then a new run.
 */
import { describe, expect, it } from 'vitest'

import { createHeldBuilds, type HeldBuilds, type IndexStorage } from '../held-builds.js'
import { createMemoryPluginCache, type PluginCache } from '../plugin-cache.js'

const F = 'hub1|media|app:media'
const OLD = 'hub1|media|native.js'
const full = async (): Promise<never> => { throw new Error('no space left') }
const never = (): Promise<never> => new Promise(() => undefined)

function phone() {
  const disk = createMemoryPluginCache()
  const broken: { cache: Partial<PluginCache>; write: (() => Promise<never>) | null } = { cache: {}, write: null }
  let text: string | null = null
  const storage: IndexStorage = { read: async () => text, write: async (next) => { if (broken.write !== null) await broken.write(); text = next } }
  const follows = { beta: true }
  return {
    disk,
    broken,
    follows,
    index: () => text,
    start: (): HeldBuilds => createHeldBuilds({ cache: { ...disk, ...broken.cache }, storage, followsBeta: async () => follows.beta }),
    files: async () => [...(await disk.keys())].sort(),
    mend: () => { broken.cache = {}; broken.write = null },
  }
}
/** What the app before this one left: 1 stayed up, 2 waits. */
async function before(p: ReturnType<typeof phone>): Promise<void> {
  const held = p.start()
  await held.store(OLD, '1', 'one', '0.1.0')
  await held.proved(OLD, '1')
  await held.store(OLD, '2', 'two', '0.2.0')
}
/** The app opens, as the frame does it: what opens first, and its source. */
async function opens(held: HeldBuilds): Promise<readonly [string | undefined, string | null]> {
  await held.rehome(OLD, F)
  const first = (await held.candidates(F))[0]
  return [first, first === undefined ? null : await held.read(F, first)]
}
/** A new start with everything working again finds both copies under the new name, and the newer one opens. */
async function recovered(p: ReturnType<typeof phone>): Promise<void> {
  p.mend()
  expect(await opens(p.start())).toEqual(['2', 'two'])
  expect(await p.files()).toEqual([`${F}@1`, `${F}@2`])
}

describe('moving the copies', () => {
  it('needs no space: on a full disk they move all the same', async () => {
    const p = phone()
    await before(p)
    p.broken.cache = { set: full }
    p.broken.write = full
    expect(await opens(p.start())).toEqual(['2', 'two'])
    expect(await opens(p.start())).toEqual(['2', 'two'])
    expect(await p.files()).toEqual([`${F}@1`, `${F}@2`])
    await recovered(p)
  })
  it('a copy that cannot be moved opens from where it is, at this start and the next, and moves when it can', async () => {
    const p = phone()
    await before(p)
    p.broken.cache = { move: full }
    for (let run = 0; run < 2; run += 1) {
      expect(await opens(p.start())).toEqual(['2', 'two'])
      expect(await p.files()).toEqual([`${OLD}@1`, `${OLD}@2`])
    }
    await recovered(p)
  })
  it('a listing that fails is "not now": nothing moves, nothing is forgotten, and the same run does it later', async () => {
    const p = phone()
    await before(p)
    const known = p.index()
    let fails = 1
    p.broken.cache = { keys: async () => { if (fails > 0) { fails -= 1; throw new Error('listing') } return p.disk.keys() } }
    const held = p.start()
    // The first listing fails; the copies are there all the same.
    expect((await opens(held))[1]).not.toBeNull()
    expect(p.index()).toBe(known)
    fails = 1
    const second = p.start()
    await second.rehome(OLD, F)
    expect(await opens(second)).toEqual(['2', 'two'])
    await recovered(p)
  })
  it('killed between two copies: the next start goes on', async () => {
    const p = phone()
    await before(p)
    let moved = 0
    p.broken.cache = { move: async (from, to) => { moved += 1; if (moved > 1) await never(); await p.disk.move(from, to) } }
    void p.start().rehome(OLD, F)
    await new Promise((r) => setTimeout(r, 0))
    expect(await p.files()).toHaveLength(2)
    await recovered(p)
    await recovered(p)
  })
  it('killed before the index was written: the next start still knows which copy waits', async () => {
    const p = phone()
    await before(p)
    p.broken.write = never
    void p.start().rehome(OLD, F)
    await new Promise((r) => setTimeout(r, 0))
    await recovered(p)
    await recovered(p)
  })
  it('an old copy goes only when the same build is under the new name', async () => {
    const p = phone()
    const held = p.start()
    await held.store(F, '1', 'one', '0.1.0')
    await before(p)
    await p.start().rehome(OLD, F)
    expect(await p.files()).toEqual([`${F}@1`, `${F}@2`])
  })
})

describe('back to an app that knows the old name, and forward again', () => {
  const both = async (here: readonly [string, string], older: readonly [string, string]): Promise<ReturnType<typeof phone>> => {
    const p = phone()
    const held = p.start()
    for (const [family, [build, version]] of [[F, here], [OLD, older]] as const) {
      await held.store(family, build, build, version)
      await held.proved(family, build)
    }
    return p
  }
  it('the newer copy opens, whichever app brought it, and neither is lost', async () => {
    const forward = await both(['a', '0.2.3'], ['b', '0.2.4'])
    expect((await opens(forward.start()))[0]).toBe('b')
    expect(await forward.files()).toEqual([`${F}@a`, `${F}@b`])
    expect((await opens(forward.start()))[0]).toBe('b')
    expect((await opens((await both(['a', '0.3.0-beta.5'], ['b', '0.3.0-beta.4'])).start()))[0]).toBe('a')
  })
  it('of one version, the one that ran last', async () => {
    expect((await opens((await both(['a', '0.2.3'], ['b', '0.2.3'])).start()))[0]).toBe('b')
  })
})

describe('with the switch off', () => {
  it('the stable copy opens before a held beta, also when its last opening never finished', async () => {
    const p = phone()
    const held = p.start()
    await held.store(F, 's', 'stable', '0.2.3')
    await held.proved(F, 's')
    await held.store(F, 'b', 'beta', '0.3.0', true)
    await held.opening(F, 's')
    p.follows.beta = false
    expect(await p.start().candidates(F)).toEqual(['s', 'b'])
    // It failed for good: the beta is all that can open.
    const last = p.start()
    await last.opening(F, 's')
    expect(await p.start().candidates(F)).toEqual(['b'])
  })
})
