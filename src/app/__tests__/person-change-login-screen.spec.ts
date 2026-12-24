/**
 * @vitest-environment jsdom
 *
 * Web, two tabs (planning#1558): this one shows the login screen after the hub
 * ended A's session, and still holds A's camera names in memory. B signs in from
 * the other tab, which makes everything STORED his. Run with the real stores and
 * the real sync engine: nothing of A's may reach B's account.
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
import { CAMERA_PREFS_STORAGE_KEY, useCameraPrefsStore } from '../../store/camera-prefs-store.js'
import { scopedStorageKey } from '../../store/server-scope.js'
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
const PREFS = scopedStorageKey(CAMERA_PREFS_STORAGE_KEY, HUB.id)
const NAME_OF_A = 'Named by A'
const PREFS_OF_B = { byId: { '7': { localName: 'Named by B' } }, order: [7] }

const store = new ServerStore(asyncKvStore, { secrets: secureKvStore })

function tokenOf(userId: string, session: number): string {
  const claims = { userId, session, exp: Math.floor(Date.now() / 1000) + 7200 }
  return `h.${Buffer.from(JSON.stringify(claims)).toString('base64')}.s`
}
const A = tokenOf('user-a', 1)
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

/** The app while somebody is signed in: his account is synced, as `AccountSyncBridge` does. */
function SignedInApp(): null {
  const server = useServer()
  const { token } = server
  useEffect(() => {
    seen.server = server
  })
  const userId = token === null ? null : userIdOf(token)
  useEffect(() => {
    if (userId === null) return undefined
    const sync = createAccountSettingsSync({
      port: accountOf(userId),
      sections: buildAccountSections(),
      storage: AsyncStorage,
    })
    void sync.start(HUB.id)
    return () => sync.stop()
  }, [userId])
  return null
}

const puts = (userId: string): readonly string[] => accountOf(userId).calls.filter((call) => call.startsWith('put:'))
const settle = (): Promise<void> => act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)))

/** A signed in, named a camera, and the hub ended the session: the login screen. */
async function endedSessionOfA(): Promise<void> {
  await store.upsertServer(HUB)
  await store.setSession(HUB.id, signInWrite({ token: A, refreshToken: 'refresh-a' }))
  await store.setActive(HUB.id)
  mountScreen(React.createElement(SignedInApp))
  await vi.waitFor(() => expect(seen.server?.loading).toBe(false))
  await act(() => useCameraPrefsStore.getState().hydrate())
  act(() => useCameraPrefsStore.getState().setLocalName(101, NAME_OF_A))
  await vi.waitFor(async () => expect(await AsyncStorage.getItem(PREFS)).toContain(NAME_OF_A))
  await act(async () => {
    await live().renewSession('scheduled')
  })
  await vi.waitFor(() => expect(live().token).toBeNull())
  expect(JSON.stringify(useCameraPrefsStore.getState().prefs)).toContain(NAME_OF_A)
}

/** B's account, and what his sign-in in the other tab leaves in the shared storage. */
async function otherTabSignsInB(): Promise<void> {
  const row = accountOf('user-b').writeAsAnotherDevice('viewer.cameras', { prefs: PREFS_OF_B })
  await AsyncStorage.setItem(PREFS, JSON.stringify(PREFS_OF_B))
  await AsyncStorage.setItem(
    scopedStorageKey(ACCOUNT_SYNC_META_KEY, HUB.id),
    JSON.stringify({ 'viewer.cameras': { revision: row.revision, base: row.value } }),
  )
  await store.setSession(HUB.id, signInWrite({ token: B, refreshToken: 'refresh-b' }))
  await AsyncStorage.removeItem(scopedStorageKey(PERSON_LEFT_STORAGE_KEY, HUB.id))
}

beforeEach(async () => {
  setTestPlatform('web')
  await AsyncStorage.clear()
  accounts = new Map([
    ['user-a', createMemoryAccountPort()],
    ['user-b', createMemoryAccountPort()],
  ])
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

describe('the login screen of a tab that still holds the previous person’s data', () => {
  it('signs in who already signed in from another tab by starting again, and sends him nothing', async () => {
    await endedSessionOfA()
    await otherTabSignsInB()
    await act(() => live().save(HUB, { token: B_AGAIN, refreshToken: 'refresh-b2' }))
    await settle()

    expect(puts('user-b')).toEqual([])
    expect(JSON.stringify(accountOf('user-b').row('viewer.cameras')?.value)).not.toContain(NAME_OF_A)
    expect(page.reload).toHaveBeenCalledTimes(1)
    // His session waits for the page that starts next, with his copies.
    expect(await store.getToken(HUB.id)).toBe(B_AGAIN)
    expect(await store.getRefreshToken(HUB.id)).toBe('refresh-b2')
    expect(await AsyncStorage.getItem(PREFS)).toBe(JSON.stringify(PREFS_OF_B))
  })

  it('does not trust a token exchange over what it holds itself', async () => {
    await endedSessionOfA()
    // He signed in and out again in the other tab: nothing is stored that says who was here.
    await AsyncStorage.removeItem(scopedStorageKey(PERSON_LEFT_STORAGE_KEY, HUB.id))
    await act(() => live().save(HUB, { token: B, refreshToken: null }, { keepRefresh: true }))
    await settle()
    expect(live().token).toBe(B)
    expect(JSON.stringify(accountOf('user-b').row('viewer.cameras')?.value ?? null)).not.toContain(NAME_OF_A)
    expect(JSON.stringify(useCameraPrefsStore.getState().prefs)).not.toContain(NAME_OF_A)
  })

  it('starts again as soon as the other tab signs somebody else in', async () => {
    await endedSessionOfA()
    await otherTabSignsInB()
    const told = (newValue: string): boolean =>
      window.dispatchEvent(new StorageEvent('storage', { key: sessionTokenKey(HUB.id), newValue }))
    told(tokenOf('user-a', 2))
    await settle()
    expect(page.reload).not.toHaveBeenCalled()
    told(B)
    await vi.waitFor(() => expect(page.reload).toHaveBeenCalledTimes(1))
    expect(puts('user-b')).toEqual([])
  })
})
