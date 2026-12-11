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
}))
const world = vi.hoisted(() => ({
  settings: {} as PersonalDeviceSettings,
  places: [] as readonly { id: string; latitude: number; longitude: number; radiusM: number }[],
  hub: true,
}))

vi.mock('../../lib/logger.js', () => ({ log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('../../notifications/registration/runtime.js', () => ({ getBoundHubClient: () => (world.hub ? {} : null), getBoundHubServerId: () => 'hub-a' }))
vi.mock('../../store/server-scope.js', () => ({ useServerScopeStore: { getState: () => ({ serverId: 'hub-a' }) } }))
vi.mock('../settings-store.js', () => ({
  usePersonalDeviceStore: { getState: () => ({ serverId: 'hub-a', settings: world.settings }) },
  loadPersonalDeviceSettings: async () => world.settings,
  patchPersonalDeviceSettings: async () => world.settings,
  readActiveHubPointer: async () => 'hub-a',
}))
vi.mock('../hub-calls.js', () => ({
  createPersonalDeviceHubApi: () => ({ places: async () => ({ ok: true, value: world.places }) }),
}))
vi.mock('../location-permission.js', () => ({ readLocationSnapshot: async () => ALWAYS }))
vi.mock('../task.js', () => ({ PERSONAL_DEVICE_TASK: 'updates', PERSONAL_DEVICE_REGION_TASK: 'regions' }))
vi.mock('../native.js', () => ({
  personalDeviceSupported: () => true,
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
