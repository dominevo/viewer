import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { KvStore } from '../../connection/server-store.js'
import { APP_PLACES_STORAGE_KEY, PLACES_READ_WAIT_MS, PLACES_WRITE_DELAY_MS, createPlaceMemory, type PlaceMemory } from '../place-memory.js'

const tokenOf = (userId: string, n = 1): string => `h.${Buffer.from(JSON.stringify({ userId, n })).toString('base64')}.s`
const A = tokenOf('person-a')
const B = tokenOf('person-b')
const KEY = `${APP_PLACES_STORAGE_KEY}@hub`

let disk: Map<string, string>
let kv: KvStore
const phone = (): PlaceMemory => createPlaceMemory(kv)

async function signedIn(memory: PlaceMemory, token = A, hub = 'hub') {
  const session = memory.session(hub, token)
  if (session === null) throw new Error('nobody is signed in')
  await session.ready()
  return session
}

const MOVIE = { index: 1, routes: [{ name: 'Browse', key: 'b' }, { name: 'Movie', key: 'm', params: { id: 7 } }] }
const PLAYING = { index: 2, routes: [...MOVIE.routes, { name: 'Play', key: 'p' }] }

beforeEach(() => {
  disk = new Map()
  kv = {
    getItem: async (key) => disk.get(key) ?? null,
    setItem: async (key, value) => void disk.set(key, value),
    removeItem: async (key) => void disk.delete(key),
  }
})
afterEach(() => vi.useRealTimers())

describe('places survive a restart', () => {
  it('a page and a screen come back in a new run', async () => {
    const first = phone()
    const before = await signedIn(first)
    before.frame('admin').remember('/devices/7')
    before.nav('addon', 'media', '1').remember(MOVIE)
    await first.flush()
    const after = await signedIn(phone())
    expect(after.frame('admin').recall()).toBe('/devices/7')
    expect(after.nav('addon', 'media', '1').recall()).toEqual(MOVIE)
  })

  it('moves are written together, after a short wait', async () => {
    vi.useFakeTimers()
    const write = vi.spyOn(kv, 'setItem')
    const session = await signedIn(phone())
    write.mockClear()
    session.frame('admin').remember('/a')
    session.frame('admin').remember('/b')
    await vi.advanceTimersByTimeAsync(PLACES_WRITE_DELAY_MS - 1)
    expect(write).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(write).toHaveBeenCalledTimes(1)
    expect(disk.get(KEY)).toContain('/b')
  })

  it('a storage that does not answer holds an app for a moment only, and a move made meanwhile wins over what is read late', async () => {
    vi.useFakeTimers()
    disk.set(KEY, JSON.stringify({ userId: 'person-a', frames: { admin: { path: '/old', tries: 0, at: 1 }, other: { path: '/kept', tries: 0, at: 1 } }, navs: {} }))
    let answer: () => void = () => undefined
    kv = { ...kv, getItem: (key) => new Promise((resolve) => (answer = () => resolve(disk.get(key) ?? null))) }
    const session = phone().session('hub', A)
    let ready = false
    void session?.ready().then(() => (ready = true))
    await vi.advanceTimersByTimeAsync(PLACES_READ_WAIT_MS)
    expect(ready).toBe(true)
    session?.frame('admin').remember('/new')
    answer()
    await vi.advanceTimersByTimeAsync(PLACES_WRITE_DELAY_MS)
    expect(session?.frame('admin').recall()).toBe('/new')
    expect(session?.frame('other').recall()).toBe('/kept')
  })

  it('a storage that fails is an empty one', async () => {
    kv = { ...kv, getItem: () => Promise.reject(new Error('full')), setItem: () => Promise.reject(new Error('full')) }
    const memory = phone()
    const session = await signedIn(memory)
    expect(session.frame('admin').recall()).toBeNull()
    session.frame('admin').remember('/a')
    await expect(memory.flush()).resolves.toBeUndefined()
    expect(session.frame('admin').recall()).toBe('/a')
  })
})

