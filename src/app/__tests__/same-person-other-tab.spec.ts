/**
 * @vitest-environment jsdom
 *
 * Web, two tabs, ONE person (planning#1558): his session ends in this tab, he
 * goes on in the other one, then signs in here again. What is stored is newer
 * than what this tab holds, and the stored sync base says otherwise: this tab's
 * old values, or its emptied stores, would go to his account as edits. Run with
 * the real stores and the real sync engine.
 */
import { act, cleanup } from '@testing-library/react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import React, { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { buildAccountSections } from '../../account/account-sections.js'
import { ACCOUNT_SYNC_META_KEY, createAccountSettingsSync } from '../../account/account-settings-sync.js'
import { useAccountSyncStore } from '../../account/account-sync-store.js'
import { createMemoryAccountPort, type MemoryAccountPort } from '../../account/memory-account-port.js'
import { ServerStore, signInWrite } from '../../connection/server-store.js'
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

const HUB = { id: TEST_SERVER_ID, label: 'hub', serverUrl: 'http://hub.test:8080' }
const META = scopedStorageKey(ACCOUNT_SYNC_META_KEY, HUB.id)
const NOTE = scopedStorageKey(PERSON_LEFT_STORAGE_KEY, HUB.id)
const OLD_NAME = 'Old name'
const NEW_NAME = 'New name'

const store = new ServerStore(asyncKvStore, { secrets: secureKvStore })

function tokenOf(session: number): string {
  const claims = { userId: 'user-a', session, exp: Math.floor(Date.now() / 1000) + 7200 }
  return `h.${Buffer.from(JSON.stringify(claims)).toString('base64')}.s`
}
const HERE = tokenOf(1)
const OTHER_TAB = tokenOf(2)
const HERE_AGAIN = tokenOf(3)

const seen: { server: ServerContextValue | null } = { server: null }
let account: MemoryAccountPort = createMemoryAccountPort()

function live(): ServerContextValue {
  if (seen.server === null) throw new Error('not mounted')
  return seen.server
}

/** The app: the hub is bound, and the account is synced while somebody is signed in. */
function App(): null {
  const server = useServer()
  useEffect(() => {
    seen.server = server
  })
  const signedIn = server.token !== null
  const serverId = server.server?.id ?? null
  useEffect(() => {
    if (serverId === null) return undefined
    useServerScopeStore.getState().bind(serverId)
    if (!signedIn) return undefined
    const sync = createAccountSettingsSync({ port: account, sections: buildAccountSections(), storage: AsyncStorage })
    useAccountSyncStore.getState().setSync(sync)
    void sync.start(serverId)
    return () => {
      sync.stop()
      useAccountSyncStore.getState().setSync(null)
    }
  }, [signedIn, serverId])
  return null
}

const gridsOfAccount = (): string => JSON.stringify(account.row('viewer.grids')?.value ?? null)
const gridNames = (): readonly string[] => useGridStore.getState().grids.map((grid) => grid.name)
const settle = (): Promise<void> => act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)))

async function loadPage(): Promise<void> {
  cleanup()
  seen.server = null
  useGridStore.setState({ grids: [], hydrated: false })
  await useGridStore.getState().hydrate()
  // Waits for a hub to be bound: the other half of what the grids are synced with.
  void useWallSpansStore.getState().hydrate()
  mountScreen(React.createElement(App))
  await vi.waitFor(() => expect(seen.server?.loading).toBe(false))
  await settle()
}

/** Signed in here, with one grid that the account has too. */
async function signedInHere(): Promise<void> {
  await store.upsertServer(HUB)
  await store.setSession(HUB.id, signInWrite({ token: HERE, refreshToken: 'refresh-1' }))
  await store.setActive(HUB.id)
  await loadPage()
  act(() => {
    useGridStore.getState().createGrid(OLD_NAME, 'Grid', HUB.id)
  })
  await act(async () => {
    await useAccountSyncStore.getState().sync?.flush()
  })
  expect(gridsOfAccount()).toContain(OLD_NAME)
  expect(await AsyncStorage.getItem(META)).toContain(OLD_NAME)
}

async function hubEndsSessionHere(): Promise<void> {
  await act(async () => {
    await live().renewSession('scheduled')
  })
  await vi.waitFor(() => expect(live().token).toBeNull())
  expect(gridNames()).toEqual([OLD_NAME])
}

interface StoredCopies {
  readonly grids: string
  readonly meta: string
}

async function storedCopies(): Promise<StoredCopies> {
  return { grids: (await AsyncStorage.getItem(GRIDS_STORAGE_KEY)) ?? '', meta: (await AsyncStorage.getItem(META)) ?? '' }
}

/** What his sign-in in the other tab leaves in the shared storage. */
async function otherTabSignsIn(copies: StoredCopies): Promise<void> {
  await AsyncStorage.setItem(GRIDS_STORAGE_KEY, copies.grids)
  await AsyncStorage.setItem(META, copies.meta)
  await store.setSession(HUB.id, signInWrite({ token: OTHER_TAB, refreshToken: 'refresh-2' }))
  await AsyncStorage.removeItem(NOTE)
}

