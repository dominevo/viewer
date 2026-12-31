/**
 * A preferred route that does not answer is followed, in the same pass, by the
 * usual race among the other known addresses (planning#1768). The preference
 * stays stored and is tried first again at the next pass.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

import {
  UNFINISHED_PROBE_ERROR,
  type CandidateProbeResult,
  type CandidateRaceOutcome,
} from '../candidate-probe.js'
import { PREFERRED_HEAD_START_MS, PREFERRED_HOLD_MS, preferredRouteFailure } from '../preferred-race.js'
import { SystemController, type SystemControllerConfig } from '../system-controller.js'

const { createSystem, logInfo, logWarn, switched } = vi.hoisted(() => ({
  createSystem: vi.fn(),
  logInfo: vi.fn(),
  logWarn: vi.fn(),
  switched: vi.fn(),
}))

vi.mock('@dominevo/sdk', () => ({ createSystem }))
vi.mock('../../lib/logger.js', () => ({
  log: { info: logInfo, warn: logWarn, error: vi.fn(), debug: vi.fn() },
}))

const PUBLIC = 'https://hub.example.top:4443'
const LAN_HTTPS = 'https://192.0.2.10:4443'
const LAN_HTTP = 'http://192.0.2.10:4480'
const CANDIDATES = [LAN_HTTPS, LAN_HTTP, PUBLIC]

/** What an address does when probed. `after` in ms; `error: null` = it answers. */
interface Behaviour {
  readonly after: number
  readonly error: string | null
}

const answers = (after = 5): Behaviour => ({ after, error: null })
const fails = (after = 5, error = 'TypeError: Network request failed'): Behaviour => ({ after, error })

let hub: Record<string, Behaviour> = {}
let offered: string[][] = []

function result(url: string): CandidateProbeResult {
  const b = hub[url] ?? fails(1500, 'AbortError: Aborted')
  return { url, ok: b.error === null, ms: b.after, status: b.error === null ? 200 : null, error: b.error }
}

/** Fastest answer wins; settles when the winner answers, or when all have failed. */
function race(urls: readonly string[]): Promise<CandidateRaceOutcome> {
  offered.push([...urls])
  const all = urls.map(result)
  const best = all.filter((r) => r.ok).sort((a, b) => a.ms - b.ms)[0]
  const at = best === undefined ? Math.max(...all.map((r) => r.ms)) : best.ms
  const results = all.map((r) => (r.ms <= at ? r : { ...r, ok: false, status: null, error: UNFINISHED_PROBE_ERROR }))
  return new Promise((resolve) => setTimeout(() => resolve({ winner: best?.url ?? null, results }), at))
}

class FakeSystem {
  serverUrl: string
  onConnectionChange: (state: string) => void = () => {}
  readonly trpcClient = {
    localNetwork: { getConnectionEndpoints: { query: async () => ({ endpoints: [] }) } },
    auth: { me: { query: async () => ({ id: 1 }) } },
  }

  constructor(url: string) {
    this.serverUrl = url
  }

  switchServerUrl(next: string): void {
    if (next === this.serverUrl) return
    switched(next)
    this.serverUrl = next
    this.onConnectionChange('connecting')
    queueMicrotask(() => this.onConnectionChange('connected'))
  }

  reconnect(): void {}
  close(): void {}
  awaitConnected(): Promise<void> {
    return Promise.resolve()
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  hub = { [LAN_HTTPS]: fails(), [LAN_HTTP]: answers(30), [PUBLIC]: answers(150) }
  offered = []
  switched.mockReset()
  logInfo.mockReset()
  logWarn.mockReset()
  createSystem.mockReset()
  createSystem.mockImplementation((cfg: { serverUrl: string; onConnectionChange: (s: string) => void }) => {
    const sys = new FakeSystem(cfg.serverUrl)
    sys.onConnectionChange = cfg.onConnectionChange
    return sys
  })
})

afterEach(() => {
  vi.useRealTimers()
})

