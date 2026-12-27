/**
 * A report iOS finishes by itself (planning#1317): the real runtime, stores and request over a fake phone storage, a
 * fake network, and a fake of the native uploader that outlives the process, as the real one does.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TrailUploadEntry, TrailUploadRequest } from '../../../modules/dominevo-significant-location/src/index.js'
import type { TestAppStateStatus } from '../../testing/app-state-control.js'
import type { ReportInput } from '../hub-calls.js'
import { DEFAULT_SETTINGS } from '../settings.js'

const SEC = 1_000
const MIN = 60 * SEC
const START = 1_800_000_000_000
const PUBLIC = 'https://hub.test'
const jwt = (name: string, expiresInMs: number): string =>
  `h.${Buffer.from(JSON.stringify({ userId: 'u', name, exp: Math.floor((START + expiresInMs) / 1000) })).toString('base64')}.s`
const TOKEN = jwt('secret-one', 100 * MIN)
const NEXT = jwt('secret-two', 110 * MIN)

const world = vi.hoisted(() => ({
  disk: new Map<string, string>(),
  keychain: new Map<string, string>(),
  dark: false,
  bound: null as string | null,
  socket: [] as unknown[],
  socketAnswer: (() => new Promise(() => undefined)) as () => Promise<unknown>,
  requests: [] as { path: string; bearer: string | null; input: unknown }[],
  answer: (async () => ({ accepted: true })) as () => Promise<unknown>,
  refresh: (async () => new Response(null, { status: 500 })) as () => Promise<Response>,
  position: null as { latitude: number; longitude: number; timestamp: number } | null,
  fixAsks: [] as unknown[],
  fixTakes: 0,
  lines: [] as unknown[][],
  /** What happened, in order, over the network and in native code. */
  steps: [] as string[],
  uploader: true,
  always: true,
  entry: null as TrailUploadEntry | null,
  asked: [] as TrailUploadRequest[],
  /** The note on disk at the moment native code was asked. */
  notedAtStart: [] as unknown[],
  begins: true,
  allowsWork: true,
  holds: new Set<number>(),
  holdsTaken: 0,
  expiring: new Set<() => void>(),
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
  getItemAsync: async (key: string) => world.keychain.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void world.keychain.set(key, value),
  deleteItemAsync: async (key: string) => void world.keychain.delete(key),
}))
vi.mock('../../lib/logger.js', () => {
  const line = (...a: unknown[]): void => void world.lines.push(a)
  return { flushLogsNow: async () => undefined, flushLogFile: async () => undefined, log: { debug: line, info: line, warn: line, error: line } }
})
vi.mock('../../notifications/registration/runtime.js', () => ({
  getBoundHubServerId: () => world.bound,
  getBoundHubClient: () =>
    world.bound === null
      ? null
      : {
          personalDeviceApp: {
            report: {
              mutate: async (input: unknown) => {
                world.steps.push('socket')
                world.socket.push(input)
                return world.socketAnswer()
              },
            },
          },
        },
}))
vi.mock('../../notifications/registration/device-identity.js', () => ({
  createPersonalDeviceIdentity: () => ({ installationId: async () => 'inst', describe: () => ({ kind: 'phone', model: 'm', osName: 'os', osVersion: '1', appVersion: '1' }) }),
}))
vi.mock('../../device-cert/runtime.js', () => ({ defaultDeviceName: () => 'phone' }))
vi.mock('../../device-cert/device-sign-in.js', () => ({ noteDeviceRefreshAnswer: () => undefined }))
vi.mock('../../store/server-scope.js', () => ({
  useServerScopeStore: { getState: () => ({ serverId: null }) },
  scopedStorageKey: (base: string, serverId: string) => `${base}@${serverId}`,
}))
vi.mock('../readings.js', () => ({
  collectReadings: async (_s: unknown, takenAt: number, wantPosition: boolean) => ({ takenAt, batteryLevel: 0.5, charging: false, location: wantPosition ? world.position : null }),
  readFix: async (...asked: unknown[]) => {
    world.fixAsks.push(asked)
    await new Promise((resolve) => setTimeout(resolve, world.fixTakes))
    return world.position
  },
}))
vi.mock('../location-permission.js', () => ({ readLocationSnapshot: async () => ({ granted: true, asked: true, canAskAgain: true, background: world.always, approximate: false, servicesEnabled: true }) }))
vi.mock('../task.js', () => ({ PERSONAL_DEVICE_TASK: 'updates', PERSONAL_DEVICE_REGION_TASK: 'regions' }))
vi.mock('../native.js', () => ({
  personalDeviceSupported: () => true,
  loadLocation: () => null,
  loadLocationNext: () => null,
  loadSignificantLocation: () => ({
    significantChangeVersion: 1,
    ...(world.uploader ? { backgroundUploadVersion: 1 } : {}),
    beginWork: async () => {
      if (!world.allowsWork) return null
      world.holdsTaken += 1
      world.holds.add(world.holdsTaken)
      return world.holdsTaken
    },
    endWork: async (id: number) => void world.holds.delete(id),
    releaseWake: async () => undefined,
    startUpload: async (request: TrailUploadRequest) => {
      world.steps.push('upload')
      world.asked.push(request)
      world.notedAtStart.push(JSON.parse(world.disk.get(TRAIL) ?? '{}').upload)
      if (!world.begins || world.entry !== null) return false
      world.entry = { uploadId: request.uploadId, hubId: request.hubId, state: 'queued' }
      return true
    },
    readUpload: async () => world.entry,
    cancelUpload: async (hubId: string) => {
      if (world.entry?.hubId !== hubId) return
      world.steps.push('cancel')
      world.entry = null
    },
    addListener: (_event: string, listener: () => void) => {
      world.expiring.add(listener)
      return { remove: () => void world.expiring.delete(listener) }
    },
  }),
}))

