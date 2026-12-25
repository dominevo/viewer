/**
 * The session a removal held aside is renewed with a retry key too (planning#1317): the real store over a fake
 * keychain, and a hub that rotates. A new session over the same keychain is the app killed and started again.
 */
import { randomBytes } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ServerStore, signInWrite, type KvStore } from '../../../connection/server-store.js'
import { createRemovedHubSession, type RemovedHubSession } from '../removed-hub-wire.js'

const lines = vi.hoisted((): unknown[] => [])
vi.mock('../../../lib/logger.js', () => {
  const line = (...a: unknown[]): void => void lines.push(a)
  return { log: { debug: line, info: line, warn: line, error: line } }
})
vi.mock('../../../device-cert/pkce-expo.js', () => ({ expoPkcePrimitives: { randomBytes: (length: number) => new Uint8Array(randomBytes(length)) } }))

const HUB = { id: 'https://hub.test', label: 'hub', serverUrl: 'https://hub.test' }
const HELD = 'v2.heldsession.https_003a_002f_002fhub.test'
const SLOT = 'v2.retrykey.https_003a_002f_002fhub.test'
const KEY = /^[A-Za-z0-9_-]{43}$/

const keychain = new Map<string, string>()
/** Writes the keychain refuses. */
let refuses: (key: string, value: string) => boolean = () => false
/** The slots whose read fails, which is not "empty". */
let unreadable: string | null = null
const secrets: KvStore = {
  getItem: async (key) => (key === unreadable ? null : (keychain.get(key) ?? null)),
  readItem: async (key) => {
    if (key === unreadable) throw new Error('locked')
    return keychain.get(key) ?? null
  },
  setItem: async (key, value) => {
    if (refuses(key, value)) throw new Error('full')
    keychain.set(key, value)
  },
  removeItem: async (key) => void keychain.delete(key),
}
const plain = new Map<string, string>()
const kv: KvStore = { getItem: async (key) => plain.get(key) ?? null, setItem: async (key, value) => void plain.set(key, value), removeItem: async (key) => void plain.delete(key) }
const store = new ServerStore(kv, { secrets })

/** The hub: a token that was rotated out counts as stolen, unless it comes with the key it was rotated with. */
const hub = { refresh: 'secret-r1', access: 'secret-a1', before: null as { refresh: string; key: string | undefined } | null, ended: false, turn: 1 }
let answersLost = 0
const refreshes: { refreshToken: string; retryKey?: string }[] = []
/** What the phone had stored each time a refresh arrived. */
const storedThen: string[] = []

const answer = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status })
async function fetchFn(url: string, init?: RequestInit): Promise<Response> {
  if (!url.endsWith('/trpc/auth.refreshSession')) {
    const allowed = !hub.ended && new Headers(init?.headers).get('authorization') === `Bearer ${hub.access}`
    return allowed ? answer(200, { result: { data: { json: true } } }) : answer(401, { error: { json: { message: 'no' } } })
  }
  const { json: input } = JSON.parse(String(init?.body)) as { json: { refreshToken: string; retryKey?: string } }
  refreshes.push(input)
  storedThen.push(keychain.get(HELD) ?? '')
  const again = hub.before !== null && input.refreshToken === hub.before.refresh && input.retryKey !== undefined && input.retryKey === hub.before.key
  if (!again && input.refreshToken !== hub.refresh) hub.ended = true
  if (hub.ended) return answer(401, { error: { json: { message: 'no' } } })
  hub.before = { refresh: input.refreshToken, key: input.retryKey }
  hub.turn += 1
  hub.refresh = `secret-r${String(hub.turn)}`
  hub.access = `secret-a${String(hub.turn)}`
  if (answersLost > 0) {
    answersLost -= 1
    throw new Error('network')
  }
  return answer(200, { result: { data: { json: { token: hub.access, refreshToken: hub.refresh } } } })
}

/** The app started again: only the keychain is left. */
async function started(): Promise<RemovedHubSession> {
  const held = await store.getHeldSession(HUB.id)
  if (held === null) throw new Error('no held session')
  return createRemovedHubSession({ held, fetchFn, save: (next) => store.putHeldSession(HUB.id, next) })
}