/** He signs in in the other tab, and renames the grid there. */
async function otherTabRenames(): Promise<StoredCopies> {
  const before = await storedCopies()
  const grids = useGridStore.getState().grids.map((grid) => ({ ...grid, name: NEW_NAME }))
  const row = account.writeAsAnotherDevice('viewer.grids', { grids, wallSpans: {} })
  const parsed: unknown = JSON.parse(before.meta)
  const meta = { ...(typeof parsed === 'object' ? parsed : {}), 'viewer.grids': { revision: row.revision, base: row.value } }
  const copies = { grids: JSON.stringify(grids), meta: JSON.stringify(meta) }
  await otherTabSignsIn(copies)
  return copies
}

async function signInHereAgain(): Promise<void> {
  await act(() => live().save(HUB, { token: HERE_AGAIN, refreshToken: 'refresh-3' }))
  await settle()
}

async function expectStartedAgain(name: string): Promise<void> {
  expect(gridsOfAccount()).toContain(name)
  expect(page.reload).toHaveBeenCalledTimes(1)
  expect(await AsyncStorage.getItem(GRIDS_STORAGE_KEY)).toContain(name)
  // The page that starts next reads all of it, and has no reason to start again.
  await loadPage()
  expect(live().token).toBe(HERE_AGAIN)
  expect(gridNames()).toEqual([name])
  expect(gridsOfAccount()).toContain(name)
  expect(page.reload).toHaveBeenCalledTimes(1)
}

beforeEach(async () => {
  setTestPlatform('web')
  await AsyncStorage.clear()
  account = createMemoryAccountPort()
  const refused = { error: { json: { message: 'UNAUTHORIZED', data: { code: 'UNAUTHORIZED', httpStatus: 401 } } } }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: unknown) => {
      const url = String(input)
      if (url.endsWith('/api/release-identity')) {
        return new Response(JSON.stringify({ productVersion: null, serverVersion: null }), { status: 200 })
      }
      if (url.includes('auth.refreshSession')) {
        return new Response(JSON.stringify(refused), { status: 401, headers: { 'content-type': 'application/json' } })
      }
      return new Response('{}', { status: 404 })
    }),
  )
})

afterEach(async () => {
  cleanup()
  setTestPlatform('ios')
  page.reload.mockClear()
  vi.unstubAllGlobals()
  await store.removeServer(HUB.id)
  seen.server = null
})

describe('the same person, back from another tab', () => {
  it('signed out here: his emptied stores are not sent as deletions', async () => {
    await signedInHere()
    const copies = await storedCopies()
    await act(async () => {
      await live().signOut()
    })
    expect(gridNames()).toEqual([])
    expect(await AsyncStorage.getItem(META)).toBeNull()
    // Nothing changed at the hub: the other tab stores the very same base.
    await otherTabSignsIn(copies)
    await signInHereAgain()
    await expectStartedAgain(OLD_NAME)
  })

  it('ended by the hub here: his older values are not sent over the newer ones', async () => {
    await signedInHere()
    await hubEndsSessionHere()
    await otherTabRenames()
    await signInHereAgain()
    expect(gridsOfAccount()).not.toContain(OLD_NAME)
    await expectStartedAgain(NEW_NAME)
  })

  it('the same when the hub ended the other tab’s session too', async () => {
    await signedInHere()
    await hubEndsSessionHere()
    await otherTabRenames()
    await AsyncStorage.setItem(NOTE, JSON.stringify({ userId: 'user-a' }))
    await store.clearToken(HUB.id, 'hub-refused-session')
    await signInHereAgain()
    expect(gridsOfAccount()).not.toContain(OLD_NAME)
    await expectStartedAgain(NEW_NAME)
  })
})

describe('the same person, one tab', () => {
  it('signs out and in without starting again', async () => {
    await signedInHere()
    await act(async () => {
      await live().signOut()
    })
    await signInHereAgain()
    expect(live().token).toBe(HERE_AGAIN)
    expect(page.reload).not.toHaveBeenCalled()
    expect(gridNames()).toEqual([OLD_NAME])
  })

  it('signs in after the hub ended his session without starting again', async () => {
    await signedInHere()
    await hubEndsSessionHere()
    await signInHereAgain()
    expect(live().token).toBe(HERE_AGAIN)
    expect(page.reload).not.toHaveBeenCalled()
    expect(gridNames()).toEqual([OLD_NAME])
  })

  it('signs in on a page loaded after his session ended without starting again', async () => {
    await signedInHere()
    await hubEndsSessionHere()
    // Written by the page before this one: nothing here has seen it.
    const { meta } = await storedCopies()
    await AsyncStorage.setItem(META, meta.replace('{', '{"writtenBy":"the page before",'))
    await loadPage()
    await signInHereAgain()
    expect(live().token).toBe(HERE_AGAIN)
    expect(page.reload).not.toHaveBeenCalled()
    expect(gridNames()).toEqual([OLD_NAME])
  })
})