function controller(overrides: Partial<SystemControllerConfig> = {}): SystemController {
  return new SystemController({
    serverUrl: PUBLIC,
    token: 'jwt',
    candidates: CANDIDATES,
    pinnedRouteUrl: LAN_HTTPS,
    pageProtocol: null,
    raceCandidatesImpl: race,
    ...overrides,
  })
}

const inUse = (ctrl: SystemController): string | undefined => ctrl.getSystem()?.serverUrl

function raceLines(): readonly Record<string, unknown>[] {
  return logInfo.mock.calls.flatMap((c) =>
    typeof c[1] === 'string' && c[1].startsWith('race ') ? [c[2] as Record<string, unknown>] : [],
  )
}

describe('a preferred route that does not answer', () => {
  it('goes on with the race among the other addresses, and says so', async () => {
    const ctrl = controller()
    await ctrl.connect()
    await vi.advanceTimersByTimeAsync(100)

    expect(offered).toEqual([[LAN_HTTPS], [LAN_HTTP, PUBLIC]])
    expect(inUse(ctrl)).toBe(LAN_HTTP)
    expect(ctrl.getRoute().reason).toBe('preferred-fallback')
    expect(ctrl.getPreferredRouteFailure()).toBe('no-answer')
    expect(ctrl.getPinnedRouteUrl()).toBe(LAN_HTTPS)
  })

  it('names both steps in the race lines', async () => {
    const ctrl = controller()
    await ctrl.connect()
    await vi.advanceTimersByTimeAsync(100)

    expect(raceLines().map((l) => `${String(l['stage'])} ${String(l['step'])}`)).toEqual(
      expect.arrayContaining(['start preferred', 'start fallback', 'won fallback']),
    )
  })

  it('knows it is the certificate only when the probe error says so', async () => {
    hub = { ...hub, [LAN_HTTPS]: fails(5, 'TypeError: The certificate for this server is invalid') }
    const ctrl = controller()
    await ctrl.connect()
    await vi.advanceTimersByTimeAsync(100)

    expect(ctrl.getPreferredRouteFailure()).toBe('certificate')
  })

  it('offers only what Automatic would offer (no plain http on an https page)', async () => {
    const ctrl = controller({ pageProtocol: 'https:' })
    await ctrl.connect()
    await vi.advanceTimersByTimeAsync(400)

    expect(offered).toEqual([[LAN_HTTPS], [PUBLIC]])
  })

  it('that hangs does not hold the others for the whole race timeout', async () => {
    hub = { ...hub, [LAN_HTTPS]: fails(1500, 'AbortError: Aborted') }
    const ctrl = controller()
    await ctrl.connect()

    await vi.advanceTimersByTimeAsync(PREFERRED_HEAD_START_MS + 40)
    expect(offered).toEqual([[LAN_HTTPS], [LAN_HTTP, PUBLIC]])
    expect(inUse(ctrl)).toBe(PUBLIC)

    await vi.advanceTimersByTimeAsync(PREFERRED_HOLD_MS - PREFERRED_HEAD_START_MS - 40)
    expect(inUse(ctrl)).toBe(LAN_HTTP)
    expect(PREFERRED_HOLD_MS).toBeLessThan(1500)

    await vi.advanceTimersByTimeAsync(600)
    expect(inUse(ctrl)).toBe(LAN_HTTP)
    expect(ctrl.getRoute().reason).toBe('preferred-fallback')
  })

  it('does not start another pass by itself', async () => {
    const ctrl = controller()
    await ctrl.connect()
    await vi.advanceTimersByTimeAsync(60_000)

    expect(offered).toHaveLength(2)
    expect(switched).toHaveBeenCalledTimes(1)
  })

  it('is tried first at the next pass, and taken back when it answers', async () => {
    const ctrl = controller()
    await ctrl.connect()
    await vi.advanceTimersByTimeAsync(100)
    hub = { ...hub, [LAN_HTTPS]: answers(20) }
    offered = []

    void ctrl.reprobe()
    await vi.advanceTimersByTimeAsync(100)

    expect(offered).toEqual([[LAN_HTTPS]])
    expect(inUse(ctrl)).toBe(LAN_HTTPS)
    expect(ctrl.getRoute().reason).toBe('pinned')
    expect(ctrl.getPreferredRouteFailure()).toBeNull()
  })

  it('with no other address answering stays a plain fallback, and still says the preferred is silent', async () => {
    hub = { [LAN_HTTPS]: fails(), [LAN_HTTP]: fails(), [PUBLIC]: fails() }
    const ctrl = controller()
    await ctrl.connect()
    await vi.advanceTimersByTimeAsync(100)

    expect(ctrl.getRoute().reason).toBe('no-winner')
    expect(ctrl.getPreferredRouteFailure()).toBe('no-answer')
  })

  it('forgets the failure when the preference is removed', async () => {
    const ctrl = controller()
    await ctrl.connect()
    await vi.advanceTimersByTimeAsync(100)
    void ctrl.setPinnedRouteUrl(null)

    expect(ctrl.getPreferredRouteFailure()).toBeNull()
  })
})

