/**
 * @vitest-environment jsdom
 *
 * Every way a session on a hub ends stops the doorbell calls of THAT hub, and only of that one; a hub that cannot be
 * reached ends nothing (planning#1756).
 */
import { act, cleanup } from '@testing-library/react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import React, { useEffect } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { ServerStore, signInWrite } from '../../connection/server-store.js'
import { mountScreen } from '../../testing/mount.js'
import { asyncKvStore } from '../kv-async-storage.js'
import { secureKvStore } from '../kv-secure-storage.js'
import { forgetRefusedServers, renewSessionInBackground, sharedSessionRenewer } from '../shared-renewer.js'
import { useServer, type ServerContextValue } from '../ServerProvider.js'

const calls = vi.hoisted(() => ({
  forgotten: [] as string[],
  silenced: [] as string[],
  settled: [] as string[],
  allowed: [] as string[],
  synced: [] as boolean[],
  unsettleable: null as string | null,
  paused: [] as string[],
}))
vi.mock('../../device-cert/device-session.js', async (original) => ({
  ...(await original<typeof import('../../device-cert/device-session.js')>()),
  setAutoLogin: async (_deps: unknown, serverId: string, on: boolean) => {
    if (!on) calls.paused.push(serverId)
  },
}))
const { forgotten, silenced, settled, allowed, synced, paused } = calls
vi.mock('../../notifications/registration/runtime.js', async (original) => ({
  ...(await original<typeof import('../../notifications/registration/runtime.js')>()),
  forgetDoorbellCalls: async (hubKey: string) => void calls.forgotten.push(hubKey),
  silenceDoorbellCalls: async (hubKey: string) => void calls.silenced.push(hubKey),
  settleSignedOutHubCalls: async (hubKey: string) => {
    if (hubKey === calls.unsettleable) throw new Error('native said no')
    calls.settled.push(hubKey)
  },
  syncPushRegistration: async (hasChanged = false) => {
    calls.synced.push(hasChanged)
    return { kind: 'not-registered' }
  },
  allowDoorbellCalls: async (hubKey: string) => void calls.allowed.push(hubKey),
}))
/** Held, this stands for the app being killed, or for a hub that takes its time, right after a session is dropped. */
const positions = vi.hoisted(() => ({ hold: null as Promise<void> | null }))
vi.mock('../personal-device-handover.js', async (original) => ({
  ...(await original<typeof import('../personal-device-handover.js')>()),
  forgetPersonalDevice: async () => {
    await positions.hold
    return true
  },
}))
vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const HUB = { id: 'https://hub.test', label: 'hub', serverUrl: 'https://hub.test' }
const OTHER = { id: 'https://other.test', label: 'other', serverUrl: 'https://other.test' }
const store = new ServerStore(asyncKvStore, { secrets: secureKvStore })
const tokenOf = (name: string, livesSeconds: number): string =>
  `h.${Buffer.from(JSON.stringify({ userId: 'user-a', name, exp: Math.floor(Date.now() / 1000) + livesSeconds })).toString('base64')}.s`

/** A hub that answers: it says who it is, and refuses the session. */
function hubAnswer(url: string): Response {
  if (url.endsWith('/api/release-identity')) {
    return new Response(JSON.stringify({ productVersion: null, serverVersion: null }), { status: 200 })
  }
  if (url.endsWith('auth.getServerName')) return new Response('{}', { status: 404 })
  return new Response(JSON.stringify({ error: { json: { message: 'refused' } } }), { status: 401 })
}

/** What the hubs answer to a renewal: 401 = the hub ended the session; `offline` = no answer at all. */
let renewal: 401 | 'offline' = 401
/** The session a device certificate opens again; null: there is none. */
let reopened: string | null = null
/** The certificate could not be asked: no answer, which is no refusal. */
let unasked = false
let reopens: string[] = []
/** Held, the certificate try is still under way. */
let reopening: Promise<void> | null = null
vi.mock('../certificate-reopen.js', () => ({
  reopenWithCertificate: async (_store: unknown, server: { id: string }, _overtaken: unknown, onNoAnswer?: () => void) => {
    reopens.push(server.id)
    await new Promise((resolve) => setTimeout(resolve, 5))
    await reopening
    if (unasked) onNoAnswer?.()
    // As the real one does: the session it opens is stored before it answers.
    if (reopened !== null) await store.setSession(server.id, signInWrite({ token: reopened, refreshToken: 'cert' }))
    return reopened
  },
}))
const seen: { server: ServerContextValue | null } = { server: null }
function Probe(): null {
  const server = useServer()
  useEffect(() => {
    seen.server = server
  })
  return null
}

