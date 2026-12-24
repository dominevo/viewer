/**
 * @vitest-environment jsdom
 *
 * A sign-out whose clearing does not finish (planning#1558): the app dies in the
 * middle, or the storage refuses. Copies that are gone while the sync base still
 * lists them read as deletions at the next sign-in, and empty the account. Run
 * with the real stores and the real sync engine, on a phone and on the web.
 */
import { act, cleanup } from '@testing-library/react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import React, { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { buildAccountSections } from '../../account/account-sections.js'
import { ACCOUNT_SYNC_META_KEY, createAccountSettingsSync } from '../../account/account-settings-sync.js'
import { useAccountSyncStore } from '../../account/account-sync-store.js'
import { createMemoryAccountPort, type MemoryAccountPort } from '../../account/memory-account-port.js'
import { userIdOf } from '../../auth/session-token.js'
import { ServerStore, signInWrite } from '../../connection/server-store.js'
import { GRIDS_STORAGE_KEY, useGridStore } from '../../store/grid-store.js'
import { scopedStorageKey, useServerScopeStore } from '../../store/server-scope.js'
import { WALL_SPANS_STORAGE_KEY, useWallSpansStore } from '../../store/wall-spans-store.js'
import { TEST_SERVER_ID, mountScreen } from '../../testing/mount.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { asyncKvStore } from '../kv-async-storage.js'
import { secureKvStore } from '../kv-secure-storage.js'
import { PERSON_LEFT_STORAGE_KEY } from '../person-handover.js'
import { useServer, type ServerContextValue } from '../ServerProvider.js'

vi.mock('../../lib/reload-page.js', () => ({ reloadPage: vi.fn() }))
vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const HUB = { id: TEST_SERVER_ID, label: 'hub', serverUrl: 'http://hub.test:8080' }
const META = scopedStorageKey(ACCOUNT_SYNC_META_KEY, HUB.id)
/** Cleared after the grids: half of the copies are gone by then. */
const WALLS = scopedStorageKey(WALL_SPANS_STORAGE_KEY, HUB.id)
const NOTE = scopedStorageKey(PERSON_LEFT_STORAGE_KEY, HUB.id)
const GRID_OF_A = 'Grid of A'
const GRID_OF_B = 'Grid of B'

const store = new ServerStore(asyncKvStore, { secrets: secureKvStore })

function tokenOf(userId: string, session: number): string {
  const claims = { userId, session, exp: Math.floor(Date.now() / 1000) + 7200 }
  return `h.${Buffer.from(JSON.stringify(claims)).toString('base64')}.s`
}
const A = tokenOf('user-a', 1)
const A_AGAIN = tokenOf('user-a', 2)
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

/** The app: the hub is bound, and the account of who is signed in is synced. */
function App(): null {
  const server = useServer()
  useEffect(() => {
    seen.server = server
  })
  const userId = server.token === null ? null : userIdOf(server.token)
  const serverId = server.server?.id ?? null
  useEffect(() => {
    if (serverId === null) return undefined
    useServerScopeStore.getState().bind(serverId)
    if (userId === null) return undefined
    const sync = createAccountSettingsSync({
      port: accountOf(userId),
      sections: buildAccountSections(),
      storage: AsyncStorage,
    })
    useAccountSyncStore.getState().setSync(sync)
    void sync.start(serverId)
    return () => {
      sync.stop()
      useAccountSyncStore.getState().setSync(null)
    }
  }, [userId, serverId])
  return null
}

const gridsAt = (userId: string): string => JSON.stringify(accountOf(userId).row('viewer.grids')?.value ?? null)
const gridNames = (): readonly string[] => useGridStore.getState().grids.map((grid) => grid.name)
const settle = (): Promise<void> => act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)))

/** The app starts: the stores read what is stored, whatever memory held before. */
async function launch(): Promise<void> {
  cleanup()
  vi.restoreAllMocks()
  seen.server = null
  useGridStore.setState({ grids: [], hydrated: false })
  await useGridStore.getState().hydrate()
  // Waits for a hub to be bound: the other half of what the grids are synced with.
  void useWallSpansStore.getState().hydrate()
  mountScreen(React.createElement(App))
  await vi.waitFor(() => expect(seen.server?.loading).toBe(false))
  await settle()
}

async function signedInAsA(): Promise<void> {
  await store.upsertServer(HUB)
  await store.setSession(HUB.id, signInWrite({ token: A, refreshToken: 'refresh-a' }))
  await store.setActive(HUB.id)
  await launch()
  act(() => {
    useGridStore.getState().createGrid(GRID_OF_A, 'Grid', HUB.id)
  })
  await act(async () => {
    await useAccountSyncStore.getState().sync?.flush()
  })
  expect(gridsAt('user-a')).toContain(GRID_OF_A)
  expect(await AsyncStorage.getItem(META)).toContain(GRID_OF_A)
}

