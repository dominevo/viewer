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
  failGetOf: null as string | null,
  watched: [] as string[],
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
  /** The upload iOS has; `uploader` = this binary can have one. */
  uploader: false,
  upload: null as { uploadId: string; hubId: string; state: 'queued' } | null,
  cancel: (async () => undefined) as () => Promise<unknown>,
  begin: (async () => undefined) as () => Promise<unknown>,
  start: (async () => undefined) as () => Promise<unknown>,
}))

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => {
      if (key === world.failGetOf) throw new Error('locked')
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
    startGeofencingAsync: async (_task: string, regions: readonly { readonly identifier: string }[]) => {
      world.regions = true
      world.watched = regions.map((region) => region.identifier)
    },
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
    ...(world.uploader
      ? {
          backgroundUploadVersion: 1,
          beginWork: async () => 1,
          endWork: async () => undefined,
          releaseWake: async () => undefined,
          readUpload: async () => world.upload,
          startUpload: async ({ uploadId, hubId }: { uploadId: string; hubId: string }) => {
            await world.begin()
            world.upload = { uploadId, hubId, state: 'queued' }
            return true
          },
          cancelUpload: async (hubId: string) => {
            await world.cancel()
            if (world.upload?.hubId === hubId) world.upload = null
          },
          addListener: () => ({ remove: () => undefined }),
        }
      : {}),
  }),
}))

const PREFIX = 'dominevo.v2.personal-device'
const OWNER = `${PREFIX}.delivery-owner`
const PROVEN_A = `${PREFIX}.proven-address@hub-a`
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
  world.disk.set(OWNER, JSON.stringify({ serverId: 'hub-a', since: START - 10 * MIN }))
  world.failGetOf = null
  world.watched = []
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
  world.uploader = false
  world.upload = null
  world.cancel = async () => undefined
  world.begin = async () => undefined
})

