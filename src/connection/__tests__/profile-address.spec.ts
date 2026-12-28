/**
 * profile-address — a saved profile whose public domain died must not keep
 * being used (planning#800). The old tunnel hostname answered 404 while the
 * LAN kept the app working, and the web grid embed dialled the dead profile URL.
 */
import { readFileSync } from 'node:fs'
import { describe, it, expect, vi, beforeEach } from 'vitest'

import { UNFINISHED_PROBE_ERROR, type CandidateRaceOutcome } from '../candidate-probe.js'
import type { DiscoveredEndpoint } from '../endpoint-discovery.js'
import { judgeProfileAddress } from '../profile-address.js'
import { ServerStore, type KvStore, type ServerConfig } from '../server-store.js'
import { SystemController } from '../system-controller.js'
import type { ProfileAddressVerdict } from '../profile-address.js'

const { createSystem, endpointsQuery, viewerQuery } = vi.hoisted(() => ({
  createSystem: vi.fn(),
  endpointsQuery: vi.fn(),
  viewerQuery: vi.fn(),
}))
vi.mock('@dominevo/sdk', () => ({ createSystem }))

const DEAD = 'https://old.example.top'
const CURRENT = 'https://hub.example.com'
const LAN = 'http://192.0.2.10:4480'

function endpoint(baseUrl: string, kind: DiscoveredEndpoint['kind'], priority: number): DiscoveredEndpoint {
  return {
    label: baseUrl,
    baseUrl,
    kind,
    interfaceKind: kind === 'public' ? 'public' : 'lan',
    plausible: true,
    plausibleReason: '',
    priority,
  }
}
const ANNOUNCED_LAN = endpoint(LAN, 'lan-ipv4', 0)
const ANNOUNCED_PUBLIC = endpoint(CURRENT, 'public', 100)

const FAILED = { url: DEAD, ok: false, ms: 20, status: 404, error: null }
const OK = { ...FAILED, ok: true, status: 200 }

describe('judgeProfileAddress', () => {
  it('adopts the announced public address when the profile URL is dead', () => {
    expect(
      judgeProfileAddress({ serverUrl: DEAD, probe: FAILED, reachedElsewhere: true, announced: [ANNOUNCED_LAN, ANNOUNCED_PUBLIC] }),
    ).toEqual({ kind: 'replace', serverUrl: CURRENT })
  })

  it('flags the profile dead when nothing public is announced', () => {
    expect(judgeProfileAddress({ serverUrl: DEAD, probe: FAILED, reachedElsewhere: true, announced: [ANNOUNCED_LAN] })).toEqual({
      kind: 'dead',
    })
  })

  it('keeps an address the hub still announces, and one that answers', () => {
    const same = endpoint(DEAD, 'public', 100)
    expect(judgeProfileAddress({ serverUrl: DEAD, probe: FAILED, reachedElsewhere: true, announced: [same] })).toEqual({ kind: 'keep' })
    expect(judgeProfileAddress({ serverUrl: DEAD, probe: OK, reachedElsewhere: true, announced: [ANNOUNCED_PUBLIC] })).toEqual({ kind: 'keep' })
  })

  it('never judges without proof: no probe, or nothing else reached the hub', () => {
    expect(judgeProfileAddress({ serverUrl: DEAD, probe: null, reachedElsewhere: true, announced: [ANNOUNCED_PUBLIC] })).toEqual({ kind: 'keep' })
    expect(judgeProfileAddress({ serverUrl: DEAD, probe: FAILED, reachedElsewhere: false, announced: [ANNOUNCED_PUBLIC] })).toEqual({ kind: 'keep' })
  })

  it('leaves a LAN profile URL alone: failing away from home is not a dead domain', () => {
    expect(
      judgeProfileAddress({ serverUrl: 'https://192.168.1.10:4443', probe: { ...FAILED, url: 'https://192.168.1.10:4443' }, reachedElsewhere: true, announced: [ANNOUNCED_PUBLIC] }),
    ).toEqual({ kind: 'keep' })
  })
})

function memoryKv(): KvStore {
  const m = new Map<string, string>()
  return {
    getItem: async (k) => m.get(k) ?? null,
    setItem: async (k, v) => void m.set(k, v),
    removeItem: async (k) => void m.delete(k),
  }
}

