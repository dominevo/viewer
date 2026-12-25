/**
 * @vitest-environment jsdom
 *
 * Whoever leaves a hub ends a position report still on its way BEFORE the hub is told (planning#1317): telling an
 * unreachable hub takes seconds, and nothing may be sent for the person in them.
 */
import { act, cleanup } from '@testing-library/react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import React, { useEffect } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { ServerStore, signInWrite } from '../../connection/server-store.js'
import { directReports } from '../../personal-device/direct-hub.js'
import { mountScreen } from '../../testing/mount.js'
import { asyncKvStore } from '../kv-async-storage.js'
import { secureKvStore } from '../kv-secure-storage.js'
import { useServer, type ServerContextValue } from '../ServerProvider.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const HUB = { id: 'https://hub.test', label: 'hub', serverUrl: 'https://hub.test' }
const OTHER = { id: 'https://other.test', label: 'other', serverUrl: 'https://other.test' }
const store = new ServerStore(asyncKvStore, { secrets: secureKvStore })
const tokenOf = (name: string): string =>
  `h.${Buffer.from(JSON.stringify({ userId: 'user-a', name, exp: Math.floor(Date.now() / 1000) + 7200 })).toString('base64')}.s`

const happened: string[] = []
const seen: { server: ServerContextValue | null } = { server: null }
function Probe(): null {
  const server = useServer()
  useEffect(() => {
    seen.server = server
  })
  return null
}

beforeEach(async () => {
  await AsyncStorage.clear()
  happened.length = 0
  vi.spyOn(directReports, 'stop').mockImplementation((serverId) => void happened.push(`stop ${serverId}`))
  vi.stubGlobal('fetch', async (input: unknown) => {
    if (String(input).endsWith('auth.logout')) happened.push(`logout ${new URL(String(input)).origin}`)
    return new Response('{}', { status: 404 })
  })
  for (const server of [HUB, OTHER]) {
    await store.upsertServer(server)
    await store.setSession(server.id, signInWrite({ token: tokenOf(server.id), refreshToken: 'csr' }))
  }
  await store.setActive(HUB.id)
  mountScreen(React.createElement(Probe))
  await vi.waitFor(() => expect(seen.server?.loading).toBe(false))
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  seen.server = null
})

it.each<[string, string, (server: ServerContextValue) => Promise<unknown>]>([
  ['signing out', HUB.id, (server) => server.signOut()],
  ['signing out of another saved hub', OTHER.id, (server) => server.signOutServer(OTHER.id)],
  ['removing a hub', OTHER.id, (server) => server.removeServer(OTHER.id)],
])('%s', async (_name, id, leave) => {
  await act(async () => {
    if (seen.server === null) throw new Error('not mounted')
    await leave(seen.server)
  })
  expect(happened.slice(0, 2)).toEqual([`stop ${id}`, `logout ${id}`])
})
