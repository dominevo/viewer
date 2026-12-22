import { describe, expect, it, vi } from 'vitest'
import {
  createPairingEvents,
  hubAddresses,
  parseCreatedPairing,
  parsePairingEvent,
  runWatchPairing,
  statusOfOutcome,
  type PairingDeps,
  type PairingEvent,
} from '../watch-pairing.js'

const refusal = (code: string): Error => Object.assign(new Error('refused'), { data: { i18n: { code } } })

function deps(overrides: Partial<PairingDeps> = {}): PairingDeps {
  return {
    hubs: () => ['https://hub.example.test'],
    hubKey: 'hub-b',
    identity: async () => ({ deviceId: 7, installationId: 'phone-inst' }),
    create: vi.fn(async () => ({ pairingId: 'p1', grant: 'dwp_secret', expiresAt: 2_000 })),
    cancel: vi.fn(async () => undefined),
    send: vi.fn(async () => true),
    awaitEvent: async (pairingId): Promise<PairingEvent> => ({ kind: 'result', pairingId, outcome: 'paired' }),
    now: () => 1_000,
    warn: vi.fn(),
    ...overrides,
  }
}

describe('runWatchPairing', () => {
  it('mints with the phone ids, hands the grant over and reports paired', async () => {
    const d = deps()
    expect(await runWatchPairing(d)).toEqual({ kind: 'paired' })
    expect(d.create).toHaveBeenCalledWith({ deviceId: 7, installationId: 'phone-inst' })
    expect(d.send).toHaveBeenCalledWith({ pairingId: 'p1', grant: 'dwp_secret', hubs: ['https://hub.example.test'], hubKey: 'hub-b' })
    expect(d.cancel).not.toHaveBeenCalled()
  })

  it('cancels the pairing when the grant cannot be sent', async () => {
    const d = deps({ send: vi.fn(async () => false) })
    expect(await runWatchPairing(d)).toEqual({ kind: 'failed', reason: 'no-watch' })
    expect(d.cancel).toHaveBeenCalledWith('p1')
  })

  it('cancels and names expiry when the watch never answers', async () => {
    const d = deps({ awaitEvent: async () => null })
    expect(await runWatchPairing(d)).toEqual({ kind: 'failed', reason: 'expired' })
    expect(d.cancel).toHaveBeenCalledWith('p1')
  })

  it('cancels when the queued transfer fails', async () => {
    const d = deps({ awaitEvent: async (pairingId) => ({ kind: 'undelivered', pairingId }) })
    expect(await runWatchPairing(d)).toEqual({ kind: 'failed', reason: 'undelivered' })
    expect(d.cancel).toHaveBeenCalledWith('p1')
  })

  it.each(['unreachable', 'failed', 'badRequest'])('cancels a live grant when the watch ends %s', async (outcome) => {
    const d = deps({ awaitEvent: async (pairingId): Promise<PairingEvent> => ({ kind: 'result', pairingId, outcome }) })
    expect((await runWatchPairing(d)).kind).toBe('failed')
    expect(d.cancel).toHaveBeenCalledWith('p1')
  })

  it('leaves a grant the hub called invalid alone: it is already spent', async () => {
    const d = deps({ awaitEvent: async (pairingId): Promise<PairingEvent> => ({ kind: 'result', pairingId, outcome: 'invalid' }) })
    expect(await runWatchPairing(d)).toEqual({ kind: 'failed', reason: 'expired' })
    expect(d.cancel).not.toHaveBeenCalled()
  })

  it('logs a send that throws, without the grant', async () => {
    const d = deps({ send: vi.fn(async () => Promise.reject(new Error('boom dwp_secret'))) })
    expect(await runWatchPairing(d)).toEqual({ kind: 'failed', reason: 'no-watch' })
    expect(d.warn).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(vi.mocked(d.warn).mock.calls)).not.toContain('dwp_secret')
  })

  it('maps the hub refusals to short reasons and never sends', async () => {
    for (const [code, reason] of [
      ['personal-device.not-a-session', 'not-a-session'],
      ['personal-device.too-many-pairings', 'too-many'],
      ['personal-device.not-found', 'not-registered'],
      ['personal-device.not-a-phone', 'not-registered'],
      ['personal-device.something-else', 'failed'],
    ] as const) {
      const d = deps({ create: vi.fn(async () => Promise.reject(refusal(code))) })
      expect(await runWatchPairing(d)).toEqual({ kind: 'failed', reason })
      expect(d.send).not.toHaveBeenCalled()
    }
  })

  it('needs a hub address and a registered phone before it mints anything', async () => {
    const none = deps({ hubs: () => [] })
    expect(await runWatchPairing(none)).toEqual({ kind: 'failed', reason: 'no-hub' })
    const unregistered = deps({ identity: async () => null })
    expect(await runWatchPairing(unregistered)).toEqual({ kind: 'failed', reason: 'not-registered' })
    expect(unregistered.create).not.toHaveBeenCalled()
  })

  it('never writes the grant to the log', async () => {
    const d = deps({ create: vi.fn(async () => Promise.reject(refusal('personal-device.too-many-pairings'))) })
    await runWatchPairing(d)
    expect(JSON.stringify(vi.mocked(d.warn).mock.calls)).not.toContain('dwp_')
  })
})