describe('ServerStore.applyAddressVerdict', () => {
  const PROFILE: ServerConfig = { id: 's1', label: 'Home', serverUrl: DEAD }

  it('replaces the URL, keeping the id and the session', async () => {
    const store = new ServerStore(memoryKv())
    await store.upsertServer(PROFILE)
    const updated = await store.applyAddressVerdict('s1', { kind: 'replace', serverUrl: CURRENT })
    expect(updated).toEqual({ ...PROFILE, serverUrl: CURRENT })
    expect((await store.getServers())[0]?.serverUrl).toBe(CURRENT)
  })

  it('flags dead, then clears the flag on a keep', async () => {
    const store = new ServerStore(memoryKv())
    await store.upsertServer(PROFILE)
    expect((await store.applyAddressVerdict('s1', { kind: 'dead' }))?.addressDead).toBe(true)
    expect(await store.applyAddressVerdict('s1', { kind: 'dead' })).toBeNull()
    expect((await store.applyAddressVerdict('s1', { kind: 'keep' }))?.addressDead).toBeUndefined()
    expect(await store.applyAddressVerdict('missing', { kind: 'dead' })).toBeNull()
  })
})

class FakeSystem {
  serverUrl: string
  onConnectionChange: (state: string) => void = () => {}
  readonly trpcClient = {
    localNetwork: {
      getConnectionEndpoints: { query: endpointsQuery },
      getViewerEndpoints: { query: viewerQuery },
    },
  }
  constructor(url: string) {
    this.serverUrl = url
  }
  switchServerUrl(next: string): void {
    this.serverUrl = next
  }
  awaitConnected(): Promise<void> {
    return Promise.resolve()
  }
  reconnect(): void {}
  close(): void {}
}

/** The dead profile URL answers 404; every other candidate answers. */
async function raceDeadProfile(urls: readonly string[]): Promise<CandidateRaceOutcome> {
  const results = urls.map((url) => ({ url, ok: url !== DEAD, ms: 5, status: url === DEAD ? 404 : 200, error: null }))
  return { winner: urls.find((u) => u !== DEAD) ?? null, results }
}

beforeEach(() => {
  createSystem.mockReset()
  createSystem.mockImplementation((opts: { serverUrl: string; onConnectionChange: (s: string) => void }) => {
    const sys = new FakeSystem(opts.serverUrl)
    sys.onConnectionChange = opts.onConnectionChange
    return sys
  })
  endpointsQuery.mockReset()
  endpointsQuery.mockResolvedValue({
    endpoints: [ANNOUNCED_LAN, ANNOUNCED_PUBLIC],
    localPort: { port: 4443, source: 'server-config' },
  })
  viewerQuery.mockReset()
  viewerQuery.mockResolvedValue({ baseUrls: [], resolved: [LAN, CURRENT] })
})

describe('SystemController and a dead profile domain', () => {
  it('reports the hub-announced public address once it reached the hub elsewhere', async () => {
    const verdicts: ProfileAddressVerdict[] = []
    const ctrl = new SystemController({
      serverUrl: DEAD,
      token: 'jwt',
      candidates: [DEAD],
      pageProtocol: null,
      raceCandidatesImpl: raceDeadProfile,
      onProfileAddress: (v) => verdicts.push(v),
    })
    await ctrl.connect()
    await ctrl.routeSettled()
    expect(verdicts.at(-1)).toEqual({ kind: 'replace', serverUrl: CURRENT })
  })
})

describe('SystemController and a profile address that has not answered yet', () => {
  it('says nothing against it until it did, and then judges it', async () => {
    const verdicts: ProfileAddressVerdict[] = []
    const late: (() => void)[] = []
    const ctrl = new SystemController({
      serverUrl: DEAD,
      token: 'jwt',
      candidates: [DEAD, LAN, CURRENT],
      pageProtocol: null,
      raceCandidatesImpl: async (urls, _timeoutMs, onLate) => {
        const { winner, results } = await raceDeadProfile(urls)
        late.push(() => onLate?.(results))
        return { winner, results: results.map((r) => (r.url === DEAD ? { ...r, status: null, error: UNFINISHED_PROBE_ERROR } : r)) }
      },
      onProfileAddress: (v) => verdicts.push(v),
    })
    await ctrl.connect()
    await ctrl.routeSettled()
    expect(verdicts.at(-1)).toEqual({ kind: 'keep' })
    late.at(-1)?.()
    await vi.waitFor(() => expect(verdicts.at(-1)).toEqual({ kind: 'replace', serverUrl: CURRENT }))
  })
})

describe('web embeds dial the route the app resolved', () => {
  it.each(['src/grid-embed/GridLiveEmbed.web.tsx', 'src/live/LiveView.web.tsx'])('%s', (file) => {
    const source = readFileSync(file, 'utf8')
    expect(source).toContain('useLiveHubUrl()')
    expect(source).not.toMatch(/server\??\.serverUrl/)
  })
})
