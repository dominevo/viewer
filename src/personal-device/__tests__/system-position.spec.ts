/**
 * The phone's permission alone decides whether the position goes, with the real runtime, reporter and stores over a
 * fake storage, a fake hub and a fake OS (planning#1317). A stored "off" stays off until the person confirms.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setTestAppState, type TestAppStateStatus } from '../../testing/app-state-control.js'
import type { ReportInput } from '../hub-calls.js'
import type { LocationPermissionSnapshot } from '../permission-state.js'
import { DEFAULT_SETTINGS } from '../settings.js'

const START = 1_800_000_000_000
const ALWAYS: LocationPermissionSnapshot = { granted: true, asked: true, canAskAgain: true, background: true, approximate: false, servicesEnabled: true }
const WHILE_USING = { ...ALWAYS, background: false }
const NEVER = { ...WHILE_USING, granted: false }

const world = vi.hoisted(() => ({
  disk: new Map<string, string>(),
  failRead: false,
  snapshot: null as unknown,
  monitoring: false,
  regions: false,
  reports: [] as unknown[],
  connected: true,
  collected: [] as unknown[],
  fixReads: 0,
}))

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => {
      if (world.failRead && key === 'dominevo.v2.personal-device@hub-a') throw new Error('locked')
      return world.disk.get(key) ?? null
    },
    setItem: async (key: string, value: string) => void world.disk.set(key, value),
    removeItem: async (key: string) => void world.disk.delete(key),
  },
}))
vi.mock('../../lib/logger.js', () => ({ flushLogsNow: async () => undefined, log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('../../notifications/registration/runtime.js', () => ({
  getBoundHubServerId: () => 'hub-a',
  getBoundHubClient: () =>
    world.connected
      ? {
          personalDeviceApp: {
            report: {
              mutate: async (input: unknown) => {
                world.reports.push(input)
                return { accepted: true }
              },
            },
          },
        }
      : null,
}))
vi.mock('../../notifications/registration/device-identity.js', () => ({ createPersonalDeviceIdentity: () => ({ installationId: async () => 'inst', describe: () => ({}) }) }))
vi.mock('../../device-cert/runtime.js', () => ({ defaultDeviceName: () => 'phone' }))
vi.mock('../../store/server-scope.js', () => ({
  useServerScopeStore: { getState: () => ({ serverId: null }) },
  scopedStorageKey: (base: string, serverId: string) => `${base}@${serverId}`,
}))
// No way of its own to the hub: these reports go over the connection.
vi.mock('../direct-hub.js', () => ({ directReports: { open: async () => null, stops: () => 0 } }))
vi.mock('../readings.js', () => ({
  collectReadings: async (settings: { location: boolean }, takenAt: number, wantPosition: boolean) => {
    world.collected.push({ location: settings.location, wantPosition })
    return { takenAt, batteryLevel: 0.5, charging: false, linkType: 'wifi', ssid: 'home-net', location: wantPosition ? { latitude: 10, longitude: 20, timestamp: takenAt } : null }
  },
  readFix: async () => {
    world.fixReads += 1
    return { latitude: 10, longitude: 20, timestamp: Date.now() }
  },
}))
vi.mock('../location-permission.js', () => ({ readLocationSnapshot: async () => world.snapshot }))
vi.mock('../task.js', () => ({ PERSONAL_DEVICE_TASK: 'updates', PERSONAL_DEVICE_REGION_TASK: 'regions' }))
vi.mock('../native.js', () => ({
  personalDeviceSupported: () => true,
  loadLocation: () => ({
    getLastKnownPositionAsync: async () => null,
    hasStartedGeofencingAsync: async () => world.regions,
    startGeofencingAsync: async () => void (world.regions = true),
    stopGeofencingAsync: async () => void (world.regions = false),
  }),
  loadLocationNext: () => ({
    LocationProfile: { LOW_POWER: 'lowPower' },
    LocationUpdatesHandle: class {
      withProfile(): this {
        return this
      }
      async start(): Promise<void> {}
      async stop(): Promise<void> {}
      async hasStarted(): Promise<boolean> {
        return false
      }
    },
  }),
  loadSignificantLocation: () => ({
    isMonitoring: async () => world.monitoring,
    start: async () => void (world.monitoring = true),
    stop: async () => void (world.monitoring = false),
    drainFixes: async () => [],
  }),
}))

const SETTINGS = 'dominevo.v2.personal-device@hub-a'
const TRAIL = 'dominevo.v2.personal-device.trail@hub-a'
const reporting = { ...DEFAULT_SETTINGS, enabled: true, deviceId: 7, setupDone: true }
/** As the versions with two switches wrote it. */
const older = (choice: { location: boolean; backgroundLocation: boolean | null }) => {
  const { locationAsked: _new, ...rest } = reporting
  return { ...rest, ...choice }
}