const turn = globalThis.setImmediate
async function pass(ms: number): Promise<void> {
  const steps = 25
  for (let i = 0; i < steps; i += 1) {
    await vi.advanceTimersByTimeAsync(ms / steps)
    await new Promise<void>((resolve) => void turn(resolve))
  }
}

const TRAIL = 'dominevo.v2.personal-device.trail@hub-a'
const SETTINGS = 'dominevo.v2.personal-device@hub-a'
/** The public name answered as a hub before. */
const provenBefore = (url = PUBLIC): void => void world.disk.set('dominevo.v2.personal-device.proven-address@hub-a', JSON.stringify([url]))
const fix = (timestamp: number) => ({ latitude: 10.123456, longitude: 20.654321, timestamp })
const reports = () => world.requests.filter((request) => request.path === '/trpc/personalDeviceApp.report')
const timesOf = (input: unknown): number[] => ((input as ReportInput).locations ?? []).map((f) => f.fixAt)
const uploadedTimes = (index: number): number[] => timesOf((JSON.parse(world.asked[index]?.body ?? '{"json":{}}') as { json: unknown }).json)
const stored = () => JSON.parse(world.disk.get(TRAIL) ?? '{"fixes":[],"upload":null}') as { fixes: { fixAt: number }[]; upload: { uploadId?: string } | null }
const onDisk = (): number[] => stored().fixes.map((f) => f.fixAt)
const lastAcceptedAt = (): unknown => (JSON.parse(world.disk.get(SETTINGS) ?? '{}') as { lastAcceptedAt?: unknown }).lastAcceptedAt

