import { afterEach, describe, expect, it, vi } from 'vitest'
import { base64UrlToBytes } from '../base64url-decode.js'
import { CHECK_TIME_LIMIT_MS, checkHubProof, MAX_PROOF_LENGTH, type HubProofVerdict } from '../check.js'
import { parseP256PublicKey, type Es256Verifier, type P256PublicKey } from '../es256.js'
import { hubOrigin } from '../origin.js'
import type { HubProofVia } from '../wire.js'
import { createTestHub, nodeEs256, type TestHub } from './node-es256.js'
import { readHubProofVectors } from './shared-vectors.js'

const ORIGIN = 'http://192.168.10.20:4480'
const NONCE = 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8'
const NOW = 1_800_000_000_000

const keyOf = (spki: string): P256PublicKey => {
  const key = parseP256PublicKey(spki)
  if (key === null) throw new Error('not a P-256 key')
  return key
}

interface CheckOptions {
  readonly origin?: string
  readonly key?: P256PublicKey
  readonly awaited?: boolean
  readonly verify?: Es256Verifier
}

const hub = createTestHub()

function check(body: string, options: CheckOptions = {}): Promise<HubProofVerdict> {
  return checkHubProof(
    { asked: { origin: options.origin ?? ORIGIN, nonce: NONCE }, key: options.key ?? keyOf(hub.publicKeySpki), body },
    { takeNonce: () => options.awaited ?? true, verify: options.verify ?? nodeEs256, wallNow: () => NOW },
  )
}

const signed = (from: TestHub, over: { origin?: string; nonce?: string; via?: HubProofVia; ts?: number } = {}): Record<string, unknown> =>
  from.answer({ origin: over.origin ?? ORIGIN, nonce: over.nonce ?? NONCE, via: over.via ?? 'lan', ts: over.ts ?? NOW })

