/**
 * @vitest-environment jsdom
 *
 * A session renewed by a position report while the app is closed (planning#1317), seen from the mounted app: the live
 * token follows, a refusal signs nobody out, and the two never have two refreshes in flight.
 */
import { act, cleanup } from '@testing-library/react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import React, { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ServerStore, signInWrite } from '../../connection/server-store.js'
import { mountScreen } from '../../testing/mount.js'
import { asyncKvStore } from '../kv-async-storage.js'
import { secureKvStore } from '../kv-secure-storage.js'
import { useServer, type ServerContextValue } from '../ServerProvider.js'
import { renewSessionInBackground } from '../shared-renewer.js'
import type { LiveSystem } from '../use-session-renewal.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const HUB = { id: 'https://hub.test', label: 'hub', serverUrl: 'https://hub.test' }
const OTHER = { id: 'https://other.test', label: 'other', serverUrl: 'https://other.test' }
const store = new ServerStore(asyncKvStore, { secrets: secureKvStore })

let serial = 0
function newToken(): string {
  serial += 1
  return `h.${Buffer.from(JSON.stringify({ userId: 'user-a', serial, exp: Math.floor(Date.now() / 1000) + 7200 })).toString('base64')}.s`
}

const hub = {
  presented: [] as string[],
  answer: async (): Promise<Response> => new Response(null, { status: 500 }),
}
const renewedAs = (token: string): Response =>
  new Response(JSON.stringify({ result: { data: { json: { token, refreshToken: `refresh-after-${String(serial)}` } } } }), { status: 200 })
const refused = (): Response =>
  new Response(JSON.stringify({ error: { json: { message: 'UNAUTHORIZED', data: { code: 'UNAUTHORIZED' } } } }), { status: 401 })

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

async function bootAs(token: string): Promise<void> {
  await store.upsertServer(HUB)
  await store.setSession(HUB.id, signInWrite({ token, refreshToken: 'refresh-a' }))
  await store.setActive(HUB.id)
  mountScreen(React.createElement(Probe))
  await vi.waitFor(() => expect(seen.server?.loading).toBe(false))
}

beforeEach(async () => {
  await AsyncStorage.clear()
  for (const server of [HUB, OTHER]) await store.removeServer(server.id)
  hub.presented = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: unknown, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/api/release-identity')) return new Response(JSON.stringify({ productVersion: null, serverVersion: null }))
      if (!url.includes('auth.refreshSession')) return new Response('{}', { status: 404 })
      hub.presented.push(String(init?.body))
      return hub.answer()
    }),
  )
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  seen.server = null
})

describe('a session renewed behind the app', () => {
  it('its token becomes the live one, also on the connection, which is not reopened', async () => {
    const first = newToken()
    const next = newToken()
    await bootAs(first)
    const system = { serverUrl: HUB.serverUrl, trpcClient: {}, setToken: vi.fn(), reconnect: vi.fn(), isSocketTokenStale: () => false } satisfies LiveSystem
    live().attachSystem(() => system)
    hub.answer = async () => renewedAs(next)
    await act(async () => {
      expect((await renewSessionInBackground(HUB.id, { serverUrl: HUB.serverUrl, currentToken: first })).status).toBe('renewed')
    })
    expect(live().token).toBe(next)
    expect(system.setToken).toHaveBeenCalledWith(next)
    expect(system.reconnect).not.toHaveBeenCalled()
    expect(await store.getToken(HUB.id)).toBe(next)
  })

  it('of another hub changes only that hub’s stored session', async () => {
    const first = newToken()
    await bootAs(first)
    const others = newToken()
    const next = newToken()
    await store.upsertServer(OTHER)
    await store.setSession(OTHER.id, signInWrite({ token: others, refreshToken: 'refresh-other' }))
    hub.answer = async () => renewedAs(next)
    await act(async () => {
      await renewSessionInBackground(OTHER.id, { serverUrl: OTHER.serverUrl, currentToken: others })
    })
    expect(live().token).toBe(first)
    expect([await store.getToken(HUB.id), await store.getToken(OTHER.id)]).toEqual([first, next])
    expect(await store.getRefreshToken(HUB.id)).toBe('refresh-a')
  })

  it('refused: the person stays signed in and every stored token stays', async () => {
    const first = newToken()
    await bootAs(first)
    hub.answer = async () => refused()
    await act(async () => {
      expect((await renewSessionInBackground(HUB.id, { serverUrl: HUB.serverUrl, currentToken: first })).status).toBe('refused')
    })
    expect(live().token).toBe(first)
    expect([await store.getToken(HUB.id), await store.getRefreshToken(HUB.id)]).toEqual([first, 'refresh-a'])
  })

  it('while the opened app renews too: the refresh token is presented once, and both end with the new session', async () => {
    const first = newToken()
    const next = newToken()
    await bootAs(first)
    let give: (answer: Response) => void = () => undefined
    hub.answer = () => new Promise((resolve) => (give = resolve))
    await act(async () => {
      const report = renewSessionInBackground(HUB.id, { serverUrl: HUB.serverUrl, currentToken: first })
      await vi.waitFor(() => expect(hub.presented).toHaveLength(1))
      const app = live().renewSession('unauthorized')
      give(renewedAs(next))
      expect([(await report).status, (await app).status]).toEqual(['renewed', 'renewed'])
    })
    expect(hub.presented).toHaveLength(1)
    expect(live().token).toBe(next)
  })
})