let phase: TestAppStateStatus = 'background'
async function freshProcess(): Promise<typeof import('../runtime.js')> {
  vi.resetModules()
  ;(await import('../../testing/app-state-control.js')).setTestAppState(phase)
  return import('../runtime.js')
}
/** One wake for a position, to its end. */
async function wake(timestamp: number, ms = 5 * MIN): Promise<void> {
  const { handleBackgroundFix } = await freshProcess()
  const work = handleBackgroundFix(fix(timestamp))
  await pass(ms)
  await work
}
const broken = async (): Promise<Response> => new Response(null, { status: 502 })
/** iOS finished the upload while the app was gone. */
function ended(status: number | undefined, answer?: string, finishedAt = Date.now()): void {
  if (world.entry === null) throw new Error('no upload')
  world.entry = { ...world.entry, state: 'finished', finishedAt, ...(status === undefined ? {} : { status }), ...(answer === undefined ? {} : { answer }) }
}
const said = (json: unknown): string => JSON.stringify({ result: { data: { json } } })
const refusal = (code: string, domain?: string): string => JSON.stringify({ error: { json: { message: 'no', data: { code, ...(domain === undefined ? {} : { i18n: { code: domain } }) } } } })

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(START)
  phase = 'background'
  world.disk.clear()
  world.keychain.clear()
  world.disk.set(SETTINGS, JSON.stringify({ ...DEFAULT_SETTINGS, enabled: true, deviceId: 7, setupDone: true }))
  world.disk.set('dominevo.v2.personal-device.active-hub', 'hub-a')
  world.disk.set('dominevo.v2.personal-device.delivery-owner', JSON.stringify({ serverId: 'hub-a', since: START - 600 * MIN }))
  world.disk.set('v2.servers', JSON.stringify([{ id: 'hub-a', label: 'a', serverUrl: PUBLIC }]))
  world.disk.set('v2.endpoints.hub-a', JSON.stringify([{ label: '', baseUrl: PUBLIC, kind: 'public', interfaceKind: 'lan', plausible: true, plausibleReason: '', priority: 0 }]))
  world.keychain.set('v2.token.hub-a', TOKEN)
  world.keychain.set('v2.refresh.hub-a', 'csr_1')
  world.dark = false
  world.bound = null
  world.socket = []
  world.socketAnswer = () => new Promise(() => undefined)
  world.requests = []
  world.answer = async () => ({ accepted: true })
  world.refresh = async () => new Response(null, { status: 500 })
  world.position = null
  world.fixAsks = []
  world.fixTakes = 0
  world.lines = []
  world.steps = []
  world.uploader = true
  world.always = true
  world.entry = null
  world.asked = []
  world.notedAtStart = []
  world.begins = true
  world.allowsWork = true
  world.holds.clear()
  world.holdsTaken = 0
  world.expiring.clear()
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname
    if (world.dark) throw new Error('no route')
    if (path === '/api/release-identity') return new Response(JSON.stringify({ productVersion: '1', serverVersion: '1' }))
    const { json: input } = JSON.parse(String(init?.body)) as { json: unknown }
    world.steps.push(path === '/trpc/auth.refreshSession' ? 'renew' : 'request')
    world.requests.push({ path, bearer: new Headers(init?.headers).get('authorization'), input })
    if (path === '/trpc/auth.refreshSession') return world.refresh()
    const answer = await world.answer()
    return answer instanceof Response ? answer : new Response(said(answer))
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('a report that did not reach the hub', () => {
  it('one batch goes to iOS: positions only, the access token only, noted on disk first; every position stays', async () => {
    world.answer = broken
    await wake(START - 5, MIN)
    expect(world.asked).toHaveLength(1)
    const [request] = world.asked
    expect(request).toMatchObject({ hubId: 'hub-a', url: `${PUBLIC}/trpc/personalDeviceApp.report`, token: TOKEN })
    const { json } = JSON.parse(request?.body ?? '') as { json: object }
    expect(Object.keys(json).sort()).toEqual(['at', 'deviceId', 'installationId', 'locations'])
    expect(uploadedTimes(0)).toEqual([START - 5])
    expect(request?.body).not.toMatch(/secret|csr_/)
    expect(world.notedAtStart).toEqual([{ state: 'outstanding', uploadId: request?.uploadId, keys: [expect.any(String)] }])
    expect(onDisk()).toEqual([START - 5])
    // Handed over: nothing of the same wake sends it as well.
    expect(reports()).toHaveLength(1)
    expect(world.holds.size).toBe(0)
  })

  it('"Always" taken back while the report was on its way: iOS gets nothing', async () => {
    world.answer = () => {
      world.always = false
      return broken()
    }
    await wake(START - 5, MIN)
    expect(world.asked).toEqual([])
    expect(onDisk()).toEqual([START - 5])
  })

  it('no address answers: it goes to the public one, before iOS stops the app', async () => {
    provenBefore()
    world.dark = true
    const { handleBackgroundFix } = await freshProcess()
    void handleBackgroundFix(fix(START - 5))
    await pass(24 * SEC)
    await pass(100)
    expect(world.asked.map((request) => request.url)).toEqual([`${PUBLIC}/trpc/personalDeviceApp.report`])
  })

  it('iOS says the time is over: at once', async () => {
    world.answer = () => new Promise(() => undefined)
    const { handleBackgroundFix } = await freshProcess()
    void handleBackgroundFix(fix(START - 5))
    await pass(SEC)
    expect(world.asked).toEqual([])
    for (const listener of world.expiring) listener()
    await pass(50)
    expect(world.asked).toHaveLength(1)
  })

  it('the connection the app may still get, as at home, comes first', async () => {
    world.dark = true
    world.socketAnswer = async () => ({ accepted: true })
    const { handleBackgroundFix } = await freshProcess()
    const work = handleBackgroundFix(fix(START - 5))
    await pass(3 * SEC)
    world.bound = 'hub-a'
    await pass(5 * SEC)
    await work
    expect([world.socket.length, world.asked.length, onDisk()]).toEqual([1, 0, []])
  })

  it('a connection that never answers does not use the time up: by 24 s it is handed over', async () => {
    provenBefore()
    world.dark = true
    const { handleBackgroundFix } = await freshProcess()
    void handleBackgroundFix(fix(START - 5))
    await pass(15 * SEC)
    world.bound = 'hub-a'
    await pass(5 * SEC)
    expect([world.socket.length, world.asked.length]).toEqual([1, 0])
    await pass(4 * SEC)
    await pass(100)
    expect(world.asked).toHaveLength(1)
  })

  it('iOS allows no more time: the report has its 8 s, and the hand-over follows', async () => {
    world.allowsWork = false
    world.answer = () => new Promise(() => undefined)
    const { handleBackgroundFix } = await freshProcess()
    void handleBackgroundFix(fix(START - 5))
    await pass(8 * SEC)
    await pass(100)
    expect(world.asked).toHaveLength(1)
  })

  it('more positions than one report takes: the oldest 500', async () => {
    world.disk.set(TRAIL, JSON.stringify({ deviceId: 7, limit: null, fixes: Array.from({ length: 600 }, (_, i) => ({ latitude: 10, longitude: 20, fixAt: START - 10 * MIN + i })) }))
    world.answer = broken
    await wake(START - 5)
    expect(uploadedTimes(0)).toHaveLength(500)
    expect(uploadedTimes(0)[0]).toBe(START - 10 * MIN)
    expect(onDisk()).toHaveLength(601)
  })

  it('iOS does not take it: no note is left, and the report is tried again as before', async () => {
    world.begins = false
    world.answer = broken
    const { handleBackgroundFix } = await freshProcess()
    const work = handleBackgroundFix(fix(START - 5))
    await pass(SEC)
    expect([world.asked.length, stored().upload]).toEqual([1, null])
    await pass(5 * MIN)
    await work
    expect(world.asked).toHaveLength(1)
    expect(reports().length).toBeGreaterThan(1)
    expect(onDisk()).toEqual([START - 5])
  })

  it.each<[string, () => Promise<unknown>]>([
    ['a malformed report', async () => new Response(refusal('BAD_REQUEST'), { status: 400 })],
    ['a session that is refused', async () => new Response(null, { status: 401 })],
    ['another person’s registration', async () => new Response(refusal('INTERNAL_SERVER_ERROR', 'personal-device.not-owner'), { status: 500 })],
    ['too soon', async () => ({ accepted: false, reason: 'too-soon' })],
  ])('the hub answered (%s): nothing is handed over', async (_name, answer) => {
    world.answer = answer
    await wake(START - 5)
    expect(world.asked).toEqual([])
    expect(onDisk()).toEqual([START - 5])
  })

  it('a binary from before the upload reports as it did: 8 s, no hold, nothing native', async () => {
    world.uploader = false
    world.answer = () => new Promise(() => undefined)
    const { handleBackgroundFix } = await freshProcess()
    void handleBackgroundFix(fix(START - 5))
    await pass(8 * SEC)
    expect(world.lines.filter((line) => line[1] === 'report with the app closed')).toHaveLength(1)
    await pass(5 * MIN)
    expect([world.asked.length, world.holdsTaken, onDisk()]).toEqual([0, 0, [START - 5]])
  })

  it('no log line holds a token, the address or a position', async () => {
    world.answer = broken
    await wake(START - 5)
    ended(200, said({ accepted: true }))
    await wake(START + 6 * MIN)
    expect(JSON.stringify(world.lines)).not.toMatch(/secret|csr_|hub\.test|10\.12|20\.65|Bearer/)
  })
})

