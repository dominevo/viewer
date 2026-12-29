import { createServer, type RequestListener } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHubNonces, HUB_NONCE_LIFE_MS, type HubNonces } from '../nonce.js'
import {
  askHubForProof, MAX_PROOF_BYTES, MAX_RETRY_AFTER_SECONDS, PROOF_TIME_LIMIT_MS,
  type HubProofFetch, type HubProofRequestInit, type HubProofResponse,
} from '../request.js'

const NONCE = 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8'
const PROOF_URL = `http://hub.local:4480/api/hub-proof?n=${NONCE}&o=http%3A%2F%2Fhub.local%3A4480`
const ASKED = { origin: 'http://hub.local:4480', nonce: NONCE }

/** A `fetch` of the standard fits the port as it is. */
const systemFetch: HubProofFetch = fetch

const createNonces = (): HubNonces =>
  createHubNonces({ randomBytes: (length) => Uint8Array.from({ length }, (_, i) => i), monotonicNow: () => 0 })

interface Answer {
  readonly status?: number
  readonly url?: string
  readonly redirected?: boolean
  readonly type?: string
  readonly body?: string
  readonly headers?: Record<string, string>
}

/** A `Response` has no URL of its own, so the parts that matter are given by hand. */
function answer({ status = 200, url = PROOF_URL, redirected = false, type = 'default', body = '{}', headers }: Answer): HubProofResponse {
  const response = new Response(body, { status, headers })
  return { status, url, redirected, type, headers: response.headers, body: response.body }
}

const refused = (status: number, over: { word?: string; retryAfterSeconds?: number } = {}): unknown =>
  ({ answered: false, reason: 'refused', status, word: null, retryAfterSeconds: null, ...over })

const ask = (fetch: HubProofFetch, nonces: HubNonces = createNonces(), address = 'HTTP://Hub.local:4480/viewer'): ReturnType<typeof askHubForProof> =>
  askHubForProof(address, { fetch, nonces })

