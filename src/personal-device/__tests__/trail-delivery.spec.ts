/**
 * The trail end to end (planning#1317): the real runtime, loop, reporter, stores and hub calls over a fake phone
 * storage and a fake hub.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReportInput } from '../hub-calls.js'
import { DEFAULT_SETTINGS } from '../settings.js'

const MIN = 60_000
const START = 1_800_000_000_000

const world = vi.hoisted(() => ({
  disk: new Map<string, string>(),
  connected: true,
  reports: [] as unknown[],
  answer: (async () => ({ accepted: true })) as (input: unknown) => Promise<unknown>,
  registerAs: 7,
  register: null as (() => Promise<unknown>) | null,
  registered: 0,
  bound: 'hub-a',
  unreadable: null as string | null,
  position: null as { latitude: number; longitude: number; timestamp: number } | null,
  lines: [] as unknown[][],
}))

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => {
      if (key === world.unreadable) throw new Error('locked')
      return world.disk.get(key) ?? null
    },
    setItem: async (key: string, value: string) => void world.disk.set(key, value),
    removeItem: async (key: string) => void world.disk.delete(key),
  },
}))
vi.mock('../../lib/logger.js', () => {
  const line = (...a: unknown[]): void => void world.lines.push(a)
  return { flushLogsNow: async () => undefined, log: { debug: line, info: line, warn: line, error: line } }
})
vi.mock('../../notifications/registration/runtime.js', () => ({
  getBoundHubServerId: () => world.bound,
  getBoundHubClient: () =>
    world.connected
      ? {
          personalDeviceApp: {
            report: {
              mutate: async (input: unknown) => {
                world.reports.push(input)
                return world.answer(input)
              },
            },
            register: {
              mutate: async () => {
                world.registered += 1
                return world.register === null ? { deviceId: world.registerAs } : world.register()
              },
            },
          },
        }
      : null,
}))
vi.mock('../../notifications/registration/device-identity.js', () => ({
  createPersonalDeviceIdentity: () => ({
    installationId: async () => 'inst',
    describe: () => ({ kind: 'phone', model: 'm', osName: 'os', osVersion: '1', appVersion: '1' }),
  }),
}))
vi.mock('../../device-cert/runtime.js', () => ({ defaultDeviceName: () => 'phone' }))
vi.mock('../../store/server-scope.js', () => ({
  useServerScopeStore: { getState: () => ({ serverId: 'hub-a' }) },
  scopedStorageKey: (base: string, serverId: string) => `${base}@${serverId}`,
}))
vi.mock('../readings.js', () => ({
  collectReadings: async (_s: unknown, takenAt: number, wantPosition: boolean) => ({ takenAt, batteryLevel: 0.5, charging: false, location: wantPosition ? world.position : null }),
  readFix: async () => world.position,
}))
vi.mock('../location-permission.js', () => ({ readLocationSnapshot: async () => ({ granted: true, asked: true, canAskAgain: true, background: true, approximate: false, servicesEnabled: true }) }))
vi.mock('../task.js', () => ({ PERSONAL_DEVICE_TASK: 'updates', PERSONAL_DEVICE_REGION_TASK: 'regions' }))
vi.mock('../native.js', () => ({ personalDeviceSupported: () => true, loadLocation: () => null, loadLocationNext: () => null, loadSignificantLocation: () => null }))

const SETTINGS_KEY = 'dominevo.v2.personal-device@hub-a'
const TRAIL_KEY = 'dominevo.v2.personal-device.trail@hub-a'
const LATITUDE = 10.123456

const fix = (timestamp: number) => ({ latitude: LATITUDE, longitude: 20, timestamp })
/** A new process: nothing in memory, only the disk. */
async function freshProcess(): Promise<typeof import('../runtime.js')> {
  vi.resetModules()
  return import('../runtime.js')
}
async function freshStore(): Promise<typeof import('../settings-store.js')> {
  vi.resetModules()
  return import('../settings-store.js')
}
const reportAt = (index: number): ReportInput => world.reports[index] as ReportInput
const sentTimes = (index: number): number[] => (reportAt(index).locations ?? []).map((f) => f.fixAt)
function onDisk(): number[] {
  const raw = world.disk.get(TRAIL_KEY)
  const parsed = raw === undefined ? { fixes: [] } : (JSON.parse(raw) as { fixes: { fixAt: number }[] })
  return parsed.fixes.map((f) => f.fixAt)
}
/** Let the spacing, the wait for the hub and the retries of one wake run out. */
async function settle(work: Promise<unknown>): Promise<void> {
  await vi.advanceTimersByTimeAsync(5 * MIN)
  await work
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(START)
  world.disk.clear()
  world.disk.set(SETTINGS_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, enabled: true, deviceId: 7, setupDone: true, backgroundLocation: true }))
  world.connected = true
  world.reports = []
  world.answer = async () => ({ accepted: true })
  world.registerAs = 7
  world.register = null
  world.registered = 0
  world.bound = 'hub-a'
  world.unreadable = null
  world.position = null
  world.lines = []
})

