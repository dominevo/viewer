/**
 * @vitest-environment jsdom
 *
 * Web, two tabs, and a page that LOADED with somebody's data (planning#1558):
 * the stores read the previous person's copies from storage, on the login screen
 * or on another hub, so no session of his was ever live here. Then the other tab
 * makes the stored copies B's. Run with the real stores and the real sync
 * engine: nothing this page read may reach B's account.
 */
import { act, cleanup } from '@testing-library/react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import React, { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { buildAccountSections } from '../../account/account-sections.js'
import { ACCOUNT_SYNC_META_KEY, createAccountSettingsSync } from '../../account/account-settings-sync.js'
import { createMemoryAccountPort, type MemoryAccountPort } from '../../account/memory-account-port.js'
import { userIdOf } from '../../auth/session-token.js'
import { ServerStore, sessionTokenKey, signInWrite } from '../../connection/server-store.js'
import { GRIDS_STORAGE_KEY, useGridStore } from '../../store/grid-store.js'
import { scopedStorageKey, useServerScopeStore } from '../../store/server-scope.js'
import { useWallSpansStore } from '../../store/wall-spans-store.js'
import { TEST_SERVER_ID, mountScreen } from '../../testing/mount.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { asyncKvStore } from '../kv-async-storage.js'
import { secureKvStore } from '../kv-secure-storage.js'
import { PERSON_LEFT_STORAGE_KEY } from '../person-handover.js'
import { useServer, type ServerContextValue } from '../ServerProvider.js'

const page = vi.hoisted(() => ({ reload: vi.fn() }))
vi.mock('../../lib/reload-page.js', () => ({ reloadPage: page.reload }))
vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const FIRST = { id: TEST_SERVER_ID, label: 'first', serverUrl: 'http://first.test:8080' }
const SECOND = { id: 'second-hub', label: 'second', serverUrl: 'http://second.test:8080' }
const NOTE = scopedStorageKey(PERSON_LEFT_STORAGE_KEY, FIRST.id)
const GRID_OF_A = 'Grid of A'
const GRID_OF_B = 'Grid of B'
const HOUR_S = 3600

const store = new ServerStore(asyncKvStore, { secrets: secureKvStore })

function tokenOf(userId: string, session: number, livesForS: number = 2 * HOUR_S): string {
  const claims = { userId, session, exp: Math.floor(Date.now() / 1000) + livesForS }
  return `h.${Buffer.from(JSON.stringify(claims)).toString('base64')}.s`
}
const A = tokenOf('user-a', 1)
const A_AGAIN = tokenOf('user-a', 2)
const A_EXPIRED = tokenOf('user-a', 3, -HOUR_S)
// One person, two hubs: each hub gives him an id of its own.
const A_ON_SECOND = tokenOf('user-a-on-second', 1)
const B = tokenOf('user-b', 1)
const B_AGAIN = tokenOf('user-b', 2)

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
    if (serverId === null) return undefined
    // Also on the login screen, as `ServerScopeBinder` does.
    useServerScopeStore.getState().bind(serverId)
    if (userId === null) return undefined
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
const gridsAt = (userId: string): string => JSON.stringify(accountOf(userId).row('viewer.grids')?.value ?? null)
const gridNames = (): readonly string[] => useGridStore.getState().grids.map((grid) => grid.name)
const settle = (): Promise<void> => act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)))

/** A page load: every store empty, then read from storage; nothing else is remembered. */
async function loadPage(): Promise<void> {
  cleanup()
  seen.server = null
  useGridStore.setState({ grids: [], hydrated: false })
  await useGridStore.getState().hydrate()
  // Waits for a hub to be bound: the other half of what the grids are synced with.
  void useWallSpansStore.getState().hydrate()
  mountScreen(React.createElement(SignedInApp))
  await vi.waitFor(() => expect(seen.server?.loading).toBe(false))
  await settle()
}