describe('a public name that does not answer now', () => {
  const moveTo = (url: string): void =>
    void world.disk.set('v2.endpoints.hub-a', JSON.stringify([{ label: '', baseUrl: url, kind: 'public', interfaceKind: 'lan', plausible: true, plausibleReason: '', priority: 0 }]))
  const works = async (at: number): Promise<void> => {
    world.dark = false
    vi.setSystemTime(at)
    await wake(at)
  }
  const nobody = async (at: number): Promise<void> => {
    world.dark = true
    vi.setSystemTime(at)
    await wake(at)
  }

  it('it never answered as a hub: nothing is handed over, the position stays on the phone', async () => {
    await nobody(START)
    expect([world.asked, stored().upload, onDisk()]).toEqual([[], null, [START]])
  })

  it('it did once, in an earlier wake: it is handed over', async () => {
    await works(START)
    await nobody(START + 20 * MIN)
    expect(world.asked.map((request) => request.url)).toEqual([`${PUBLIC}/trpc/personalDeviceApp.report`])
  })

  it('the hub has another address since: that one must answer first, and the old one is forgotten', async () => {
    await works(START)
    moveTo('https://new.test')
    world.disk.set('v2.servers', JSON.stringify([{ id: 'hub-a', label: 'a', serverUrl: 'https://new.test' }]))
    await nobody(START + 20 * MIN)
    moveTo(PUBLIC)
    await nobody(START + 40 * MIN)
    expect(world.asked).toEqual([])
  })
})

