/**
 * @vitest-environment jsdom
 *
 * What an app of the kit read for one person is not served to the next one on the same hub (planning#1696). Its cache key
 * names no person: each person has a query client of his own (`use-person-client.ts`). Real `ServerProvider` and
 * `useCapQuery`.
 */
import { act, cleanup } from '@testing-library/react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import React, { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ServerStore } from '../../connection/server-store.js'
import { useCapQuery } from '../../plugins/viewer-kit.js'
import { mountScreen } from '../../testing/mount.js'
import { setHubResponses } from '../../testing/hub-stub.js'
import { asyncKvStore } from '../kv-async-storage.js'
import { secureKvStore } from '../kv-secure-storage.js'
import { useServer, type ServerContextValue } from '../ServerProvider.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

// Three pieces of the kit load native modules no test can: the navigation package, the remembered navigator and the
// files shared to an app.
vi.mock('@react-navigation/native', async () => ({ NavigationContext: (await import('react')).createContext(undefined) }))
vi.mock('../../plugins/remembering-navigation.js', () => ({ useNonRestorableRoute: () => undefined }))
vi.mock('../../plugins/kit-shared-files.js', () => ({ useKitSharedFiles: () => undefined }))

const HUB = { id: 'http://hub.test:8080', label: 'hub', serverUrl: 'http://hub.test:8080' }

let server: ServerContextValue | null = null
/** Every value the app's page was drawn with, and who was signed in then. */
let drawn: { readonly token: string | null; readonly data: unknown }[] = []

function AppPage(): null {
  const current = useServer()
  // Fresh for ever: only another cache makes the next person ask again.
  const read = useCapQuery('notes', 'list', undefined, { staleTimeMs: Number.POSITIVE_INFINITY, keepPrevious: true })
  useEffect(() => {
    server = current
    drawn.push({ token: current.token, data: read.data })
  })
  return null
}

const settle = (): Promise<void> => act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
const signIn = (token: string): Promise<void> =>
  act(async () => {
    await server?.save(HUB, { token, refreshToken: `refresh-${token}` })
  })

beforeEach(async () => {
  await AsyncStorage.clear()
  await new ServerStore(asyncKvStore, { secrets: secureKvStore }).removeServer(HUB.id)
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })))
  server = null
  drawn = []
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('the kit cache of an app', () => {
  it.each([
    ['after a sign-out', true],
    ['after a sign-in over a live session', false],
  ])('serves nothing of the previous person %s', async (_name, signOutFirst) => {
    mountScreen(React.createElement(AppPage))
    await vi.waitFor(() => expect(server?.loading).toBe(false))
    setHubResponses({ 'notes.list': 'notes of A' })
    await signIn('token-a')
    await vi.waitFor(() => expect(drawn.at(-1)?.data).toBe('notes of A'))

    setHubResponses({ 'notes.list': () => new Promise(() => undefined) })
    if (signOutFirst) {
      await act(async () => {
        await server?.signOut()
      })
    }
    drawn = []
    await signIn('token-b')
    await settle()

    expect(drawn.filter((draw) => draw.token === 'token-b').length).toBeGreaterThan(0)
    expect(drawn.filter((draw) => draw.token === 'token-b' && draw.data !== undefined)).toEqual([])
  })
})
