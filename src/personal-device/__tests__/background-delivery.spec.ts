/**
 * What syncBackgroundDelivery hands the OS: low-power movement updates plus place regions, never the continuous
 * `DEFAULT` live updates, and nothing at all with the switch off.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { LocationPermissionSnapshot } from '../permission-state.js'
import { DEFAULT_SETTINGS, type PersonalDeviceSettings } from '../settings.js'

const ALWAYS: LocationPermissionSnapshot = { granted: true, asked: true, canAskAgain: true, background: true, approximate: false, servicesEnabled: true }

const native = vi.hoisted(() => ({
  started: false,
  profiles: [] as string[],
  stops: 0,
  geofenceStarted: false,
  geofence: vi.fn(),
  geofenceStop: vi.fn(),
  sigOn: false,
  sigStarts: 0,
  sigStops: 0,
  events: [] as string[],
  runReport: vi.fn(async (..._a: unknown[]) => ({ kind: 'sent' }) as { kind: string; reason?: string }),
  info: vi.fn(),
}))
const world = vi.hoisted(() => ({
  settings: {} as PersonalDeviceSettings,
  places: [] as readonly { id: string; latitude: number; longitude: number; radiusM: number }[],
  hub: true,
  significant: false,
}))

vi.mock('../../lib/logger.js', () => ({ log: { debug: vi.fn(), info: (...a: unknown[]) => native.info(...a), warn: vi.fn(), error: vi.fn() } }))
vi.mock('../../notifications/registration/runtime.js', () => ({ getBoundHubClient: () => (world.hub ? {} : null), getBoundHubServerId: () => 'hub-a' }))
vi.mock('../../device-cert/runtime.js', () => ({ defaultDeviceName: () => 'phone' }))
vi.mock('../../store/server-scope.js', () => ({ useServerScopeStore: { getState: () => ({ serverId: 'hub-a' }) } }))
vi.mock('../settings-store.js', () => ({
  usePersonalDeviceStore: { getState: () => ({ serverId: 'hub-a', settings: world.settings, loaded: true }) },
  loadPersonalDeviceSettings: async () => world.settings,
  loadedSettingsOf: () => world.settings,
  settingsEpoch: () => 0,
  patchPersonalDeviceSettings: async (patch: Partial<PersonalDeviceSettings>) => {
    native.events.push(`patch:${JSON.stringify(patch)}`)
    world.settings = { ...world.settings, ...patch }
    return world.settings
  },
  readActiveHubPointer: async () => 'hub-a',
}))
vi.mock('../hub-calls.js', () => ({
  createPersonalDeviceHubApi: () => ({ places: async () => ({ ok: true, value: world.places }) }),
}))
vi.mock('../trail-store.js', () => ({ trailFor: () => ({ read: async () => ({ fixes: [] }), add: async () => ({ fixes: [] }) }), forgetTrail: async () => undefined }))
vi.mock('../delivery-log.js', () => ({ countFixes: async () => undefined, countDropped: async () => undefined, countCrossing: async () => undefined, countReport: async () => undefined }))
vi.mock('../reporter.js', () => ({ runReport: (...a: unknown[]) => native.runReport(...a) }))
vi.mock('../readings.js', () => ({ collectReadings: async () => ({}), readFix: async () => null }))
vi.mock('../location-permission.js', () => ({ readLocationSnapshot: async () => ALWAYS }))
vi.mock('../task.js', () => ({ PERSONAL_DEVICE_TASK: 'updates', PERSONAL_DEVICE_REGION_TASK: 'regions' }))
vi.mock('../native.js', () => ({
  personalDeviceSupported: () => true,
  loadSignificantLocation: () =>
    world.significant
      ? {
          isMonitoring: async () => native.sigOn,
          start: async () => {
            native.sigOn = true
            native.sigStarts += 1
          },
          stop: async () => {
            native.sigOn = false
            native.sigStops += 1
          },
        }
      : null,
  loadLocationNext: () => ({
    LocationProfile: { DEFAULT: 'default', LOW_POWER: 'lowPower' },
    LocationUpdatesHandle: class {
      private profile = 'default'
      withProfile(p: string): this {
        this.profile = p
        return this
      }
      async start(): Promise<void> {
        native.profiles.push(this.profile)
        native.events.push('start-updates')
        native.started = true
      }
      async stop(): Promise<void> {
        native.stops += 1
        native.started = false
      }
      async hasStarted(): Promise<boolean> {
        return native.started
      }
    },
  }),
  loadLocation: () => ({
    getLastKnownPositionAsync: async () => ({ coords: { latitude: 45, longitude: 9 } }),
    hasStartedGeofencingAsync: async () => native.geofenceStarted,
    startGeofencingAsync: async (...a: unknown[]) => {
      native.geofence(...a)
      native.geofenceStarted = true
    },
    stopGeofencingAsync: async (...a: unknown[]) => {
      native.geofenceStop(...a)
      native.geofenceStarted = false
    },
  }),
}))

const reporting: PersonalDeviceSettings = { ...DEFAULT_SETTINGS, enabled: true, deviceId: 7, setupDone: true }

async function freshRuntime(): Promise<typeof import('../runtime.js')> {
  vi.resetModules()
  return import('../runtime.js')
}

beforeEach(() => {
  native.started = false
  native.profiles = []
  native.stops = 0
  native.geofenceStarted = false
  native.geofence.mockClear()
  native.geofenceStop.mockClear()
  world.hub = true
  world.significant = false
  native.sigOn = false
  native.sigStarts = 0
  native.sigStops = 0
  native.events = []
  native.runReport.mockClear()
  native.runReport.mockResolvedValue({ kind: 'sent' })
  native.info.mockClear()
  world.places = Array.from({ length: 30 }, (_, i) => ({ id: `p${i}`, latitude: 45.3 - i * 0.01, longitude: 9, radiusM: 150 }))
})

describe('syncBackgroundDelivery', () => {
  it('switch ON + Always: low-power updates (never DEFAULT) and the 20 nearest places as regions', async () => {
    world.settings = { ...reporting, backgroundLocation: true }
    const { syncBackgroundDelivery } = await freshRuntime()
    expect(await syncBackgroundDelivery()).toBe('running')
    expect(native.profiles).toEqual(['lowPower'])
    expect(native.geofence).toHaveBeenCalledTimes(1)
    const [task, regions] = native.geofence.mock.calls[0] as [string, { identifier: string }[]]
    expect(task).toBe('regions')
    expect(regions).toHaveLength(20)
    expect(regions[0]?.identifier).toBe('p29')
  })

  it('an update handle left running by an older build (continuous profile) is restarted once as low-power', async () => {
    native.started = true
    world.settings = { ...reporting, backgroundLocation: true }
    const { syncBackgroundDelivery } = await freshRuntime()
    await syncBackgroundDelivery()
    await syncBackgroundDelivery()
    expect(native.stops).toBe(1)
    expect(native.profiles).toEqual(['lowPower'])
  })

  it('switch OFF with Always granted: nothing runs, and what an older build left running is stopped', async () => {
    native.started = true
    native.geofenceStarted = true
    world.settings = { ...reporting, backgroundLocation: false }
    const { syncBackgroundDelivery } = await freshRuntime()
    expect(await syncBackgroundDelivery()).toBe('stopped')
    expect(native.profiles).toEqual([])
    expect(native.stops).toBe(1)
    expect(native.geofenceStop).toHaveBeenCalledWith('regions')
    expect(native.geofence).not.toHaveBeenCalled()
  })

  it('no hub connection: updates still run, the registered regions are left as they are', async () => {
    world.hub = false
    world.settings = { ...reporting, backgroundLocation: true }
    const { syncBackgroundDelivery } = await freshRuntime()
    expect(await syncBackgroundDelivery()).toBe('running')
    expect(native.geofence).not.toHaveBeenCalled()
    expect(native.geofenceStop).not.toHaveBeenCalled()
  })
})

describe('iOS with the native significant-change monitor', () => {
  it('switch ON: the monitor starts, and the low-power updates do NOT (no double delivery)', async () => {
    world.significant = true
    world.settings = { ...reporting, backgroundLocation: true }
    const { syncBackgroundDelivery } = await freshRuntime()
    expect(await syncBackgroundDelivery()).toBe('running')
    expect(native.sigStarts).toBe(1)
    expect(native.profiles).toEqual([])
    expect(native.geofence).toHaveBeenCalledTimes(1)
  })

  it('a low-power handle an older build left running is stopped when the monitor takes over', async () => {
    world.significant = true
    native.started = true
    world.settings = { ...reporting, backgroundLocation: true }
    const { syncBackgroundDelivery } = await freshRuntime()
    await syncBackgroundDelivery()
    expect(native.stops).toBe(1)
    expect(native.profiles).toEqual([])
  })

  it('switch OFF stops the monitor', async () => {
    world.significant = true
    native.sigOn = true
    world.settings = { ...reporting, backgroundLocation: false }
    const { syncBackgroundDelivery } = await freshRuntime()
    expect(await syncBackgroundDelivery()).toBe('stopped')
    expect(native.sigStops).toBe(1)
  })
})

describe('onForeground: an older install is migrated BEFORE the delivery is lined up', () => {
  it('Always + reporting + no stored choice: the switch is stored ON, and only then does the delivery start', async () => {
    world.settings = { ...reporting, backgroundLocation: null }
    const { onForeground } = await freshRuntime()
    await onForeground('hub-a')
    expect(native.events.indexOf('patch:{"backgroundLocation":true}')).toBeGreaterThanOrEqual(0)
    expect(native.events.indexOf('patch:{"backgroundLocation":true}')).toBeLessThan(native.events.indexOf('start-updates'))
    expect(native.profiles).toEqual(['lowPower'])
  })
})

describe('a place crossing', () => {
  it('reports with the region trigger', async () => {
    world.settings = { ...reporting, backgroundLocation: true }
    const { handleRegionEvent } = await freshRuntime()
    await handleRegionEvent('enter', 'p1')
    expect(native.runReport).toHaveBeenCalledTimes(1)
    expect(native.runReport.mock.calls[0]?.[1]).toBe('region')
  })

  it('a crossing the hub spacing refused is logged at info, not lost silently', async () => {
    world.settings = { ...reporting, backgroundLocation: true }
    native.runReport.mockResolvedValue({ kind: 'gated', reason: 'spacing' })
    const { handleRegionEvent } = await freshRuntime()
    await handleRegionEvent('exit', 'p2')
    const lines = native.info.mock.calls.map((c) => String(c[1]))
    expect(lines).toContain('place crossing not reported')
    expect(JSON.stringify(native.info.mock.calls)).toContain('spacing')
  })
})