describe('the token iOS keeps', () => {
  it('no longer than it is good for, and never more than two hours', async () => {
    world.answer = broken
    await wake(START - 5, SEC)
    expect(world.asked[0]?.seconds).toBeLessThanOrEqual(100 * 60)
    expect(world.asked[0]?.seconds).toBeGreaterThan(99 * 60)
    world.entry = null
    world.keychain.set('v2.token.hub-a', jwt('secret-long', 24 * 60 * MIN))
    await wake(START + MIN)
    expect(world.asked[1]?.seconds).toBe(2 * 60 * 60)
  })

  it('one that ends within half an hour is renewed first', async () => {
    world.keychain.set('v2.token.hub-a', jwt('secret-old', 10 * MIN))
    world.refresh = async () => new Response(said({ token: NEXT, refreshToken: 'csr_2', user: { id: 'u', username: 'u', isAdmin: false } }))
    world.answer = broken
    await wake(START - 5, SEC)
    expect(world.steps).toEqual(['request', 'renew', 'upload'])
    expect(world.asked[0]?.token).toBe(NEXT)
  })

  it('an expired one that cannot be renewed is not handed over', async () => {
    provenBefore()
    world.dark = true
    world.keychain.set('v2.token.hub-a', jwt('secret-old', -MIN))
    await wake(START - 5)
    expect(world.asked).toEqual([])
  })
})