describe('askHubForProof', () => {
  it('asks the origin it dials, and hands back what it sent with the answer', async () => {
    const calls: { url: string; init: HubProofRequestInit }[] = []
    const nonces = createNonces()
    const result = await ask((url, init) => { calls.push({ url, init }); return Promise.resolve(answer({ body: '{"v":1}' })) }, nonces)
    expect(result).toEqual({ answered: true, asked: ASKED, body: '{"v":1}' })
    expect(calls.map((call) => call.url)).toEqual([PROOF_URL])
    expect(nonces.take(NONCE)).toBe(true)
  })

  it('carries nothing that says who asks, and follows no redirect', async () => {
    const fetch = vi.fn<HubProofFetch>(() => Promise.resolve(answer({})))
    await ask(fetch)
    expect(fetch.mock.calls[0]?.[1]).toEqual({
      method: 'GET',
      credentials: 'omit',
      redirect: 'manual',
      headers: { Accept: 'application/json' },
      signal: expect.any(AbortSignal),
    })
  })

  it('does not dial an address it cannot spell', async () => {
    const fetch = vi.fn<HubProofFetch>(() => Promise.resolve(answer({})))
    const nonces = createNonces()
    expect(await ask(fetch, nonces, 'https://user@hub.local')).toEqual({ answered: false, reason: 'address', why: 'user-info' })
    expect(fetch).not.toHaveBeenCalled()
    expect(nonces.waiting()).toBe(0)
  })

  it.each<[string, Answer]>([
    ['that says so', { redirected: true }],
    ['that shows only in the origin of the answer', { url: PROOF_URL.replace('hub.local:4480/', 'other.local:4480/') }],
    ['that shows only in the scheme', { url: PROOF_URL.replace('http://', 'https://') }],
    ['that shows only in the path', { url: PROOF_URL.replace('/api/hub-proof', '/api/other') }],
    ['that cannot be ruled out', { url: '' }],
    ['that the engine hides', { type: 'opaqueredirect' }],
  ])('refuses an answer after a redirect %s', async (_name, given) => {
    const nonces = createNonces()
    expect(await ask(() => Promise.resolve(answer({ ...given, status: 200 })), nonces)).toEqual({ answered: false, reason: 'redirect' })
    expect(nonces.waiting()).toBe(0)
  })

  it.each([300, 301, 302, 303, 304, 307, 308])('calls %i a redirect, whoever it names', async (status) => {
    const response = { ...answer({}), status, headers: new Headers({ location: PROOF_URL }) }
    expect(await ask(() => Promise.resolve(response))).toEqual({ answered: false, reason: 'redirect' })
  })

  it('calls an answer without a status a redirect: a browser shows no more of one', async () => {
    const response = { ...answer({}), status: 0, body: null }
    expect(await ask(() => Promise.resolve(response))).toEqual({ answered: false, reason: 'redirect' })
  })

  it.each([
    [400, 'not-my-address'],
    [403, 'wrong-way-in'],
    [429, 'rate-limited'],
    [503, 'not-ready'],
    [503, 'identity-unavailable'],
  ])('gives the word of a refusal: %i %s', async (status, word) => {
    const nonces = createNonces()
    const result = await ask(() => Promise.resolve(answer({ status, body: JSON.stringify({ v: 1, error: word }) })), nonces)
    expect(result).toEqual(refused(status, { word }))
    expect(nonces.waiting()).toBe(0)
  })

  it.each([
    [201, '{"v":1}'],
    [404, '<html></html>'],
    [404, ''],
    [403, '{"v":1,"error":"something-new"}'],
    [403, '{"v":2,"error":"wrong-way-in"}'],
    [500, 'x'.repeat(MAX_PROOF_BYTES + 1)],
  ])('refuses %i without a word it knows', async (status, body) => {
    expect(await ask(() => Promise.resolve(answer({ status, body })))).toEqual(refused(status))
  })

  it.each<[string, number | null]>([
    ['7', 7],
    ['0', 1],
    [String(MAX_RETRY_AFTER_SECONDS), MAX_RETRY_AFTER_SECONDS],
    [String(MAX_RETRY_AFTER_SECONDS + 1), MAX_RETRY_AFTER_SECONDS],
    ['9'.repeat(400), MAX_RETRY_AFTER_SECONDS],
    ['', null],
    ['-5', null],
    ['1.5', null],
    ['1e3', null],
    ['0x10', null],
    ['7, 9', null],
    ['Wed, 21 Oct 2026 07:28:00 GMT', null],
  ])('reads Retry-After %j of a 429 as %j seconds', async (value, retryAfterSeconds) => {
    const given = { body: '{"v":1,"error":"rate-limited"}', headers: { 'retry-after': value } }
    expect(await ask(() => Promise.resolve(answer({ ...given, status: 429 })))).toEqual(
      { answered: false, reason: 'refused', status: 429, word: 'rate-limited', retryAfterSeconds },
    )
    expect(await ask(() => Promise.resolve(answer({ ...given, status: 503 })))).toMatchObject({ retryAfterSeconds: null })
  })

  it('takes a body of the limit and refuses one byte more', async () => {
    const full = 'x'.repeat(MAX_PROOF_BYTES)
    expect(await ask(() => Promise.resolve(answer({ body: full })))).toEqual({ answered: true, asked: ASKED, body: full })
    expect(await ask(() => Promise.resolve(answer({ body: `${full}x` })))).toEqual({ answered: false, reason: 'too-large' })
  })

  it.each([null, undefined])('refuses an answer whose body is %s, and never asks for its text', async (body) => {
    const text = vi.fn(() => Promise.resolve('{}'))
    const nonces = createNonces()
    expect(await ask(() => Promise.resolve({ ...answer({}), body, text }), nonces)).toEqual({ answered: false, reason: 'no-body' })
    expect(await ask(() => Promise.resolve({ ...answer({}), status: 403, body, text }))).toEqual(refused(403))
    expect(text).not.toHaveBeenCalled()
    expect(nonces.waiting()).toBe(0)
  })

  it('stops reading at the limit', async () => {
    let sent = 0
    const cancel = vi.fn()
    const body = new ReadableStream<Uint8Array>({
      pull: (controller) => { sent += 1; controller.enqueue(new Uint8Array(1_024)) },
      cancel,
    })
    expect(await ask(() => Promise.resolve({ ...answer({}), body }))).toEqual({ answered: false, reason: 'too-large' })
    expect(sent).toBeLessThan(6)
    expect(cancel).toHaveBeenCalledOnce()
  })

  it('does not read a body that announces more than the limit', async () => {
    const pull = vi.fn()
    const body = new ReadableStream<Uint8Array>({ pull }, { highWaterMark: 0 })
    const response = { ...answer({ headers: { 'content-length': String(MAX_PROOF_BYTES + 1) } }), body }
    expect(await ask(() => Promise.resolve(response))).toEqual({ answered: false, reason: 'too-large' })
    expect(pull).not.toHaveBeenCalled()
  })

  it('says in a short word why nothing came, and nothing of what the platform wrote', async () => {
    const nonces = createNonces()
    const platform = new TypeError('Failed to connect to hub.local/192.168.10.20:4480')
    expect(await ask(() => Promise.reject(platform), nonces)).toEqual({ answered: false, reason: 'unreachable', why: 'no-answer' })
    expect(nonces.waiting()).toBe(0)
    expect(await ask(() => { throw platform })).toEqual({ answered: false, reason: 'unreachable', why: 'no-answer' })
    const body = new ReadableStream<Uint8Array>({ pull: (controller) => { controller.error(platform) } })
    expect(await ask(() => Promise.resolve({ ...answer({}), body }))).toEqual({ answered: false, reason: 'unreachable', why: 'cut-off' })
  })

  it('sends nothing when the random source fails', async () => {
    const fetch = vi.fn<HubProofFetch>(() => Promise.resolve(answer({})))
    const nonces = createHubNonces({ randomBytes: () => new Uint8Array(0), monotonicNow: () => 0 })
    expect(await ask(fetch, nonces)).toEqual({ answered: false, reason: 'no-random' })
    expect(fetch).not.toHaveBeenCalled()
  })

  describe('the end of the request', () => {
    it.each<[string, () => Promise<HubProofResponse>, string]>([
      ['a good answer', () => Promise.resolve(answer({})), 'answered'],
      ['a refusal', () => Promise.resolve(answer({ status: 403 })), 'refused'],
      ['a redirect', () => Promise.resolve(answer({ status: 302 })), 'redirect'],
      ['an answer of another address', () => Promise.resolve(answer({ url: 'http://other.local/' })), 'redirect'],
      ['an answer that is too large', () => Promise.resolve(answer({ body: 'x'.repeat(MAX_PROOF_BYTES + 1) })), 'too-large'],
      ['an answer that announces too much', () => Promise.resolve(answer({ headers: { 'content-length': '9999' } })), 'too-large'],
      ['an answer without a body', () => Promise.resolve({ ...answer({}), body: null }), 'no-body'],
      ['a failure', () => Promise.reject(new Error('no')), 'unreachable'],
    ])('aborts after %s, once it is known', async (_name, respond, expected) => {
      const signals: AbortSignal[] = []
      const result = await ask((_url, { signal }) => {
        signals.push(signal)
        expect(signal.aborted).toBe(false)
        return respond()
      })
      expect(result.answered ? 'answered' : result.reason).toBe(expected)
      expect(signals.map((signal) => signal.aborted)).toEqual([true])
    })

    it('does not lose a good answer to the abort that follows it', async () => {
      const nonces = createNonces()
      const onAbort = vi.fn()
      const result = await ask((_url, { signal }) => {
        let isSent = false
        const body = new ReadableStream<Uint8Array>({
          start: (controller) => {
            signal.addEventListener('abort', () => { onAbort(); controller.error(new Error('Aborted')) })
          },
          pull: (controller) => {
            if (isSent) controller.close()
            else controller.enqueue(new TextEncoder().encode('{"v":1}'))
            isSent = true
          },
        })
        return Promise.resolve({ ...answer({}), body })
      }, nonces)
      expect(onAbort).toHaveBeenCalledOnce()
      expect(result).toEqual({ answered: true, asked: ASKED, body: '{"v":1}' })
      expect(nonces.take(NONCE)).toBe(true)
    })
  })

  describe('against a server, with the fetch of Node', () => {
    const serve = async (listener: RequestListener, run: (origin: string) => Promise<void>): Promise<void> => {
      const server = createServer(listener)
      await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve) })
      const address: AddressInfo | string | null = server.address()
      if (address === null || typeof address === 'string') throw new Error('no port')
      try {
        await run(`http://127.0.0.1:${address.port}`)
      } finally {
        server.closeAllConnections()
        await new Promise((resolve) => { server.close(resolve) })
      }
    }

    it('does not follow a redirect, and calls it one', async () => {
      const paths: string[] = []
      await serve((request, response) => {
        paths.push(request.url?.split('?')[0] ?? '')
        response.writeHead(302, { location: '/login' }).end()
      }, async (origin) => {
        expect(await ask(systemFetch, createNonces(), origin)).toEqual({ answered: false, reason: 'redirect' })
      })
      expect(paths).toEqual(['/api/hub-proof'])
    })

    it('ends the transfer of an answer it does not read', async () => {
      const closed = vi.fn()
      await serve((_request, response) => {
        response.on('close', closed)
        response.writeHead(302, { location: '/login' }).write('x')
      }, async (origin) => {
        expect(await ask(systemFetch, createNonces(), origin)).toEqual({ answered: false, reason: 'redirect' })
        await vi.waitFor(() => { expect(closed).toHaveBeenCalledOnce() })
      })
    })

    it('calls a port nobody listens on unreachable', async () => {
      let free = ''
      await serve(() => undefined, (origin) => { free = origin; return Promise.resolve() })
      expect(await ask(systemFetch, createNonces(), free)).toEqual({ answered: false, reason: 'unreachable', why: 'no-answer' })
    })
  })

  describe('the time limit', () => {
    beforeEach(() => { vi.useFakeTimers() })
    afterEach(() => { vi.useRealTimers() })

    it('is shorter than the life of a nonce', () => {
      expect(PROOF_TIME_LIMIT_MS).toBeLessThan(HUB_NONCE_LIFE_MS)
    })

    it('ends a request that hangs, also when the engine does not listen to the signal', async () => {
      const signals: AbortSignal[] = []
      const nonces = createNonces()
      const result = ask((_url, { signal }) => { signals.push(signal); return new Promise(() => {}) }, nonces)
      await vi.advanceTimersByTimeAsync(PROOF_TIME_LIMIT_MS)
      expect(await result).toEqual({ answered: false, reason: 'timeout' })
      expect(signals.map((signal) => signal.aborted)).toEqual([true])
      expect(nonces.waiting()).toBe(0)
    })

    it('says timeout when the engine does listen', async () => {
      const result = ask((_url, { signal }) => new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => { reject(new Error('Aborted')) })
      }))
      await vi.advanceTimersByTimeAsync(PROOF_TIME_LIMIT_MS)
      expect(await result).toEqual({ answered: false, reason: 'timeout' })
    })

    it('covers the body too', async () => {
      const body = new ReadableStream<Uint8Array>({})
      const result = ask(() => Promise.resolve({ ...answer({}), body }))
      await vi.advanceTimersByTimeAsync(PROOF_TIME_LIMIT_MS)
      expect(await result).toEqual({ answered: false, reason: 'timeout' })
    })

    it('leaves no timer behind', async () => {
      await ask(() => Promise.resolve(answer({})))
      await ask(() => Promise.reject(new Error('no')))
      expect(vi.getTimerCount()).toBe(0)
    })
  })
})