async function sign(server: typeof HUB, livesSeconds = 7200): Promise<void> {
  await store.upsertServer(server)
  await store.setSession(server.id, signInWrite({ token: tokenOf(server.id, livesSeconds), refreshToken: 'csr' }))
}

async function mount(): Promise<ServerContextValue> {
  await store.setActive(HUB.id)
  mountScreen(React.createElement(Probe))
  await vi.waitFor(() => expect(seen.server?.loading).toBe(false))
  if (seen.server === null) throw new Error('not mounted')
  return seen.server
}

async function run(step: () => Promise<unknown>): Promise<void> {
  await act(async () => {
    await step()
  })
}

beforeEach(async () => {
  await AsyncStorage.clear()
  for (const list of [forgotten, silenced, settled, allowed, synced, paused]) list.length = 0
  calls.unsettleable = null
  positions.hold = null
  reopening = null
  renewal = 401
  reopened = null
  unasked = false
  reopens = []
  vi.stubGlobal('fetch', async (input: unknown) => {
    if (renewal === 'offline') throw new TypeError('Network request failed')
    return hubAnswer(String(input))
  })
})
afterEach(async () => {
  cleanup()
  vi.unstubAllGlobals()
  seen.server = null
  for (const server of [HUB, OTHER]) await store.removeServer(server.id)
})

it('signing out stops the calls of the active hub', async () => {
  await sign(HUB)
  await sign(OTHER)
  const server = await mount()
  await run(() => server.signOut())
  expect(forgotten).toContain(HUB.id)
  expect(forgotten).not.toContain(OTHER.id)
})

it('signing out of another saved hub stops the calls of that one', async () => {
  await sign(HUB)
  await sign(OTHER)
  const server = await mount()
  await run(() => server.signOutServer(OTHER.id))
  expect(forgotten).toContain(OTHER.id)
  expect(forgotten).not.toContain(HUB.id)
})

it('the hub ending the active session, with nothing to reopen it, stops its calls', async () => {
  await sign(HUB)
  await sign(OTHER)
  const server = await mount()
  await run(() => server.renewSession('unauthorized'))
  expect(forgotten).toContain(HUB.id)
  expect(forgotten).not.toContain(OTHER.id)
})

it('a refusal that lands after a switch stops the calls of the hub that refused, not of the one on screen', async () => {
  await sign(HUB)
  await sign(OTHER)
  const server = await mount()
  let answer: () => void = () => undefined
  const held = new Promise<void>((resolve) => {
    answer = resolve
  })
  vi.stubGlobal('fetch', async (input: unknown) => {
    if (String(input).startsWith(HUB.serverUrl) && String(input).includes('refreshSession')) await held
    return hubAnswer(String(input))
  })
  await run(async () => {
    const renewing = server.renewSession('unauthorized')
    await server.switchServer(OTHER.id)
    answer()
    await renewing
  })
  expect(forgotten).toContain(HUB.id)
  expect(forgotten).not.toContain(OTHER.id)
})

it('the hub ending the session with a certificate that reopens it stops nothing', async () => {
  reopened = tokenOf(HUB.id, 7200)
  await sign(HUB)
  const server = await mount()
  await run(() => server.renewSession('unauthorized'))
  expect(seen.server?.token).toBe(reopened)
  expect(forgotten).toEqual([])
})

it('a session found ended when the app starts stops the calls', async () => {
  await store.upsertServer(HUB)
  await store.setSession(HUB.id, signInWrite({ token: tokenOf(HUB.id, -60), refreshToken: null }))
  await mount()
  expect(forgotten).toContain(HUB.id)
})

it.each([HUB.id, OTHER.id])('a hub that cannot be reached (%s) stops nothing', async (id) => {
  await sign(HUB)
  await sign(OTHER)
  const server = await mount()
  renewal = 'offline'
  await run(() => server.serverSession(id, { renew: true }))
  expect(forgotten).toEqual([])
})