describe('clearPersonalDeviceForSignOut', () => {
  it('stops the delivery, empties the native queue and deletes the positions, the counts, the name and the switches', async () => {
    world.disk.set(PROVEN_A, JSON.stringify(['https://hub.test']))
    const { runtime, store, signOut } = await freshPhone()
    await runtime.keepFixes([fix(START)])
    expect(stored('hub-a')).toHaveLength(4)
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
    await runtime.syncBackgroundDelivery()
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
    await runtime.syncBackgroundDelivery()
    const second = runtime.handleBackgroundFix(fix(START + 15))
    await vi.advanceTimersByTimeAsync(10)
    expect(world.reports).toHaveLength(1)

    release[0]?.()
    await vi.advanceTimersByTimeAsync(10)
    // `lastAttemptAt` is left out: their own report starts now.
    expect(JSON.parse(world.disk.get(`${PREFIX}@hub-a`) ?? 'null')).toMatchObject({ deviceId: 9, deviceName: 'phone-of-b', lastAcceptedAt: null })
    expect(world.names).toEqual([])
    await settle(Promise.all([first, second]))
    expect(world.reports[1]).toMatchObject({ deviceId: 9, locations: [{ fixAt: START + 15 }] })
    expect(JSON.parse(world.disk.get(TRAIL_A) ?? 'null')).toMatchObject({ deviceId: 9, fixes: [{ fixAt: START + 15 }] })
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
  await runtime.syncBackgroundDelivery()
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
  const ownerA = world.disk.get(OWNER) ?? ''
  world.disk.set(OWNER, JSON.stringify({ serverId: 'hub-b', since: START - MIN }))
  await runtime.keepFixes([fix(START + 1)])
  world.disk.set(OWNER, ownerA)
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
      await next.runtime.syncBackgroundDelivery()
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

  it('the address that answered could not be forgotten: the next start does it', async () => {
    world.disk.set(PROVEN_A, JSON.stringify(['https://hub.test']))
    world.failRemoveOf = PROVEN_A
    expect(await (await freshPhone()).signOut('hub-a')).toBe(false)
    world.failRemoveOf = null
    await (await freshPhone()).store.loadPersonalDeviceSettings('hub-a')
    expect(world.disk.has(PROVEN_A)).toBe(false)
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

const TRAIL_B = `${PREFIX}.trail@hub-b`
const PLACES_OF_A = [{ id: 'place-of-a', latitude: 10, longitude: 20, radiusM: 150 }]
const ownerOnDisk = (): unknown => JSON.parse(world.disk.get(OWNER) ?? 'null')
const timesOfB = (): number[] => {
  const trail = JSON.parse(world.disk.get(TRAIL_B) ?? '{"fixes":[]}') as { fixes: { fixAt: number }[] }
  return trail.fixes.map((entry) => entry.fixAt)
}

describe('the delivery belongs to the hub it was started for, whichever is loaded', () => {
  it.each([
    ['registered: the delivery is its own', true],
    ['not registered: nothing runs for nobody', false],
  ])('a start for hub-a is under way, the person signs out and hub-b loads, %s', async (_name, registered) => {
    if (!registered) world.disk.delete(`${PREFIX}@hub-b`)
    world.disk.set(OWNER, JSON.stringify({ serverId: null, since: 0 }))
    world.monitoring = false
    world.regions = false
    world.queue = []
    let release: () => void = () => undefined
    world.start = () => new Promise<void>((resolve) => (release = resolve))
    const { runtime, store, signOut } = await freshPhone()
    await store.loadPersonalDeviceSettings('hub-a')
    const started = runtime.syncBackgroundDelivery()
    await vi.advanceTimersByTimeAsync(10)
    const cleared = signOut('hub-a')
    world.scope = 'hub-b'
    const opened = runtime.onForeground('hub-b')
    await vi.advanceTimersByTimeAsync(10)
    world.start = async () => undefined
    world.queue.push(fix(START + 5))
    release()
    await settle(Promise.all([started, opened]))
    expect(await cleared).toBe(true)
    expect([world.monitoring, world.queue.length, world.disk.has(MARK)]).toEqual([registered, 0, false])
    expect(ownerOnDisk()).toMatchObject({ serverId: registered ? 'hub-b' : null })
    // Handed over by native code only now: still not hub-b's.
    expect(await runtime.keepFixes([fix(START + 5)])).toBe(true)
    expect(timesOfB()).not.toContain(START + 5)
  })

  it('native code gives its positions up neither at the sign-out nor at the takeover: they are dropped, later ones kept', async () => {
    const { signOut } = await freshPhone()
    world.failDrain = true
    expect(await signOut('hub-a')).toBe(false)
    world.scope = 'hub-b'
    const next = await freshPhone()
    await settle(next.runtime.onForeground('hub-b'))
    expect(world.monitoring).toBe(true)
    expect(world.queue).toHaveLength(1)

    const wake = await freshPhone()
    const later = Date.now()
    expect(await wake.runtime.keepFixes([fix(START - 5), fix(later)])).toBe(true)
    expect(timesOfB()).not.toContain(START - 5)
    expect(timesOfB()).toContain(later)
    // The takeover did happen: there is nothing left to stop for hub-a.
    await vi.advanceTimersByTimeAsync(10)
    expect(world.disk.has(MARK)).toBe(false)
  })

  it('a change of hub without a sign-out: what ran for the hub before is stopped and its queue emptied', async () => {
    world.scope = 'hub-b'
    const { runtime, store } = await freshPhone()
    await store.loadPersonalDeviceSettings('hub-b')
    await runtime.syncBackgroundDelivery()
    // hub-b's places could not be read, so none are watched: hub-a's are not left in their stead.
    expect([world.monitoring, world.regions, world.queue.length]).toEqual([true, false, 0])
    expect(ownerOnDisk()).toEqual({ serverId: 'hub-b', since: Date.now() })
  })

  it('another hub is loaded but never took over: the stop is still owed, and done when it can be', async () => {
    world.disk.delete(`${PREFIX}@hub-b`)
    const { signOut } = await freshPhone()
    world.failDrain = true
    await signOut('hub-a')
    world.scope = 'hub-b'
    await settle((await freshPhone()).runtime.onForeground('hub-b'))
    expect(world.disk.get(MARK)).toContain('"delivery":true')
    world.monitoring = true
    world.failDrain = false
    await settle((await freshPhone()).runtime.onForeground('hub-b'))
    expect([world.monitoring, world.queue.length, world.disk.has(MARK)]).toEqual([false, 0, false])
  })

  it.each([
    ['', () => undefined],
    [', also after a build that did not note whose it is', () => void world.disk.delete(OWNER)],
  ])('an ordinary restart on the same hub loses no position%s', async (_name, before) => {
    before()
    const { runtime, store } = await freshPhone()
    await store.loadPersonalDeviceSettings('hub-a')
    await runtime.syncBackgroundDelivery()
    expect(world.queue).toHaveLength(1)
    expect(await runtime.keepFixes([fix(START - 5)])).toBe(true)
    expect(JSON.parse(world.disk.get(TRAIL_A) ?? 'null')).toMatchObject({ fixes: [{ fixAt: START - 5 }] })
    expect(ownerOnDisk()).toMatchObject({ serverId: 'hub-a' })
  })

  it('a position that belongs to nobody is not given to the hub in use', async () => {
    const { runtime, signOut } = await freshPhone()
    await signOut('hub-a')
    world.scope = 'hub-b'
    expect(await runtime.keepFixes([fix(START + 1)])).toBe(true)
    expect(timesOfB()).not.toContain(START + 1)
  })

  it('while the phone cannot say whose it is, the position waits', async () => {
    const { runtime } = await freshPhone()
    world.failGetOf = OWNER
    expect(await runtime.keepFixes([fix(START)])).toBe(false)
    world.failGetOf = null
    expect(await runtime.keepFixes([fix(START + 1)])).toBe(true)
    expect(JSON.parse(world.disk.get(TRAIL_A) ?? 'null')).toMatchObject({ fixes: [{ fixAt: START }, { fixAt: START + 1 }] })
  })

  it('nothing starts for a hub that cannot be noted as the owner', async () => {
    const { runtime, store, signOut } = await freshPhone()
    await signOut('hub-a')
    await store.loadPersonalDeviceSettings('hub-b')
    world.failSetOf = OWNER
    expect(await runtime.syncBackgroundDelivery()).toBe('stopped')
    expect(world.monitoring).toBe(false)
  })

  it('places read for one hub are not watched for the next', async () => {
    vi.resetModules()
    const { lineUpDelivery } = await import('../delivery-sync.js')
    let serverId = 'hub-a'
    const places = async () => {
      serverId = 'hub-b'
      await lineUpDelivery(plan, async () => null)
      return PLACES_OF_A
    }
    const plan = async () => ({ serverId, updates: true, regions: true })
    await lineUpDelivery(plan, places)
    expect(ownerOnDisk()).toMatchObject({ serverId: 'hub-b' })
    expect(world.watched).toEqual([])
  })

  it('hub-a, hub-b, hub-a again: late places of hub-a are not watched while the delivery is hub-b\'s', async () => {
    vi.resetModules()
    const { lineUpDelivery } = await import('../delivery-sync.js')
    let serverId = 'hub-a'
    const plan = async () => ({ serverId, updates: true, regions: true })
    const places = async () => {
      serverId = 'hub-b'
      await lineUpDelivery(plan, async () => null)
      serverId = 'hub-a'
      return PLACES_OF_A
    }
    await lineUpDelivery(plan, places)
    // A sign-out of hub-a now leaves hub-b's delivery alone, so nothing of hub-a may run in it.
    expect(ownerOnDisk()).toMatchObject({ serverId: 'hub-b' })
    expect([world.regions, world.watched]).toEqual([false, []])
  })

  it('a takeover noted while the clock was ahead does not drop every position until then', async () => {
    world.disk.set(OWNER, JSON.stringify({ serverId: 'hub-a', since: START + 60 * MIN }))
    const { runtime } = await freshPhone()
    await runtime.keepFixes([fix(START - 5)])
    // Not known when it really was: what came before now may be somebody else's.
    expect(world.disk.has(TRAIL_A)).toBe(false)
    expect(ownerOnDisk()).toEqual({ serverId: 'hub-a', since: START })
    vi.setSystemTime(START + MIN)
    await runtime.keepFixes([fix(START + MIN)])
    expect(JSON.parse(world.disk.get(TRAIL_A) ?? 'null')).toMatchObject({ fixes: [{ fixAt: START + MIN }] })
  })

  it('correcting that time does not undo a takeover that is being noted', async () => {
    world.disk.set(OWNER, JSON.stringify({ serverId: 'hub-a', since: START + 60 * MIN }))
    vi.resetModules()
    const { deliveredSince, writeDeliveryOwner } = await import('../delivery-owner.js')
    const read = deliveredSince('hub-a')
    // The old record has been read, its correction is not written yet.
    await Promise.resolve()
    await Promise.all([read, writeDeliveryOwner({ serverId: 'hub-b', since: START })])
    expect(ownerOnDisk()).toEqual({ serverId: 'hub-b', since: START })
  })
})

describe('opening the app while a native call never answers', () => {
  it('the report goes out after a while, with one line; no second native call, and nothing counts as done', async () => {
    world.monitoring = false
    let starts = 0
    world.start = () => {
      starts += 1
      return new Promise(() => undefined)
    }
    const { runtime, signOut } = await freshPhone()
    const { log } = await import('../../lib/logger.js')
    vi.mocked(log.warn).mockClear()
    const opened = runtime.onForeground('hub-a')
    await vi.advanceTimersByTimeAsync(9_000)
    expect(world.reports).toEqual([])
    await vi.advanceTimersByTimeAsync(2_000)
    expect(world.reports).toHaveLength(1)
    await opened
    expect(vi.mocked(log.warn).mock.calls.filter(([, text]) => text.includes('reporting without waiting'))).toHaveLength(1)

    await settle(runtime.onForeground('hub-a'))
    expect(starts).toBe(1)
    const cleared = signOut('hub-a')
    await vi.advanceTimersByTimeAsync(21_000)
    expect(await cleared).toBe(false)
    expect(world.disk.get(MARK)).toContain('"delivery":true')
  })
})

describe('an upload iOS still has (planning#1317)', () => {
  const uploadOf = (hubId: string) => ({ uploadId: 'u1', hubId, state: 'queued' as const })
  const request = { uploadId: 'u2', hubId: 'hub-a', url: 'https://hub.test', token: 't', body: '{}', seconds: 60 }
  const upload = { state: 'outstanding', uploadId: 'u1', keys: ['k'] }
  const trailOfA = { deviceId: 7, fixes: [{ latitude: 10, longitude: 20, fixAt: START - MIN }], limit: null, upload }
  beforeEach(() => {
    world.uploader = true
    world.upload = uploadOf('hub-a')
    world.disk.set(TRAIL_A, JSON.stringify(trailOfA))
  })

  it('goes with the person who signs out; that of another hub does not', async () => {
    expect(await (await freshPhone()).signOut('hub-a')).toBe(true)
    expect([world.upload, stored('hub-a')]).toEqual([null, []])
    world.upload = uploadOf('hub-b')
    await (await freshPhone()).signOut('hub-a')
    expect(world.upload).toEqual(uploadOf('hub-b'))
  })

  it('could not be cancelled, or the app ended first: the next start does it before the hub is read', async () => {
    world.cancel = () => new Promise(() => undefined)
    void (await freshPhone()).signOut('hub-a')
    await vi.advanceTimersByTimeAsync(10)
    expect(world.disk.has(MARK)).toBe(true)
    world.cancel = async () => undefined
    expect(await (await freshPhone()).store.loadPersonalDeviceSettings('hub-a')).toEqual(DEFAULT_SETTINGS)
    expect([world.upload, world.disk.has(MARK)]).toEqual([null, false])

    world.upload = uploadOf('hub-a')
    world.cancel = async () => Promise.reject(new Error('busy'))
    expect(await (await freshPhone()).signOut('hub-a')).toBe(false)
    world.cancel = async () => undefined
    await (await freshPhone()).store.loadPersonalDeviceSettings('hub-a')
    expect(world.upload).toBeNull()
  })

  it('one that is being started as the person signs out does not outlive it, and none begins after it', async () => {
    world.upload = null
    const { signOut } = await freshPhone()
    const { trailUploads } = await import('../trail-upload.js')
    let left = false
    let begun: () => void = () => undefined
    world.begin = () => new Promise<void>((resolve) => (begun = resolve))
    const starting = trailUploads.start(request, () => !left)
    await vi.advanceTimersByTimeAsync(10)
    left = true
    const cleared = signOut('hub-a')
    const late = trailUploads.start(request, () => !left)
    await vi.advanceTimersByTimeAsync(10)
    begun()
    expect([await starting, await cleared, await late, world.upload]).toEqual([true, true, false, null])
  })

  it('another hub takes the delivery over: it ends, and its positions stay for its own hub', async () => {
    world.scope = 'hub-b'
    const { runtime, store } = await freshPhone()
    await store.loadPersonalDeviceSettings('hub-b')
    await runtime.syncBackgroundDelivery()
    expect(world.upload).toBeNull()
    expect(JSON.parse(world.disk.get(TRAIL_A) ?? 'null')).toMatchObject({ fixes: trailOfA.fixes })
  })

  it('it cannot be cancelled then: the other hub starts all the same', async () => {
    world.scope = 'hub-b'
    world.cancel = async () => Promise.reject(new Error('busy'))
    const { runtime, store } = await freshPhone()
    await store.loadPersonalDeviceSettings('hub-b')
    await runtime.syncBackgroundDelivery()
    expect([world.monitoring, ownerOnDisk()]).toEqual([true, { serverId: 'hub-b', since: Date.now() }])
  })

  it('reporting is switched off: it ends with the positions', async () => {
    world.disk.set(`${PREFIX}@hub-a`, JSON.stringify({ ...person, enabled: false }))
    const { runtime } = await freshPhone()
    await settle(runtime.onForeground('hub-a'))
    expect([world.upload, world.disk.has(TRAIL_A)]).toEqual([null, false])
  })
})
