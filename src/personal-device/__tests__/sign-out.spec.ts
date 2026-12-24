/**
 * What is left of a person on this phone after they sign out of a hub (planning#1317): the real runtime, stores and
 * delivery over a fake storage, a fake hub and fake native modules.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../settings.js'

const START = 1_800_000_000_000
const MIN = 60_000

const world = vi.hoisted(() => ({
  disk: new Map<string, string>(),
  failRemove: false,
  failRemoveOf: null as string | null,
  failSetOf: null as string | null,
  failDrain: false,
  hangDrain: false,
  failRegions: false,
  failSettingsRead: false,
  fix: null as unknown,
  slowRead: null as Promise<void> | null,
  scope: 'hub-a' as string | null,
  reports: [] as unknown[],
  answer: (async () => ({ accepted: true })) as () => Promise<unknown>,
  register: (async () => ({ deviceId: 8 })) as () => Promise<unknown>,
  snapshot: (async () => undefined) as () => Promise<unknown>,
  names: [] as unknown[],
  monitoring: true,
  updates: false,
  regions: true,
  queue: [] as unknown[],
  start: (async () => undefined) as () => Promise<unknown>,
}))

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => {
      if (world.failSettingsRead && key === 'dominevo.v2.personal-device@hub-a') throw new Error('locked')
      if (key === 'dominevo.v2.personal-device@hub-a' && world.slowRead !== null) {
        const slow = world.slowRead
        world.slowRead = null
        await slow
      }
      return world.disk.get(key) ?? null
    },
    setItem: async (key: string, value: string) => {
      if (key === world.failSetOf) throw new Error('full')
      world.disk.set(key, value)
    },
    removeItem: async (key: string) => {
      if (world.failRemove || key === world.failRemoveOf) throw new Error('locked')
      world.disk.delete(key)
    },
  },
}))
vi.mock('../../lib/logger.js', () => ({ flushLogsNow: async () => undefined, log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('../../notifications/registration/runtime.js', () => ({
  getBoundHubServerId: () => 'hub-a',
  getBoundHubClient: () => ({
    personalDeviceApp: {
      report: {
        mutate: async (input: unknown) => {
          world.reports.push(input)
          return world.answer()
        },
      },
      register: {
        mutate: async (input: { name: string }) => {
          world.names.push(input.name)
          return world.register()
        },
      },
    },
  }),
}))
vi.mock('../../notifications/registration/device-identity.js', () => ({
  createPersonalDeviceIdentity: () => ({
    installationId: async () => 'inst',
    describe: () => ({ kind: 'phone', model: 'm', osName: 'os', osVersion: '1', appVersion: '1' }),
  }),
}))
vi.mock('../../device-cert/runtime.js', () => ({ defaultDeviceName: () => 'phone' }))
vi.mock('../../store/server-scope.js', () => ({
  useServerScopeStore: { getState: () => ({ serverId: world.scope }) },
  scopedStorageKey: (base: string, serverId: string) => `${base}@${serverId}`,
}))
vi.mock('../readings.js', () => ({ collectReadings: async (_s: unknown, takenAt: number) => ({ takenAt, batteryLevel: 0.5, charging: false }), readFix: async () => world.fix }))
vi.mock('../location-permission.js', () => ({
  readLocationSnapshot: async () => {
    await world.snapshot()
    return { granted: true, asked: true, canAskAgain: true, background: true, approximate: false, servicesEnabled: true }
  },
}))
vi.mock('../task.js', () => ({ PERSONAL_DEVICE_TASK: 'updates', PERSONAL_DEVICE_REGION_TASK: 'regions' }))
vi.mock('../native.js', () => ({
  personalDeviceSupported: () => true,
  loadLocation: () => ({
    getLastKnownPositionAsync: async () => null,
    hasStartedGeofencingAsync: async () => {
      if (world.failRegions) throw new Error('no answer')
      return world.regions
    },
    startGeofencingAsync: async () => void (world.regions = true),
    stopGeofencingAsync: async () => void (world.regions = false),
  }),
  loadLocationNext: () => ({
    LocationProfile: { LOW_POWER: 'lowPower' },
    LocationUpdatesHandle: class {
      withProfile(): this {
        return this
      }
      async start(): Promise<void> {
        world.updates = true
      }
      async stop(): Promise<void> {
        world.updates = false
      }
      async hasStarted(): Promise<boolean> {
        return world.updates
      }
    },
  }),
  loadSignificantLocation: () => ({
    isMonitoring: async () => world.monitoring,
    start: async () => {
      await world.start()
      world.monitoring = true
    },
    stop: async () => void (world.monitoring = false),
    drainFixes: async () => {
      if (world.failDrain) throw new Error('busy')
      if (world.hangDrain) await new Promise(() => undefined)
      return world.queue.splice(0)
    },
  }),
}))

const PREFIX = 'dominevo.v2.personal-device'
const person = { ...DEFAULT_SETTINGS, enabled: true, deviceId: 7, deviceName: 'phone-of-a', setupDone: true, backgroundLocation: true }
const fix = (timestamp: number) => ({ latitude: 10, longitude: 20, timestamp })
const stored = (serverId: string): string[] => [...world.disk.keys()].filter((key) => key.endsWith(`@${serverId}`))

interface Phone {
  readonly runtime: typeof import('../runtime.js')
  readonly store: typeof import('../settings-store.js')
  readonly signOut: (serverId: string) => Promise<boolean>
}
/** A new process: nothing in memory, only the disk. */
async function freshPhone(): Promise<Phone> {
  vi.resetModules()
  const runtime = await import('../runtime.js')
  const store = await import('../settings-store.js')
  const { clearPersonalDeviceForSignOut } = await import('../sign-out.js')
  return { runtime, store, signOut: clearPersonalDeviceForSignOut }
}
async function settle(work: Promise<unknown>): Promise<void> {
  await vi.advanceTimersByTimeAsync(5 * MIN)
  await work
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(START)
  world.disk.clear()
  world.disk.set(`${PREFIX}@hub-a`, JSON.stringify(person))
  world.disk.set(`${PREFIX}@hub-b`, JSON.stringify({ ...person, deviceId: 70 }))
  world.disk.set(`${PREFIX}.trail@hub-b`, JSON.stringify({ deviceId: 70, fixes: [{ latitude: 10, longitude: 20, fixAt: START - MIN }], limit: null }))
  world.disk.set(`${PREFIX}.active-hub`, 'hub-a')
  world.failRemove = false
  world.failRemoveOf = null
  world.failSetOf = null
  world.failDrain = false
  world.hangDrain = false
  world.failRegions = false
  world.failSettingsRead = false
  world.fix = null
  world.slowRead = null
  world.scope = 'hub-a'
  world.reports = []
  world.names = []
  world.answer = async () => ({ accepted: true })
  world.register = async () => ({ deviceId: 8 })
  world.snapshot = async () => undefined
  world.start = async () => undefined
  world.monitoring = true
  world.updates = false
  world.regions = true
  world.queue = [fix(START - 5)]
})

