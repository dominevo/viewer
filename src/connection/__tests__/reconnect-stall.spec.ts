/**
 * A socket that stays down on an address that stopped answering
 * (planning#1776): the real controller against a transport that behaves like
 * the SDK's — it redials the address it was given for ever, and moves only
 * when it is told to.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { CandidateRaceOutcome } from '../candidate-probe.js'
import { log } from '../../lib/logger.js'
import {
  NETWORK_CHANGE_MS,
  REBUILD_FIRST_MS,
  REBUILD_PAUSE_MAX_MS,
  STALL_FIRST_MS,
  STALL_MAX_MS,
  rebuildWaitMs,
  stallDelayMs,
} from '../reconnect-stall.js'
import { SystemController } from '../system-controller.js'

type FakeState = 'connecting' | 'connected' | 'disconnected'

interface FakeSystemOptions {
  readonly serverUrl: string
  readonly onConnectionChange: (state: FakeState) => void
}

interface FakeWorld {
  /** The addresses that answer the health question right now. */
  live: Set<string>
  /** The addresses whose socket opens; `null` = the ones that answer health. */
  sockets: Set<string> | null
  /** The address the transport is on, and every address it was ever sent to. */
  serverUrl: string
  dialled: string[]
  emit: (state: FakeState) => void
  /** Held races settle when this is released; `null` = a race answers at once. */
  gate: Promise<void> | null
  races: number
  /** Every address a race was asked about. */
  asked: string[]
  /** The hub's endpoint list; `null` = the fake has no such procedure. */
  endpoints: (() => Promise<unknown>) | null
}

const world = vi.hoisted<FakeWorld>(() => ({
  live: new Set<string>(),
  sockets: null,
  serverUrl: '',
  dialled: [],
  emit: () => undefined,
  gate: null,
  races: 0,
  asked: [],
  endpoints: null,
}))

const createSystem = vi.hoisted(() =>
  vi.fn((options: FakeSystemOptions) => {
    world.serverUrl = options.serverUrl
    world.emit = options.onConnectionChange
    // As the real transport: `connecting` is said only by a rebuild somebody
    // asked for, then `connected` when the socket opens or `disconnected` when
    // the attempt fails. Its own redials after that say `disconnected` again,
    // never `connecting` — a spec emits those by hand.
    const dial = (): void => {
      world.dialled.push(world.serverUrl)
      options.onConnectionChange('connecting')
      const opens = (world.sockets ?? world.live).has(world.serverUrl)
      options.onConnectionChange(opens ? 'connected' : 'disconnected')
    }
    return {
      get serverUrl(): string {
        return world.serverUrl
      },
      wsClient: {},
      switchServerUrl: (url: string): void => {
        if (url === world.serverUrl) return
        world.serverUrl = url
        dial()
      },
      reconnect: dial,
      close: (): void => options.onConnectionChange('disconnected'),
      awaitConnected: async (): Promise<void> => undefined,
      trpcClient: {
        auth: { me: { query: async () => ({ id: 1 }) } },
        get localNetwork(): unknown {
          return world.endpoints === null ? undefined : { getConnectionEndpoints: { query: world.endpoints } }
        },
      },
    }
  }),
)

vi.mock('@dominevo/sdk', () => ({ createSystem }))
vi.mock('../../auth/session-ended.js', () => ({ watchSessionEndedClose: () => () => undefined }))

const LAN = 'http://192.0.2.10:4480'
const TUNNEL = 'https://hub.example.test'
const OTHER = 'http://192.0.2.20:4480'

/** The unauthenticated health race: the first offered address that answers wins. */
async function race(urls: readonly string[]): Promise<CandidateRaceOutcome> {
  world.races += 1
  world.asked.push(...urls)
  // What answered when the race was asked: a held race ends with an old answer.
  const live = new Set(world.live)
  if (world.gate !== null) await world.gate
  const winner = urls.find((u) => live.has(u)) ?? null
  return {
    winner,
    results: urls.map((url) => ({
      url,
      ok: url === winner,
      ms: 5,
      status: url === winner ? 200 : null,
      error: url === winner ? null : 'Error: probe failed',
    })),
  }
}