const malformed = (): Error => Object.assign(new Error('x'), { data: { code: 'BAD_REQUEST' } })
const notOwner = (): Error => Object.assign(new Error('x'), { data: { code: 'INTERNAL_SERVER_ERROR', i18n: { code: 'personal-device.not-owner' } } })
const keepOffline = async (times: readonly number[]): Promise<typeof import('../runtime.js')> => {
  const process = await freshProcess()
  await process.keepFixes(times.map(fix))
  return process
}

describe('a position is never lost to a send that failed', () => {
  it.each([
    ['the connection breaks', async () => Promise.reject(new Error('socket closed'))],
    ['the hub never answers', () => new Promise(() => undefined)],
    ['the hub is restarting', async () => Promise.reject(Object.assign(new Error('x'), { data: { code: 'INTERNAL_SERVER_ERROR', i18n: { code: 'personal-device.not-found' } } }))],
    ['the hub did not record it', async () => ({ accepted: false, reason: 'trail-not-recorded' })],
  ])('%s: the fix is still on disk, and the next process sends it', async (_name, answer) => {
    world.answer = answer
    await settle((await freshProcess()).handleBackgroundFix(fix(START)))
    expect(onDisk()).toEqual([START])

    world.answer = async () => ({ accepted: true })
    world.reports = []
    await settle((await freshProcess()).onForeground('hub-a'))
    expect(sentTimes(0)).toEqual([START])
    expect(onDisk()).toEqual([])
  })

  it('days without a connection arrive as one ordered batch, the fresh fix last', async () => {
    world.connected = false
    const old = [START - 3 * 24 * 60 * MIN, START - 24 * 60 * MIN, START - 60 * MIN]
    for (const time of old) await settle((await freshProcess()).handleBackgroundFix(fix(time)))
    expect(world.reports).toEqual([])

    world.connected = true
    const fresh = Date.now()
    await settle((await freshProcess()).handleBackgroundFix(fix(fresh)))
    expect(world.reports).toHaveLength(1)
    expect(sentTimes(0)).toEqual([...old, fresh])
    expect(onDisk()).toEqual([])
  })

  it('success deletes only what was sent: a fix that arrived meanwhile stays and goes next', async () => {
    const answers: ((value: unknown) => void)[] = []
    world.answer = () => new Promise((resolve) => answers.push(resolve))
    const { handleBackgroundFix } = await freshProcess()
    const first = handleBackgroundFix(fix(START))
    await vi.advanceTimersByTimeAsync(10)
    const second = handleBackgroundFix(fix(START + 5))
    await vi.advanceTimersByTimeAsync(10)
    answers[0]?.({ accepted: true })
    await vi.advanceTimersByTimeAsync(10)
    expect(onDisk()).toEqual([START + 5])
    expect(world.reports).toHaveLength(1)

    await vi.advanceTimersByTimeAsync(11_000)
    expect(sentTimes(1)).toEqual([START + 5])
    answers[1]?.({ accepted: true })
    await settle(Promise.all([first, second]))
    expect(onDisk()).toEqual([])
  })

  it('a crossing during a report leads to a second report, 10 s later at the earliest', async () => {
    const answers: ((value: unknown) => void)[] = []
    world.answer = () => new Promise((resolve) => answers.push(resolve))
    const { handleBackgroundFix, handleRegionEvent } = await freshProcess()
    const first = handleBackgroundFix(fix(START))
    await vi.advanceTimersByTimeAsync(10)
    const crossing = handleRegionEvent('enter', 'p1')
    await vi.advanceTimersByTimeAsync(10)
    answers[0]?.({ accepted: true })
    await vi.advanceTimersByTimeAsync(9_900)
    expect(world.reports).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1_100)
    expect(world.reports).toHaveLength(2)
    answers[1]?.({ accepted: true })
    await settle(Promise.all([first, crossing]))
  })

  it('a malformed fix is found and deleted alone, the others arrive', async () => {
    world.connected = false
    const process = await freshProcess()
    const all = [1, 2, 3, 4].map((minute) => START - minute * MIN).reverse()
    await process.keepFixes(all.map(fix))
    const bad = START - 2 * MIN
    world.answer = async (input) => {
      if ((input as ReportInput).locations?.some((f) => f.fixAt === bad)) throw Object.assign(new Error('x'), { data: { code: 'BAD_REQUEST' } })
      return { accepted: true }
    }
    world.connected = true
    await settle(process.sendTrail())
    const accepted = world.reports.map((_, i) => sentTimes(i)).filter((times) => !times.includes(bad)).flat()
    expect(accepted).toEqual(all.filter((time) => time !== bad))
    expect(onDisk()).toEqual([])
  })
})