describe('what became of an upload', () => {
  /** An upload of two positions, and one that arrived after it. */
  async function handedOver(): Promise<void> {
    world.answer = broken
    await wake(START - 5, SEC)
    world.steps = []
    world.requests = []
  }

  it('accepted while the app was gone: its positions leave, the time is the hub’s, and only the rest is sent', async () => {
    await handedOver()
    ended(200, said({ accepted: true }), START + 2 * MIN)
    vi.setSystemTime(START + 10 * MIN)
    world.answer = () => new Promise(() => undefined)
    const { handleBackgroundFix } = await freshProcess()
    void handleBackgroundFix(fix(START + 10 * MIN))
    await pass(SEC)
    expect(world.steps).toEqual(['cancel', 'request'])
    expect(timesOf(reports()[0]?.input)).toEqual([START + 10 * MIN])
    expect(onDisk()).toEqual([START + 10 * MIN])
    expect(lastAcceptedAt()).toBe(START + 2 * MIN)
  })

  it('accepted, and the app is opened: known before anything is sent', async () => {
    await handedOver()
    ended(200, said({ accepted: true }), START + 2 * MIN)
    vi.setSystemTime(START + 2 * MIN + 30 * SEC)
    phase = 'active'
    world.bound = 'hub-a'
    world.socketAnswer = async () => ({ accepted: true })
    const { onForeground } = await freshProcess()
    await onForeground('hub-a')
    expect(onDisk()).toEqual([])
    expect(lastAcceptedAt()).toBe(START + 2 * MIN)
    // Reported 30 s ago, by iOS: too soon for another one.
    expect(world.socket).toEqual([])
  })

  it('accepted, and the app is opened: what came after it is sent, although it is too soon for a new reading', async () => {
    await handedOver()
    const trail = stored()
    world.disk.set(TRAIL, JSON.stringify({ ...trail, fixes: [...trail.fixes, { latitude: 10, longitude: 20, fixAt: START + MIN }] }))
    ended(200, said({ accepted: true }), START + 2 * MIN)
    vi.setSystemTime(START + 2 * MIN + 30 * SEC)
    phase = 'active'
    world.bound = 'hub-a'
    world.socketAnswer = async () => ({ accepted: true })
    const { onForeground } = await freshProcess()
    await onForeground('hub-a')
    expect(world.socket.map(timesOf)).toEqual([[START + MIN]])
    expect(onDisk()).toEqual([])
  })

  it.each<[string, number | undefined, string | undefined, boolean]>([
    ['no answer came', undefined, undefined, true],
    ['a sign-in page of the network', 200, '<html>accepted</html>', true],
    ['too soon', 200, said({ accepted: false, reason: 'too-soon' }), true],
    ['not recorded', 200, said({ accepted: false, reason: 'trail-not-recorded' }), true],
    ['an answer over the limit', 200, undefined, true],
    ['the hub was down', 503, '', true],
    ['the session was refused', 401, '', false],
    ['malformed', 400, refusal('BAD_REQUEST'), false],
    ['another person’s registration', 500, refusal('INTERNAL_SERVER_ERROR', 'personal-device.not-owner'), false],
  ])('%s: every position stays', async (_name, status, answer, again) => {
    await handedOver()
    ended(status, answer)
    world.asked = []
    vi.setSystemTime(START + 10 * MIN)
    await wake(START + 10 * MIN)
    expect(onDisk()).toEqual([START - 5, START + 10 * MIN])
    expect(world.asked).toHaveLength(again ? 1 : 0)
    if (again) expect(uploadedTimes(0)).toEqual([START - 5, START + 10 * MIN])
    expect(lastAcceptedAt()).toBeNull()
  })

  it('an answer under another id changes nothing, and is thrown away', async () => {
    await handedOver()
    ended(200, said({ accepted: true }))
    if (world.entry !== null) world.entry = { ...world.entry, uploadId: 'another' }
    world.answer = () => new Promise(() => undefined)
    const { handleBackgroundFix } = await freshProcess()
    vi.setSystemTime(START + 10 * MIN)
    void handleBackgroundFix(fix(START + 10 * MIN))
    await pass(SEC)
    expect(onDisk()).toEqual([START - 5, START + 10 * MIN])
    expect([world.entry, stored().upload]).toEqual([null, null])
  })

  it('a note iOS knows nothing about is dropped, and its positions are sent', async () => {
    await handedOver()
    world.entry = null
    world.answer = async () => ({ accepted: true })
    vi.setSystemTime(START + 10 * MIN)
    await wake(START + 10 * MIN)
    expect(timesOf(reports()[0]?.input)).toEqual([START - 5, START + 10 * MIN])
    expect(onDisk()).toEqual([])
  })
})

