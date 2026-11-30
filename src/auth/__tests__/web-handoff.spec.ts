import { describe, expect, it } from 'vitest'
import { webcrypto } from 'node:crypto'
import {
  PENDING_PREFIX,
  PENDING_TTL_MS,
  discardPending,
  takePending,
  buildWebSigninUrl,
  createWebHandoff,
  exchangeWebCode,
  isForeignOrigin,
  parseWebCallback,
  savePending,
  webCallbackUrl,
  webHandoffErrorKey,
  WEB_HANDOFF_ERRORS,
  type PendingStorage,
  type PendingWebHandoff,
} from '../web-handoff.js'
import { bytesToBase64Url } from '../../device-cert/base64url.js'
import { signinSearchOf, SIGNIN_MESSAGE } from '../web-handoff-window.js'
import type { PkcePrimitives } from '../../device-cert/pkce.js'
import en from '../../../locales/en.json'
import itLocale from '../../../locales/it.json'

const primitives: PkcePrimitives = {
  randomBytes: (n) => webcrypto.getRandomValues(new Uint8Array(n)),
  sha256: async (bytes) => new Uint8Array(await webcrypto.subtle.digest('SHA-256', Uint8Array.from(bytes))),
}

function memory(): PendingStorage & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    get length() {
      return data.size
    },
    key: (i) => [...data.keys()][i] ?? null,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  }
}

const PENDING: PendingWebHandoff = { state: 'st-1', codeVerifier: 'ver-1', hubUrl: 'https://hub.example' }

describe('foreign origin', () => {
  it('is foreign when the page is not the hub origin', () => {
    expect(isForeignOrigin('https://viewer.dominevo.app', 'https://hub.example')).toBe(true)
    expect(isForeignOrigin('https://hub.example', 'https://hub.example/some/path')).toBe(false)
  })
  it('compares the port and the scheme too', () => {
    expect(isForeignOrigin('https://hub.example', 'https://hub.example:8443')).toBe(true)
    expect(isForeignOrigin('http://hub.example', 'https://hub.example')).toBe(true)
  })
  it('treats an unparsable or empty hub URL as foreign', () => {
    expect(isForeignOrigin('https://viewer.dominevo.app', 'https://')).toBe(true)
    expect(isForeignOrigin('https://viewer.dominevo.app', '')).toBe(true)
  })
})

describe('start URL and PKCE', () => {
  it('redirects to exactly <origin>/auth/callback', () => {
    expect(webCallbackUrl('https://viewer.dominevo.app')).toBe('https://viewer.dominevo.app/auth/callback')
    expect(webCallbackUrl('http://localhost:8099/')).toBe('http://localhost:8099/auth/callback')
  })
  it('builds the hub sign-in URL with the S256 challenge, state, purpose and redirect', () => {
    const url = new URL(
      buildWebSigninUrl({
        hubUrl: 'https://hub.example/',
        pageOrigin: 'https://viewer.dominevo.app',
        pkce: { codeChallenge: 'chal', state: 'st' },
        lang: 'it',
      }),
    )
    expect(url.origin + url.pathname).toBe('https://hub.example/auth/app/signin')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      code_challenge: 'chal',
      code_challenge_method: 'S256',
      state: 'st',
      purpose: 'new-session',
      redirect: 'https://viewer.dominevo.app/auth/callback',
      lang: 'it',
    })
  })
  it('derives the challenge as base64url(SHA-256(verifier)) with a 32-byte verifier and a legal state', async () => {
    const { url, pkce } = await createWebHandoff({ hubUrl: 'https://hub.example', pageOrigin: 'https://v.example', primitives })
    expect(pkce.codeVerifier).toHaveLength(43)
    expect(pkce.state).toMatch(/^[A-Za-z0-9._~-]{1,256}$/)
    const digest = await webcrypto.subtle.digest('SHA-256', new TextEncoder().encode(pkce.codeVerifier))
    expect(pkce.codeChallenge).toBe(bytesToBase64Url(new Uint8Array(digest)))
    expect(new URL(url).searchParams.get('code_challenge')).toBe(pkce.codeChallenge)
  })
  it('never repeats a verifier or a state', async () => {
    const a = await createWebHandoff({ hubUrl: 'https://h', pageOrigin: 'https://v', primitives })
    const b = await createWebHandoff({ hubUrl: 'https://h', pageOrigin: 'https://v', primitives })
    expect(a.pkce.codeVerifier).not.toBe(b.pkce.codeVerifier)
    expect(a.pkce.state).not.toBe(b.pkce.state)
  })
})

describe('callback parsing and the state check', () => {
  it('accepts a code whose state is ours', () => {
    expect(parseWebCallback('?code=abc&state=st-1', 'st-1')).toEqual({ status: 'code', code: 'abc' })
  })
  it('refuses a code with another state, before anything else', () => {
    expect(parseWebCallback('?code=abc&state=evil', 'st-1')).toEqual({ status: 'error', error: 'state-mismatch' })
  })
  it('refuses a code with no state', () => {
    expect(parseWebCallback('?code=abc', 'st-1')).toEqual({ status: 'error', error: 'state-mismatch' })
  })
  it('names cancelled, and a refusal that carries our state', () => {
    expect(parseWebCallback('?error=cancelled&state=st-1', 'st-1')).toEqual({ status: 'error', error: 'cancelled' })
    expect(parseWebCallback('?error=bad-redirect&state=st-1', 'st-1')).toEqual({ status: 'error', error: 'bad-redirect' })
  })
  it('does not trust an error that carries another state', () => {
    expect(parseWebCallback('?error=cancelled&state=evil', 'st-1')).toEqual({ status: 'error', error: 'state-mismatch' })
  })
  it('maps an unknown error to failed, and no code to failed', () => {
    expect(parseWebCallback('?error=weird', 'st-1')).toEqual({ status: 'error', error: 'failed' })
    expect(parseWebCallback('?state=st-1', 'st-1')).toEqual({ status: 'error', error: 'failed' })
  })
})