/** What is stored for the first hub: a grid of the name given. */
async function storeGrid(name: string): Promise<void> {
  useGridStore.setState({ grids: [], hydrated: false })
  await useGridStore.getState().hydrate()
  useGridStore.getState().createGrid(name, 'Grid', FIRST.id)
  await vi.waitFor(async () => expect(await AsyncStorage.getItem(GRIDS_STORAGE_KEY)).toContain(name))
}

/** The hub ended A's session here, some time before the page loaded. */
async function endedSessionOfA(): Promise<void> {
  await store.upsertServer(FIRST)
  await store.setActive(FIRST.id)
  await storeGrid(GRID_OF_A)
  await AsyncStorage.setItem(NOTE, JSON.stringify({ userId: 'user-a' }))
}

/** B's account, and what his sign-in in the other tab leaves in the shared storage. */
async function otherTabSignsInB(): Promise<void> {
  const memory = useGridStore.getState()
  const kept = { grids: memory.grids, hydrated: memory.hydrated }
  await AsyncStorage.setItem(GRIDS_STORAGE_KEY, '[]')
  await storeGrid(GRID_OF_B)
  const row = accountOf('user-b').writeAsAnotherDevice('viewer.grids', { grids: useGridStore.getState().grids })
  // This tab saw none of it.
  useGridStore.setState(kept)
  await AsyncStorage.setItem(
    scopedStorageKey(ACCOUNT_SYNC_META_KEY, FIRST.id),
    JSON.stringify({ 'viewer.grids': { revision: row.revision, base: row.value } }),
  )
  await store.upsertServer(FIRST)
  await store.setSession(FIRST.id, signInWrite({ token: B, refreshToken: 'refresh-b' }))
  await AsyncStorage.removeItem(NOTE)
}

async function signIn(token: string): Promise<void> {
  await act(() => live().save(FIRST, { token, refreshToken: 'refresh-new' }))
  await settle()
}

/** The page starts again, and B's account and stored copies are as he left them. */
async function expectStartedAgainForB(): Promise<void> {
  expect(gridsAt('user-b')).toContain(GRID_OF_B)
  expect(gridsAt('user-b')).not.toContain(GRID_OF_A)
  expect(puts('user-b')).toEqual([])
  expect(page.reload).toHaveBeenCalledTimes(1)
  const stored = await AsyncStorage.getItem(GRIDS_STORAGE_KEY)
  expect(stored).toContain(GRID_OF_B)
  expect(stored).not.toContain(GRID_OF_A)
}

