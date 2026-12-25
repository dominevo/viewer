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
import { trailUploads } from '../../personal-device/trail-upload.js'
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
/** How long iOS takes to give an upload back. */
let cancelling: () => Promise<unknown> = async () => undefined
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
  cancelling = () => new Promise((resolve) => setTimeout(resolve, 20))
  vi.spyOn(trailUploads, 'cancel').mockImplementation(async (serverId) => {
    await cancelling()
    happened.push(`cancelled ${serverId}`)
  })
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

const WAYS_OUT: readonly [string, string, (server: ServerContextValue) => Promise<unknown>][] = [
  ['signing out', HUB.id, (server) => server.signOut()],
  ['signing out of another saved hub', OTHER.id, (server) => server.signOutServer(OTHER.id)],
  ['removing a hub', OTHER.id, (server) => server.removeServer(OTHER.id)],
]
async function leaveBy(leave: (server: ServerContextValue) => Promise<unknown>): Promise<void> {
  await act(async () => {
    if (seen.server === null) throw new Error('not mounted')
    await leave(seen.server)
  })
}

it.each(WAYS_OUT)('%s: what iOS still has to upload is over too, before the hub is told', async (_name, id, leave) => {
  await leaveBy(leave)
  expect(happened.slice(0, 3)).toEqual([`stop ${id}`, `cancelled ${id}`, `logout ${id}`])
})

it.each<[string, () => Promise<unknown>]>([
  ['never answers', () => new Promise(() => undefined)],
  ['fails', async () => Promise.reject(new Error('busy'))],
])('iOS %s: the sign-out goes on after 2 s at most', async (_name, answer) => {
  cancelling = answer
  const from = Date.now()
  await leaveBy((server) => server.signOutServer(OTHER.id))
  expect(happened.slice(0, 2)).toEqual([`stop ${OTHER.id}`, `logout ${OTHER.id}`])
  // The deletion after it waits 2 s too.
  expect(Date.now() - from).toBeLessThan(6_000)
}, 10_000)
