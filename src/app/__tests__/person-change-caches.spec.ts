/**
 * @vitest-environment jsdom
 *
 * Nothing one person was answered is served to the next one on the same hub
 * (planning#1558), through the real `ServerProvider`: not after a sign-out, not
 * after a sign-in over a live session, not after the hub ended the session, and
 * not by a request that was still in flight. A renewal keeps every answer.
 */
import { act, cleanup } from '@testing-library/react'
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import AsyncStorage from '@react-native-async-storage/async-storage'
import React, { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ServerStore } from '../../connection/server-store.js'
import { cameraListCacheKey } from '../../data/camera-list-cache.js'
import { mountScreen } from '../../testing/mount.js'
import { useWorkspaceStore } from '../../store/workspace-store.js'
import { ADMIN_ACCESS_TOKEN_KEY } from '../../device-embed/device-embed-url.js'
import { browserStorage, seedSessionIfAbsent } from '../../device-embed/seeded-session.js'
import { asyncKvStore } from '../kv-async-storage.js'
import { secureKvStore } from '../kv-secure-storage.js'
import { useServer, type ServerContextValue } from '../ServerProvider.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const HUB = { id: 'http://hub.test:8080', label: 'hub', serverUrl: 'http://hub.test:8080' }
const OTHER_HUB = { id: 'http://other.test:8080', label: 'other', serverUrl: 'http://other.test:8080' }
/** An answer no per-session prefix names: where the person stopped in a film. */
const POSITION_KEY = ['v2', 'media', 'position'] as const

interface Seen {
  server: ServerContextValue | null
  client: QueryClient | null
  position: string | undefined
}
const seen: Seen = { server: null, client: null, position: undefined }

/** What the hub answers now; each call is counted. */
let answer: () => Promise<string> = () => Promise.resolve('')
let asked = 0

function Probe(): null {
  const server = useServer()
  const client = useQueryClient()
  const position = useQuery({
    queryKey: POSITION_KEY,
    enabled: server.token !== null,
    staleTime: Infinity,
    queryFn: () => {
      asked += 1
      return answer()
    },
  })
  useEffect(() => {
    seen.server = server
    seen.client = client
    seen.position = position.data
  })
  return null
}

const never = (): Promise<string> => new Promise(() => undefined)

function hubAnswers(status: number, body: unknown): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: unknown) => {
      const url = String(input)
      if (url.endsWith('/api/release-identity')) {
        return new Response(JSON.stringify({ productVersion: null, serverVersion: null }), { status: 200 })
      }
      if (url.includes('auth.getServerName')) return new Response('{}', { status: 404 })
      return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    }),
  )
}

async function signIn(token: string, hub = HUB): Promise<void> {
  await act(async () => {
    await seen.server?.save(hub, { token, refreshToken: `refresh-${token}` })
  })
}

async function signedInAsA(): Promise<void> {
  mountScreen(React.createElement(Probe))
  await vi.waitFor(() => expect(seen.server?.loading).toBe(false))
  answer = () => Promise.resolve('position of A')
  await signIn('token-a')
  await vi.waitFor(() => expect(seen.position).toBe('position of A'))
}

const settle = (): Promise<void> => act(async () => new Promise((resolve) => setTimeout(resolve, 20)))

beforeEach(async () => {
  await AsyncStorage.clear()
  const store = new ServerStore(asyncKvStore, { secrets: secureKvStore })
  await store.removeServer(HUB.id)
  await store.removeServer(OTHER_HUB.id)
  hubAnswers(200, { result: { data: { json: { success: true, revoked: 1 } } } })
  asked = 0
  answer = never
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useWorkspaceStore.getState().clear()
  browserStorage()?.removeItem(ADMIN_ACCESS_TOKEN_KEY)
  seen.server = null
  seen.client = null
  seen.position = undefined
})

describe('the next person on the same hub', () => {
  it('is not served an answer of the person who signed out', async () => {
    await signedInAsA()
    answer = never
    await act(async () => {
      await seen.server?.signOut()
    })
    await signIn('token-b')
    await settle()
    expect(asked).toBe(2)
    expect(seen.position).toBeUndefined()
  })

  it('is not served one after signing in over a live session', async () => {
    await signedInAsA()
    answer = never
    await signIn('token-b')
    await settle()
    expect(asked).toBe(2)
    expect(seen.position).toBeUndefined()
  })

  it('is not served one after the hub ended the session', async () => {
    await signedInAsA()
    answer = never
    hubAnswers(401, { error: { json: { message: 'UNAUTHORIZED', data: { code: 'UNAUTHORIZED', httpStatus: 401 } } } })
    await act(async () => {
      await seen.server?.renewSession('scheduled')
    })
    await vi.waitFor(() => expect(seen.server?.token).toBeNull())
    await signIn('token-b')
    await settle()
    expect(seen.position).toBeUndefined()
  })

  it('is not served one after the hub was removed and added again', async () => {
    await signedInAsA()
    answer = never
    await act(async () => {
      await seen.server?.removeServer(HUB.id)
    })
    await signIn('token-b')
    await settle()
    expect(seen.position).toBeUndefined()
  })

  it('never receives an answer or a write that was still on its way', async () => {
    mountScreen(React.createElement(Probe))
    await vi.waitFor(() => expect(seen.server?.loading).toBe(false))
    let land: (value: string) => void = () => undefined
    answer = () => new Promise((resolve) => (land = resolve))
    await signIn('token-a')
    await vi.waitFor(() => expect(asked).toBe(1))
    const clientOfA = seen.client
    answer = never
    await signIn('token-b')
    await act(async () => {
      land('late position of A')
      // What a save's own continuation does when the hub confirms it.
      clientOfA?.setQueryData(POSITION_KEY, 'late write of A')
    })
    await settle()
    expect(seen.position).toBeUndefined()
    expect(seen.client?.getQueryData(POSITION_KEY)).toBeUndefined()
  })
})

