/**
 * @vitest-environment jsdom
 *
 * Signing out with an access token that has expired (planning#1317): the session is renewed first, because only a live
 * one can end itself at the hub. The hub here rotates, and takes a rotated-out refresh token without its key for stolen.
 */
import { act, cleanup } from '@testing-library/react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { randomBytes } from 'node:crypto'
import React, { useEffect } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { ServerStore, signInWrite } from '../../connection/server-store.js'
import { mountScreen } from '../../testing/mount.js'
import { asyncKvStore } from '../kv-async-storage.js'
import { secureKvStore } from '../kv-secure-storage.js'
import { useServer, type ServerContextValue } from '../ServerProvider.js'
import { renewSessionInBackground } from '../shared-renewer.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)
vi.mock('../../device-cert/pkce-expo.js', () => ({ expoPkcePrimitives: { randomBytes: (length: number) => new Uint8Array(randomBytes(length)) } }))

const HUB = { id: 'https://hub.test', label: 'hub', serverUrl: 'https://hub.test' }
const store = new ServerStore(asyncKvStore, { secrets: secureKvStore })
let serial = 0
function newToken(): string {
  serial += 1
  return `h.${Buffer.from(JSON.stringify({ userId: 'user-a', serial, exp: Math.floor(Date.now() / 1000) + 7200 })).toString('base64')}.s`
}

interface RefreshInput {
  readonly refreshToken: string
  readonly retryKey?: string
}
const hub = {
  access: '',
  refresh: '',
  before: null as RefreshInput | null,
  ended: false,
  refreshes: [] as RefreshInput[],
  logouts: [] as string[],
  /** What `auth.logout` answers once the token is good. */
  logout: 200,
  reachable: true,
  /** Rotates, and the answer never arrives. */
  losesAnswer: false,
  /** The answer of a refresh waits for this. */
  gate: Promise.resolve(),
}
const answer = (status: number, json: unknown): Response =>
  new Response(JSON.stringify(status < 300 ? { result: { data: { json } } } : { error: { json: { message: 'no' } } }), { status })

async function refresh(input: RefreshInput): Promise<Response> {
  hub.refreshes.push(input)
  const repeated = hub.before !== null && input.retryKey !== undefined && input.refreshToken === hub.before.refreshToken && input.retryKey === hub.before.retryKey
  if (!repeated && input.refreshToken !== hub.refresh) hub.ended = true
  if (hub.ended) return answer(401, null)
  hub.before = input
  hub.access = newToken()
  hub.refresh = `refresh-${String(serial)}`
  const pair = { token: hub.access, refreshToken: hub.refresh }
  await hub.gate
  if (hub.losesAnswer) throw new TypeError('Network request failed')
  return answer(200, pair)
}

const seen: { server: ServerContextValue | null } = { server: null }
function Probe(): null {
  const server = useServer()
  useEffect(() => {
    seen.server = server
  })
  return null
}
function live(): ServerContextValue {
  if (seen.server === null) throw new Error('not mounted')
  return seen.server
}
const signOut = async (everywhere: boolean): Promise<unknown> => {
  let outcome: unknown
  await act(async () => {
    outcome = await live().signOut({ everywhere })
  })
  return outcome
}
const kept = async (): Promise<unknown> => [await store.getToken(HUB.id), await store.getRefreshToken(HUB.id), await store.getRetryKey(HUB.id)]
let expired = ''