describe('a new wake while one is under way', () => {
  async function underWay(): Promise<void> {
    world.answer = broken
    await wake(START - 5, SEC)
    world.steps = []
    world.requests = []
    vi.setSystemTime(START + 10 * MIN)
  }

  it('the hub answers now: the upload is cancelled first, then everything is sent, oldest first', async () => {
    await underWay()
    world.answer = async () => ({ accepted: true })
    await wake(START + 10 * MIN)
    expect(world.steps).toEqual(['cancel', 'request'])
    expect(timesOf(reports()[0]?.input)).toEqual([START - 5, START + 10 * MIN])
    expect([onDisk(), stored().upload]).toEqual([[], null])
  })

  it('at home, only the connection answers: everything is sent over it, and the upload ends once that was accepted', async () => {
    await underWay()
    world.dark = true
    world.socketAnswer = async () => ({ accepted: true })
    const { handleBackgroundFix } = await freshProcess()
    const work = handleBackgroundFix(fix(START + 10 * MIN))
    await pass(3 * SEC)
    world.bound = 'hub-a'
    await pass(5 * SEC)
    await work
    expect(world.steps).toEqual(['socket', 'cancel'])
    expect(world.socket.map(timesOf)).toEqual([[START - 5, START + 10 * MIN]])
    expect([onDisk(), stored().upload]).toEqual([[], null])
  })

  it.each<[string, () => Promise<unknown>]>([
    ['does not accept it', async () => ({ accepted: false, reason: 'trail-not-recorded' })],
    ['never answers', () => new Promise(() => undefined)],
  ])('the hub %s over the connection: the upload goes on', async (_name, answer) => {
    await underWay()
    world.dark = true
    world.bound = 'hub-a'
    world.socketAnswer = answer
    await wake(START + 10 * MIN)
    expect(world.socket.length).toBeGreaterThan(0)
    expect([world.steps.includes('cancel'), world.entry?.state, world.asked.length]).toEqual([false, 'queued', 1])
    expect(onDisk()).toEqual([START - 5, START + 10 * MIN])
  })

  it('the person leaves while the connection is waited for: nothing is sent over it', async () => {
    await underWay()
    world.dark = true
    const { handleBackgroundFix } = await freshProcess()
    const { directReports } = await import('../direct-hub.js')
    const work = handleBackgroundFix(fix(START + 10 * MIN))
    await pass(3 * SEC)
    directReports.stop('hub-a')
    world.bound = 'hub-a'
    await pass(5 * MIN)
    await work
    expect(world.socket).toEqual([])
  })

  it('it is one for another hub: it ends, and this hub’s positions are handed over', async () => {
    world.entry = { uploadId: 'theirs', hubId: 'hub-b', state: 'queued' }
    world.answer = broken
    await wake(START - 5)
    expect(world.steps).toContain('upload')
    expect(world.entry).toMatchObject({ hubId: 'hub-a', state: 'queued' })
  })

  it('nobody answers: the upload is left alone, and there is no second one', async () => {
    await underWay()
    world.dark = true
    await wake(START + 10 * MIN)
    expect(world.steps).toEqual([])
    expect(world.asked).toHaveLength(1)
    expect(world.entry?.state).toBe('queued')
    expect(onDisk()).toEqual([START - 5, START + 10 * MIN])
  })

  it('the app is opened: cancelled first, then sent over the connection', async () => {
    await underWay()
    phase = 'active'
    world.bound = 'hub-a'
    world.socketAnswer = async () => ({ accepted: true })
    const { onForeground } = await freshProcess()
    const opened = onForeground('hub-a')
    await pass(MIN)
    await opened
    expect(world.steps).toEqual(['cancel', 'socket'])
    expect(onDisk()).toEqual([])
  })

  it('the app is opened without a connection: the upload goes on', async () => {
    await underWay()
    phase = 'active'
    const { onForeground } = await freshProcess()
    const opened = onForeground('hub-a')
    await pass(MIN)
    await opened
    expect([world.steps, world.entry?.state]).toEqual([[], 'queued'])
  })
})

describe('the seconds of a wake iOS lengthened', () => {
  it('a crossed place may wait 8 s for its position', async () => {
    world.position = fix(START)
    const { handleRegionEvent } = await freshProcess()
    const work = handleRegionEvent('enter', 'p1')
    await pass(SEC)
    await work
    expect(world.fixAsks).toEqual([[true, { waitMs: 8 * SEC }]])
    expect(onDisk()).toEqual([])
    expect([world.holdsTaken > 0, world.holds.size]).toEqual([true, 0])
  })

  it('and a renewal and the report still have their time after that', async () => {
    world.position = fix(START)
    world.fixTakes = 7_500
    world.keychain.set('v2.token.hub-a', jwt('secret-old', -MIN))
    world.refresh = async () => {
      await new Promise((resolve) => setTimeout(resolve, 2 * SEC))
      return new Response(said({ token: NEXT, refreshToken: 'csr_2', user: { id: 'u', username: 'u', isAdmin: false } }))
    }
    const { handleRegionEvent } = await freshProcess()
    const work = handleRegionEvent('enter', 'p1')
    await pass(12 * SEC)
    await work
    expect([world.steps, reports()[0]?.bearer, onDisk()]).toEqual([['renew', 'request'], `Bearer ${NEXT}`, []])
  })
})
