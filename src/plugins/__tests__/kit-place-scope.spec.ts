/**
 * The rules of one opening of an app that names its places (`kit-place-scope.ts`, planning#1685), over the real memory
 * and a disk in the test's hands.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createPlaceMemory, PLACES_READ_WAIT_MS, type PlaceMemory, type PlaceSession } from '../../apps/place-memory.js'
import { log } from '../../lib/logger.js'
import { emitAppState, setTestAppState } from '../../testing/app-state-control.js'
import { createKitPlaceScope, type KitPlaceScope } from '../kit-place-scope.js'
import { RESTORED_HEALTHY_AFTER_MS, watchOpening } from '../restore-guard.js'

let disk: Map<string, string>
let writes: number
let slow: Promise<void> | null
let signIns = 0
let memory: PlaceMemory

/** A new process of the same person. */
function start(): PlaceSession {
  signIns += 1
  memory = createPlaceMemory({
    getItem: async (key) => {
      await slow
      return disk.get(key) ?? null
    },
    setItem: async (key, value) => {
      writes += 1
      disk.set(key, value)
    },
    removeItem: async (key) => void disk.delete(key),
  })
  const session = memory.session('hub', `h.${Buffer.from(JSON.stringify({ userId: 'person-a', n: signIns })).toString('base64')}.s`)
  if (session === null) throw new Error('nobody is signed in')
  return session
}
function scopeOn(session: PlaceSession, acted = { current: false }): KitPlaceScope {
  return createKitPlaceScope({ loaded: session.loaded, ready: session.ready, of: (name) => session.place('addon', 'rooms', name) }, { appId: 'rooms', restore: true, acted })
}
/** The places as a person left them. */
async function left(places: Readonly<Record<string, string>>): Promise<void> {
  const session = start()
  await session.ready()
  for (const [name, value] of Object.entries(places)) session.place('addon', 'rooms', name).remember(value)
  await memory.flush()
  writes = 0
}
const stored = (): string => [...disk.values()].join('')
const later = async (ms: number): Promise<void> => void (await vi.advanceTimersByTimeAsync(ms))

beforeEach(() => {
  vi.useFakeTimers()
  disk = new Map()
  writes = 0
  slow = null
  setTestAppState('active')
})
afterEach(() => {
  setTestAppState('active')
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('an app that goes down', () => {
  it('drops a place that came from the disk also when it is drawn, and fails, long after the opening', async () => {
    await left({ room: 'broken' })
    const session = start()
    await session.ready()
    const scope = scopeOn(session)
    const stop = scope.watch('room', () => undefined)
    expect(scope.read('room').value).toBe('broken')
    await later(RESTORED_HEALTHY_AFTER_MS + 1_000)
    scope.failed()
    stop()
    await memory.flush()
    expect(scopeOn(session).read('room').value).toBeNull()
    expect(stored()).not.toContain('broken')
  })

  it('keeps the place the person opened since', async () => {
    await left({ room: 'kitchen' })
    const session = start()
    await session.ready()
    const scope = scopeOn(session, { current: true })
    scope.watch('room', () => undefined)
    scope.set('room', 'attic')
    scope.failed()
    expect(scopeOn(session).read('room').value).toBe('attic')
  })
})

describe('a disk that answers too late', () => {
  let answer: () => void = () => undefined
  const lateDisk = (): void => {
    slow = new Promise<void>((resolve) => (answer = resolve))
  }

  it.each(['before', 'after'] as const)('a page the app sets %s it answered is shown, and leaves alone the stored place nobody saw', async (when) => {
    await left({ room: 'kitchen' })
    lateDisk()
    const session = start()
    const scope = scopeOn(session)
    scope.watch('room', () => undefined)
    await later(PLACES_READ_WAIT_MS + 50)
    expect(scope.read('room')).toEqual({ ready: true, value: null })
    if (when === 'after') answer()
    await later(0)
    scope.set('room', 'landing')
    expect(scope.read('room').value).toBe('landing')
    answer()
    await later(0)
    await memory.flush()
    expect(stored()).toContain('kitchen')
    expect(stored()).not.toContain('landing')
  })

  it('what the person opens is remembered, also when it is the page already shown', async () => {
    await left({ room: 'kitchen' })
    lateDisk()
    const acted = { current: false }
    const scope = scopeOn(start(), acted)
    scope.watch('room', () => undefined)
    await later(PLACES_READ_WAIT_MS + 50)
    scope.set('room', 'landing')
    answer()
    await later(0)
    acted.current = true
    scope.set('room', 'landing')
    await memory.flush()
    expect(stored()).toContain('landing')
    expect(stored()).not.toContain('kitchen')
  })
})

describe('what an opening writes', () => {
  it('is one write when it starts and one when it held, however many places the app shows', async () => {
    await left({ room: 'a', rule: 'b', device: 'c' })
    const session = start()
    await session.ready()
    const scope = scopeOn(session)
    for (const name of ['room', 'rule', 'device']) scope.watch(name, () => undefined)
    await later(0)
    expect(writes).toBe(1)
    expect(stored().match(/"tries":1/g)).toHaveLength(3)
    await later(RESTORED_HEALTHY_AFTER_MS + 1_000)
    expect(writes).toBe(2)
    expect(stored().match(/"tries":0/g)).toHaveLength(3)
  })

  it('a place left while the others stay is settled alone', async () => {
    await left({ room: 'a', rule: 'b' })
    const session = start()
    await session.ready()
    const scope = scopeOn(session)
    const leave = scope.watch('room', () => undefined)
    scope.watch('rule', () => undefined)
    await later(1_000)
    leave()
    await later(0)
    expect(stored().match(/"tries":0/g)).toHaveLength(1)
    emitAppState('background')
    await later(0)
    expect(stored().match(/"tries":0/g)).toHaveLength(2)
  })
})

describe('an opening in the background', () => {
  it('is not counted against the place: nobody sees it, and the system may end the app', async () => {
    await left({ room: 'kitchen' })
    setTestAppState('background')
    const session = start()
    await session.ready()
    scopeOn(session).watch('room', () => undefined)
    await later(0)
    expect(stored()).toContain('"tries":0')
  })

  it('one that is only not active yet, as during a launch, is still watched', async () => {
    setTestAppState('inactive')
    const held = vi.fn()
    watchOpening(held)
    expect(held).not.toHaveBeenCalled()
    await later(RESTORED_HEALTHY_AFTER_MS)
    expect(held).toHaveBeenCalledTimes(1)
  })
})

it('a set left out before the stored places are read is logged with the app and the name, never the value', async () => {
  await left({ room: 'kitchen' })
  slow = new Promise<void>(() => undefined)
  const info = vi.spyOn(log, 'info').mockImplementation(() => undefined)
  scopeOn(start()).set('room', 'my-landing')
  expect(info).toHaveBeenCalledWith('plugin', expect.any(String), { app: 'rooms', name: 'room' })
  expect(JSON.stringify(info.mock.calls)).not.toContain('my-landing')
})
