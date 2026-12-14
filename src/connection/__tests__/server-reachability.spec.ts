import { describe, expect, it } from 'vitest'

import type { CandidateProbeDeps } from '../candidate-probe.js'
import { probeServerReachability, SERVER_REACH_TIMEOUT_MS } from '../server-reachability.js'

const LAN = 'http://192.0.2.9:4480'
const PUBLIC = 'https://hub.example.com'

function deps(up: readonly string[], seen: { url: string; init: object }[] = []): CandidateProbeDeps {
  return {
    now: () => 0,
    fetchImpl: async (url, init) => {
      seen.push({ url, init })
      if (up.some((u) => url.startsWith(u))) return { status: 200 }
      throw new Error('Network request failed')
    },
  }
}

describe('probeServerReachability (planning#1223)', () => {
  it('one saved address answering is reachable, whichever it is', async () => {
    expect(await probeServerReachability([LAN, PUBLIC], deps([PUBLIC]))).toBe('reachable')
  })

  it('every address failing is unreachable', async () => {
    expect(await probeServerReachability([LAN, PUBLIC], deps([]))).toBe('unreachable')
  })

  it('no address at all is unreachable, with nothing probed', async () => {
    const seen: { url: string; init: object }[] = []
    expect(await probeServerReachability([], deps([], seen))).toBe('unreachable')
    expect(seen).toEqual([])
  })

  it('asks the auth-free /health only: no authorization, no tRPC path', async () => {
    const seen: { url: string; init: object }[] = []
    await probeServerReachability([LAN, PUBLIC], deps([LAN], seen))
    expect(seen.length).toBeGreaterThan(0)
    for (const { url, init } of seen) {
      expect(url.endsWith('/health')).toBe(true)
      expect(url).not.toContain('trpc')
      expect(Object.keys(init)).toEqual(['signal'])
    }
  })

  it('is bounded at 1.5 s, like the discovery pick', () => {
    expect(SERVER_REACH_TIMEOUT_MS).toBe(1500)
  })

  it('an answer in the future is not an answer yet: the caller holds `unknown` until the promise settles', async () => {
    let release: (v: { status: number }) => void = () => undefined
    const slow: CandidateProbeDeps = { now: () => 0, fetchImpl: () => new Promise((resolve) => (release = resolve)) }
    let settled: string | null = null
    const pending = probeServerReachability([LAN], slow).then((r) => (settled = r))
    await Promise.resolve()
    expect(settled).toBeNull()
    release({ status: 200 })
    await pending
    expect(settled).toBe('reachable')
  })
})