describe('clearPersonalDeviceForSignOut', () => {
  it('stops the delivery, empties the native queue and deletes the positions, the counts, the name and the switches', async () => {
    const { runtime, store, signOut } = await freshPhone()
    await runtime.keepFixes([fix(START)])
    expect(stored('hub-a')).toHaveLength(3)
    expect(await signOut('hub-a')).toBe(true)
    expect(stored('hub-a')).toEqual([])
    expect([world.monitoring, world.updates, world.regions, world.queue.length]).toEqual([false, false, false, 0])
    expect(store.chosenDeviceName()).toBeNull()
    expect(await store.loadPersonalDeviceSettings('hub-a')).toEqual(DEFAULT_SETTINGS)
  })

  it('a position that arrives afterwards is not wanted: nothing is saved, also with no server on screen', async () => {
    const { runtime, signOut } = await freshPhone()
    await runtime.keepFixes([fix(START)])
    await signOut('hub-a')
    world.scope = null
    expect(await runtime.keepFixes([fix(START + 1)])).toBe(true)
    expect(stored('hub-a')).toEqual([])
    expect(await (await freshPhone()).runtime.keepFixes([fix(START + 2)])).toBe(true)
    expect(stored('hub-a')).toEqual([])
  })

  it('signing in again in the same process, under the same registration, starts with no old positions', async () => {
    const { runtime, store, signOut } = await freshPhone()
    await runtime.keepFixes([fix(START)])
    await signOut('hub-a')
    await store.patchPersonalDeviceSettings(person)
    vi.setSystemTime(START + 2 * MIN)
    expect(await runtime.keepFixes([fix(START + 2 * MIN)])).toBe(true)
    const trail: unknown = JSON.parse(world.disk.get(`${PREFIX}.trail@hub-a`) ?? 'null')
    expect(trail).toMatchObject({ deviceId: person.deviceId, fixes: [{ fixAt: START + 2 * MIN }] })
  })

  it('without it (an expired session) the positions go on being kept', async () => {
    world.scope = null
    const { runtime } = await freshPhone()
    expect(await runtime.keepFixes([fix(START)])).toBe(true)
    expect(world.disk.get(`${PREFIX}.trail@hub-a`)).toContain(String(START))
  })

  it.each([
    ['accepted', async () => ({ accepted: true })],
    ['refused', async () => ({ accepted: false, reason: 'trail-not-recorded' })],
    ['broken off', async () => Promise.reject(new Error('socket closed'))],
  ])('a report in flight that is then %s writes nothing back and is not repeated', async (_name, answer) => {
    let release: () => void = () => undefined
    world.answer = async () => {
      await new Promise<void>((resolve) => (release = resolve))
      return answer()
    }
    const { runtime, signOut } = await freshPhone()
    const report = runtime.handleBackgroundFix(fix(START))
    await vi.advanceTimersByTimeAsync(10)
    expect(world.reports).toHaveLength(1)
    // Not awaited: from the call on nothing may be written.
    const cleared = signOut('hub-a')
    release()
    await settle(Promise.all([report, cleared]))
    expect(stored('hub-a')).toEqual([])
    expect(world.reports).toHaveLength(1)
  })

  it('a report that was still being put together is not sent', async () => {
    let release: () => void = () => undefined
    world.snapshot = () => new Promise<void>((resolve) => (release = resolve))
    const { runtime, signOut } = await freshPhone()
    const report = runtime.handleBackgroundFix(fix(START))
    await vi.advanceTimersByTimeAsync(10)
    const cleared = signOut('hub-a')
    release()
    await settle(Promise.all([report, cleared]))
    expect(world.reports).toEqual([])
    expect(stored('hub-a')).toEqual([])
  })

  it('a registration in flight is not stored for the next person', async () => {
    let release: () => void = () => undefined
    world.answer = async () => Promise.reject(Object.assign(new Error('x'), { data: { code: 'INTERNAL_SERVER_ERROR', i18n: { code: 'personal-device.not-owner' } } }))
    world.register = async () => {
      await new Promise<void>((resolve) => (release = resolve))
      return { deviceId: 8 }
    }
    const { runtime, signOut } = await freshPhone()
    const report = runtime.handleBackgroundFix(fix(START))
    await vi.advanceTimersByTimeAsync(10)
    expect(world.names).toEqual(['phone-of-a'])
    const cleared = signOut('hub-a')
    release()
    await settle(Promise.all([report, cleared]))
    expect(stored('hub-a')).toEqual([])
    expect(world.names).toHaveLength(1)
  })

  it('the refusal arrives after the sign-out: this phone is not registered again under that name', async () => {
    let refuse: () => void = () => undefined
    world.answer = () =>
      new Promise((_resolve, reject) => {
        refuse = () => reject(Object.assign(new Error('x'), { data: { code: 'INTERNAL_SERVER_ERROR', i18n: { code: 'personal-device.not-owner' } } }))
      })
    const { runtime, signOut } = await freshPhone()
    const report = runtime.handleBackgroundFix(fix(START))
    await vi.advanceTimersByTimeAsync(10)
    const cleared = signOut('hub-a')
    refuse()
    await settle(Promise.all([report, cleared]))
    expect(world.names).toEqual([])
  })

  it('a start of the delivery that is under way does not outlive it', async () => {
    let release: () => void = () => undefined
    world.monitoring = false
    world.start = () => new Promise<void>((resolve) => (release = resolve))
    const { runtime, store, signOut } = await freshPhone()
    await store.loadPersonalDeviceSettings('hub-a')
    const sync = runtime.syncBackgroundDelivery()
    await vi.advanceTimersByTimeAsync(10)
    const cleared = signOut('hub-a')
    await vi.advanceTimersByTimeAsync(10)
    release()
    await settle(Promise.all([sync, cleared]))
    expect(world.monitoring).toBe(false)
  })

  it('the choice made for an older install is not written for the next person', async () => {
    world.disk.set(`${PREFIX}@hub-a`, JSON.stringify({ ...person, backgroundLocation: null }))
    let release: () => void = () => undefined
    const { runtime, signOut } = await freshPhone()
    world.snapshot = () => new Promise<void>((resolve) => (release = resolve))
    const foreground = runtime.onForeground('hub-a')
    await vi.advanceTimersByTimeAsync(10)
    const cleared = signOut('hub-a')
    world.snapshot = async () => undefined
    release()
    await settle(Promise.all([foreground, cleared]))
    expect(stored('hub-a')).toEqual([])
  })

  it('another hub than the one in use: only its own data goes, the delivery goes on', async () => {
    const { runtime, signOut } = await freshPhone()
    await runtime.keepFixes([fix(START)])
    const before = world.disk.get(`${PREFIX}.trail@hub-a`)
    expect(await signOut('hub-b')).toBe(true)
    expect(stored('hub-b')).toEqual([])
    expect(world.disk.get(`${PREFIX}.trail@hub-a`)).toBe(before)
    expect([world.monitoring, world.regions, world.queue.length]).toEqual([true, true, 1])
  })

  it('a phone that cannot delete says so, and still answers nothing of the last person', async () => {
    const { store, signOut } = await freshPhone()
    await store.loadPersonalDeviceSettings('hub-a')
    world.failRemove = true
    expect(await signOut('hub-a')).toBe(false)
    expect(world.monitoring).toBe(false)
    expect(await store.loadPersonalDeviceSettings('hub-a')).toBeNull()
    expect(store.chosenDeviceName()).toBeNull()
    world.failRemove = false
    expect(await store.loadPersonalDeviceSettings('hub-a')).toEqual(DEFAULT_SETTINGS)
  })
})