describe('a preferred route that works', () => {
  it('wins alone when it answers at once', async () => {
    hub = { ...hub, [LAN_HTTPS]: answers(50) }
    const ctrl = controller()
    await ctrl.connect()
    await vi.advanceTimersByTimeAsync(2000)

    expect(offered).toEqual([[LAN_HTTPS]])
    expect(inUse(ctrl)).toBe(LAN_HTTPS)
    expect(ctrl.getRoute().reason).toBe('pinned')
  })

  it('wins over faster addresses on a slow first answer', async () => {
    hub = { ...hub, [LAN_HTTPS]: answers(800) }
    const ctrl = controller()
    await ctrl.connect()
    await vi.advanceTimersByTimeAsync(2000)

    expect(switched.mock.calls).toEqual([[LAN_HTTPS]])
    expect(ctrl.getRoute().reason).toBe('pinned')
  })

  it('takes the connection back when it answers after the others were adopted', async () => {
    hub = { ...hub, [LAN_HTTPS]: answers(1300) }
    const ctrl = controller()
    await ctrl.connect()
    await vi.advanceTimersByTimeAsync(2000)

    expect(switched.mock.calls).toEqual([[LAN_HTTP], [LAN_HTTPS]])
    expect(ctrl.getRoute().reason).toBe('pinned')
    expect(ctrl.getPreferredRouteFailure()).toBeNull()
    expect(offered).toHaveLength(2)
  })

  it('is not left early by a later pass while the app is already on it', async () => {
    hub = { ...hub, [LAN_HTTPS]: answers(50) }
    const ctrl = controller()
    await ctrl.connect()
    await vi.advanceTimersByTimeAsync(2000)
    hub = { ...hub, [LAN_HTTPS]: answers(1300) }
    switched.mockClear()

    void ctrl.reprobe()
    await vi.advanceTimersByTimeAsync(2000)

    expect(switched).not.toHaveBeenCalled()
  })
})

describe('what is known about a silent preferred route', () => {
  const failure = (error: string): string | null =>
    preferredRouteFailure({ url: LAN_HTTPS, ok: false, ms: 5, status: null, error })

  it('is the certificate only when the platform names it', () => {
    expect(failure('CodedError: java.security.cert.CertPathValidatorException: Trust anchor not found')).toBe('certificate')
    expect(failure('FetchError: The certificate for this server is invalid.')).toBe('certificate')
  })

  it('is just no answer otherwise', () => {
    expect(failure('TypeError: Network request failed')).toBe('no-answer')
    expect(failure('FetchError: An SSL error has occurred and a secure connection cannot be made.')).toBe('no-answer')
    expect(failure('AbortError: Aborted')).toBe('no-answer')
  })
})