describe('the section an app was left on', () => {
  it('comes back in a new run, one per app, and goes with the person', async () => {
    const first = phone()
    const before = await signedIn(first)
    before.section('addon', 'notifications').remember('rules')
    before.section('addon', 'other').remember('rooms')
    await first.flush()
    const next = phone()
    const after = await signedIn(next)
    expect(after.section('addon', 'notifications').recall()).toBe('rules')
    expect(after.section('addon', 'other').recall()).toBe('rooms')
    expect((await signedIn(phone(), B)).section('addon', 'notifications').recall()).toBeNull()
    await next.forget('hub')
    expect(disk.size).toBe(0)
  })

  it('a name that cannot be a section id is not kept, and a damaged one is not read', async () => {
    const section = (await signedIn(phone())).section('addon', 'app')
    section.remember('')
    section.remember('x'.repeat(200))
    expect(section.recall()).toBeNull()
    disk.set(KEY, JSON.stringify({ userId: 'person-a', sections: { 'addon|app': { path: 7 }, 'addon|two': { path: 'rooms', tries: 0, at: 1 } } }))
    const read = await signedIn(phone())
    expect(read.section('addon', 'app').recall()).toBeNull()
    expect(read.section('addon', 'two').recall()).toBe('rooms')
  })
})

describe('the places an app names itself', () => {
  it('come back in a new run, one per name and app, and go with the person', async () => {
    const first = phone()
    const before = await signedIn(first)
    before.place('addon', 'ccu', 'room').remember({ id: 'kitchen' })
    before.place('addon', 'ccu', 'ccu').remember('second')
    before.place('addon', 'other', 'room').remember('attic')
    await first.flush()
    const next = phone()
    const after = await signedIn(next)
    expect(after.place('addon', 'ccu', 'room').recall()).toEqual({ id: 'kitchen' })
    expect(after.place('addon', 'ccu', 'ccu').recall()).toBe('second')
    expect(after.place('addon', 'other', 'room').recall()).toBe('attic')
    expect((await signedIn(phone(), B)).place('addon', 'ccu', 'room').recall()).toBeNull()
    await next.forget('hub')
    expect(disk.size).toBe(0)
  })

  it('one that cannot be kept replaces the one before it with nothing', async () => {
    const place = (await signedIn(phone())).place('addon', 'ccu', 'room')
    expect(place.remember('kitchen')).toBe(true)
    expect(place.remember({ token: 'x' })).toBe(false)
    expect(place.recall()).toBeNull()
  })

  it('one forgotten before the disk answered stays forgotten, and two windows keep each other\'s', async () => {
    disk.set(KEY, JSON.stringify({ userId: 'person-a', places: { 'addon|ccu|room': { value: 'kitchen', tries: 0, at: 1 }, 'addon|ccu|ccu': { value: 'second', tries: 0, at: 1 } } }))
    const memory = phone()
    const session = memory.session('hub', A)
    expect(session?.loaded()).toBe(false)
    session?.place('addon', 'ccu', 'room').forget()
    const other = phone()
    ;(await signedIn(other)).place('addon', 'ccu', 'device').remember('lamp')
    await other.flush()
    await session?.ready()
    expect(session?.loaded()).toBe(true)
    await memory.flush()
    const read = await signedIn(phone())
    expect(read.place('addon', 'ccu', 'room').recall()).toBeNull()
    expect(read.place('addon', 'ccu', 'ccu').recall()).toBe('second')
    expect(read.place('addon', 'ccu', 'device').recall()).toBe('lamp')
  })
})

