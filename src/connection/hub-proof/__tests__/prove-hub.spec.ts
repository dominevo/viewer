import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CHECK_TIME_LIMIT_MS } from '../check.js'
import type { Es256Verifier } from '../es256.js'
import { createHubNonces, HUB_NONCE_LIFE_MS } from '../nonce.js'
import { proveHub, type HubProofResult, type ProveHubDeps } from '../prove-hub.js'
import type { HubProofFetch, HubProofResponse } from '../request.js'
import type { HubProofVia } from '../wire.js'
import { createTestHub, nodeEs256 } from './node-es256.js'

const ORIGIN = 'http://192.168.10.20:4480'
const ADDRESS = 'HTTP://192.168.10.20:4480/viewer'
const NOW = 1_800_000_000_000
const hub = createTestHub()

const response = (url: string, body: string, status = 200, headers: Record<string, string> = {}): HubProofResponse => {
  const made = new Response(body, { status, headers })
  return { status, url, redirected: false, type: 'default', headers: made.headers, body: made.body }
}

/** A hub that signs what it is asked, or what `over` says instead. */
const hubFetch = (over: { origin?: string; nonce?: string; via?: HubProofVia } = {}): HubProofFetch => (url) => {
  const query = new URL(url).searchParams
  const signed = { origin: query.get('o') ?? '', nonce: query.get('n') ?? '', via: 'lan' as const, ts: NOW + 5, ...over }
  return Promise.resolve(response(url, JSON.stringify(hub.answer(signed))))
}

interface Options extends Partial<ProveHubDeps> {
  readonly key?: string
  readonly address?: string
}

function prove({ key = hub.publicKeySpki, address = ADDRESS, ...deps }: Options = {}): Promise<HubProofResult> {
  const nonces = createHubNonces({ randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)), monotonicNow: () => 0 })
  return proveHub(address, key, { fetch: hubFetch(), nonces, verify: nodeEs256, wallNow: () => NOW, ...deps })
}

const failed = (over: object): unknown => ({ proved: false, origin: ORIGIN, ...over })