describe('checkHubProof', () => {
  it('accepts a proof of the kept key for the origin and the nonce we sent', async () => {
    expect(await check(JSON.stringify(signed(hub)))).toEqual({ ok: true, keyId: hub.keyId, via: 'lan', clockAheadMs: 0 })
  })

  it.each([
    ['another origin', { origin: 'http://192.168.10.21:4480' }],
    ['another nonce', { nonce: `B${NONCE.slice(1)}` }],
  ])('refuses a signature over %s', async (_name, over) => {
    expect(await check(JSON.stringify(signed(hub, over)))).toEqual({ ok: false, reason: 'signature' })
  })

  it('refuses the proof of another hub', async () => {
    expect(await check(JSON.stringify(signed(createTestHub())))).toEqual({ ok: false, reason: 'signature' })
  })

  it.each([
    ['keyId', '0123456789abcdef'],
    ['ts', NOW + 1],
    ['via', 'vpn'],
  ])('refuses a %s that was not signed', async (field, value) => {
    expect(await check(JSON.stringify({ ...signed(hub), [field]: value }))).toEqual({ ok: false, reason: 'signature' })
  })

  it('never refuses for the clock of the hub, and says how far it is', async () => {
    for (const ts of [1, NOW - 86_400_000, NOW + 400 * 86_400_000]) {
      expect(await check(JSON.stringify(signed(hub, { ts })))).toEqual({ ok: true, keyId: hub.keyId, via: 'lan', clockAheadMs: ts - NOW })
    }
  })

  it('asks for the nonce once, before anything else, and refuses when nobody waits for it', async () => {
    const verify = vi.fn(nodeEs256)
    expect(await check(JSON.stringify(signed(hub)), { awaited: false, verify })).toEqual({ ok: false, reason: 'nonce' })
    expect(verify).not.toHaveBeenCalled()
    const takeNonce = vi.fn(() => true)
    const input = { asked: { origin: ORIGIN, nonce: NONCE }, key: keyOf(hub.publicKeySpki), body: 'no proof' }
    await checkHubProof(input, { takeNonce, verify, wallNow: () => NOW })
    expect(takeNonce.mock.calls).toEqual([[NONCE]])
  })

  it.each<[string, (proof: Record<string, unknown>) => unknown]>([
    ['another version', (p) => ({ ...p, v: 2 })],
    ['a version in a string', (p) => ({ ...p, v: '1' })],
    ['another algorithm', (p) => ({ ...p, alg: 'none' })],
    ['an algorithm in lower case', (p) => ({ ...p, alg: 'es256' })],
    ['an unknown way in', (p) => ({ ...p, via: 'LAN' })],
    ['a time in a string', (p) => ({ ...p, ts: String(NOW) })],
    ['a time with a fraction', (p) => ({ ...p, ts: NOW + 0.5 })],
    ['a time before 1970', (p) => ({ ...p, ts: -1 })],
    ['a time of zero', (p) => ({ ...p, ts: 0 })],
    ['a time beyond the whole numbers a double holds', (p) => ({ ...p, ts: Number.MAX_SAFE_INTEGER + 1 })],
    ['a huge time', (p) => ({ ...p, ts: 1e300 })],
    ['no time', ({ ts: _dropped, ...p }) => p],
    ['a time that is null', (p) => ({ ...p, ts: null })],
    ['its own key id in upper case', (p) => ({ ...p, keyId: 'ABCDEF' + String(p.keyId).slice(6) })],
    ['no key id', ({ keyId: _dropped, ...p }) => p],
    ['a key id in upper case', (p) => ({ ...p, keyId: 'ABCDEF0123456789' })],
    ['a signature with padding', (p) => ({ ...p, sig: `${String(p.sig)}==` })],
    ['a short signature', (p) => ({ ...p, sig: String(p.sig).slice(1) })],
    ['a list', (p) => [p]],
    ['null', () => null],
  ])('refuses %s before it verifies', async (_name, change) => {
    const verify = vi.fn(nodeEs256)
    expect(await check(JSON.stringify(change(signed(hub))), { verify })).toEqual({ ok: false, reason: 'format' })
    expect(verify).not.toHaveBeenCalled()
  })

  it('refuses what is no JSON, and what is too long, without reading it', async () => {
    expect(await check('<html></html>')).toEqual({ ok: false, reason: 'format' })
    const parse = vi.spyOn(JSON, 'parse')
    const long = `${JSON.stringify(signed(hub))}${' '.repeat(MAX_PROOF_LENGTH)}`
    expect(await check(long)).toEqual({ ok: false, reason: 'format' })
    expect(parse).not.toHaveBeenCalled()
    parse.mockRestore()
  })

  it('takes the last of two fields with one name, for the signature and for what it says', async () => {
    const proof = JSON.stringify(signed(hub))
    const before = (field: string): string => proof.replace('{', `{${field},`)
    const after = (field: string): string => proof.replace(/}$/, `,${field}}`)
    const good = { ok: true, keyId: hub.keyId, via: 'lan', clockAheadMs: 0 }
    for (const field of ['"keyId":"0123456789abcdef"', '"via":"vpn"', '"ts":1']) {
      expect(await check(before(field)), field).toEqual(good)
      expect(await check(after(field)), field).toEqual({ ok: false, reason: 'signature' })
    }
  })

  it('reads no field it does not know, and hands none on', async () => {
    const more = { ...signed(hub), origin: 'http://192.168.10.21:4480', nonce: 'other', ok: false, error: 'not-ready' }
    expect(await check(JSON.stringify(more))).toEqual({ ok: true, keyId: hub.keyId, via: 'lan', clockAheadMs: 0 })
  })

  it('tells a verifier that failed, and a key it cannot use, from a signature that is wrong', async () => {
    const failed = { ok: false, reason: 'cannot-check', why: 'failed' }
    const verify: Es256Verifier = () => Promise.reject(new Error('broken'))
    expect(await check(JSON.stringify(signed(hub)), { verify })).toEqual(failed)
    const throwing: Es256Verifier = () => { throw new Error('at once') }
    expect(await check(JSON.stringify(signed(hub)), { verify: throwing })).toEqual(failed)
    const unusable: Es256Verifier = () => Promise.resolve('unusable-key')
    expect(await check(JSON.stringify(signed(hub)), { verify: unusable })).toEqual({ ok: false, reason: 'unusable-key' })
  })

  describe('the time limit', () => {
    afterEach(() => { vi.useRealTimers() })

    it.each<[string, Es256Verifier]>([
      ['never answers', () => new Promise(() => {})],
      ['says valid too late', () => new Promise((resolve) => { setTimeout(() => { resolve('valid') }, CHECK_TIME_LIMIT_MS + 1) })],
      ['says invalid too late', () => new Promise((resolve) => { setTimeout(() => { resolve('invalid') }, CHECK_TIME_LIMIT_MS + 1) })],
      ['fails too late', () => new Promise((_resolve, reject) => { setTimeout(() => { reject(new Error('late')) }, CHECK_TIME_LIMIT_MS + 1) })],
    ])('cannot check with a verifier that %s', async (_name, verify) => {
      vi.useFakeTimers()
      const settled = vi.fn()
      const verdict = check(JSON.stringify(signed(hub)), { verify })
      void verdict.then(settled)
      await vi.advanceTimersByTimeAsync(CHECK_TIME_LIMIT_MS - 1)
      expect(settled).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(2)
      expect(settled.mock.calls).toEqual([[{ ok: false, reason: 'cannot-check', why: 'timeout' }]])
    })

    it('leaves no timer behind', async () => {
      vi.useFakeTimers()
      await check(JSON.stringify(signed(hub)))
      await check(JSON.stringify(signed(hub)), { verify: () => Promise.reject(new Error('no')) })
      expect(vi.getTimerCount()).toBe(0)
    })
  })

  const HOME = ['lan']
  const MESH = ['lan', 'vpn']
  const ANY = ['lan', 'vpn', 'proxy', 'other']
  it.each<[string, readonly string[]]>([
    ['http://10.1.2.3', HOME],
    ['https://172.16.0.1', HOME],
    ['https://172.31.255.1:4443', HOME],
    ['https://192.168.1.2', HOME],
    ['http://127.0.0.1:4480', HOME],
    ['https://169.254.1.1', HOME],
    ['https://hub', HOME],
    ['https://hub.local', HOME],
    ['https://hub.local.', HOME],
    ['https://hub.lan', HOME],
    ['https://hub.home.arpa', HOME],
    ['https://hub.internal', HOME],
    ['https://hub.localdomain', HOME],
    ['https://[::1]', HOME],
    ['https://[fd00:1234::20]:4443', HOME],
    ['https://[fe80::1]', HOME],
    ['http://hub.example.com', HOME],
    ['http://203.0.113.20:4480', HOME],
    ['http://[2001:db8::1]', HOME],
    ['http://100.64.0.1', MESH],
    ['https://100.127.255.254', MESH],
    ['https://[fd7a:115c:a1e0::1]', MESH],
    ['http://hub.tail1234.ts.net:4480', MESH],
    ['https://hub.tail1234.ts.net', ANY],
    ['https://hub.example.com', ANY],
    ['https://hub.example.local.example.com', ANY],
    ['https://172.32.0.1', ANY],
    ['https://100.128.0.1', ANY],
    ['https://100.63.0.1', ANY],
    ['https://203.0.113.20', ANY],
    ['https://[2001:db8::1]', ANY],
  ])('accepts at %s only the ways in %j', async (origin, fitting) => {
    for (const via of ['lan', 'vpn', 'proxy', 'other'] as const) {
      const verdict = await check(JSON.stringify(signed(hub, { origin, via })), { origin })
      expect(verdict, via).toEqual(
        fitting.includes(via)
          ? { ok: true, keyId: hub.keyId, via, clockAheadMs: 0 }
          : { ok: false, reason: 'way-in', via, clockAheadMs: 0 },
      )
    }
  })

  it('has no way in for an origin that is not in its one spelling', async () => {
    for (const origin of ['HTTPS://hub.example.com', 'https://hub.example.com/', 'https://hub.example.com:443', '']) {
      expect(await check(JSON.stringify(signed(hub, { origin })), { origin })).toEqual({ ok: false, reason: 'origin' })
    }
  })
})

const vectors = readHubProofVectors()

describe.skipIf(vectors === null)('the shared vectors', () => {
  it.each(vectors?.proofs ?? [])('$name', async ({ key, asked, answer, verifies, accept }) => {
    const spki = vectors?.publicKeys[key]?.publicKeySpki ?? ''
    if (parseP256PublicKey(spki) === null) {
      // A key this app does not even keep (its point is compressed): there is nothing to check a proof with.
      expect([verifies, accept, base64UrlToBytes(spki)?.length]).toEqual([false, false, 59])
      return
    }
    const verdict = await checkHubProof(
      { asked, key: keyOf(spki), body: JSON.stringify(answer) },
      { takeNonce: (nonce) => nonce === asked.nonce, verify: nodeEs256, wallNow: () => NOW },
    )
    expect(verdict.ok).toBe(accept)
    if (!verdict.ok) expect(verdict.reason === 'way-in').toBe(verifies)
  })

  it('spells the accepted origins as they are, and no refused one', () => {
    for (const origin of vectors?.origins.accepted ?? []) expect(hubOrigin(origin)).toEqual({ ok: true, origin })
    for (const origin of vectors?.origins.refused ?? []) expect(hubOrigin(origin), origin).not.toEqual({ ok: true, origin })
  })
})