const TRAIL_A = `${PREFIX}.trail@hub-a`
const MARK = `${PREFIX}.clear-pending`
const notOwner = (): Error => Object.assign(new Error('x'), { data: { code: 'INTERNAL_SERVER_ERROR', i18n: { code: 'personal-device.not-owner' } } })
const nextPerson = { ...person, deviceId: 9, deviceName: 'phone-of-b' }

describe('the next person on the same hub, with a report of the last one still in flight', () => {
  it.each([
    ['accepted', async () => ({ accepted: true })],
    ['refused as not theirs', async () => Promise.reject(notOwner())],
  ])('the late answer is %s: the id, the name, the times and the trail of the next one stay as they are', async (_name, late) => {
    const release: (() => void)[] = []
    world.answer = async () => {
      if (world.reports.length > 1) throw new Error('socket closed')
      await new Promise<void>((resolve) => release.push(resolve))
      return late()
    }
    const { runtime, store, signOut } = await freshPhone()
    const first = runtime.handleBackgroundFix(fix(START))
    await vi.advanceTimersByTimeAsync(10)
    await signOut('hub-a')
    await store.loadPersonalDeviceSettings('hub-a')
    await store.patchPersonalDeviceSettings(nextPerson)
    const second = runtime.handleBackgroundFix(fix(START + 5))
    await vi.advanceTimersByTimeAsync(10)
    expect(world.reports).toHaveLength(1)

    release[0]?.()
    await vi.advanceTimersByTimeAsync(10)
    // `lastAttemptAt` is left out: their own report starts now.
    expect(JSON.parse(world.disk.get(`${PREFIX}@hub-a`) ?? 'null')).toMatchObject({ deviceId: 9, deviceName: 'phone-of-b', lastAcceptedAt: null })
    expect(world.names).toEqual([])
    await settle(Promise.all([first, second]))
    expect(world.reports[1]).toMatchObject({ deviceId: 9, locations: [{ fixAt: START + 5 }] })
    expect(JSON.parse(world.disk.get(TRAIL_A) ?? 'null')).toMatchObject({ deviceId: 9, fixes: [{ fixAt: START + 5 }] })
  })
})