describe('settings that cannot be read are unknown, not switched off', () => {
  it('nothing is forgotten, the native queue keeps its copy, and the next read is a new one', async () => {
    await keepOffline([START - MIN])
    const stored = world.disk.get(SETTINGS_KEY)
    world.unreadable = SETTINGS_KEY
    const process = await freshProcess()
    expect(await process.keepFixes([fix(START)])).toBe(false)
    await settle(process.onForeground('hub-a'))
    expect(await process.syncBackgroundDelivery()).not.toBe('running')
    expect(world.reports).toEqual([])
    expect(onDisk()).toEqual([START - MIN])

    world.unreadable = null
    expect(await process.keepFixes([fix(START)])).toBe(true)
    expect(onDisk()).toEqual([START - MIN, START])
    expect(world.disk.get(SETTINGS_KEY)).toBe(stored)
  })

  it('a position with no other copy waits in memory and is written by the next call that can read them', async () => {
    const phone = await freshProcess()
    world.unreadable = SETTINGS_KEY
    expect(await phone.keepFixes([fix(START - 2 * MIN)])).toBe(false)
    expect(onDisk()).toEqual([])
    world.unreadable = null
    expect(await phone.keepFixes([fix(START)])).toBe(true)
    expect(onDisk()).toEqual([START - 2 * MIN, START])
  })

  it('one taken during a pause that has ended since is left out', async () => {
    world.disk.set(SETTINGS_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, enabled: true, deviceId: 7, pausedUntil: START - MIN }))
    const phone = await freshProcess()
    world.unreadable = SETTINGS_KEY
    await phone.keepFixes([fix(START - 2 * MIN), fix(START - 1)])
    world.unreadable = null
    await phone.keepFixes([fix(START)])
    expect(onDisk()).toEqual([START - 1, START])
  })

  it('only the newest are held', async () => {
    const { MAX_HELD_FIXES } = await import('../held-fixes.js')
    const phone = await freshProcess()
    world.unreadable = SETTINGS_KEY
    for (let i = MAX_HELD_FIXES + 5; i > 0; i -= 1) await phone.keepFixes([fix(START - i)])
    world.unreadable = null
    await phone.keepFixes([fix(START)])
    expect(onDisk()).toHaveLength(MAX_HELD_FIXES + 1)
    expect(onDisk()[0]).toBe(START - MAX_HELD_FIXES)
  })

  it('one held under the old registration is not written to the trail of the new one', async () => {
    const phone = await freshProcess()
    const store = await import('../settings-store.js')
    const trail = await import('../held-fixes.js')
    world.unreadable = SETTINGS_KEY
    await phone.keepFixes([fix(START - 2)])
    world.unreadable = null
    await store.loadPersonalDeviceSettings('hub-a')
    await store.patchPersonalDeviceSettings({ deviceId: 8 })
    // One whose write to the old trail failed only after the change.
    trail.holdFixes({ serverId: 'hub-a', epoch: 0, deviceId: 7 }, [fix(START - 1)])
    await phone.keepFixes([fix(START)])
    expect(onDisk()).toEqual([START])
  })

  it('a crossing meanwhile: its position is held, and one line says so without a coordinate', async () => {
    const phone = await freshProcess()
    world.unreadable = SETTINGS_KEY
    world.position = fix(START - 1)
    await settle(phone.handleRegionEvent('enter', 'place-1'))
    expect(world.lines.filter((line) => String(line[1]).includes('its position is held'))).toHaveLength(1)
    expect(JSON.stringify(world.lines)).not.toContain(String(LATITUDE))
    world.unreadable = null
    await phone.keepFixes([fix(START)])
    expect(onDisk()).toEqual([START - 1, START])
  })

  it('held ones wait on when the trail cannot be read', async () => {
    const phone = await freshProcess()
    world.unreadable = SETTINGS_KEY
    await phone.keepFixes([fix(START - 2)])
    world.unreadable = TRAIL_KEY
    expect(await phone.keepFixes([fix(START - 1)])).toBe(false)
    world.unreadable = null
    await phone.keepFixes([fix(START)])
    expect(onDisk()).toEqual([START - 2, START - 1, START])
  })

  it('a choice made meanwhile does not write the defaults over what is on disk', async () => {
    world.unreadable = SETTINGS_KEY
    const stored = world.disk.get(SETTINGS_KEY)
    const { loadPersonalDeviceSettings, patchPersonalDeviceSettings } = await freshStore()
    expect(await loadPersonalDeviceSettings('hub-a')).toBeNull()
    await patchPersonalDeviceSettings({ battery: false })
    expect(world.disk.get(SETTINGS_KEY)).toBe(stored)
    world.unreadable = null
    expect(await patchPersonalDeviceSettings({ battery: false })).toMatchObject({ enabled: true, deviceId: 7, battery: false })
  })
})