describe('the watch outcome and the wire', () => {
  it('reads the outcome names', () => {
    expect(statusOfOutcome('paired')).toEqual({ kind: 'paired' })
    expect(statusOfOutcome('invalid')).toEqual({ kind: 'failed', reason: 'expired' })
    expect(statusOfOutcome('unreachable')).toEqual({ kind: 'failed', reason: 'unreachable' })
    expect(statusOfOutcome('badRequest')).toEqual({ kind: 'failed', reason: 'failed' })
  })

  it('parses only a pairing event', () => {
    expect(parsePairingEvent({ kind: 'watch-pair-result', pairingId: 'p', outcome: 'paired' })).toEqual({ kind: 'result', pairingId: 'p', outcome: 'paired' })
    expect(parsePairingEvent({ kind: 'watch-pair-undelivered', pairingId: 'p' })).toEqual({ kind: 'undelivered', pairingId: 'p' })
    expect(parsePairingEvent({ id: 'long-poll', title: 'x', status: 'pass', metrics: [] })).toBeNull()
    expect(parsePairingEvent({ kind: 'watch-pair-result', pairingId: '', outcome: 'paired' })).toBeNull()
    expect(parsePairingEvent('x')).toBeNull()
  })

  it('checks the hub answer', () => {
    expect(parseCreatedPairing({ pairingId: 'a', grant: 'dwp_x', expiresAt: 5 })).toEqual({ pairingId: 'a', grant: 'dwp_x', expiresAt: 5 })
    expect(parseCreatedPairing({ pairingId: 'a', grant: '', expiresAt: 5 })).toBeNull()
    expect(parseCreatedPairing(null)).toBeNull()
  })

  it('keeps distinct http(s) origins, connected first, at most four', () => {
    expect(hubAddresses(['https://a.example.test/x', null, 'ftp://b', 'https://a.example.test', 'http://10.0.0.2:80/p'])).toEqual(['https://a.example.test', 'http://10.0.0.2'])
    expect(hubAddresses(['https://1.test', 'https://2.test', 'https://3.test', 'https://4.test', 'https://5.test'])).toHaveLength(4)
  })
})

describe('createPairingEvents', () => {
  it('hands a word that came early to the later wait', async () => {
    const events = createPairingEvents(() => 0)
    events.push({ kind: 'result', pairingId: 'p', outcome: 'paired' })
    expect(await events.wait('p', 1_000)).toEqual({ kind: 'result', pairingId: 'p', outcome: 'paired' })
  })

  it('forgets words nobody waits for, oldest first', async () => {
    const events = createPairingEvents(() => 0)
    for (const id of ['a', 'b', 'c', 'd', 'e']) events.push({ kind: 'undelivered', pairingId: id })
    expect(await events.wait('a', 0)).toBeNull()
    expect(await events.wait('e', 0)).toEqual({ kind: 'undelivered', pairingId: 'e' })
  })

  it('resolves a waiting call and times out with null', async () => {
    vi.useFakeTimers()
    try {
      const events = createPairingEvents(() => 0)
      const waiting = events.wait('p', 1_000)
      events.push({ kind: 'undelivered', pairingId: 'p' })
      expect(await waiting).toEqual({ kind: 'undelivered', pairingId: 'p' })
      const late = events.wait('q', 500)
      vi.advanceTimersByTime(500)
      expect(await late).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})