it('a crossing the OS still delivers after the sign-out writes nothing', async () => {
  const { runtime, signOut } = await freshPhone()
  await runtime.keepFixes([fix(START)])
  await signOut('hub-a')
  world.fix = fix(START)
  await settle(runtime.handleRegionEvent('enter', 'place-1'))
  expect(stored('hub-a')).toEqual([])
  expect(world.reports).toEqual([])
})

it('a position held while the settings could not be read is not kept for the next person', async () => {
  const { runtime, store, signOut } = await freshPhone()
  world.failSettingsRead = true
  expect(await runtime.keepFixes([fix(START)])).toBe(false)
  world.failSettingsRead = false
  await signOut('hub-a')
  await store.loadPersonalDeviceSettings('hub-a')
  await store.patchPersonalDeviceSettings(nextPerson)
  await runtime.keepFixes([fix(START + 5)])
  expect(JSON.parse(world.disk.get(TRAIL_A) ?? 'null')).toMatchObject({ fixes: [{ fixAt: START + 5 }] })
})

it('a position whose settings were still being read at the sign-out is not kept for the next person', async () => {
  const { runtime, store, signOut } = await freshPhone()
  let release: () => void = () => undefined
  world.slowRead = new Promise<void>((resolve) => (release = resolve))
  const kept = runtime.keepFixes([fix(START)])
  await vi.advanceTimersByTimeAsync(10)
  await signOut('hub-a')
  await store.loadPersonalDeviceSettings('hub-a')
  await store.patchPersonalDeviceSettings(nextPerson)
  release()
  expect(await kept).toBe(true)
  expect(world.disk.has(TRAIL_A)).toBe(false)
})