describe('pending storage', () => {
  it('is keyed by state, read once and then gone', () => {
    const s = memory()
    savePending(s, PENDING, 1000)
    expect(s.data.has(`${PENDING_PREFIX}st-1`)).toBe(true)
    expect(takePending(s, 'st-1', 2000)).toEqual(PENDING)
    expect(takePending(s, 'st-1', 2000)).toBeNull()
    expect(s.data.size).toBe(0)
  })
  it('refuses an entry past its lifetime, and still deletes it', () => {
    const s = memory()
    savePending(s, PENDING, 1000)
    expect(takePending(s, 'st-1', 1000 + PENDING_TTL_MS)).toBeNull()
    expect(s.data.size).toBe(0)
  })
  it('does not hand one run the entry of another', () => {
    const s = memory()
    savePending(s, PENDING, 1000)
    expect(takePending(s, 'st-2', 2000)).toBeNull()
    expect(takePending(s, 'st-1', 2000)).toEqual(PENDING)
  })
  it('sweeps expired entries when a new one is saved, and ignores a malformed one', () => {
    const s = memory()
    savePending(s, { ...PENDING, state: 'old' }, 1000)
    s.setItem(`${PENDING_PREFIX}junk`, 'not json')
    s.setItem('unrelated', 'keep')
    savePending(s, PENDING, 1000 + PENDING_TTL_MS + 1)
    expect([...s.data.keys()].sort()).toEqual([`${PENDING_PREFIX}st-1`, 'unrelated'])
    expect(takePending(s, 'junk')).toBeNull()
  })
  it('discards on request', () => {
    const s = memory()
    savePending(s, PENDING)
    discardPending(s, 'st-1')
    expect(takePending(s, 'st-1')).toBeNull()
  })
})

describe('popup message', () => {
  it('reads only our message type', () => {
    expect(signinSearchOf({ type: SIGNIN_MESSAGE, search: '?code=a' })).toBe('?code=a')
    expect(signinSearchOf({ type: 'other', search: '?code=a' })).toBeNull()
    expect(signinSearchOf(null)).toBeNull()
  })
})

const okBody = JSON.stringify({
  result: { data: { json: { token: 'tok', refreshToken: 'ref', user: { id: '1', username: 'u', isAdmin: false } } } },
})

describe('exchange', () => {
  it('redeems the code with the verifier and state, asking for a refreshable session', async () => {
    let sent: { url: string; body: unknown } | null = null
    const result = await exchangeWebCode(PENDING, { code: 'c1', state: 'st-1' }, async (url, init) => {
      sent = { url, body: JSON.parse(String(init?.body)) }
      return new Response(okBody, { status: 200 })
    })
    expect(result).toEqual({ status: 'ok', token: 'tok', refreshToken: 'ref' })
    expect(sent).toEqual({
      url: 'https://hub.example/trpc/auth.redeemHandoffCode',
      body: { json: { code: 'c1', codeVerifier: 'ver-1', state: 'st-1', refreshable: true } },
    })
  })
  it('names a refused code as expired', async () => {
    const result = await exchangeWebCode(PENDING, { code: 'c1', state: 'st-1' }, async () => new Response('{}', { status: 401 }))
    expect(result).toEqual({ status: 'error', error: 'expired' })
  })
  it('names a missing verifier as wrong-verifier without calling the hub', async () => {
    let called = false
    const result = await exchangeWebCode(null, { code: 'c1', state: 'st-1' }, async () => {
      called = true
      return new Response(okBody)
    })
    expect(result).toEqual({ status: 'error', error: 'wrong-verifier' })
    expect(called).toBe(false)
  })
  it('refuses a state that is not the pending one without calling the hub', async () => {
    let called = false
    const result = await exchangeWebCode(PENDING, { code: 'c1', state: 'other' }, async () => {
      called = true
      return new Response(okBody)
    })
    expect(result).toEqual({ status: 'error', error: 'state-mismatch' })
    expect(called).toBe(false)
  })
  it('reports an unreachable hub', async () => {
    const result = await exchangeWebCode(PENDING, { code: 'c1', state: 'st-1' }, async () => {
      throw new Error('down')
    })
    expect(result).toEqual({ status: 'error', error: 'unreachable' })
  })
})

describe('messages', () => {
  it('every error code has an en and an it message', () => {
    for (const code of WEB_HANDOFF_ERRORS) {
      const key = webHandoffErrorKey(code).replace('v2.login.webError.', '')
      expect((en.v2.login.webError as Record<string, string>)[key]).toBeTruthy()
      expect((itLocale.v2.login.webError as Record<string, string>)[key]).toBeTruthy()
    }
  })
})