describe('proveHub', () => {
  afterEach(() => { vi.useRealTimers() })

  it('says of which address it is the proof', async () => {
    expect(await prove()).toEqual({ proved: true, origin: ORIGIN, keyId: hub.keyId, via: 'lan', clockAheadMs: 5 })
  })

  it('gives each of two addresses asked at once its own result', async () => {
    const other = 'http://192.168.10.21:4480'
    const nonces = createHubNonces({ randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)), monotonicNow: () => 0 })
    const fetch: HubProofFetch = (url, init) => hubFetch(url.startsWith(other) ? { origin: ORIGIN } : {})(url, init)
    const results = await Promise.all([prove({ nonces, fetch }), prove({ nonces, fetch, address: other })])
    expect(results).toEqual([
      { proved: true, origin: ORIGIN, keyId: hub.keyId, via: 'lan', clockAheadMs: 5 },
      { proved: false, origin: other, kind: 'false', why: 'signature' },
    ])
    expect(nonces.waiting()).toBe(0)
  })

  it('asks nobody when it could not judge the answer', async () => {
    const fetch = vi.fn(hubFetch())
    expect(await prove({ fetch, verify: null })).toEqual(failed({ kind: 'cannot-check', why: 'no-verifier' }))
    expect(await prove({ fetch, key: 'AAAA' })).toEqual(failed({ kind: 'unusable-key' }))
    expect(await prove({ fetch, address: 'https://user@hub.local' })).toEqual({ proved: false, kind: 'address', why: 'user-info' })
    const nonces = createHubNonces({ randomBytes: () => new Uint8Array(0), monotonicNow: () => 0 })
    expect(await prove({ fetch, nonces })).toEqual(failed({ kind: 'cannot-check', why: 'no-random' }))
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each<[string, Options, object]>([
    ['another key signed', { key: createTestHub().publicKeySpki }, { kind: 'false', why: 'signature' }],
    ['another nonce was signed', { fetch: hubFetch({ nonce: 'other' }) }, { kind: 'false', why: 'signature' }],
    ['the way in does not fit', { fetch: hubFetch({ via: 'proxy' }) }, { kind: 'false', why: 'way-in', via: 'proxy', clockAheadMs: 5 }],
    ['the key cannot be used', { verify: () => Promise.resolve('unusable-key') }, { kind: 'unusable-key' }],
    ['the library fails', { verify: () => Promise.reject(new Error('broken')) }, { kind: 'cannot-check', why: 'failed' }],
    ['nothing answers', { fetch: () => Promise.reject(new Error('no')) }, { kind: 'unreachable', why: 'no-answer' }],
    ['a page answers', { fetch: (url) => Promise.resolve(response(url, '<html></html>')) }, { kind: 'no-proof', why: 'format' }],
    ['a redirect answers', { fetch: (url) => Promise.resolve(response(url, '', 302)) }, { kind: 'no-proof', why: 'redirect' }],
    ['no body comes', { fetch: (url) => Promise.resolve({ ...response(url, ''), body: null }) }, { kind: 'no-proof', why: 'no-body' }],
    ['too much comes', { fetch: (url) => Promise.resolve(response(url, 'x'.repeat(9_999))) }, { kind: 'no-proof', why: 'too-large' }],
    [
      'the hub refuses',
      { fetch: (url) => Promise.resolve(response(url, '{"v":1,"error":"rate-limited"}', 429, { 'retry-after': '9' })) },
      { kind: 'refused', status: 429, word: 'rate-limited', retryAfterSeconds: 9 },
    ],
  ])('says what is wrong when %s', async (_name, options, expected) => {
    expect(await prove(options)).toEqual(failed(expected))
  })

  it('is no verdict on the hub when the check takes too long', async () => {
    vi.useFakeTimers()
    const verify: Es256Verifier = () => new Promise(() => {})
    const result = prove({ verify })
    await vi.advanceTimersByTimeAsync(CHECK_TIME_LIMIT_MS)
    expect(await result).toEqual(failed({ kind: 'cannot-check', why: 'timeout' }))
  })

  it('takes an answer that comes back to a sleeping app too late as no answer', async () => {
    let time = 0
    const nonces = createHubNonces({ randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)), monotonicNow: () => time })
    const fetch: HubProofFetch = (url, init) => { time += HUB_NONCE_LIFE_MS; return hubFetch()(url, init) }
    expect(await prove({ nonces, fetch })).toEqual(failed({ kind: 'unreachable', why: 'timeout' }))
  })
})

describe('the dependencies of the app', () => {
  afterEach(() => {
    vi.doUnmock('expo/fetch')
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('ask with the fetch of expo, not with the global one', async () => {
    const expoFetch = vi.fn(() => Promise.reject(new Error('expo')))
    const globalFetch = vi.fn()
    vi.doMock('expo/fetch', () => ({ fetch: expoFetch }))
    vi.stubGlobal('fetch', globalFetch)
    const { appProveHubDeps } = await import('../app-deps.js')
    const init = { method: 'GET', credentials: 'omit', redirect: 'manual', headers: {}, signal: new AbortController().signal } as const
    await expect(appProveHubDeps.fetch(ORIGIN, init)).rejects.toThrow('expo')
    expect(expoFetch.mock.calls).toEqual([[ORIGIN, init]])
    expect(globalFetch).not.toHaveBeenCalled()
  })
})

it('is the only way in: nothing outside this folder takes one half of it', () => {
  const src = fileURLToPath(new URL('../../../', import.meta.url))
  const imports = readdirSync(src, { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.tsx?$/.test(file) && !file.startsWith(join('connection', 'hub-proof')))
    .flatMap((file) =>
      [...readFileSync(join(src, file), 'utf8').matchAll(/['"][^'"\n]*\/hub-proof\/([^'"\n]+)['"]/g)]
        .map(([, target]) => `${relative(src, join(src, file))}: ${target}`))
  expect(imports.filter((line) => !/: (prove-hub|app-deps)(\.js)?$/.test(line))).toEqual([])
})
