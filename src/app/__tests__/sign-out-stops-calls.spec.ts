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
import { forgetRefusedServers, renewSessionInBackground } from '../shared-renewer.js'
import { useServer, type ServerContextValue } from '../ServerProvider.js'

const forgotten = vi.hoisted(() => [] as string[])
vi.mock('../../notifications/registration/runtime.js', async (original) => ({
  ...(await original<typeof import('../../notifications/registration/runtime.js')>()),
  forgetDoorbellCalls: async (hubKey: string) => void forgotten.push(hubKey),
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
vi.mock('../certificate-reopen.js', () => ({
  reopenWithCertificate: async (_store: unknown, server: { id: string }, _overtaken: unknown, onNoAnswer?: () => void) => {
    reopens.push(server.id)
    await new Promise((resolve) => setTimeout(resolve, 5))
    if (unasked) onNoAnswer?.()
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
  forgotten.length = 0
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