describe('whose places they are', () => {
  it('person B never gets the page of person A, also when nothing cleared it', async () => {
    const memory = phone()
    const a = await signedIn(memory)
    a.frame('admin').remember('/devices/7')
    a.nav('addon', 'media', '1').remember(MOVIE)
    await memory.flush()
    const b = await signedIn(memory, B)
    expect(b.frame('admin').recall()).toBeNull()
    expect(b.nav('addon', 'media', '1').recall()).toBeUndefined()
    expect((await signedIn(phone(), B)).frame('admin').recall()).toBeNull()
  })

  it('the end of the session removes them, and a screen still mounted cannot write them again', async () => {
    const memory = phone()
    const a = await signedIn(memory)
    a.frame('admin').remember('/devices/7')
    const forgotten = memory.forget('hub')
    a.frame('admin').remember('/devices/8')
    await forgotten
    await memory.flush()
    expect(disk.has(KEY)).toBe(false)
    expect(a.frame('admin').recall()).toBeNull()
  })

  it('a write under way does not outlive the removal', async () => {
    const memory = phone()
    const a = await signedIn(memory)
    a.frame('admin').remember('/devices/7')
    const writing = memory.flush()
    await memory.forget('hub')
    await writing
    expect(disk.has(KEY)).toBe(false)
  })

  it('the same person signing in again finds them', async () => {
    const memory = phone()
    ;(await signedIn(memory)).frame('admin').remember('/devices/7')
    const again = await signedIn(memory, tokenOf('person-a', 2))
    expect(again.frame('admin').recall()).toBe('/devices/7')
  })

  it('each hub has its own, kept across a switch and removed one at a time', async () => {
    const memory = phone()
    ;(await signedIn(memory)).frame('admin').remember('/devices/7')
    const other = await signedIn(memory, A, 'hub-2')
    expect(other.frame('admin').recall()).toBeNull()
    other.frame('admin').remember('/history')
    expect((await signedIn(memory)).frame('admin').recall()).toBe('/devices/7')
    await memory.flush()
    await memory.forget('hub')
    expect([...disk.keys()]).toEqual([`${APP_PLACES_STORAGE_KEY}@hub-2`])
  })

  it('a token that names nobody keeps them in memory only', async () => {
    const memory = phone()
    const session = await signedIn(memory, 'opaque')
    session.frame('admin').remember('/devices/7')
    await memory.flush()
    expect(session.frame('admin').recall()).toBe('/devices/7')
    expect(disk.size).toBe(0)
  })

  it('nobody signed in: no session', () => {
    expect(phone().session(null, A)).toBeNull()
    expect(phone().session('hub', null)).toBeNull()
  })
})

describe('a route that plays by itself', () => {
  it('the app killed while the player is open does not come back playing', async () => {
    const media = (await signedIn(phone())).nav('addon', 'media', '1')
    media.remember(PLAYING)
    media.markNonRestorable('p', 'Play')
    // Killed here: no flush, no wait.
    await Promise.resolve()
    await Promise.resolve()
    expect(disk.get(KEY)).toBeDefined()
    expect((await signedIn(phone())).nav('addon', 'media', '1').recall()).toEqual(MOVIE)
  })

  it('once known by name it is not even written before it says so again', async () => {
    const first = phone()
    const media = (await signedIn(first)).nav('addon', 'media', '1')
    media.remember(PLAYING)
    media.markNonRestorable('p', 'Play')
    await first.flush()
    const second = phone()
    const again = (await signedIn(second)).nav('addon', 'media', '1')
    again.remember({ index: 1, routes: [{ name: 'Browse', key: 'b2' }, { name: 'Play', key: 'p2' }] })
    await second.flush()
    expect((await signedIn(phone())).nav('addon', 'media', '1').recall()).toEqual({ index: 0, routes: [{ name: 'Browse', key: 'b2' }] })
  })
})