describe('a refusal that is not about a position never costs one', () => {
  const all = [4, 3, 2, 1].map((minute) => START - minute * MIN)

  it('every report is refused, with positions or without: all of them stay, after few reports', async () => {
    const process = await keepOffline(all)
    world.answer = async () => Promise.reject(malformed())
    for (let wake = 0; wake < 5; wake += 1) await settle(process.sendTrail())
    expect(onDisk()).toEqual(all)
    expect(world.reports.length).toBeLessThanOrEqual(10)
    // The question about the report itself carries no position, and no empty list either.
    expect(world.reports.some((report) => !Object.hasOwn(report as object, 'locations'))).toBe(true)
  })

  it('every position is refused but the bare report is not: one per run is lost at most', async () => {
    const process = await keepOffline(all)
    world.answer = async (input) => ((input as ReportInput).locations === undefined ? { accepted: true } : Promise.reject(malformed()))
    await settle(process.sendTrail())
    expect(onDisk()).toHaveLength(all.length - 1)
  })

  it('a lone position is deleted once the bare report was taken', async () => {
    const process = await keepOffline([START - MIN])
    world.answer = async (input) => ((input as ReportInput).locations === undefined ? { accepted: true } : Promise.reject(malformed()))
    await settle(process.sendTrail())
    expect(onDisk()).toEqual([])
  })
})

describe('registering again', () => {
  it('a hub that never answers does not hold the later positions', async () => {
    world.answer = async () => Promise.reject(notOwner())
    world.register = () => new Promise(() => undefined)
    const process = await freshProcess()
    void process.handleBackgroundFix(fix(START))
    await vi.advanceTimersByTimeAsync(MIN)
    expect(world.registered).toBe(1)
    world.answer = async () => ({ accepted: true })
    void process.handleBackgroundFix(fix(Date.now()))
    await vi.advanceTimersByTimeAsync(MIN)
    expect(onDisk()).toEqual([])
  })

  it('does not register at another hub that was connected meanwhile', async () => {
    world.answer = async () => {
      world.bound = 'hub-b'
      throw notOwner()
    }
    await settle((await freshProcess()).handleBackgroundFix(fix(START)))
    expect(world.reports).toHaveLength(1)
    expect(world.registered).toBe(0)
    expect(onDisk()).toEqual([START])
  })
})

