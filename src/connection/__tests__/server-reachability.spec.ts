import { describe, expect, it } from 'vitest'

import {
  parseHubIdentity,
  probeServerReachability,
  SERVER_REACH_TIMEOUT_MS,
  verifyServerCandidates,
  type IdentityProbeDeps,
} from '../server-reachability.js'

const LAN = 'http://192.0.2.9:4480'
const PUBLIC = 'https://hub.example.com'
const HUB_BODY = { productVersion: '1.2.0', serverVersion: '0.1.89' }

type Seen = { url: string; init: object }

/** `hubs` answer with a release identity, `foreign` answer 200 with an unrelated body, the rest fail. */
function deps(hubs: readonly string[], seen: Seen[] = [], foreign: readonly string[] = []): IdentityProbeDeps {
  return {
    fetchImpl: async (url, init) => {
      seen.push({ url, init })
      if (hubs.some((u) => url.startsWith(u))) return { status: 200, json: async () => HUB_BODY }
      if (foreign.some((u) => url.startsWith(u))) return { status: 200, json: async () => ({ ok: true }) }
      throw new Error('Network request failed')
    },
  }
}

describe('probeServerReachability (planning#1223)', () => {
  it('one saved address answering as a hub is reachable, whichever it is', async () => {
    expect(await probeServerReachability([LAN, PUBLIC], deps([PUBLIC]))).toBe('reachable')
  })

  it('every address failing is unreachable', async () => {
    expect(await probeServerReachability([LAN, PUBLIC], deps([]))).toBe('unreachable')
  })

  it('a foreign host answering 200 with an unrelated body is NOT reachable', async () => {
    expect(await probeServerReachability([LAN], deps([], [], [LAN]))).toBe('unreachable')
    expect(await verifyServerCandidates([LAN, PUBLIC], deps([PUBLIC], [], [LAN]))).toEqual([{ url: PUBLIC, identity: parseHubIdentity(HUB_BODY) }])
  })

  it('a non-2xx or a non-JSON answer is not a hub', async () => {
    const notFound: IdentityProbeDeps = { fetchImpl: async () => ({ status: 404, json: async () => HUB_BODY }) }
    const html: IdentityProbeDeps = { fetchImpl: async () => ({ status: 200, json: async () => { throw new Error('Unexpected token <') } }) }
    expect(await probeServerReachability([LAN], notFound)).toBe('unreachable')
    expect(await probeServerReachability([LAN], html)).toBe('unreachable')
  })

  it('no address at all is unreachable, with nothing probed', async () => {
    const seen: Seen[] = []
    expect(await probeServerReachability([], deps([], seen))).toBe('unreachable')
    expect(seen).toEqual([])
  })

  it('asks the auth-free release identity only: no authorization, no tRPC path', async () => {
    const seen: Seen[] = []
    await probeServerReachability([LAN, PUBLIC], deps([LAN], seen))
    expect(seen.length).toBe(2)
    for (const { url, init } of seen) {
      expect(url.endsWith('/api/release-identity')).toBe(true)
      expect(url).not.toContain('trpc')
      expect(Object.keys(init)).toEqual(['signal'])
    }
  })

  it('keeps the server version of the verified hub, without rendering it', async () => {
    const [hub] = await verifyServerCandidates([LAN], deps([LAN]))
    expect(hub?.identity.serverVersion).toBe('0.1.89')
  })

  it('is bounded at 1.5 s, like the discovery pick', () => {
    expect(SERVER_REACH_TIMEOUT_MS).toBe(1500)
  })

  it('an answer in the future is not an answer yet: the caller holds `unknown` until the promise settles', async () => {
    let release: (v: { status: number; json: () => Promise<unknown> }) => void = () => undefined
    const slow: IdentityProbeDeps = { fetchImpl: () => new Promise((resolve) => (release = resolve)) }
    let settled: string | null = null
    const pending = probeServerReachability([LAN], slow).then((r) => (settled = r))
    await Promise.resolve()
    expect(settled).toBeNull()
    release({ status: 200, json: async () => HUB_BODY })
    await pending
    expect(settled).toBe('reachable')
  })
})

describe('an older hub without the identity route', () => {
  const answer = (identity: { status: number; json: () => Promise<unknown> }, health: { status: number; json: () => Promise<unknown> }): IdentityProbeDeps => ({
    fetchImpl: async (url) => (url.endsWith('/api/release-identity') ? identity : health),
  })
  const html = async (): Promise<unknown> => {
    throw new Error('Unexpected token <')
  }
  it('identity 404 + /health {ok:true} is reachable', async () => {
    expect(await probeServerReachability([LAN], answer({ status: 404, json: html }, { status: 200, json: async () => ({ ok: true }) }))).toBe('reachable')
  })
  it('identity 404 + /health HTML is unreachable', async () => {
    expect(await probeServerReachability([LAN], answer({ status: 404, json: html }, { status: 200, json: html }))).toBe('unreachable')
  })
  it('identity as HTML (a web app fallback) + /health {ok:true} is reachable', async () => {
    expect(await probeServerReachability([LAN], answer({ status: 200, json: html }, { status: 200, json: async () => ({ ok: true }) }))).toBe('reachable')
  })
  it('/health must be strictly {ok:true}: ok:false or extra keys fail', async () => {
    for (const body of [{ ok: false }, { ok: true, extra: 1 }, [], 'ok']) {
      expect(await probeServerReachability([LAN], answer({ status: 404, json: html }, { status: 200, json: async () => body }))).toBe('unreachable')
    }
  })
  it('a 200 JSON body that is not an identity never falls back', async () => {
    expect(await probeServerReachability([LAN], answer({ status: 200, json: async () => ({ ok: true }) }, { status: 200, json: async () => ({ ok: true }) }))).toBe('unreachable')
  })
})

describe('parseHubIdentity', () => {
  it('accepts nulls (a dev workspace) and strings, refuses anything else', () => {
    expect(parseHubIdentity({ productVersion: null, serverVersion: null })).toEqual({ productVersion: null, serverVersion: null })
    expect(parseHubIdentity({})).toBeNull()
    expect(parseHubIdentity({ ok: true })).toBeNull()
    expect(parseHubIdentity({ productVersion: 1, serverVersion: null })).toBeNull()
    expect(parseHubIdentity(null)).toBeNull()
    expect(parseHubIdentity('hub')).toBeNull()
  })
})