/** The removal of `key` answers with `answer`; every other one works. */
function onRemoval(key: string, answer: () => Promise<void>): ReturnType<typeof vi.fn> {
  const reached = vi.fn()
  const remove = AsyncStorage.removeItem.bind(AsyncStorage)
  vi.spyOn(AsyncStorage, 'removeItem').mockImplementation((asked) => {
    if (asked !== key) return remove(asked)
    reached()
    return answer()
  })
  return reached
}

const refuse = (): Promise<void> => Promise.reject(new Error('storage refused'))

function baseCannotBeWritten(): void {
  const write = AsyncStorage.setItem.bind(AsyncStorage)
  vi.spyOn(AsyncStorage, 'setItem').mockImplementation((key, value) => (key === META ? refuse() : write(key, value)))
}

/** He signs out, and the app dies when the clearing comes to the removal of `key`. */
async function diesSigningOutAt(key: string): Promise<void> {
  const reached = onRemoval(key, () => new Promise<void>(() => undefined))
  act(() => {
    void live().signOut()
  })
  await vi.waitFor(() => expect(reached).toHaveBeenCalled())
  await launch()
  expect(live().token).toBeNull()
}

async function signOut(): Promise<void> {
  await act(async () => {
    await live().signOut()
  })
}

async function signIn(token: string): Promise<void> {
  await act(() => live().save(HUB, { token, refreshToken: 'refresh-new' }))
  await settle()
}

/** B has an account of his own, with a grid. */
function accountOfBHasAGrid(): void {
  const grids = useGridStore.getState().grids.map((grid) => ({ ...grid, id: 'grid-b', name: GRID_OF_B }))
  accountOf('user-b').writeAsAnotherDevice('viewer.grids', { grids, wallSpans: {} })
}

async function expectOnlyB(): Promise<void> {
  expect(gridsAt('user-b')).toContain(GRID_OF_B)
  expect(gridsAt('user-b')).not.toContain(GRID_OF_A)
  expect(gridNames()).toEqual([GRID_OF_B])
  expect(await AsyncStorage.getItem(GRIDS_STORAGE_KEY)).not.toContain(GRID_OF_A)
  expect(await AsyncStorage.getItem(NOTE)).toBeNull()
}

beforeEach(async () => {
  await AsyncStorage.clear()
  accounts = new Map(['user-a', 'user-b'].map((userId) => [userId, createMemoryAccountPort()]))
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{}', { status: 404 })),
  )
})

afterEach(async () => {
  cleanup()
  vi.restoreAllMocks()
  setTestPlatform('ios')
  vi.unstubAllGlobals()
  await store.removeServer(HUB.id)
  seen.server = null
})

describe.each(['ios', 'web'] as const)('a sign-out cut short on %s', (platform) => {
  beforeEach(() => setTestPlatform(platform))

  it.each([
    ['the sync base', META],
    ['the copies half way', WALLS],
  ])('killed at the removal of %s: the same person finds his account whole', async (_what, key) => {
    await signedInAsA()
    await diesSigningOutAt(key)
    await signIn(A_AGAIN)
    expect(gridsAt('user-a')).toContain(GRID_OF_A)
    expect(gridNames()).toEqual([GRID_OF_A])
  })

  it.each([
    ['the sync base', META],
    ['the copies half way', WALLS],
  ])('killed at the removal of %s: another person gets none of it', async (_what, key) => {
    await signedInAsA()
    accountOfBHasAGrid()
    await diesSigningOutAt(key)
    await signIn(B)
    await expectOnlyB()
  })

  it('a base that cannot be removed is emptied, and the copies go', async () => {
    await signedInAsA()
    onRemoval(META, refuse)
    await signOut()
    expect(gridNames()).toEqual([])
    expect(await AsyncStorage.getItem(META)).not.toContain(GRID_OF_A)
    await signIn(A_AGAIN)
    if (platform === 'web') await launch()
    expect(gridsAt('user-a')).toContain(GRID_OF_A)
    expect(gridNames()).toEqual([GRID_OF_A])
  })

  it('a base that cannot be touched at all keeps its copies', async () => {
    await signedInAsA()
    onRemoval(META, refuse)
    baseCannotBeWritten()
    await signOut()
    expect(gridNames()).toEqual([GRID_OF_A])
    expect(await AsyncStorage.getItem(META)).toContain(GRID_OF_A)
    await signIn(A_AGAIN)
    expect(gridsAt('user-a')).toContain(GRID_OF_A)
  })

  it('and they are cleared at the next start when another person signed in meanwhile', async () => {
    await signedInAsA()
    accountOfBHasAGrid()
    onRemoval(META, refuse)
    baseCannotBeWritten()
    await signOut()
    await signIn(B)
    expect(gridsAt('user-b')).toContain(GRID_OF_B)
    await launch()
    await expectOnlyB()
  })
})