beforeEach(async () => {
  setTestPlatform('web')
  await AsyncStorage.clear()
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

describe('a page loaded on the login screen', () => {
  it('starts again for who signed in from the other tab, when a note says whose data it read', async () => {
    await endedSessionOfA()
    await loadPage()
    expect(gridNames()).toEqual([GRID_OF_A])
    await otherTabSignsInB()
    await signIn(B_AGAIN)
    await expectStartedAgainForB()
  })

  it('hears the other tab sign somebody else in, and not the same person', async () => {
    await endedSessionOfA()
    await loadPage()
    await otherTabSignsInB()
    const told = (newValue: string): boolean =>
      window.dispatchEvent(new StorageEvent('storage', { key: sessionTokenKey(FIRST.id), newValue }))
    told(A_AGAIN)
    await settle()
    expect(page.reload).not.toHaveBeenCalled()
    told(B)
    await vi.waitFor(() => expect(page.reload).toHaveBeenCalledTimes(1))
    await expectStartedAgainForB()
  })

  it('starts again when nothing says whose data it read', async () => {
    await endedSessionOfA()
    await AsyncStorage.removeItem(NOTE)
    await loadPage()
    expect(gridNames()).toEqual([GRID_OF_A])
    await otherTabSignsInB()
    await signIn(B_AGAIN)
    await expectStartedAgainForB()
  })

  it('starts again when it read nothing: empty is not what he has either', async () => {
    await store.upsertServer(FIRST)
    await store.setActive(FIRST.id)
    await loadPage()
    await otherTabSignsInB()
    await signIn(B_AGAIN)
    await expectStartedAgainForB()
  })

  it('keeps the data of the same person who signs in again, without starting again', async () => {
    await endedSessionOfA()
    await loadPage()
    await signIn(A_AGAIN)
    expect(live().token).toBe(A_AGAIN)
    expect(page.reload).not.toHaveBeenCalled()
    expect(gridNames()).toEqual([GRID_OF_A])
    expect(gridsAt('user-a')).toContain(GRID_OF_A)
  })

  it('knows the same person by his expired session', async () => {
    await endedSessionOfA()
    await AsyncStorage.removeItem(NOTE)
    await store.setSession(FIRST.id, signInWrite({ token: A_EXPIRED, refreshToken: null }))
    await loadPage()
    expect(live().token).toBeNull()
    await signIn(A_AGAIN)
    expect(live().token).toBe(A_AGAIN)
    expect(page.reload).not.toHaveBeenCalled()
    expect(gridNames()).toEqual([GRID_OF_A])
  })

  it('signs in on a clean install without starting again', async () => {
    await loadPage()
    await signIn(B)
    expect(live().token).toBe(B)
    expect(page.reload).not.toHaveBeenCalled()
  })
})

describe('a page loaded on another hub', () => {
  async function onSecondHubAsA(tokenOnFirst: string): Promise<void> {
    await store.upsertServer(FIRST)
    await store.setSession(FIRST.id, signInWrite({ token: tokenOnFirst, refreshToken: 'refresh-a' }))
    await store.upsertServer(SECOND)
    await store.setSession(SECOND.id, signInWrite({ token: A_ON_SECOND, refreshToken: 'refresh-a2' }))
    await store.setActive(SECOND.id)
    await storeGrid(GRID_OF_A)
    await loadPage()
    expect(live().token).toBe(A_ON_SECOND)
  }

  async function switchToFirst(): Promise<void> {
    await act(async () => {
      expect((await live().switchServer(FIRST.id)).status).toBe('switched')
    })
    await settle()
  }

  it('starts again on the switch to a hub where the other tab signed somebody else in', async () => {
    await onSecondHubAsA(A)
    await otherTabSignsInB()
    await switchToFirst()
    await expectStartedAgainForB()
    expect(await store.getActiveServerId()).toBe(FIRST.id)
    expect(await store.getToken(FIRST.id)).toBe(B)
  })

  it('starts again when the same person went on there in the other tab', async () => {
    await onSecondHubAsA(A)
    const grids = useGridStore.getState().grids.map((grid) => ({ ...grid, name: 'Renamed by A' }))
    const row = accountOf('user-a').writeAsAnotherDevice('viewer.grids', { grids, wallSpans: {} })
    await AsyncStorage.setItem(GRIDS_STORAGE_KEY, JSON.stringify(grids))
    await AsyncStorage.setItem(
      scopedStorageKey(ACCOUNT_SYNC_META_KEY, FIRST.id),
      JSON.stringify({ 'viewer.grids': { revision: row.revision, base: row.value } }),
    )
    await switchToFirst()
    expect(gridsAt('user-a')).toContain('Renamed by A')
    expect(gridsAt('user-a')).not.toContain(GRID_OF_A)
    expect(page.reload).toHaveBeenCalledTimes(1)
  })

  it('goes back and forth between his hubs without starting again', async () => {
    await onSecondHubAsA(A)
    for (const id of [FIRST.id, SECOND.id, FIRST.id]) {
      await act(() => live().switchServer(id))
      await settle()
    }
    expect(live().token).toBe(A)
    expect(gridsAt('user-a')).toContain(GRID_OF_A)
    expect(page.reload).not.toHaveBeenCalled()
  })

  it('switches as before when the same person is still signed in there', async () => {
    await onSecondHubAsA(A)
    await store.setSession(FIRST.id, signInWrite({ token: A_AGAIN, refreshToken: 'refresh-a3' }))
    await switchToFirst()
    expect(live().token).toBe(A_AGAIN)
    expect(page.reload).not.toHaveBeenCalled()
    expect(gridNames()).toEqual([GRID_OF_A])
  })
})