describe('a place that does not open', () => {
  it.each(['frame', 'nav', 'section'] as const)('two openings in a row that end badly drop it (%s)', async (kind) => {
    const placeOf = async () => {
      const session = await signedIn(phone())
      return kind === 'frame' ? session.frame('admin') : (kind === 'nav' ? session.nav('addon', 'media', '1') : session.section('addon', 'media'))
    }
    const first = phone()
    const session = await signedIn(first)
    session.frame('admin').remember('/broken')
    session.nav('addon', 'media', '1').remember(MOVIE)
    session.section('addon', 'media').remember('broken')
    await first.flush()
    // Each run dies while opening.
    for (let run = 0; run < 2; run += 1) {
      const place = await placeOf()
      expect(place.recall() ?? null).not.toBeNull()
      place.opening()
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    expect((await placeOf()).recall() ?? null).toBeNull()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect((await placeOf()).recall() ?? null).toBeNull()
  })

  it('one that worked in between starts the count again', async () => {
    const page = (await signedIn(phone())).frame('admin')
    page.remember('/x')
    for (let run = 0; run < 5; run += 1) {
      expect(page.recall()).toBe('/x')
      page.opening()
      page.opened()
    }
  })
})

describe('what a place is still owed', () => {
  it.each(['frame', 'nav', 'section'] as const)('a move made while it opens does not start the count again (%s)', async (kind) => {
    const run = async () => {
      const session = await signedIn(phone())
      if (kind === 'nav') {
        const nav = session.nav('addon', 'media', '1')
        return { recalled: nav.recall() !== undefined, place: nav, move: () => nav.remember(MOVIE) }
      }
      const text = kind === 'frame' ? session.frame('admin') : session.section('addon', 'media')
      return { recalled: text.recall() !== null, place: text, move: () => text.remember('/x') }
    }
    const first = phone()
    const session = await signedIn(first)
    session.frame('admin').remember('/x?a=1')
    session.nav('addon', 'media', '1').remember(MOVIE)
    session.section('addon', 'media').remember('x')
    await first.flush()
    for (let opening = 0; opening < 2; opening += 1) {
      const { recalled, place, move } = await run()
      expect(recalled).toBe(true)
      place.opening()
      move()
      await new Promise((resolve) => setTimeout(resolve, PLACES_WRITE_DELAY_MS + 20))
    }
    expect((await run()).recalled).toBe(false)
  })

  it('an app at its start before a slow disk has answered does not delete the stored page', async () => {
    disk.set(KEY, JSON.stringify({ userId: 'person-a', frames: { admin: { path: '/stored', tries: 0, at: 1 } } }))
    let answer: () => void = () => undefined
    kv = { ...kv, getItem: (key) => new Promise((resolve) => (answer = () => resolve(disk.get(key) ?? null))) }
    const memory = phone()
    const session = memory.session('hub', A)
    session?.frame('admin').forget()
    await new Promise((resolve) => setTimeout(resolve, 0))
    answer()
    await session?.ready()
    expect(session?.frame('admin').recall()).toBe('/stored')
    expect(disk.get(KEY)).toContain('/stored')
  })

  it('a screen that played in one version of the app is asked again in the next', async () => {
    const first = phone()
    const before = await signedIn(first)
    before.nav('addon', 'media', '1').remember(PLAYING)
    before.nav('addon', 'media', '1').markNonRestorable('p', 'Play')
    await first.flush()
    const second = phone()
    const updated = await signedIn(second)
    expect(updated.nav('addon', 'media', '2').recall()?.routes.map((route) => route.name)).toEqual(['Browse', 'Movie'])
    updated.nav('addon', 'media', '2').remember(PLAYING)
    await second.flush()
    expect((await signedIn(phone())).nav('addon', 'media', '2').recall()?.routes).toHaveLength(3)
  })
})

describe('two windows on one hub', () => {
  const docOf = () => disk.get(KEY)

  it('one still open cannot write again what the other removed at sign-out', async () => {
    const left = phone()
    const right = phone()
    await signedIn(left)
    const other = await signedIn(right)
    await left.forget('hub')
    expect(docOf()).toBeUndefined()
    other.frame('admin').remember('/devices/7')
    await right.flush()
    expect(docOf()).toBeUndefined()
  })

  it('nor over what the next person left', async () => {
    const left = phone()
    const right = phone()
    await signedIn(left)
    const other = await signedIn(right)
    await left.forget('hub')
    const next = await signedIn(left, B)
    next.frame('admin').remember('/b-page')
    await left.flush()
    other.frame('admin').remember('/a-page')
    await right.flush()
    expect(docOf()).toContain('/b-page')
    expect(docOf()).not.toContain('/a-page')
  })

  it('each keeps what the other wrote for another app', async () => {
    const left = phone()
    const right = phone()
    const one = await signedIn(left)
    const two = await signedIn(right)
    one.frame('admin').remember('/devices/7')
    await left.flush()
    two.section('addon', 'app').remember('rooms')
    await right.flush()
    expect(docOf()).toContain('/devices/7')
    expect(docOf()).toContain('rooms')
  })
})