const fix = (timestamp: number) => ({ latitude: 10.1, longitude: 20.2, timestamp })
const sent = (): readonly ReportInput[] => world.reports.map((report) => report as ReportInput)
const positionsSent = (): number => sent().reduce((n, report) => n + (report.locations?.length ?? 0), 0)
const onDisk = (): number => (JSON.parse(world.disk.get(TRAIL) ?? '{"fixes":[]}') as { fixes: unknown[] }).fixes.length

async function process(phase: TestAppStateStatus, document: object): Promise<typeof import('../runtime.js')> {
  world.disk.set(SETTINGS, JSON.stringify(document))
  vi.resetModules()
  setTestAppState(phase)
  ;(await import('../../testing/app-state-control.js')).setTestAppState(phase)
  return import('../runtime.js')
}
async function settle(work: Promise<unknown>): Promise<void> {
  await Promise.all([work, vi.advanceTimersByTimeAsync(90_000)])
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(START)
  world.disk.clear()
  world.disk.set('dominevo.v2.personal-device.active-hub', 'hub-a')
  world.disk.set('dominevo.v2.personal-device.delivery-owner', JSON.stringify({ serverId: 'hub-a', since: 0 }))
  world.failRead = false
  world.snapshot = ALWAYS
  world.monitoring = true
  world.regions = true
  world.reports = []
  world.connected = true
  world.collected = []
  world.fixReads = 0
})
afterEach(() => vi.useRealTimers())

describe('a stored off', () => {
  it.each([
    ['not asked yet', older({ location: false, backgroundLocation: true })],
    ['"Not now"', { ...reporting, location: false, locationAsked: true }],
  ])('%s + Always + a wake: nothing is kept, read or sent, and the delivery stops', async (_name, document) => {
    const runtime = await process('background', document)
    await settle(runtime.handleBackgroundFix(fix(START)))
    await settle(runtime.handleRegionEvent('enter', 'p1'))
    expect([world.reports, onDisk(), world.fixReads]).toEqual([[], 0, 0])
    expect([world.monitoring, world.regions]).toEqual([false, false])
  })

  it('the open app reports the rest: no position, no Wi-Fi name, and what waited is deleted', async () => {
    world.disk.set(TRAIL, JSON.stringify({ deviceId: 7, fixes: [{ latitude: 1, longitude: 2, fixAt: START - 5_000 }] }))
    const runtime = await process('active', older({ location: false, backgroundLocation: true }))
    await settle(runtime.onForeground('hub-a'))
    expect(sent()).toHaveLength(1)
    expect(sent()[0]).toMatchObject({ battery: { level: 50 }, network: { type: 'wifi' }, positionAccess: { background: false, permission: 'always' } })
    expect(sent()[0]?.network).not.toHaveProperty('ssid')
    expect(sent()[0]).not.toHaveProperty('locations')
    expect(world.collected).toEqual([{ location: false, wantPosition: false }])
    expect(onDisk()).toBe(0)
  })
})

describe('Always', () => {
  it.each([false, null])('a stored "Position with the app closed" of %s stops nothing', async (backgroundLocation) => {
    world.monitoring = false
    world.regions = false
    const open = await process('active', older({ location: true, backgroundLocation }))
    await settle(open.onForeground('hub-a'))
    expect(world.monitoring).toBe(true)
    world.reports = []
    const closed = await process('background', older({ location: true, backgroundLocation }))
    await vi.advanceTimersByTimeAsync(60_000)
    await settle(closed.handleBackgroundFix(fix(Date.now())))
    expect(positionsSent()).toBe(1)
    expect(sent()[0]?.positionAccess).toEqual({ background: true, permission: 'always' })
  })
})