/** A server nobody is looking at, its renewal refused: the certificate is tried before it is given up. */
async function refusedElsewhere(): Promise<ServerContextValue> {
  // Settled servers are remembered for the life of the app: a new life per test.
  await forgetRefusedServers()
  await sign(HUB)
  await sign(OTHER)
  return mount()
}
const renewOther = (server: ServerContextValue) => server.serverSession(OTHER.id, { renew: true })
const idle = () => new Promise<void>((resolve) => setTimeout(resolve, 40))

it('a refused renewal of another saved server, with nothing to reopen it, stops its calls and drops its session', async () => {
  const server = await refusedElsewhere()
  await run(async () => {
    await renewOther(server)
    await idle()
  })
  expect(reopens).toEqual([OTHER.id])
  expect(forgotten).toContain(OTHER.id)
  expect(forgotten).not.toContain(HUB.id)
  expect(await store.getToken(OTHER.id)).toBeNull()
  expect(await store.getToken(HUB.id)).not.toBeNull()
})

it('the certificate reopening it keeps everything', async () => {
  const server = await refusedElsewhere()
  reopened = tokenOf(OTHER.id, 7200)
  await run(async () => {
    await renewOther(server)
    await idle()
  })
  expect(reopens).toEqual([OTHER.id])
  expect(forgotten).toEqual([])
  expect(await store.getToken(OTHER.id)).not.toBeNull()
})

it('a certificate that could not be asked ends nothing, and is not asked again in this run', async () => {
  const server = await refusedElsewhere()
  unasked = true
  await run(async () => {
    await renewOther(server)
    await idle()
    await renewOther(server)
    await idle()
  })
  expect(reopens).toEqual([OTHER.id])
  expect(forgotten).toEqual([])
  expect(await store.getToken(OTHER.id)).not.toBeNull()
})

it('two refusals at once try once; a refusal after a reopening tries again', async () => {
  const server = await refusedElsewhere()
  reopened = tokenOf(OTHER.id, 7200)
  await run(async () => {
    await Promise.all([renewOther(server), renewOther(server)])
    await idle()
  })
  expect(reopens).toHaveLength(1)
  await run(async () => {
    await renewOther(server)
    await idle()
  })
  expect(reopens).toHaveLength(2)
})

it('a refused background renewal of another saved server is settled the same way', async () => {
  await refusedElsewhere()
  await run(async () => {
    await renewSessionInBackground(OTHER.id, { serverUrl: OTHER.serverUrl, currentToken: tokenOf(OTHER.id, 7200) })
    await idle()
  })
  expect(forgotten).toContain(OTHER.id)
})

it('a refused background renewal of the server on screen is left to the opened app', async () => {
  await refusedElsewhere()
  await run(async () => {
    await renewSessionInBackground(HUB.id, { serverUrl: HUB.serverUrl, currentToken: tokenOf(HUB.id, 7200) })
    await idle()
  })
  expect(reopens).toEqual([])
  expect(await store.getToken(HUB.id)).not.toBeNull()
})

function gate(): { readonly held: Promise<void>; open(): void } {
  let open: () => void = () => undefined
  const held = new Promise<void>((resolve) => {
    open = resolve
  })
  return { held, open: () => open() }
}

/** The barrier and what is owed are on the phone before anything that can be slow, or never come back. */
it.each([
  ['the active hub', HUB.id],
  ['another saved hub', OTHER.id],
])('a sign-out of %s stops its calls before anything else is waited for', async (_which, id) => {
  await sign(HUB)
  await sign(OTHER)
  const server = await mount()
  const slow = gate()
  positions.hold = slow.held
  let signingOut: Promise<unknown> = Promise.resolve()
  await run(async () => {
    signingOut = server.signOutServer(id)
    await idle()
  })
  expect(await store.getToken(id)).toBeNull()
  expect(forgotten).toContain(id)
  await run(async () => {
    slow.open()
    await signingOut
  })
})

it('the hub ending the active session silences it before the certificate is asked', async () => {
  await sign(HUB)
  const server = await mount()
  const slow = gate()
  reopening = slow.held
  let renewing: Promise<unknown> = Promise.resolve()
  await run(async () => {
    renewing = server.renewSession('unauthorized')
    await idle()
  })
  expect(reopens).toEqual([HUB.id])
  expect(silenced).toContain(HUB.id)
  await run(async () => {
    slow.open()
    await renewing
  })
})