describe('the same person', () => {
  it('keeps every answer across a renewal', async () => {
    await signedInAsA()
    hubAnswers(200, { result: { data: { json: { token: 'token-a-renewed', refreshToken: 'refresh-2' } } } })
    const before = seen.client
    await act(async () => {
      await seen.server?.renewSession('scheduled')
    })
    expect(seen.server?.token).toBe('token-a-renewed')
    expect(seen.position).toBe('position of A')
    expect(seen.client).toBe(before)
    expect(asked).toBe(1)
  })

  it('keeps every answer when only the token was exchanged', async () => {
    await signedInAsA()
    await act(async () => {
      await seen.server?.save(HUB, { token: 'token-a-2', refreshToken: null }, { keepRefresh: true })
    })
    expect(seen.position).toBe('position of A')
    expect(asked).toBe(1)
  })
})

describe('what a person leaves on the device', () => {
  const cachedCameras = (): Promise<string | null> => AsyncStorage.getItem(cameraListCacheKey(HUB.serverUrl))

  it('goes with the sign-out: the camera list, the workspace, the seeded frame session', async () => {
    await signedInAsA()
    await AsyncStorage.setItem(cameraListCacheKey(HUB.serverUrl), '{"cameras":[]}')
    useWorkspaceStore.getState().add(101)
    const storage = browserStorage()
    if (storage === null) throw new Error('no storage in this environment')
    seedSessionIfAbsent(storage, 'token-a')
    await act(async () => {
      await seen.server?.signOut()
    })
    expect(storage.getItem(ADMIN_ACCESS_TOKEN_KEY)).toBeNull()
    expect(await cachedCameras()).toBeNull()
    expect(useWorkspaceStore.getState().workspace.members).toEqual([])
  })

  it('goes with a sign-in over a live session', async () => {
    await signedInAsA()
    await AsyncStorage.setItem(cameraListCacheKey(HUB.serverUrl), '{"cameras":[]}')
    useWorkspaceStore.getState().add(101)
    const storage = browserStorage()
    if (storage === null) throw new Error('no storage in this environment')
    seedSessionIfAbsent(storage, 'token-a')
    await signIn('token-b')
    expect(await cachedCameras()).toBeNull()
    expect(useWorkspaceStore.getState().workspace.members).toEqual([])
    expect(storage.getItem(ADMIN_ACCESS_TOKEN_KEY)).toBeNull()
  })

  it('goes with a sign-in where an earlier version signed out without clearing', async () => {
    await AsyncStorage.setItem(cameraListCacheKey(HUB.serverUrl), '{"cameras":[]}')
    mountScreen(React.createElement(Probe))
    await vi.waitFor(() => expect(seen.server?.loading).toBe(false))
    await signIn('token-b')
    expect(await cachedCameras()).toBeNull()
  })

  it('goes with a hub that is removed, active or not', async () => {
    await signedInAsA()
    await signIn('token-other', OTHER_HUB)
    for (const hub of [HUB, OTHER_HUB]) {
      await AsyncStorage.setItem(cameraListCacheKey(hub.serverUrl), '{"cameras":[]}')
      await act(async () => {
        await seen.server?.removeServer(hub.id)
      })
      expect(await AsyncStorage.getItem(cameraListCacheKey(hub.serverUrl))).toBeNull()
    }
  })

  it('goes with a session the hub ended', async () => {
    await signedInAsA()
    await AsyncStorage.setItem(cameraListCacheKey(HUB.serverUrl), '{"cameras":[]}')
    hubAnswers(401, { error: { json: { message: 'UNAUTHORIZED', data: { code: 'UNAUTHORIZED', httpStatus: 401 } } } })
    await act(async () => {
      await seen.server?.renewSession('scheduled')
    })
    await vi.waitFor(() => expect(seen.server?.token).toBeNull())
    expect(await cachedCameras()).toBeNull()
  })

  it('goes with a sign-out of a hub that is not the active one, and only that hub', async () => {
    await signedInAsA()
    await signIn('token-other', OTHER_HUB)
    await AsyncStorage.setItem(cameraListCacheKey(HUB.serverUrl), '{"cameras":[]}')
    await AsyncStorage.setItem(cameraListCacheKey(OTHER_HUB.serverUrl), '{"cameras":[]}')
    await act(async () => {
      await seen.server?.signOutServer(HUB.id)
    })
    expect(await cachedCameras()).toBeNull()
    expect(await AsyncStorage.getItem(cameraListCacheKey(OTHER_HUB.serverUrl))).not.toBeNull()
  })

  it('stays when another hub becomes the active one', async () => {
    await signedInAsA()
    await AsyncStorage.setItem(cameraListCacheKey(HUB.serverUrl), '{"cameras":[]}')
    await signIn('token-other', OTHER_HUB)
    expect(await cachedCameras()).not.toBeNull()
  })
})
