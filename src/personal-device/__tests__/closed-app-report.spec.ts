/**
 * Reporting with the app closed (planning#1317): the real runtime, loop, reporter, stores and request over a fake
 * phone storage, a fake network and a connection whose socket is closed, as it is in the background.
 */
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import type { TestAppStateStatus } from '../../testing/app-state-control.js'
import type { ReportInput } from '../hub-calls.js'
import { DEFAULT_SETTINGS } from '../settings.js'

const SEC = 1_000
const MIN = 60 * SEC
const START = 1_800_000_000_000
const HUB = 'https://hub.test'

const jwt = (name: string, expiresInMs: number): string =>
  `h.${Buffer.from(JSON.stringify({ userId: 'u', name, exp: Math.floor((START + expiresInMs) / 1000) })).toString('base64')}.s`
const TOKEN = jwt('secret-one', 120 * MIN)
const NEXT = jwt('secret-two', 240 * MIN)

const world = vi.hoisted(() => ({
  disk: new Map<string, string>(),
  keychain: new Map<string, string>(),
  locked: false,
  /** The https name answers nobody, as from inside a home network. */
  dark: false,
  bound: 'hub-a' as string | null,
  socket: [] as unknown[],
  socketAnswer: (() => new Promise(() => undefined)) as () => Promise<unknown>,
  registered: 0,
  requests: [] as { path: string; bearer: string | null; input: unknown }[],
  running: 0,
  most: 0,
  answer: (async () => ({ accepted: true })) as () => Promise<unknown>,
  refresh: (async () => new Response(null, { status: 500 })) as () => Promise<Response>,
  position: null as { latitude: number; longitude: number; timestamp: number } | null,
  fixTakes: 0,
  fixAsks: [] as unknown[],
  lines: [] as unknown[][],
}))

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => world.disk.get(key) ?? null,
    setItem: async (key: string, value: string) => void world.disk.set(key, value),
    removeItem: async (key: string) => void world.disk.delete(key),
  },
}))
vi.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK: 0,
  getItemAsync: async (key: string) => {
    if (world.locked) throw new Error('locked')
    return world.keychain.get(key) ?? null
  },
  setItemAsync: async (key: string, value: string) => void world.keychain.set(key, value),
  deleteItemAsync: async (key: string) => void world.keychain.delete(key),
}))
vi.mock('../../lib/logger.js', () => {
  const line = (...a: unknown[]): void => void world.lines.push(a)
  return { flushLogsNow: async () => undefined, flushLogFile: async () => undefined, log: { debug: line, info: line, warn: line, error: line } }
})
async function counted<T>(run: () => Promise<T>): Promise<T> {
  world.running += 1
  world.most = Math.max(world.most, world.running)
  try {
    return await run()
  } finally {
    world.running -= 1
  }
}
vi.mock('../../notifications/registration/runtime.js', () => ({
  getBoundHubServerId: () => world.bound,
  getBoundHubClient: () =>
    world.bound === null
      ? null
      : {
          personalDeviceApp: {
            report: {
              mutate: async (input: unknown) => {
                world.socket.push(input)
                return counted(world.socketAnswer)
              },
            },
            register: {
              mutate: async () => {
                world.registered += 1
                return { deviceId: 8 }
              },
            },
          },
        },
}))
vi.mock('../../notifications/registration/device-identity.js', () => ({
  createPersonalDeviceIdentity: () => ({
    installationId: async () => 'inst',
    describe: () => ({ kind: 'phone', model: 'm', osName: 'os', osVersion: '1', appVersion: '1' }),
  }),
}))
vi.mock('../../device-cert/runtime.js', () => ({ defaultDeviceName: () => 'phone' }))
vi.mock('../../device-cert/device-sign-in.js', () => ({ noteDeviceRefreshAnswer: () => undefined }))
vi.mock('../../store/server-scope.js', () => ({
  useServerScopeStore: { getState: () => ({ serverId: null }) },
  scopedStorageKey: (base: string, serverId: string) => `${base}@${serverId}`,
  // A refused renewal loads what a person holds on this phone, which listens for a hub switch.
  onServerScopeChange: () => () => undefined,
}))
vi.mock('../readings.js', () => ({
  collectReadings: async (_s: unknown, takenAt: number, wantPosition: boolean) => ({ takenAt, batteryLevel: 0.5, charging: false, location: wantPosition ? world.position : null }),
  readFix: async (...asked: unknown[]) => {
    world.fixAsks.push(asked)
    if (world.fixTakes > 0) await new Promise((resolve) => setTimeout(resolve, world.fixTakes))
    return world.position
  },
}))
vi.mock('../location-permission.js', () => ({ readLocationSnapshot: async () => ({ granted: true, asked: true, canAskAgain: true, background: true, approximate: false, servicesEnabled: true }) }))
vi.mock('../task.js', () => ({ PERSONAL_DEVICE_TASK: 'updates', PERSONAL_DEVICE_REGION_TASK: 'regions' }))
vi.mock('../native.js', () => ({ personalDeviceSupported: () => true, loadLocation: () => null, loadLocationNext: () => null, loadSignificantLocation: () => null }))

