/**
 * @vitest-environment jsdom
 *
 * Web, two tabs and two hubs (planning#1558): while this tab is on the second
 * hub, somebody else signs in to the first one from the other tab. Back on the
 * first hub, this tab still holds the previous person's grids. Run with the real
 * stores and the real sync engine: none of them may reach the next account.
 */
import { act, cleanup } from '@testing-library/react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import React, { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { buildAccountSections } from '../../account/account-sections.js'
import { ACCOUNT_SYNC_META_KEY, createAccountSettingsSync } from '../../account/account-settings-sync.js'
import { createMemoryAccountPort, type MemoryAccountPort } from '../../account/memory-account-port.js'
import { userIdOf } from '../../auth/session-token.js'
import { ServerStore, signInWrite } from '../../connection/server-store.js'
import { GRIDS_STORAGE_KEY, useGridStore } from '../../store/grid-store.js'
import { scopedStorageKey, useServerScopeStore } from '../../store/server-scope.js'
import { useWallSpansStore } from '../../store/wall-spans-store.js'
import { TEST_SERVER_ID, mountScreen } from '../../testing/mount.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { asyncKvStore } from '../kv-async-storage.js'
import { secureKvStore } from '../kv-secure-storage.js'
import { useServer, type ServerContextValue } from '../ServerProvider.js'

const page = vi.hoisted(() => ({ reload: vi.fn() }))
vi.mock('../../lib/reload-page.js', () => ({ reloadPage: page.reload }))
vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const FIRST = { id: TEST_SERVER_ID, label: 'first', serverUrl: 'http://first.test:8080' }
const SECOND = { id: 'second-hub', label: 'second', serverUrl: 'http://second.test:8080' }
const GRID_OF_A = 'Grid of A'

const store = new ServerStore(asyncKvStore, { secrets: secureKvStore })

function tokenOf(userId: string, session: number): string {
  const claims = { userId, session, exp: Math.floor(Date.now() / 1000) + 7200 }
  return `h.${Buffer.from(JSON.stringify(claims)).toString('base64')}.s`
}
const A = tokenOf('user-a', 1)
const A_RENEWED = tokenOf('user-a', 2)
// One person, two hubs: each hub gives him an id of its own.
const A_ON_SECOND = tokenOf('user-a-on-second', 1)
const B = tokenOf('user-b', 1)

const seen: { server: ServerContextValue | null } = { server: null }
let accounts: ReadonlyMap<string, MemoryAccountPort> = new Map()

function live(): ServerContextValue {
  if (seen.server === null) throw new Error('not mounted')
  return seen.server
}

function accountOf(userId: string): MemoryAccountPort {
  const port = accounts.get(userId)
  if (port === undefined) throw new Error(`no account for ${userId}`)
  return port
}

/** The app while somebody is signed in: the hub is bound and his account is synced. */
function SignedInApp(): null {
  const server = useServer()
  useEffect(() => {
    seen.server = server
  })
  const userId = server.token === null ? null : userIdOf(server.token)
  const serverId = server.server?.id ?? null
  useEffect(() => {
    if (userId === null || serverId === null) return undefined
    useServerScopeStore.getState().bind(serverId)
    const sync = createAccountSettingsSync({
      port: accountOf(userId),
      sections: buildAccountSections(),
      storage: AsyncStorage,
    })
    void sync.start(serverId)
    return () => sync.stop()
  }, [userId, serverId])
  return null
}

const puts = (userId: string): readonly string[] => accountOf(userId).calls.filter((call) => call.startsWith('put:'))
const settle = (): Promise<void> => act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)))
const gridNames = (): readonly string[] => useGridStore.getState().grids.map((grid) => grid.name)

async function switchTo(serverId: string): Promise<void> {
  await act(async () => {
    expect((await live().switchServer(serverId)).status).toBe('switched')
  })
  await settle()
}

/** A is signed in to both hubs, made a grid on the first one, and is on the second. */
async function onSecondHubAsA(): Promise<void> {
  await store.upsertServer(FIRST)
  await store.setSession(FIRST.id, signInWrite({ token: A, refreshToken: 'refresh-a' }))
  await store.upsertServer(SECOND)
  await store.setSession(SECOND.id, signInWrite({ token: A_ON_SECOND, refreshToken: 'refresh-a2' }))
  await store.setActive(FIRST.id)
  mountScreen(React.createElement(SignedInApp))
  await vi.waitFor(() => expect(seen.server?.loading).toBe(false))
  await act(async () => {
    await Promise.all([useGridStore.getState().hydrate(), useWallSpansStore.getState().hydrate()])
  })
  act(() => {
    useGridStore.getState().createGrid(GRID_OF_A, 'Grid', FIRST.id)
  })
  await vi.waitFor(async () => expect(await AsyncStorage.getItem(GRIDS_STORAGE_KEY)).toContain(GRID_OF_A))
  await switchTo(SECOND.id)
  expect(live().token).toBe(A_ON_SECOND)
}

/** B's account, and what his sign-in in the other tab leaves in the shared storage. */
async function otherTabSignsInB(): Promise<void> {
  const row = accountOf('user-b').writeAsAnotherDevice('viewer.grids', { grids: [] })
  await AsyncStorage.setItem(GRIDS_STORAGE_KEY, '[]')
  await AsyncStorage.setItem(
    scopedStorageKey(ACCOUNT_SYNC_META_KEY, FIRST.id),
    JSON.stringify({ 'viewer.grids': { revision: row.revision, base: row.value } }),
  )
  await store.setSession(FIRST.id, signInWrite({ token: B, refreshToken: 'refresh-b' }))
}

beforeEach(async () => {
  setTestPlatform('web')
  await AsyncStorage.clear()
  useGridStore.setState({ grids: [], hydrated: false })
  accounts = new Map(['user-a', 'user-a-on-second', 'user-b'].map((userId) => [userId, createMemoryAccountPort()]))
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{}', { status: 404 })),
  )
})

afterEach(async () => {
  cleanup()
  setTestPlatform('ios')
  page.reload.mockClear()
  vi.unstubAllGlobals()
  await store.removeServer(FIRST.id)
  await store.removeServer(SECOND.id)
  seen.server = null
})

describe('a switch back to a hub this tab was signed in to', () => {
  it('starts again when somebody else signed in there from another tab, and sends him nothing', async () => {
    await onSecondHubAsA()
    await otherTabSignsInB()
    expect(gridNames()).toContain(GRID_OF_A)
    await switchTo(FIRST.id)

    expect(JSON.stringify(accountOf('user-b').row('viewer.grids')?.value)).not.toContain(GRID_OF_A)
    expect(puts('user-b')).toEqual([])
    expect(page.reload).toHaveBeenCalledTimes(1)
    // The page that starts next opens on that hub, as him, with his copies.
    expect(await store.getActiveServerId()).toBe(FIRST.id)
    expect(await store.getToken(FIRST.id)).toBe(B)
    expect(await AsyncStorage.getItem(GRIDS_STORAGE_KEY)).toBe('[]')
  })

  it('does not start again for the same person, also when another tab renewed his session', async () => {
    await onSecondHubAsA()
    await switchTo(FIRST.id)
    expect(live().token).toBe(A)
    await switchTo(SECOND.id)
    await store.setSession(FIRST.id, signInWrite({ token: A_RENEWED, refreshToken: 'refresh-a3' }))
    await switchTo(FIRST.id)

    expect(live().token).toBe(A_RENEWED)
    expect(page.reload).not.toHaveBeenCalled()
    expect(gridNames()).toContain(GRID_OF_A)
  })
})