it('a session found ended when the app starts is silenced before the certificate is asked', async () => {
  await store.upsertServer(HUB)
  await store.setSession(HUB.id, signInWrite({ token: tokenOf(HUB.id, -60), refreshToken: null }))
  await store.setActive(HUB.id)
  const slow = gate()
  reopening = slow.held
  mountScreen(React.createElement(Probe))
  await vi.waitFor(() => expect(reopens).toEqual([HUB.id]))
  expect(silenced).toContain(HUB.id)
  await run(async () => slow.open())
})

it('a start settles every saved server with nobody signed in, active or not, before the certificate is asked', async () => {
  await store.upsertServer(HUB)
  await store.upsertServer(OTHER)
  const signedIn = { id: 'https://third.test', label: 'third', serverUrl: 'https://third.test' }
  await sign(signedIn)
  await store.setActive(HUB.id)
  const slow = gate()
  reopening = slow.held
  mountScreen(React.createElement(Probe))
  await vi.waitFor(() => expect(reopens).toEqual([HUB.id]))
  expect([...settled].sort()).toEqual([HUB.id, OTHER.id].sort())
  await run(async () => slow.open())
  await store.removeServer(signedIn.id)
})

it('a sign-in lets the hub ring', async () => {
  await sign(HUB)
  const server = await mount()
  await run(() => server.save(HUB, { token: tokenOf(HUB.id, 7200), refreshToken: 'new' }))
  expect(allowed).toContain(HUB.id)
})

/** Starts a refused renewal of the other server and leaves its certificate try under way. */
async function duringTheTry(): Promise<{ server: ServerContextValue; finish(): Promise<void> }> {
  const server = await refusedElsewhere()
  const slow = gate()
  reopening = slow.held
  await run(async () => {
    await renewOther(server)
    await idle()
  })
  expect(reopens).toEqual([OTHER.id])
  return {
    server,
    finish: () =>
      run(async () => {
        slow.open()
        await idle()
      }),
  }
}

it('a server that came on screen during the certificate try is not signed out', async () => {
  const { finish } = await duringTheTry()
  await store.setActive(OTHER.id)
  await finish()
  expect(await store.getToken(OTHER.id)).not.toBeNull()
  expect(forgotten).toEqual([])
})

it('a session signed in during the certificate try is left alone', async () => {
  const { finish } = await duringTheTry()
  const fresh = tokenOf('again', 7200)
  await sharedSessionRenewer().forget(OTHER.id)
  await store.setSession(OTHER.id, signInWrite({ token: fresh, refreshToken: 'new' }))
  await finish()
  expect(await store.getToken(OTHER.id)).toBe(fresh)
  expect(forgotten).toEqual([])
})

it('a sign-out under way during the certificate try wins: nothing signs in again', async () => {
  reopened = tokenOf(OTHER.id, 7200)
  const { server, finish } = await duringTheTry()
  const logout = gate()
  vi.stubGlobal('fetch', async (input: unknown) => {
    if (String(input).includes('logout')) await logout.held
    return hubAnswer(String(input))
  })
  let signingOut: Promise<unknown> = Promise.resolve()
  await run(async () => {
    signingOut = server.signOutServer(OTHER.id)
    await idle()
  })
  await finish()
  expect(await store.getToken(OTHER.id)).toBeNull()
  await run(async () => {
    logout.open()
    await signingOut
  })
  expect(await store.getToken(OTHER.id)).toBeNull()
})

it('a sign-in on the active server during the certificate try for its ended session is left alone', async () => {
  await sign(HUB)
  const server = await mount()
  const slow = gate()
  reopening = slow.held
  let renewing: Promise<unknown> = Promise.resolve()
  const fresh = tokenOf('again', 7200)
  await run(async () => {
    renewing = server.renewSession('unauthorized')
    await idle()
    await sharedSessionRenewer().forget(HUB.id)
    await store.setSession(HUB.id, signInWrite({ token: fresh, refreshToken: 'new' }))
    slow.open()
    await renewing
  })
  expect(await store.getToken(HUB.id)).toBe(fresh)
  expect(forgotten).toEqual([])
})