beforeEach(async () => {
  keychain.clear()
  plain.clear()
  lines.length = 0
  refreshes.length = 0
  storedThen.length = 0
  answersLost = 0
  refuses = () => false
  unreadable = null
  Object.assign(hub, { refresh: 'secret-r1', access: 'secret-a1', before: null, ended: false, turn: 1 })
  // The access token on the phone is an old one.
  await store.setSession(HUB.id, signInWrite({ token: 'secret-a0', refreshToken: 'secret-r1' }))
})

describe('renewing the session a removal held aside', () => {
  it('the answer is lost and the app killed: the next start sends the same key, and the phone is revoked', async () => {
    await store.holdSession(HUB)
    answersLost = 1
    expect((await (await started()).hub.unregisterPush(5)).ok).toBe(false)
    expect((await (await started()).hub.unregisterPush(5)).ok).toBe(true)
    expect(refreshes.map((r) => r.refreshToken)).toEqual(['secret-r1', 'secret-r1'])
    expect(refreshes[0]?.retryKey).toMatch(KEY)
    expect(refreshes[1]?.retryKey).toBe(refreshes[0]?.retryKey)
    // Stored before it was sent: an app killed in between still has it.
    expect(storedThen[0]).toContain(refreshes[0]?.retryKey)
    expect(JSON.stringify(lines)).not.toMatch(new RegExp(`secret-|${refreshes[0]?.retryKey ?? 'none'}`))
  })

  it('a second try in the same run sends the same key', async () => {
    await store.holdSession(HUB)
    answersLost = 1
    const session = await started()
    await session.hub.unregisterPush(5)
    expect((await session.removeDevice(5)).ok).toBe(true)
    expect(refreshes[1]?.retryKey).toBe(refreshes[0]?.retryKey)
  })

  it('once the new pair is stored the key is gone, and the next renewal has its own', async () => {
    await store.holdSession(HUB)
    await (await started()).hub.unregisterPush(5)
    expect(JSON.parse(keychain.get(HELD) ?? '')).toEqual({ serverUrl: HUB.serverUrl, token: 'secret-a2', refreshToken: 'secret-r2' })
    hub.access = 'secret-expired'
    await (await started()).hub.unregisterPush(5)
    expect(refreshes[1]?.retryKey).toMatch(KEY)
    expect(refreshes[1]?.retryKey).not.toBe(refreshes[0]?.retryKey)
  })

  it('the new pair cannot be stored: the key stays for the token that is', async () => {
    await store.holdSession(HUB)
    refuses = (_key, value) => value.includes('secret-r2')
    await (await started()).hub.unregisterPush(5).catch(() => undefined)
    refuses = () => false
    expect((await (await started()).hub.unregisterPush(5)).ok).toBe(true)
    expect(refreshes[1]).toEqual(refreshes[0])
  })

  it('a refresh was under way as the hub was removed: its key goes along', async () => {
    const key = 'k'.repeat(43)
    await store.setRetryKey(HUB.id, JSON.stringify({ for: 'secret-r1', key }))
    // The hub rotated; the answer never came.
    Object.assign(hub, { before: { refresh: 'secret-r1', key }, refresh: 'secret-r2', access: 'secret-a2', turn: 2 })
    await store.holdSession(HUB)
    await store.removeServer(HUB.id)
    expect((await (await started()).hub.unregisterPush(5)).ok).toBe(true)
    expect(refreshes).toEqual([{ refreshToken: 'secret-r1', retryKey: key }])
  })

  it('a key for another token is not used', async () => {
    await store.setRetryKey(HUB.id, JSON.stringify({ for: 'secret-r0', key: 'k'.repeat(43) }))
    await store.holdSession(HUB)
    expect((await (await started()).hub.unregisterPush(5)).ok).toBe(true)
    expect(refreshes[0]?.retryKey).toMatch(KEY)
    expect(refreshes[0]?.retryKey).not.toBe('k'.repeat(43))
  })

  it('the active slot cannot be read: the session is held all the same', async () => {
    unreadable = SLOT
    expect(await store.holdSession(HUB)).toBe(true)
    expect((await (await started()).hub.unregisterPush(5)).ok).toBe(true)
  })

  it('the key cannot be stored: the renewal goes without it', async () => {
    await store.holdSession(HUB)
    refuses = (_key, value) => value.includes('retryKey')
    expect((await (await started()).hub.unregisterPush(5)).ok).toBe(true)
    expect(refreshes).toEqual([{ refreshToken: 'secret-r1' }])
  })
})
