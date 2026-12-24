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
  lines: [] as unknown[][],
}))

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => world.disk.get(key) ?? null,
    setItem: async (key: string, value: string) => void world.disk.set(key, value),
    removeItem: async (key: string) => void world.disk.delete(key),
  },
}))
vi.mock('../../lib/logger.js', () => {
  const line = (...a: unknown[]): void => void world.lines.push(a)
  return { flushLogsNow: async () => undefined, log: { debug: line, info: line, warn: line, error: line } }
})
vi.mock('../../notifications/registration/runtime.js', () => ({
  getBoundHubServerId: () => 'hub-a',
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
            register: { mutate: async () => ({ deviceId: world.registerAs }) },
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
vi.mock('../readings.js', () => ({ collectReadings: async (_s: unknown, takenAt: number) => ({ takenAt, batteryLevel: 0.5, charging: false }), readFix: async () => null }))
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
  world.lines = []
})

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