beforeEach(async () => {
  await AsyncStorage.clear()
  await store.removeServer(HUB.id)
  Object.assign(hub, { access: newToken(), refresh: 'refresh-first', before: null, ended: false, refreshes: [], logouts: [], logout: 200, reachable: true, losesAnswer: false, gate: Promise.resolve() })
  vi.stubGlobal('fetch', async (input: unknown, init?: RequestInit) => {
    if (!hub.reachable) throw new TypeError('Network request failed')
    const url = String(input)
    if (url.endsWith('/api/release-identity')) return new Response(JSON.stringify({ productVersion: null, serverVersion: null }))
    if (url.endsWith('auth.refreshSession')) return refresh((JSON.parse(String(init?.body)) as { json: RefreshInput }).json)
    if (!url.endsWith('auth.logout')) return new Response('{}', { status: 404 })
    if (hub.ended || new Headers(init?.headers).get('authorization') !== `Bearer ${hub.access}`) return answer(401, null)
    hub.logouts.push(String(init?.body))
    if (hub.logout === 200) hub.ended = true
    return answer(hub.logout, { success: true })
  })
  // Not the token the hub takes: it has expired there.
  expired = newToken()
  await store.upsertServer(HUB)
  await store.setSession(HUB.id, signInWrite({ token: expired, refreshToken: 'refresh-first' }))
  await store.setActive(HUB.id)
  mountScreen(React.createElement(Probe))
  await vi.waitFor(() => expect(seen.server?.loading).toBe(false))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  seen.server = null
})

it('"everywhere" fails after the renewal: the person stays signed in, with a session that works', async () => {
  hub.logout = 500
  expect(await signOut(true)).toBe('failed')
  expect(await kept()).toEqual([hub.access, hub.refresh, null])
  expect(live().token).toBe(hub.access)
  // The next renewal starts from the pair the hub knows.
  expect((await renewSessionInBackground(HUB.id, { serverUrl: HUB.serverUrl, currentToken: hub.access })).status).toBe('renewed')
  expect(hub.ended).toBe(false)
})

it.each([
  ['everywhere', true],
  ['here only', false],
])('it succeeds, %s: the hub ended it, and nothing of the session stays on the phone', async (_name, everywhere) => {
  expect(await signOut(everywhere)).toBe('done')
  expect(hub.logouts).toHaveLength(1)
  expect(hub.refreshes).toEqual([{ refreshToken: 'refresh-first', retryKey: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/) }])
  expect(await kept()).toEqual([null, null, null])
  expect(live().token).toBeNull()
})

it('another renewal of the hub is under way: there is one refresh for both', async () => {
  let open: () => void = () => undefined
  hub.gate = new Promise((resolve) => (open = resolve))
  const other = renewSessionInBackground(HUB.id, { serverUrl: HUB.serverUrl, currentToken: expired })
  await vi.waitFor(() => expect(hub.refreshes).toHaveLength(1))
  const leaving = signOut(true)
  await new Promise((resolve) => setTimeout(resolve, 30))
  open()
  expect([(await other).status, await leaving]).toEqual(['renewed', 'done'])
  expect(hub.refreshes).toHaveLength(1)
})

it('the answer of the renewal is lost: nobody is signed out, and the next try repeats it with the same key', async () => {
  hub.losesAnswer = true
  expect(await signOut(true)).toBe('failed')
  expect(live().token).toBe(expired)
  hub.losesAnswer = false
  expect(await signOut(true)).toBe('done')
  expect(hub.refreshes[1]).toEqual(hub.refreshes[0])
  expect(hub.logouts).toHaveLength(1)
})

it('the hub cannot be reached: "everywhere" leaves the session as it was, a plain sign-out leaves nothing here', async () => {
  hub.reachable = false
  expect(await signOut(true)).toBe('unknown')
  expect(await kept()).toEqual([expired, 'refresh-first', null])
  await signOut(false)
  expect(await kept()).toEqual([null, null, null])
})

it('a plain sign-out on a slow network: the phone does not wait, and the hub still ends the session', async () => {
  let open: () => void = () => undefined
  hub.gate = new Promise((resolve) => (open = resolve))
  await signOut(false)
  expect(await kept()).toEqual([null, null, null])
  expect(hub.logouts).toHaveLength(0)
  open()
  await vi.waitFor(() => expect(hub.logouts).toHaveLength(1))
  expect(await kept()).toEqual([null, null, null])
}, 15_000)