describe('opening the app', () => {
  it('sends a waiting trail even when it is too soon for a fresh reading', async () => {
    const stored: unknown = JSON.parse(world.disk.get(SETTINGS_KEY) ?? '{}')
    world.disk.set(SETTINGS_KEY, JSON.stringify({ ...(stored as object), lastAcceptedAt: START - 30_000 }))
    const process = await keepOffline([START - MIN])
    await settle(process.onForeground('hub-a'))
    expect(sentTimes(0)).toEqual([START - MIN])
    expect(onDisk()).toEqual([])
  })

  it('a setup during a report sends where the phone is now', async () => {
    const answers: ((value: unknown) => void)[] = []
    world.answer = () => new Promise((resolve) => answers.push(resolve))
    const process = await freshProcess()
    const first = process.onForeground('hub-a')
    await vi.advanceTimersByTimeAsync(10)
    world.position = fix(START + 5)
    const setup = process.reportNow('setup')
    answers[0]?.({ accepted: true })
    await vi.advanceTimersByTimeAsync(11_000)
    expect(sentTimes(1)).toEqual([START + 5])
    answers[1]?.({ accepted: true })
    await settle(Promise.all([first, setup]))
  })
})

describe('positions belong to one person', () => {
  it("another person's registration: registers again, and the old trail is deleted, not sent", async () => {
    world.connected = false
    await settle((await freshProcess()).handleBackgroundFix(fix(START)))
    world.connected = true
    world.registerAs = 8
    world.answer = async (input) => {
      if ((input as ReportInput).deviceId === 7) throw Object.assign(new Error('x'), { data: { code: 'INTERNAL_SERVER_ERROR', i18n: { code: 'personal-device.not-owner' } } })
      return { accepted: true }
    }
    await settle((await freshProcess()).onForeground('hub-a'))
    const underNew = world.reports.filter((report) => (report as ReportInput).deviceId === 8)
    expect(underNew.length).toBeGreaterThan(0)
    expect(underNew.every((report) => (report as ReportInput).locations === undefined)).toBe(true)
    expect(onDisk()).toEqual([])
    expect(JSON.parse(world.disk.get(SETTINGS_KEY) ?? '{}')).toMatchObject({ deviceId: 8 })
  })

  it('the position switched off: what was not sent is forgotten', async () => {
    world.connected = false
    const process = await freshProcess()
    await settle(process.handleBackgroundFix(fix(START)))
    const { patchPersonalDeviceSettings } = await import('../settings-store.js')
    await patchPersonalDeviceSettings({ location: false })
    await process.syncBackgroundDelivery()
    expect(onDisk()).toEqual([])
  })

  it('while paused nothing is kept', async () => {
    world.disk.set(SETTINGS_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, enabled: true, deviceId: 7, pausedUntil: START + 60 * MIN }))
    expect(await (await freshProcess()).keepFixes([fix(START)])).toBe(true)
    expect(onDisk()).toEqual([])
  })
})

describe('what the hub is told', () => {
  it('every report says whether the position may be read with the app closed', async () => {
    await settle((await freshProcess()).onForeground('hub-a'))
    expect(reportAt(0).positionAccess).toEqual({ background: true, permission: 'always' })
  })

  it('the wakes that could not send are ONE line after the first accepted report, with no coordinate in any line', async () => {
    world.connected = false
    for (const minutes of [180, 120]) await settle((await freshProcess()).handleBackgroundFix(fix(START - minutes * MIN)))
    world.connected = true
    await settle((await freshProcess()).handleBackgroundFix(fix(Date.now())))
    const lines = world.lines.filter(([scope]) => scope === 'personal-device:delivery')
    expect(lines).toHaveLength(1)
    expect(lines[0]?.[2]).toMatchObject({ deviceId: 7, fixes: 3, noHub: 2, sent: 1, sentFixes: 3, dropped: 0 })
    expect(JSON.stringify(world.lines)).not.toContain(String(LATITUDE))
  })

  it('positions dropped for age are counted in that line', async () => {
    const { handleBackgroundFix } = await freshProcess()
    await settle(handleBackgroundFix(fix(START - 8 * 24 * 60 * MIN)))
    const line = world.lines.find(([scope]) => scope === 'personal-device:delivery')
    expect(line?.[2]).toMatchObject({ dropped: 1 })
  })
})