/** What the phone holds of a sign-out that is not over. */
const leaving = async (): Promise<string> => (await AsyncStorage.getItem('dominevo.v2.signing-out')) ?? '[]'

/** The hub's logout is held, or cannot be reached: the first thing a sign-out asks of the network. */
function hubLogout(answer: () => Promise<void>): void {
  vi.stubGlobal('fetch', async (input: unknown) => {
    if (String(input).includes('logout')) await answer()
    return hubAnswer(String(input))
  })
}

it.each([
  ['the active hub', HUB.id, (server: ServerContextValue) => server.signOut()],
  ['another saved hub', OTHER.id, (server: ServerContextValue) => server.signOutServer(OTHER.id)],
  ['another saved hub, everywhere', OTHER.id, (server: ServerContextValue) => server.signOutServer(OTHER.id, { everywhere: true })],
  ['a hub being removed', OTHER.id, (server: ServerContextValue) => server.removeServer(OTHER.id)],
])('the calls of %s are stopped, and the sign-out noted, before the hub is asked anything', async (_which, id, leave) => {
  await sign(HUB)
  await sign(OTHER)
  const server = await mount()
  const logout = gate()
  let asked = false
  hubLogout(() => {
    asked = true
    return logout.held
  })
  let signingOut: Promise<unknown> = Promise.resolve()
  await run(async () => {
    signingOut = leave(server)
    await vi.waitFor(() => expect(asked).toBe(true))
  })
  expect(await store.getToken(id)).not.toBeNull()
  expect([...silenced, ...forgotten]).toContain(id)
  expect(await leaving()).toContain(id)
  await run(async () => {
    logout.open()
    await signingOut
  })
  expect(await leaving()).not.toContain(id)
})

it('a sign-out the app died during is finished at the next start, before any certificate', async () => {
  await sign(HUB)
  await sign(OTHER)
  await store.setActive(HUB.id)
  await AsyncStorage.setItem('dominevo.v2.signing-out', JSON.stringify([HUB.id, OTHER.id]))
  reopened = tokenOf(HUB.id, 7200)
  const slow = gate()
  reopening = slow.held
  mountScreen(React.createElement(Probe))
  await vi.waitFor(() => expect(seen.server?.loading === false || reopens.length > 0).toBe(true))
  expect(await store.getToken(HUB.id)).toBeNull()
  expect(await store.getToken(OTHER.id)).toBeNull()
  expect(settled).toEqual(expect.arrayContaining([HUB.id, OTHER.id]))
  expect(await leaving()).toBe('[]')
  // The certificate does not open again what the person signed out of.
  expect(paused).toEqual(expect.arrayContaining([HUB.id, OTHER.id]))
  await run(async () => slow.open())
})

it.each([HUB.id, OTHER.id])('an "everywhere" sign-out of %s that does not come through leaves the hub ringing', async (id) => {
  await sign(HUB)
  await sign(OTHER)
  const server = await mount()
  hubLogout(async () => {
    throw new TypeError('Network request failed')
  })
  let ended: unknown = 'done'
  await run(async () => {
    ended = await server.signOutServer(id, { everywhere: true })
    await idle()
  })
  expect(ended).not.toBe('done')
  expect(await store.getToken(id)).not.toBeNull()
  expect(allowed).toContain(id)
  expect(await leaving()).not.toContain(id)
  expect(synced).toEqual([true])
})

it('an "everywhere" sign-out that failed during the certificate try does not undo what the try reopened', async () => {
  reopened = tokenOf('reopened', 7200)
  const { server, finish } = await duringTheTry()
  hubLogout(async () => {
    throw new TypeError('Network request failed')
  })
  await run(async () => {
    await server.signOutServer(OTHER.id, { everywhere: true })
  })
  await finish()
  expect(await store.getToken(OTHER.id)).toBe(reopened)
})

it('a saved hub that cannot be settled at the start does not leave the others ringing', async () => {
  await store.upsertServer(HUB)
  await store.upsertServer(OTHER)
  await store.setActive(HUB.id)
  calls.unsettleable = HUB.id
  mountScreen(React.createElement(Probe))
  await vi.waitFor(() => expect(seen.server?.loading).toBe(false))
  expect(settled).toContain(OTHER.id)
})