it('a held position waits for its own hub', async () => {
  const { runtime } = await freshPhone()
  world.failSettingsRead = true
  await runtime.keepFixes([fix(START)])
  world.scope = 'hub-b'
  await runtime.keepFixes([fix(START + 1)])
  expect(world.disk.get(`${PREFIX}.trail@hub-b`)).not.toContain(`:${START}}`)
  world.failSettingsRead = false
  world.scope = 'hub-a'
  await runtime.keepFixes([fix(START + 2)])
  expect(JSON.parse(world.disk.get(TRAIL_A) ?? 'null')).toMatchObject({ fixes: [{ fixAt: START }, { fixAt: START + 2 }] })
})

it('a position held before a sign-out is not handed over after it, even to the same registration', async () => {
  vi.resetModules()
  const { holdFixes, takeHeldFixes } = await import('../held-fixes.js')
  holdFixes({ serverId: 'hub-a', epoch: 0, deviceId: 7 }, [fix(START)])
  expect(takeHeldFixes({ serverId: 'hub-a', epoch: 1, deviceId: 7 })).toEqual([])
})

describe('a sign-out that could not delete everything', () => {
  it('is noted, and finished at the next start before the trail is read', async () => {
    const { runtime, signOut } = await freshPhone()
    await runtime.keepFixes([fix(START)])
    world.failRemoveOf = TRAIL_A
    expect(await signOut('hub-a')).toBe(false)
    expect(world.disk.has(TRAIL_A)).toBe(true)

    world.failRemoveOf = null
    const next = await freshPhone()
    expect(await next.store.loadPersonalDeviceSettings('hub-a')).toEqual(DEFAULT_SETTINGS)
    expect(stored('hub-a')).toEqual([])
    expect(world.disk.has(MARK)).toBe(false)
  })

  it('nothing is answered for that hub while it still cannot be finished; another hub is not held up', async () => {
    const { runtime, signOut } = await freshPhone()
    await runtime.keepFixes([fix(START)])
    world.failRemoveOf = TRAIL_A
    await signOut('hub-a')
    const next = await freshPhone()
    expect(await next.store.loadPersonalDeviceSettings('hub-a')).toBeNull()
    expect(await next.store.loadPersonalDeviceSettings('hub-b')).toMatchObject({ deviceId: 70 })
    expect(world.disk.has(MARK)).toBe(true)
  })

  it.each([
    ['the native stop keeps failing', () => void (world.failRegions = true)],
    ['only the deletion keeps failing', () => void (world.failRemoveOf = TRAIL_A)],
  ])('%s: the delivery of the hub in use since then goes on, at every start', async (_name, fail) => {
    const { runtime, signOut } = await freshPhone()
    await runtime.keepFixes([fix(START)])
    fail()
    expect(await signOut('hub-a')).toBe(false)
    world.scope = 'hub-b'
    for (let starts = 0; starts < 2; starts += 1) {
      const next = await freshPhone()
      await next.store.loadPersonalDeviceSettings('hub-b')
      world.monitoring = true
      world.regions = true
      world.queue = [fix(START + 1), fix(START + 2)]
      const wake = await freshPhone()
      expect(await wake.store.loadPersonalDeviceSettings('hub-b')).toMatchObject({ deviceId: 70 })
      await vi.advanceTimersByTimeAsync(100)
      expect([world.monitoring, world.regions, world.queue.length]).toEqual([true, true, 2])
    }
  })

  it('a stop that worked is not noted as still to do', async () => {
    const { runtime, signOut } = await freshPhone()
    await runtime.keepFixes([fix(START)])
    world.failRemoveOf = TRAIL_A
    await signOut('hub-a')
    expect(JSON.parse(world.disk.get(MARK) ?? 'null')).toEqual([{ serverId: 'hub-a', delivery: false }])
  })

  it('native code that never answers holds a read of that hub 20 s at most, also a second one, and another hub not at all', async () => {
    const { store, signOut } = await freshPhone()
    world.hangDrain = true
    void signOut('hub-a')
    const reads = Promise.all([store.loadPersonalDeviceSettings('hub-a'), store.loadPersonalDeviceSettings('hub-a')])
    let answered: unknown = 'waiting'
    void reads.then((both) => (answered = both))
    await vi.advanceTimersByTimeAsync(10)
    let other: unknown = 'waiting'
    void store.loadPersonalDeviceSettings('hub-b').then((settings) => (other = settings))
    await vi.advanceTimersByTimeAsync(10)
    expect(other).toMatchObject({ deviceId: 70 })
    expect(answered).toBe('waiting')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(answered).toEqual([null, null])
  })

  it('a sign-out is noted at once, also while another one is being tried again', async () => {
    const { signOut } = await freshPhone()
    world.failDrain = true
    await signOut('hub-a')
    world.failDrain = false
    world.hangDrain = true
    const next = await freshPhone()
    void next.store.loadPersonalDeviceSettings('hub-a')
    await vi.advanceTimersByTimeAsync(10)
    void next.signOut('hub-b')
    await vi.advanceTimersByTimeAsync(10)
    expect(world.disk.get(MARK)).toContain('hub-b')
  })

  it('while the mark itself cannot be taken away nobody registers under it: the next start would delete them', async () => {
    const { store, signOut } = await freshPhone()
    world.failRemoveOf = MARK
    expect(await signOut('hub-a')).toBe(true)
    expect(await store.loadPersonalDeviceSettings('hub-a')).toBeNull()
    world.failRemoveOf = null
    expect(await store.loadPersonalDeviceSettings('hub-a')).toEqual(DEFAULT_SETTINGS)
    expect(world.disk.has(MARK)).toBe(false)
  })

  it('the app ends in the middle: the next start finishes it', async () => {
    world.start = () => new Promise(() => undefined)
    world.monitoring = false
    const { runtime, store, signOut } = await freshPhone()
    await store.loadPersonalDeviceSettings('hub-a')
    // The stop waits for this start, which never ends.
    void runtime.syncBackgroundDelivery()
    await vi.advanceTimersByTimeAsync(10)
    void signOut('hub-a')
    await vi.advanceTimersByTimeAsync(10)
    expect(world.queue).toHaveLength(1)

    const next = await freshPhone()
    await next.store.loadPersonalDeviceSettings('hub-a')
    expect(world.queue).toHaveLength(0)
    expect(world.disk.has(MARK)).toBe(false)
  })

  it('native code that failed to give its positions up is asked again at the next start', async () => {
    const { signOut } = await freshPhone()
    world.failDrain = true
    expect(await signOut('hub-a')).toBe(false)
    world.failDrain = false
    await (await freshPhone()).store.loadPersonalDeviceSettings('hub-a')
    expect(world.queue).toEqual([])
  })

  it('the mark cannot be stored either: this process still finishes it', async () => {
    const { runtime, store, signOut } = await freshPhone()
    await runtime.keepFixes([fix(START)])
    world.failSetOf = MARK
    world.failRemoveOf = TRAIL_A
    expect(await signOut('hub-a')).toBe(false)
    expect(await store.loadPersonalDeviceSettings('hub-a')).toBeNull()
    world.failRemoveOf = null
    expect(await store.loadPersonalDeviceSettings('hub-a')).toEqual(DEFAULT_SETTINGS)
    expect(stored('hub-a')).toEqual([])
  })
})