/** The machine's own turn: reading an answer's body takes some, and the fake clock gives none. */
const turn = globalThis.setImmediate
/** `ms` of the phone's time, in steps the network of the test can follow. */
async function pass(ms: number): Promise<void> {
  const steps = 25
  for (let i = 0; i < steps; i += 1) {
    await vi.advanceTimersByTimeAsync(ms / steps)
    await new Promise<void>((resolve) => void turn(resolve))
  }
}

const TRAIL = 'dominevo.v2.personal-device.trail@hub-a'
const fix = (timestamp: number) => ({ latitude: 10.123456, longitude: 20.654321, timestamp })
const reports = () => world.requests.filter((request) => request.path === '/trpc/personalDeviceApp.report')
const sentTimes = (index: number): number[] => ((reports()[index]?.input as ReportInput | undefined)?.locations ?? []).map((f) => f.fixAt)
const onDisk = (): number[] => (JSON.parse(world.disk.get(TRAIL) ?? '{"fixes":[]}') as { fixes: { fixAt: number }[] }).fixes.map((f) => f.fixAt)
const attempts = (): unknown[] => world.lines.filter((line) => line[1] === 'report with the app closed').map((line) => line[2])

let phase: TestAppStateStatus = 'background'
let setPhase: (next: TestAppStateStatus) => void = () => undefined
/** A new process: nothing in memory, only the disk and the keychain. */
async function freshProcess(): Promise<typeof import('../runtime.js')> {
  vi.resetModules()
  // The fresh modules read a fresh copy of the app state.
  setPhase = (await import('../../testing/app-state-control.js')).setTestAppState
  setPhase(phase)
  return import('../runtime.js')
}
function saveHub(serverUrl: string): void {
  world.disk.set('v2.servers', JSON.stringify([{ id: 'hub-a', label: 'a', serverUrl }]))
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(START)
  phase = 'background'
  world.disk.clear()
  world.keychain.clear()
  world.disk.set('dominevo.v2.personal-device@hub-a', JSON.stringify({ ...DEFAULT_SETTINGS, enabled: true, deviceId: 7, setupDone: true }))
  world.disk.set('dominevo.v2.personal-device.active-hub', 'hub-a')
  world.disk.set('dominevo.v2.personal-device.delivery-owner', JSON.stringify({ serverId: 'hub-a', since: START - 60 * MIN }))
  saveHub(HUB)
  world.keychain.set('v2.token.hub-a', TOKEN)
  world.keychain.set('v2.refresh.hub-a', 'csr_1')
  world.locked = false
  world.dark = false
  world.bound = 'hub-a'
  world.socket = []
  world.socketAnswer = () => new Promise(() => undefined)
  world.registered = 0
  world.requests = []
  world.running = 0
  world.most = 0
  world.answer = async () => ({ accepted: true })
  world.refresh = async () => new Response(null, { status: 500 })
  world.position = null
  world.fixTakes = 0
  world.fixAsks = []
  world.lines = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname
    if (world.dark) throw new Error('no route')
    if (path === '/api/release-identity') return new Response(JSON.stringify({ productVersion: '1', serverVersion: '1' }))
    const { json: input } = JSON.parse(String(init?.body)) as { json: unknown }
    world.requests.push({ path, bearer: new Headers(init?.headers).get('authorization'), input })
    if (path === '/trpc/auth.refreshSession') return world.refresh()
    const answer = await counted(world.answer)
    return answer instanceof Response ? answer : new Response(JSON.stringify({ result: { data: { json: answer } } }))
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('a wake with the app closed', () => {
  it.each([
    ['a client whose socket is closed', 'hub-a'],
    ['a process that has no client yet', null],
    ['another hub on the screen', 'hub-b'],
  ])('%s: the report goes at once, by itself, and the position leaves the disk', async (_name, bound) => {
    world.bound = bound
    const { handleBackgroundFix } = await freshProcess()
    const work = handleBackgroundFix(fix(START - 5))
    await pass(50)
    await work
    expect(sentTimes(0)).toEqual([START - 5])
    expect(reports()[0]?.bearer).toBe(`Bearer ${TOKEN}`)
    expect(world.socket).toEqual([])
    expect(onDisk()).toEqual([])
    expect(attempts()).toMatchObject([{ outcome: 'accepted' }])
  })

  it('an expired session is renewed on the way and kept', async () => {
    world.keychain.set('v2.token.hub-a', jwt('secret-old', -MIN))
    world.refresh = async () => new Response(JSON.stringify({ result: { data: { json: { token: NEXT, refreshToken: 'csr_2' } } } }))
    const { handleBackgroundFix } = await freshProcess()
    const work = handleBackgroundFix(fix(START - 5))
    await pass(50)
    await work
    expect(reports().map((request) => request.bearer)).toEqual([`Bearer ${NEXT}`])
    expect([world.keychain.get('v2.token.hub-a'), world.keychain.get('v2.refresh.hub-a')]).toEqual([NEXT, 'csr_2'])
    expect(onDisk()).toEqual([])
  })

  it('a session the hub ended: the position and every stored token stay', async () => {
    const old = jwt('secret-old', -MIN)
    world.keychain.set('v2.token.hub-a', old)
    world.refresh = async () => new Response(null, { status: 401 })
    const { handleBackgroundFix } = await freshProcess()
    const work = handleBackgroundFix(fix(START - 5))
    await pass(5 * MIN)
    await work
    expect(reports()).toEqual([])
    expect(onDisk()).toEqual([START - 5])
    expect([world.keychain.get('v2.token.hub-a'), world.keychain.get('v2.refresh.hub-a')]).toEqual([old, 'csr_1'])
  })

  it('a keychain still locked after a restart: the position stays, and the next wake sends it', async () => {
    world.locked = true
    const { handleBackgroundFix } = await freshProcess()
    const work = handleBackgroundFix(fix(START - 5))
    await pass(5 * MIN)
    await work
    expect([reports().length, onDisk()]).toEqual([0, [START - 5]])
    world.locked = false
    const again = handleBackgroundFix(fix(START + 5 * MIN))
    await pass(50)
    await again
    expect(sentTimes(0)).toEqual([START - 5, START + 5 * MIN])
  })

  it('one that hangs ends 8 s after the wake, and nothing is lost', async () => {
    world.answer = () => new Promise(() => undefined)
    const { handleBackgroundFix } = await freshProcess()
    void handleBackgroundFix(fix(START - 5))
    await pass(8 * SEC)
    expect(attempts()).toHaveLength(1)
    expect(attempts()).toMatchObject([{ outcome: 'failed', reason: 'unreachable' }])
    expect(onDisk()).toEqual([START - 5])
  })

  it('a registration that is not this phone’s any more is not renewed in the background, and the position stays', async () => {
    world.answer = async () => new Response(JSON.stringify({ error: { json: { message: 'no', data: { code: 'INTERNAL_SERVER_ERROR', i18n: { code: 'personal-device.not-owner' } } } } }), { status: 500 })
    const { handleBackgroundFix } = await freshProcess()
    const work = handleBackgroundFix(fix(START - 5))
    await pass(50)
    await work
    expect(world.registered).toBe(0)
    expect(onDisk()).toEqual([START - 5])
  })

  it('a hub known only by http stays on the connection: no request in clear text', async () => {
    saveHub('http://hub.test')
    world.socketAnswer = async () => ({ accepted: true })
    const { handleBackgroundFix } = await freshProcess()
    const work = handleBackgroundFix(fix(START - 5))
    await pass(50)
    await work
    expect(world.requests).toEqual([])
    expect(world.socket).toHaveLength(1)
  })

  it('no log line holds a token, the address or a position', async () => {
    const { handleBackgroundFix } = await freshProcess()
    const work = handleBackgroundFix(fix(START - 5))
    await pass(50)
    await work
    expect(JSON.stringify(world.lines)).not.toMatch(/secret|csr_|hub\.test|10\.12|20\.65|Bearer/)
  })
})

describe('no https address answers', () => {
  it('a process started by the wake sends over its connection, as soon as it has one', async () => {
    world.dark = true
    world.bound = null
    world.socketAnswer = async () => ({ accepted: true })
    const { handleBackgroundFix } = await freshProcess()
    const work = handleBackgroundFix(fix(START - 5))
    await pass(3 * SEC)
    expect(world.socket).toEqual([])
    world.bound = 'hub-a'
    await pass(5 * SEC)
    await work
    expect(world.socket).toHaveLength(1)
    expect(world.requests).toEqual([])
    expect(onDisk()).toEqual([])
  })

  it('signed out while it waits for the connection: nothing is sent', async () => {
    world.dark = true
    world.bound = null
    world.socketAnswer = async () => ({ accepted: true })
    const { handleBackgroundFix } = await freshProcess()
    const { directReports } = await import('../direct-hub.js')
    const work = handleBackgroundFix(fix(START - 5))
    await pass(3 * SEC)
    directReports.stop('hub-a')
    world.bound = 'hub-a'
    await pass(5 * MIN)
    await work
    expect(world.socket).toEqual([])
  })

  it.each([
    ['before the report leaves', 0],
    ['while it waits to go again', 5 * SEC],
  ])('the hub is being left, %s: that report does not go, also not later', async (_name, after) => {
    world.answer = async () => ({ accepted: false, reason: 'too-soon' })
    world.fixTakes = SEC
    world.position = fix(START)
    const { handleRegionEvent } = await freshProcess()
    const { directReports } = await import('../direct-hub.js')
    const work = handleRegionEvent('exit', 'p1')
    await pass(500 + after)
    const sent = reports().length
    directReports.stop('hub-a')
    await pass(5 * MIN)
    await work
    expect(sent).toBe(after === 0 ? 0 : 1)
    expect(reports()).toHaveLength(sent)
    expect(onDisk()).toEqual([START])
  })

  it('an address that answered keeps the report to itself, whatever comes of it', async () => {
    world.answer = async () => new Response(null, { status: 502 })
    world.socketAnswer = async () => ({ accepted: true })
    const { handleBackgroundFix } = await freshProcess()
    const work = handleBackgroundFix(fix(START - 5))
    await pass(5 * MIN)
    await work
    expect(world.socket).toEqual([])
  })
})

describe('a report that has to go again', () => {
  it('does not begin a renewal after the seconds of the wake', async () => {
    world.keychain.set('v2.token.hub-a', jwt('secret-one', 65 * SEC))
    world.answer = async () => ({ accepted: false, reason: 'too-soon' })
    const { handleBackgroundFix } = await freshProcess()
    const work = handleBackgroundFix(fix(START - 5))
    await pass(5 * MIN)
    await work
    expect(reports()).toHaveLength(1)
    expect(world.requests.filter((request) => request.path === '/trpc/auth.refreshSession')).toEqual([])
    expect(onDisk()).toEqual([START - 5])
  })
})

describe('the open app', () => {
  it('reports over its connection', async () => {
    phase = 'active'
    world.socketAnswer = async () => ({ accepted: true })
    const { handleBackgroundFix } = await freshProcess()
    const work = handleBackgroundFix(fix(START - 5))
    await pass(50)
    await work
    expect([world.socket.length, world.requests.length]).toEqual([1, 0])
  })

  it('opened while a background request is under way: never two at a time, and an accepted batch does not go again', async () => {
    let answer: (value: unknown) => void = () => undefined
    world.answer = () => new Promise((resolve) => (answer = resolve))
    world.socketAnswer = async () => ({ accepted: true })
    const { handleBackgroundFix, onForeground } = await freshProcess()
    const wake = handleBackgroundFix(fix(START - 5))
    await pass(SEC)
    setPhase('active')
    const opened = onForeground('hub-a')
    await pass(SEC)
    expect(world.socket).toEqual([])
    answer({ accepted: true })
    await pass(5 * MIN)
    await Promise.all([wake, opened])
    expect(world.most).toBe(1)
    expect(reports()).toHaveLength(1)
    expect(world.socket.filter((input) => (input as ReportInput).locations !== undefined)).toEqual([])
    expect(onDisk()).toEqual([])
  })

  it('opened while one hangs: the batch goes over the connection only after that one ended', async () => {
    world.answer = () => new Promise(() => undefined)
    const { handleBackgroundFix, onForeground } = await freshProcess()
    const wake = handleBackgroundFix(fix(START - 5))
    await pass(SEC)
    setPhase('active')
    world.socketAnswer = async () => {
      expect(attempts()).toHaveLength(1)
      return { accepted: true }
    }
    const opened = onForeground('hub-a')
    await pass(5 * MIN)
    await Promise.all([wake, opened])
    expect([reports().length, world.socket.length]).toEqual([1, 1])
    expect(onDisk()).toEqual([])
  })
})

describe('signing out while a request is under way', () => {
  it('ends it, sends nothing more, and its late "accepted" writes nothing', async () => {
    let answer: (value: unknown) => void = () => undefined
    world.answer = () => new Promise((resolve) => (answer = resolve))
    const { handleBackgroundFix } = await freshProcess()
    const { clearPersonalDeviceForSignOut } = await import('../sign-out.js')
    const wake = handleBackgroundFix(fix(START - 5))
    await pass(SEC)
    expect(reports()).toHaveLength(1)
    const cleared = clearPersonalDeviceForSignOut('hub-a')
    await pass(50)
    expect(attempts()).toMatchObject([{ outcome: 'stopped' }])
    answer({ accepted: true })
    await pass(5 * MIN)
    await Promise.all([wake, cleared])
    expect([...world.disk.keys()].filter((key) => key.startsWith('dominevo.v2.personal-device') && key.endsWith('@hub-a'))).toEqual([])
    expect([reports().length, world.socket.length]).toEqual([1, 0])
  })
})

describe('entering or leaving a place with the app closed', () => {
  const crossings = (): unknown[] => world.lines.filter((line) => String(line[1]).startsWith('place crossed without')).map((line) => line[2])

  it('one precise fix is asked for, and a point from before the crossing does not stand in for it', async () => {
    const { keepFixes, handleRegionEvent } = await freshProcess()
    await keepFixes([fix(START - 9 * MIN)])
    world.position = fix(START)
    const work = handleRegionEvent('exit', 'p1')
    await pass(50)
    await work
    expect(world.fixAsks).toEqual([[true, { waitMs: 4 * SEC }]])
    expect(sentTimes(0)).toEqual([START - 9 * MIN, START])
  })

  it('looking for the hub, renewing and reading the position share the 8 s', async () => {
    world.keychain.set('v2.token.hub-a', jwt('secret-old', -MIN))
    world.refresh = async () => {
      await new Promise((resolve) => setTimeout(resolve, 3 * SEC))
      return new Response(JSON.stringify({ result: { data: { json: { token: NEXT, refreshToken: 'csr_2' } } } }))
    }
    world.fixTakes = 4 * SEC
    world.position = fix(START)
    const { handleRegionEvent } = await freshProcess()
    const work = handleRegionEvent('enter', 'p1')
    await pass(5 * SEC)
    await work
    expect(reports().map((request) => request.bearer)).toEqual([`Bearer ${NEXT}`])
    expect(onDisk()).toEqual([])
  })

  it('two places crossed together share one fix', async () => {
    world.fixTakes = SEC
    world.position = fix(START)
    const { handleRegionEvent } = await freshProcess()
    const both = Promise.all([handleRegionEvent('exit', 'p1'), handleRegionEvent('enter', 'p2')])
    await pass(MIN)
    await both
    expect(world.fixAsks).toHaveLength(1)
    expect(onDisk()).toEqual([])
  })

  it('no fix in time: it is logged, and what the phone still holds is sent', async () => {
    const { keepFixes, handleRegionEvent } = await freshProcess()
    await keepFixes([fix(START - 9 * MIN)])
    const work = handleRegionEvent('exit', 'p1')
    await pass(50)
    await work
    expect(crossings()).toEqual([{ crossing: 'exit', placeId: 'p1' }])
    expect(sentTimes(0)).toEqual([START - 9 * MIN])
  })

  it('the open app may wait 8 s for it', async () => {
    phase = 'active'
    world.socketAnswer = async () => ({ accepted: true })
    world.position = fix(START)
    const { handleRegionEvent } = await freshProcess()
    const work = handleRegionEvent('enter', 'p1')
    await pass(50)
    await work
    expect(world.fixAsks).toEqual([[true, { waitMs: 8 * SEC }]])
  })
})