describe('the permission changes in the phone settings', () => {
  it('Always to While using with the app closed: the next wake sends nothing and stops the delivery', async () => {
    const runtime = await process('background', reporting)
    world.snapshot = WHILE_USING
    await settle(runtime.handleBackgroundFix(fix(START)))
    expect([world.reports, onDisk(), world.monitoring, world.regions]).toEqual([[], 0, false, false])
  })

  it('While using to Always: the delivery starts when the app is opened', async () => {
    world.monitoring = false
    world.snapshot = WHILE_USING
    const runtime = await process('active', reporting)
    await settle(runtime.onForeground('hub-a'))
    expect(positionsSent()).toBe(1)
    expect(world.monitoring).toBe(false)
    world.snapshot = ALWAYS
    await settle(runtime.onForeground('hub-a'))
    expect(world.monitoring).toBe(true)
  })

  it('While using: what could not be sent waits for the app to be open, and is not sent while it is closed', async () => {
    world.disk.set(TRAIL, JSON.stringify({ deviceId: 7, fixes: [{ latitude: 1, longitude: 2, fixAt: START - 5_000 }] }))
    world.snapshot = WHILE_USING
    const closed = await process('background', reporting)
    await settle(closed.reportNow('background-task'))
    expect(positionsSent()).toBe(0)
    expect(onDisk()).toBe(1)
    const again = await process('active', reporting)
    await vi.advanceTimersByTimeAsync(20 * 60_000)
    await settle(again.onForeground('hub-a'))
    expect(positionsSent()).toBeGreaterThanOrEqual(1)
    expect(onDisk()).toBe(0)
  })

  it('Never: nothing goes, and what waited is deleted', async () => {
    world.disk.set(TRAIL, JSON.stringify({ deviceId: 7, fixes: [{ latitude: 1, longitude: 2, fixAt: START - 5_000 }] }))
    world.snapshot = NEVER
    const runtime = await process('active', reporting)
    await settle(runtime.onForeground('hub-a'))
    expect(positionsSent()).toBe(0)
    expect(sent()[0]?.positionAccess).toEqual({ background: false, permission: 'denied' })
    expect([onDisk(), world.monitoring]).toEqual([0, false])
  })

  it('location services switched off for the whole phone: what waited is kept', async () => {
    world.disk.set(TRAIL, JSON.stringify({ deviceId: 7, fixes: [{ latitude: 1, longitude: 2, fixAt: START - 5_000 }] }))
    world.snapshot = { ...NEVER, servicesEnabled: false }
    const runtime = await process('active', reporting)
    await settle(runtime.onForeground('hub-a'))
    expect([positionsSent(), onDisk()]).toEqual([0, 1])
  })
})

describe('not known', () => {
  it('a permission that cannot be read: a wake sends nothing and stops nothing, and its position is not settled', async () => {
    world.snapshot = null
    const runtime = await process('background', reporting)
    let kept: boolean | null = null
    await settle(runtime.keepFixes([fix(START)]).then((answer) => (kept = answer)))
    await settle(runtime.sendTrail())
    expect([kept, world.reports, world.monitoring]).toEqual([false, [], true])
    world.snapshot = ALWAYS
    await settle(runtime.handleBackgroundFix(fix(START + 1)))
    expect(positionsSent()).toBe(2)
  })

  it('a permission that cannot be read with the app open: what runs goes on, and a report carries no position', async () => {
    world.snapshot = null
    const runtime = await process('active', reporting)
    await settle(runtime.onForeground('hub-a'))
    expect([positionsSent(), world.monitoring, world.regions]).toEqual([0, true, true])
    expect(sent()[0]).not.toHaveProperty('positionAccess')
  })

  it('settings that cannot be read: nothing is sent', async () => {
    const runtime = await process('background', reporting)
    world.failRead = true
    await settle(runtime.handleBackgroundFix(fix(START)))
    expect([world.reports, world.monitoring]).toEqual([[], true])
  })
})
