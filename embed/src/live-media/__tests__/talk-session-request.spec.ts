/** The request that opens a talk (planning#1368): as the login of the page, and that login in no address. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createTalkSessionRequest } from '../talk-session-request'

const asked = vi.fn<typeof fetch>()
beforeEach(() => {
  asked.mockReset()
  vi.stubGlobal('fetch', asked)
})
afterEach(() => vi.unstubAllGlobals())

const answers = (status: number, body: unknown): void =>
  void asked.mockImplementation(async () => new Response(JSON.stringify(body), { status }))
const { signal } = new AbortController()

it('asks with the login the page has at that moment, and never puts it in the address', async () => {
  answers(200, { sid: 's 1' })
  let token = 'first-login'
  const ask = createTalkSessionRequest({ hubUrl: 'http://hub.test/', token: () => token, features: () => null })
  await expect(ask({ camera: 7, sid: null, signal })).resolves.toEqual({ ok: true, sid: 's 1' })
  token = 'renewed-login'
  await ask({ camera: 7, sid: 's 1', signal })
  expect(asked.mock.calls).toEqual([
    [
      'http://hub.test/addon/stream-broker/talk/7/session',
      { method: 'POST', headers: { Authorization: 'Bearer first-login' }, signal },
    ],
    [
      'http://hub.test/addon/stream-broker/talk/7/session?sid=s%201',
      { method: 'POST', headers: { Authorization: 'Bearer renewed-login' }, signal },
    ],
  ])
})

it('sends the talk session in a header, not in the address, to a hub that takes it there', async () => {
  answers(200, { sid: 's 1' })
  let features: readonly string[] = ['auto']
  const ask = createTalkSessionRequest({ hubUrl: 'http://hub.test', token: () => 't', features: () => features })
  await ask({ camera: 7, sid: 's 1', signal })
  features = ['auto', 'sound-only']
  await ask({ camera: 7, sid: 's 1', signal })
  await ask({ camera: 7, sid: null, signal })
  const address = 'http://hub.test/addon/stream-broker/talk/7/session'
  const headers = { Authorization: 'Bearer t' }
  expect(asked.mock.calls).toEqual([
    [`${address}?sid=s%201`, { method: 'POST', headers, signal }],
    [address, { method: 'POST', headers: { ...headers, 'x-dominevo-talk-session': 's 1' }, signal }],
    [address, { method: 'POST', headers, signal }],
  ])
})

it('sends no login where the way to the hub has its own', async () => {
  answers(200, { sid: 's' })
  await createTalkSessionRequest({ hubUrl: '/api/relay', token: () => '', features: () => [] })({ camera: 7, sid: null, signal })
  expect(asked.mock.calls[0]).toEqual([
    '/api/relay/addon/stream-broker/talk/7/session',
    { method: 'POST', headers: {}, signal },
  ])
})

it('gives back what the hub refused', async () => {
  answers(409, { reason: 'busy', retryAfterS: 9 })
  const ask = createTalkSessionRequest({ hubUrl: 'http://hub.test', token: () => 't', features: () => null })
  await expect(ask({ camera: 7, sid: null, signal })).resolves.toEqual({
    ok: false,
    status: 409,
    reason: 'busy',
    retryAfterS: 9,
  })
})

it('stops with the one who asked', async () => {
  asked.mockImplementation((_address, init) =>
    new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('stopped')))),
  )
  const over = new AbortController()
  const answer = createTalkSessionRequest({ hubUrl: 'http://hub.test', token: () => 't', features: () => null })({
    camera: 7,
    sid: null,
    signal: over.signal,
  })
  over.abort()
  await expect(answer).rejects.toThrow('stopped')
})