interface Started {
  readonly ctrl: SystemController
  readonly seen: FakeState[]
}

/** At home, connected on the local address, the first pass done. */
async function atHome(): Promise<Started> {
  world.live = new Set([LAN, TUNNEL])
  const ctrl = new SystemController({
    serverUrl: LAN,
    token: 'jwt',
    candidates: [LAN, TUNNEL],
    raceCandidatesImpl: race,
  })
  const seen: FakeState[] = []
  ctrl.subscribe({ onStateChange: (s) => seen.push(s), onUnauthorized: () => undefined })
  await ctrl.connect()
  await ctrl.routeSettled()
  world.emit('connected')
  await ctrl.routeSettled()
  await vi.advanceTimersByTimeAsync(0)
  expect(world.serverUrl).toBe(LAN)
  world.races = 0
  world.dialled = []
  seen.length = 0
  return { ctrl, seen }
}

/** The person walks out: the local address stops answering and the socket drops. */
function leaveHome(): void {
  world.live = new Set([TUNNEL])
  world.emit('disconnected')
}

function reconnectLines(spy: ReturnType<typeof vi.spyOn>): unknown[][] {
  return spy.mock.calls.filter((c) => typeof c[1] === 'string' && c[1].startsWith('reconnect pass'))
}

beforeEach(() => {
  vi.useFakeTimers()
  world.gate = null
  world.sockets = null
  world.races = 0
  world.asked = []
  world.dialled = []
  world.endpoints = null
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('a socket that stays down is moved to an address that answers', () => {
  it('after coming back to the foreground away from home', async () => {
    const { ctrl } = await atHome()
    ctrl.suspendForBackground()
    world.live = new Set([TUNNEL])
    await ctrl.handleForeground(60_000)
    expect(world.serverUrl).toBe(LAN)
    await vi.advanceTimersByTimeAsync(STALL_FIRST_MS)
    await ctrl.routeSettled()
    expect(world.serverUrl).toBe(TUNNEL)
    ctrl.dispose()
  })

  it('soon after a return, however long the pauses had grown before the app left', async () => {
    const { ctrl } = await atHome()
    world.live = new Set()
    world.emit('disconnected')
    await vi.advanceTimersByTimeAsync(60_000)
    ctrl.suspendForBackground()
    world.live = new Set([TUNNEL])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(world.serverUrl).toBe(LAN)
    await ctrl.handleForeground(60_000)
    await vi.advanceTimersByTimeAsync(STALL_FIRST_MS)
    await ctrl.routeSettled()
    expect(world.serverUrl).toBe(TUNNEL)
    ctrl.dispose()
  })

  it('while the app stays in front and the network changes', async () => {
    const { ctrl, seen } = await atHome()
    leaveHome()
    // The transport's own retries, one a second: the same address, again.
    // They neither bring the pass forward nor push it back.
    for (let second = 1; second < STALL_FIRST_MS / 1_000; second += 1) {
      await vi.advanceTimersByTimeAsync(1_000)
      expect(world.serverUrl).toBe(LAN)
      world.emit('disconnected')
    }
    await vi.advanceTimersByTimeAsync(1_000)
    await ctrl.routeSettled()
    expect(world.serverUrl).toBe(TUNNEL)
    expect(seen.at(-1)).toBe('connected')
    ctrl.dispose()
  })

  it('after Retry on the overlay', async () => {
    const { ctrl } = await atHome()
    leaveHome()
    // Late in the backoff: without Retry the next pass would be far away.
    await vi.advanceTimersByTimeAsync(STALL_FIRST_MS)
    world.live = new Set()
    await vi.advanceTimersByTimeAsync(stallDelayMs(1) + stallDelayMs(2) + stallDelayMs(3))
    world.live = new Set([TUNNEL])
    const before = world.races
    ctrl.retryNow()
    await vi.advanceTimersByTimeAsync(STALL_FIRST_MS)
    await ctrl.routeSettled()
    expect(world.races).toBe(before + 1)
    expect(world.serverUrl).toBe(TUNNEL)
    ctrl.dispose()
  })

  it('a second after the network changed, when told so', async () => {
    const { ctrl } = await atHome()
    leaveHome()
    ctrl.handleNetworkChange()
    await vi.advanceTimersByTimeAsync(NETWORK_CHANGE_MS)
    await ctrl.routeSettled()
    expect(world.serverUrl).toBe(TUNNEL)
    ctrl.dispose()
  })
})

describe('bounds of the pass', () => {
  it('runs none when the socket is back within the short time: own switch, token renewal, short hub restart', async () => {
    const { ctrl } = await atHome()
    // A short hub restart.
    world.emit('disconnected')
    await vi.advanceTimersByTimeAsync(STALL_FIRST_MS - 1)
    world.emit('connected')
    await ctrl.routeSettled()
    // The recovery pass that follows a reconnection is the ordinary one.
    const afterRestart = world.races
    // A token renewal rebuilds the socket.
    ctrl.getRenewableSystem()?.reconnect()
    // The app's own switch of address.
    await ctrl.setPinnedRouteUrl(TUNNEL)
    expect(world.serverUrl).toBe(TUNNEL)
    const settled = world.races
    await vi.advanceTimersByTimeAsync(10 * STALL_MAX_MS)
    expect(afterRestart).toBe(1)
    expect(world.races).toBe(settled)
    ctrl.dispose()
  })

  it('runs none for a network change while connected', async () => {
    const { ctrl } = await atHome()
    ctrl.handleNetworkChange()
    await vi.advanceTimersByTimeAsync(10 * STALL_MAX_MS)
    expect(world.races).toBe(0)
    ctrl.dispose()
  })

  it('runs none while the app is not in front', async () => {
    const { ctrl } = await atHome()
    leaveHome()
    ctrl.suspendForBackground()
    await vi.advanceTimersByTimeAsync(10 * STALL_MAX_MS)
    expect(world.races).toBe(0)
    expect(world.serverUrl).toBe(LAN)
    ctrl.dispose()
  })

  it('runs none after dispose', async () => {
    const { ctrl } = await atHome()
    leaveHome()
    ctrl.dispose()
    await vi.advanceTimersByTimeAsync(10 * STALL_MAX_MS)
    expect(world.races).toBe(0)
  })

  it('pauses longer each time, up to a ceiling, while nothing answers', async () => {
    expect(stallDelayMs(0)).toBe(STALL_FIRST_MS)
    expect(stallDelayMs(1)).toBeGreaterThan(stallDelayMs(0))
    expect(stallDelayMs(50)).toBe(STALL_MAX_MS)
    const { ctrl } = await atHome()
    world.live = new Set()
    world.emit('disconnected')
    // 4 s, then 8, 16, 30, 30 s apart: at 4, 12, 28, 58, 88 and 118 s.
    await vi.advanceTimersByTimeAsync(120_000)
    expect(world.races).toBe(6)
    // The transport's own retries in between do not bring the next pass forward.
    for (let i = 0; i < 20; i += 1) world.emit('disconnected')
    await vi.advanceTimersByTimeAsync(STALL_MAX_MS - 2_000 - 1)
    expect(world.races).toBe(6)
    ctrl.dispose()
  })

  it('never runs two at once', async () => {
    const { ctrl } = await atHome()
    let release: () => void = () => undefined
    world.gate = new Promise<void>((resolve) => {
      release = resolve
    })
    leaveHome()
    await vi.advanceTimersByTimeAsync(STALL_FIRST_MS)
    expect(world.races).toBe(1)
    ctrl.retryNow()
    ctrl.handleNetworkChange()
    world.emit('disconnected')
    await vi.advanceTimersByTimeAsync(2 * STALL_MAX_MS)
    expect(world.races).toBe(1)
    release()
    await ctrl.routeSettled()
    await vi.advanceTimersByTimeAsync(0)
    expect(world.serverUrl).toBe(TUNNEL)
    ctrl.dispose()
  })

  it('a pass that ends late does not undo a choice made while it ran', async () => {
    world.live = new Set([LAN, TUNNEL, OTHER])
    const { ctrl } = await atHome()
    let release: () => void = () => undefined
    world.gate = new Promise<void>((resolve) => {
      release = resolve
    })
    leaveHome()
    await vi.advanceTimersByTimeAsync(STALL_FIRST_MS)
    expect(world.races).toBe(1)
    // The person picks the local address while the pass is still asking.
    const picked = ctrl.setPinnedRouteUrl(LAN)
    world.live = new Set([LAN, TUNNEL])
    release()
    await vi.advanceTimersByTimeAsync(0)
    await picked
    expect(world.dialled).not.toContain(TUNNEL)
    expect(world.serverUrl).toBe(LAN)
    expect(ctrl.getRoute().reason).toBe('pinned')
    ctrl.dispose()
  })

  it('asks the preferred address first and only offers addresses already known', async () => {
    const offered: string[][] = []
    const spied = new SystemController({
      serverUrl: LAN,
      token: 'jwt',
      candidates: [LAN, TUNNEL],
      pinnedRouteUrl: TUNNEL,
      raceCandidatesImpl: async (urls) => {
        offered.push([...urls])
        return race(urls)
      },
    })
    world.live = new Set([LAN, TUNNEL])
    await spied.connect()
    await spied.routeSettled()
    world.emit('connected')
    await spied.routeSettled()
    await vi.advanceTimersByTimeAsync(0)
    expect(world.serverUrl).toBe(TUNNEL)
    // Past the window in which a close is taken for the previous socket's.
    await vi.advanceTimersByTimeAsync(3_000)
    offered.length = 0
    world.live = new Set([LAN])
    world.emit('disconnected')
    spied.retryNow()
    await vi.advanceTimersByTimeAsync(STALL_FIRST_MS + 1_000)
    await spied.routeSettled()
    expect(offered[0]).toEqual([TUNNEL])
    expect(offered.flat().every((u) => u === LAN || u === TUNNEL)).toBe(true)
    expect(world.serverUrl).toBe(LAN)
    expect(spied.getRoute().reason).toBe('preferred-fallback')
    spied.dispose()
  })

  it('an endpoint query that never answers leaves one line, without an address', async () => {
    const info = vi.spyOn(log, 'info').mockImplementation(() => undefined)
    world.endpoints = () => new Promise<unknown>(() => undefined)
    world.live = new Set([LAN, TUNNEL])
    const ctrl = new SystemController({ serverUrl: LAN, token: 'jwt', candidates: [LAN, TUNNEL], raceCandidatesImpl: race })
    await ctrl.connect()
    await vi.advanceTimersByTimeAsync(60_000)
    const lines = info.mock.calls.filter((c) => typeof c[1] === 'string' && c[1].startsWith('endpoint discovery'))
    expect(lines).toHaveLength(1)
    expect(lines[0]?.[2]).toEqual({ timedOut: true, ms: expect.any(Number) })
    const text = JSON.stringify(lines)
    for (const secret of ['192.0.2.10', 'hub.example.test', 'jwt', 'http']) expect(text).not.toContain(secret)
    ctrl.dispose()
  })

  it('is not held up by an endpoint query that never answers', async () => {
    world.endpoints = () => new Promise<unknown>(() => undefined)
    world.live = new Set([LAN, TUNNEL])
    const ctrl = new SystemController({ serverUrl: LAN, token: 'jwt', candidates: [LAN, TUNNEL], raceCandidatesImpl: race })
    await ctrl.connect()
    await vi.advanceTimersByTimeAsync(0)
    world.races = 0
    leaveHome()
    await vi.advanceTimersByTimeAsync(STALL_MAX_MS)
    expect(world.races).toBeGreaterThan(0)
    expect(world.serverUrl).toBe(TUNNEL)
    ctrl.dispose()
  })
})

/** Away from home on the public address, which stops answering while a local http address of this network does. */
async function onPublicAddress(): Promise<Started> {
  world.live = new Set([TUNNEL])
  const ctrl = new SystemController({ serverUrl: TUNNEL, token: 'jwt', candidates: [LAN, TUNNEL], raceCandidatesImpl: race })
  const seen: FakeState[] = []
  ctrl.subscribe({ onStateChange: (s) => seen.push(s), onUnauthorized: () => undefined })
  await ctrl.connect()
  await ctrl.routeSettled()
  world.emit('connected')
  await ctrl.routeSettled()
  await vi.advanceTimersByTimeAsync(3_000)
  world.races = 0
  world.asked = []
  world.dialled = []
  world.live = new Set([LAN])
  world.emit('disconnected')
  return { ctrl, seen }
}

describe('which addresses a pass may offer the session to', () => {
  it('no pass the app starts on its own asks a plain-http address it is not on, or opens a socket to it', async () => {
    const { ctrl } = await onPublicAddress()
    // The timer, with its growing pauses.
    await vi.advanceTimersByTimeAsync(60_000)
    // Another network.
    ctrl.handleNetworkChange()
    await vi.advanceTimersByTimeAsync(NETWORK_CHANGE_MS + 2_000)
    // Away and back.
    ctrl.suspendForBackground()
    await ctrl.handleForeground(1_000)
    await vi.advanceTimersByTimeAsync(STALL_FIRST_MS + 2_000)
    expect(world.asked).not.toContain(LAN)
    expect(world.dialled).not.toContain(LAN)
    expect(world.races).toBeGreaterThan(3)
    expect(world.serverUrl).toBe(TUNNEL)
    ctrl.dispose()
  })

  it('the pass of a Retry asks every known address, as the ordinary race does', async () => {
    const { ctrl } = await onPublicAddress()
    await vi.advanceTimersByTimeAsync(20_000)
    ctrl.retryNow()
    await vi.advanceTimersByTimeAsync(STALL_FIRST_MS)
    await ctrl.routeSettled()
    expect(world.serverUrl).toBe(LAN)
    ctrl.dispose()
  })

  it('a plain-http address the app is already on stays askable', async () => {
    const { ctrl } = await atHome()
    world.emit('disconnected')
    await vi.advanceTimersByTimeAsync(STALL_FIRST_MS)
    await ctrl.routeSettled()
    expect(world.asked).toContain(LAN)
    expect(world.serverUrl).toBe(LAN)
    ctrl.dispose()
  })
})

interface Counted extends Started {
  /** How often the hub's endpoint list was read since the start. */
  readonly discoveries: () => number
}

/** Connected on `url`, the first pass done, the reads of the hub's endpoint list counted from here. */
async function connectedOn(url: string, live: readonly string[]): Promise<Counted> {
  world.live = new Set(live)
  let read = 0
  world.endpoints = async () => {
    read += 1
    return { endpoints: [] }
  }
  const ctrl = new SystemController({ serverUrl: url, token: 'jwt', candidates: [LAN, TUNNEL], raceCandidatesImpl: race })
  const seen: FakeState[] = []
  ctrl.subscribe({ onStateChange: (s) => seen.push(s), onUnauthorized: () => undefined })
  await ctrl.connect()
  await ctrl.routeSettled()
  world.emit('connected')
  await ctrl.routeSettled()
  // Past the window in which a close is taken for the previous socket's.
  await vi.advanceTimersByTimeAsync(3_000)
  expect(world.serverUrl).toBe(url)
  world.races = 0
  world.asked = []
  world.dialled = []
  seen.length = 0
  const before = read
  return { ctrl, seen, discoveries: () => read - before }
}

/** Every pass in progress or owed has ended. */
async function settled(ctrl: SystemController): Promise<void> {
  for (let round = 0; round < 4; round += 1) {
    await vi.advanceTimersByTimeAsync(0)
    await ctrl.routeSettled()
  }
}

describe('the address in use answers while its socket is down', () => {
  it('is not rebuilt while the transport makes its quick attempts: a command waiting for the socket is not cut', async () => {
    const { ctrl, seen } = await atHome()
    world.emit('disconnected')
    await vi.advanceTimersByTimeAsync(STALL_FIRST_MS)
    await ctrl.routeSettled()
    expect(world.races).toBe(1)
    expect(world.dialled).toEqual([])
    // The next pass: down for longer than those attempts take.
    expect(STALL_FIRST_MS).toBeLessThan(REBUILD_FIRST_MS)
    expect(STALL_FIRST_MS + stallDelayMs(1)).toBeGreaterThanOrEqual(REBUILD_FIRST_MS)
    await vi.advanceTimersByTimeAsync(stallDelayMs(1))
    await ctrl.routeSettled()
    expect(world.dialled).toEqual([LAN])
    expect(seen.at(-1)).toBe('connected')
    ctrl.dispose()
  })

  it('whose socket is refused is rebuilt with a growing pause, not by every pass', async () => {
    expect(rebuildWaitMs(0)).toBe(REBUILD_FIRST_MS)
    expect(rebuildWaitMs(2)).toBeGreaterThan(rebuildWaitMs(1))
    expect(rebuildWaitMs(1)).toBeGreaterThan(rebuildWaitMs(0))
    expect(rebuildWaitMs(50)).toBe(REBUILD_PAUSE_MAX_MS)
    const { ctrl } = await atHome()
    // The hub is starting: health answers, the socket does not open.
    world.sockets = new Set()
    world.emit('disconnected')
    // Passes at 4, 12, 28, 58, 88 and 118 s; rebuilds at 12, 58 and 118 s.
    const rebuildsBy = async (second: number, elapsed: number): Promise<number> => {
      await vi.advanceTimersByTimeAsync((second - elapsed) * 1_000)
      return world.dialled.length
    }
    expect(await rebuildsBy(11, 0)).toBe(0)
    expect(await rebuildsBy(12, 11)).toBe(1)
    expect(await rebuildsBy(57, 12)).toBe(1)
    expect(await rebuildsBy(58, 57)).toBe(2)
    expect(await rebuildsBy(117, 58)).toBe(2)
    expect(await rebuildsBy(118, 117)).toBe(3)
    expect(world.races).toBe(6)
    ctrl.dispose()
  })

  it('is rebuilt at once by a Retry, and not a second time by the pass that follows it', async () => {
    const { ctrl } = await atHome()
    world.sockets = new Set()
    world.emit('disconnected')
    await vi.advanceTimersByTimeAsync(1_000)
    ctrl.retryNow()
    expect(world.dialled).toEqual([LAN])
    await vi.advanceTimersByTimeAsync(STALL_FIRST_MS)
    await ctrl.routeSettled()
    expect(world.races).toBe(1)
    expect(world.dialled).toEqual([LAN])
    ctrl.dispose()
  })
})

describe('a connection that ends a stall is followed by one ordinary pass', () => {
  it('after a rebuild by a pass of the app: back home on the public address, the local one is asked again', async () => {
    const { ctrl, discoveries } = await connectedOn(TUNNEL, [TUNNEL])
    world.live = new Set([LAN, TUNNEL])
    world.emit('disconnected')
    await vi.advanceTimersByTimeAsync(STALL_FIRST_MS + stallDelayMs(1))
    await settled(ctrl)
    expect(world.dialled).toEqual([TUNNEL, LAN])
    expect(world.serverUrl).toBe(LAN)
    expect(discoveries()).toBe(1)
    // Two passes of the stall, one ordinary, and the switch it made owes nothing.
    await vi.advanceTimersByTimeAsync(10 * STALL_MAX_MS)
    expect(world.races).toBe(3)
    expect(discoveries()).toBe(1)
    ctrl.dispose()
  })

  it('after a move by a pass of the app: the endpoint list is read again', async () => {
    const { ctrl, discoveries } = await connectedOn(LAN, [LAN, TUNNEL])
    leaveHome()
    await vi.advanceTimersByTimeAsync(STALL_FIRST_MS)
    await settled(ctrl)
    expect(world.serverUrl).toBe(TUNNEL)
    expect(discoveries()).toBe(1)
    await vi.advanceTimersByTimeAsync(10 * STALL_MAX_MS)
    expect(world.races).toBe(2)
    ctrl.dispose()
  })

  it('after the transport reconnected by itself while a pass of the app was asking', async () => {
    const { ctrl, discoveries } = await connectedOn(TUNNEL, [TUNNEL])
    world.live = new Set([LAN, TUNNEL])
    world.emit('disconnected')
    let release: () => void = () => undefined
    world.gate = new Promise<void>((resolve) => {
      release = resolve
    })
    await vi.advanceTimersByTimeAsync(STALL_FIRST_MS)
    expect(world.asked).toEqual([TUNNEL])
    world.emit('connected')
    world.gate = null
    release()
    await settled(ctrl)
    expect(world.asked).toContain(LAN)
    expect(world.serverUrl).toBe(LAN)
    expect(discoveries()).toBe(1)
    ctrl.dispose()
  })

  it('an address picked in Settings while a pass of the app is asking gets an ordinary pass', async () => {
    const { ctrl } = await onPublicAddress()
    let read = 0
    world.endpoints = async () => {
      read += 1
      return { endpoints: [] }
    }
    let release: () => void = () => undefined
    world.gate = new Promise<void>((resolve) => {
      release = resolve
    })
    await vi.advanceTimersByTimeAsync(STALL_FIRST_MS)
    expect(world.asked).toEqual([TUNNEL])
    const picked = ctrl.setPinnedRouteUrl(LAN)
    world.gate = null
    release()
    await settled(ctrl)
    expect(await picked).toEqual({ kind: 'applied' })
    expect(world.asked).toContain(LAN)
    expect(world.serverUrl).toBe(LAN)
    expect(ctrl.getRoute().reason).toBe('pinned')
    expect(read).toBe(1)
    ctrl.dispose()
  })
})

describe('the watch ends with the stall', () => {
  it('a drop after a reconnection starts from the shortest wait again, and hides "offline" again', async () => {
    const { ctrl, seen } = await atHome()
    world.live = new Set()
    world.emit('disconnected')
    await vi.advanceTimersByTimeAsync(STALL_FIRST_MS + stallDelayMs(1) + stallDelayMs(2))
    expect(world.races).toBe(3)
    // The transport's own attempt succeeds.
    world.live = new Set([LAN])
    world.emit('connected')
    await settled(ctrl)
    const before = world.races
    world.live = new Set()
    world.emit('disconnected')
    await vi.advanceTimersByTimeAsync(STALL_FIRST_MS - 1)
    expect(world.races).toBe(before)
    let release: () => void = () => undefined
    world.gate = new Promise<void>((resolve) => {
      release = resolve
    })
    await vi.advanceTimersByTimeAsync(1)
    expect(world.races).toBe(before + 1)
    expect(seen.at(-1)).toBe('connecting')
    release()
    await settled(ctrl)
    ctrl.dispose()
  })

  it('dispose leaves no wait behind', async () => {
    const { ctrl } = await atHome()
    leaveHome()
    expect(vi.getTimerCount()).toBe(1)
    ctrl.dispose()
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('what the person is told', () => {
  it('"offline" stays on the screen through the later passes, and a Retry hides it while its pass runs', async () => {
    const { ctrl, seen } = await atHome()
    world.live = new Set()
    world.emit('disconnected')
    // The first pass hid it, found nothing, and said so.
    await vi.advanceTimersByTimeAsync(STALL_FIRST_MS)
    await ctrl.routeSettled()
    await vi.advanceTimersByTimeAsync(0)
    expect(seen.at(-1)).toBe('disconnected')
    const afterFirst = seen.length
    // Three more on the timer, and one for another network: not a word.
    await vi.advanceTimersByTimeAsync(stallDelayMs(1) + stallDelayMs(2) + stallDelayMs(3))
    ctrl.handleNetworkChange()
    await vi.advanceTimersByTimeAsync(NETWORK_CHANGE_MS)
    await ctrl.routeSettled()
    expect(world.races).toBe(5)
    expect(seen.slice(afterFirst)).toEqual([])
    // Retry: its pass hides "offline" again, also from a drop reported meanwhile.
    let release: () => void = () => undefined
    world.gate = new Promise<void>((resolve) => {
      release = resolve
    })
    ctrl.retryNow()
    world.emit('disconnected')
    await vi.advanceTimersByTimeAsync(STALL_FIRST_MS)
    expect(seen.at(-1)).toBe('connecting')
    const during = seen.length
    world.emit('disconnected')
    expect(seen.slice(during)).not.toContain('disconnected')
    release()
    await ctrl.routeSettled()
    await vi.advanceTimersByTimeAsync(0)
    expect(seen.at(-1)).toBe('disconnected')
    ctrl.dispose()
  })

  it('never "offline" while a pass runs, and the truth again once it found nothing', async () => {
    const { ctrl, seen } = await atHome()
    let release: () => void = () => undefined
    world.gate = new Promise<void>((resolve) => {
      release = resolve
    })
    world.live = new Set()
    world.emit('disconnected')
    expect(seen.at(-1)).toBe('disconnected')
    await vi.advanceTimersByTimeAsync(STALL_FIRST_MS)
    // The pass started: the pending "offline" is withdrawn.
    expect(seen.at(-1)).toBe('connecting')
    const during = seen.length
    world.emit('disconnected')
    expect(seen.slice(during)).not.toContain('disconnected')
    release()
    await ctrl.routeSettled()
    await vi.advanceTimersByTimeAsync(0)
    expect(seen.at(-1)).toBe('disconnected')
    ctrl.dispose()
  })

  it('one trace line per pass: trigger, outcome, elapsed time, and no address or token', async () => {
    const info = vi.spyOn(log, 'info').mockImplementation(() => undefined)
    const { ctrl } = await atHome()
    world.live = new Set()
    world.emit('disconnected')
    await vi.advanceTimersByTimeAsync(STALL_FIRST_MS)
    await ctrl.routeSettled()
    await vi.advanceTimersByTimeAsync(0)
    world.live = new Set([TUNNEL])
    ctrl.retryNow()
    await vi.advanceTimersByTimeAsync(STALL_FIRST_MS)
    await ctrl.routeSettled()
    await vi.advanceTimersByTimeAsync(0)
    const lines = reconnectLines(info)
    expect(lines.map((c) => c[2])).toEqual([
      { trigger: 'drop', outcome: 'no-answer', ms: expect.any(Number), attempt: 1 },
      { trigger: 'retry', outcome: 'moved', ms: expect.any(Number), attempt: 1 },
    ])
    const text = JSON.stringify(lines)
    for (const secret of ['192.0.2.10', 'hub.example.test', 'jwt', 'http']) expect(text).not.toContain(secret)
    ctrl.dispose()
  })
})
