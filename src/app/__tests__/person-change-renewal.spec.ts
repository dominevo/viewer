/**
 * @vitest-environment jsdom
 *
 * Who is signed in, and whose data the device holds, when a session ends or
 * changes hands in every order (planning#1558): with a renewal still in flight,
 * from another tab, by the hub, and with the app killed half way.
 */
import { act, cleanup } from '@testing-library/react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import React, { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ACCOUNT_SYNC_META_KEY } from '../../account/account-settings-sync.js'
import { LOCAL_ONLY_STATUS, useAccountSyncStore } from '../../account/account-sync-store.js'
import { CLEAR_HUB_SESSION_WAIT_MS } from '../../auth/hub-session-exchange.js'
import type { RenewOutcome } from '../../auth/refresh-session.js'
import { ServerStore, sessionTokenKey, signInWrite } from '../../connection/server-store.js'
import { cameraListCacheKey } from '../../data/camera-list-cache.js'
import { ADMIN_ACCESS_TOKEN_KEY } from '../../device-embed/device-embed-url.js'
import { seedSessionIfAbsent } from '../../device-embed/seeded-session.js'
import { CAMERA_PREFS_STORAGE_KEY } from '../../store/camera-prefs-store.js'
import { scopedStorageKey } from '../../store/server-scope.js'
import { mountScreen } from '../../testing/mount.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { asyncKvStore } from '../kv-async-storage.js'
import { secureKvStore } from '../kv-secure-storage.js'
import { PERSON_LEFT_STORAGE_KEY, notePersonLeaving, readPersonLeft } from '../person-handover.js'
import { useServer, type ServerContextValue } from '../ServerProvider.js'

const page = vi.hoisted(() => ({ reload: vi.fn() }))
vi.mock('../../lib/reload-page.js', () => ({ reloadPage: page.reload }))
vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const HUB = { id: 'http://hub.test:8080', label: 'hub', serverUrl: 'http://hub.test:8080' }
const store = new ServerStore(asyncKvStore, { secrets: secureKvStore })

function tokenOf(userId: string, session: number, expiresInS = 7200): string {
  const claims = { userId, session, exp: Math.floor(Date.now() / 1000) + expiresInS }
  return `h.${Buffer.from(JSON.stringify(claims)).toString('base64')}.s`
}

const A = tokenOf('user-a', 1)
const A_RENEWED = tokenOf('user-a', 2)
const B = tokenOf('user-b', 1)
const JSON_TYPE = { 'content-type': 'application/json' }

const renewedAs = (token: string): Response =>
  new Response(JSON.stringify({ result: { data: { json: { token, refreshToken: 'refresh-late' } } } }), {
    status: 200,
    headers: JSON_TYPE,
  })
const refused = (): Response =>
  new Response(
    JSON.stringify({ error: { json: { message: 'UNAUTHORIZED', data: { code: 'UNAUTHORIZED', httpStatus: 401 } } } }),
    { status: 401, headers: JSON_TYPE },
  )

/** The hub's answer to a refresh, given when the test says so. */
interface HeldAnswer {
  readonly asked: () => boolean
  readonly give: (answer: Response) => void
}

const hub = { onRefresh: (): Promise<Response> => Promise.resolve(refused()) }

function holdRefresh(): HeldAnswer {
  let asked = false
  let give: (answer: Response) => void = () => undefined
  const held = new Promise<Response>((resolve) => {
    give = resolve
  })
  hub.onRefresh = () => {
    asked = true
    return held
  }
  return { asked: () => asked, give: (answer) => give(answer) }
}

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

const cachedCameras = (): Promise<string | null> => AsyncStorage.getItem(cameraListCacheKey(HUB.serverUrl))
const leaveData = (): Promise<void> => AsyncStorage.setItem(cameraListCacheKey(HUB.serverUrl), '{"cameras":[]}')

async function mountApp(): Promise<void> {
  seen.server = null
  mountScreen(React.createElement(Probe))
  await vi.waitFor(() => expect(seen.server?.loading).toBe(false))
}

async function bootAs(token: string, refreshToken: string | null = 'refresh-a'): Promise<void> {
  await store.upsertServer(HUB)
  await store.setSession(HUB.id, signInWrite({ token, refreshToken }))
  await store.setActive(HUB.id)
  await leaveData()
  await mountApp()
}

async function signInAs(token: string): Promise<void> {
  await act(() => live().save(HUB, { token, refreshToken: 'refresh-new' }))
}

/** A renewal of A's that is waiting for the hub. */
async function renewalInFlight(): Promise<{ readonly answer: HeldAnswer; readonly outcome: Promise<RenewOutcome> }> {
  const answer = holdRefresh()
  const outcome = live().renewSession('scheduled')
  await vi.waitFor(() => expect(answer.asked()).toBe(true))
  return { answer, outcome }
}

beforeEach(async () => {
  await AsyncStorage.clear()
  await store.removeServer(HUB.id)
  hub.onRefresh = () => Promise.resolve(refused())
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: unknown) => {
      const url = String(input)
      if (url.endsWith('/api/release-identity')) {
        return new Response(JSON.stringify({ productVersion: null, serverVersion: null }), { status: 200 })
      }
      if (url.includes('auth.refreshSession')) return hub.onRefresh()
      return new Response('{}', { status: 404 })
    }),
  )
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  seen.server = null
})

describe('a renewal that answers late', () => {
  it('does not sign back in who signed out', async () => {
    await bootAs(A)
    const { answer, outcome } = await renewalInFlight()
    await act(async () => {
      await live().signOut()
    })
    await act(async () => {
      answer.give(renewedAs(A_RENEWED))
      expect((await outcome).status).toBe('superseded')
    })
    expect(live().token).toBeNull()
    expect(await store.getToken(HUB.id)).toBeNull()
    expect(await store.getRefreshToken(HUB.id)).toBeNull()
  })

  it('does not replace the session of who signed in since', async () => {
    await bootAs(A)
    const { answer, outcome } = await renewalInFlight()
    await act(async () => {
      await live().signOut()
    })
    await signInAs(B)
    await act(async () => {
      answer.give(renewedAs(A_RENEWED))
      await outcome
    })
    expect(live().token).toBe(B)
    expect(await store.getToken(HUB.id)).toBe(B)
    expect(await store.getRefreshToken(HUB.id)).toBe('refresh-new')
  })

  it('refused, does not sign out who signed in since, nor drop his data', async () => {
    await bootAs(A)
    const { answer, outcome } = await renewalInFlight()
    await signInAs(B)
    await leaveData()
    await act(async () => {
      answer.give(refused())
      await outcome
    })
    expect(live().token).toBe(B)
    expect(await store.getToken(HUB.id)).toBe(B)
    expect(await cachedCameras()).not.toBeNull()
  })
})

describe('a sign-in over a live session', () => {
  it('for another user drops the previous one’s data: a pairing code may be anybody’s', async () => {
    await bootAs(A)
    const epoch = live().personEpoch
    await signInAs(B)
    expect(await cachedCameras()).toBeNull()
    expect(live().personEpoch).not.toBe(epoch)
  })

  it('for the same user keeps it', async () => {
    await bootAs(A)
    const epoch = live().personEpoch
    await signInAs(A_RENEWED)
    expect(await cachedCameras()).not.toBeNull()
    expect(live().personEpoch).toBe(epoch)
  })

  it('never keeps the refresh token of another user, even for a token exchange', async () => {
    await bootAs(A)
    await act(() => live().save(HUB, { token: B, refreshToken: null }, { keepRefresh: true }))
    expect(await store.getRefreshToken(HUB.id)).toBeNull()
    expect(await cachedCameras()).toBeNull()
  })
})

describe('another tab', () => {
  // Only the browser shares the stored session between tabs.
  beforeEach(() => setTestPlatform('web'))
  afterEach(() => setTestPlatform('ios'))

  const PREFS = scopedStorageKey(CAMERA_PREFS_STORAGE_KEY, HUB.id)
  const SYNCED = scopedStorageKey(ACCOUNT_SYNC_META_KEY, HUB.id)
  const COPIES_OF_B = '{"byId":{"7":{"localName":"named by B, not sent yet"}},"order":[7]}'
  const SYNCED_OF_B = '{"viewer.cameras":{"revision":3,"base":{}}}'

  /** What the other tab's sign-in leaves in the storage both share. */
  async function otherTabSignsInB(): Promise<void> {
    await AsyncStorage.setItem(PREFS, COPIES_OF_B)
    await AsyncStorage.setItem(SYNCED, SYNCED_OF_B)
    await store.setSession(HUB.id, signInWrite({ token: B, refreshToken: 'refresh-b' }))
  }

  /** The sync of this tab, with an edit of A's that a push would send. */
  function syncOfA(): { readonly stop: ReturnType<typeof vi.fn> } {
    const stop = vi.fn()
    const nothing = (): Promise<void> => Promise.resolve()
    useAccountSyncStore.getState().setSync({
      start: nothing,
      stop,
      poll: nothing,
      flush: () => AsyncStorage.setItem(SYNCED, 'of A'),
      copyFrom: nothing,
      status: () => LOCAL_ONLY_STATUS,
    })
    return { stop }
  }

  afterEach(() => {
    useAccountSyncStore.getState().setSync(null)
    page.reload.mockClear()
  })

  it('signed somebody else in: this one starts again as him, and what he has not sent yet stays', async () => {
    await bootAs(A)
    const { stop } = syncOfA()
    // What a framed device card of A's opened with: it would open B's frames as A.
    seedSessionIfAbsent(window.localStorage, A)
    let seededAtReload: string | null = A
    page.reload.mockImplementationOnce(() => {
      seededAtReload = window.localStorage.getItem(ADMIN_ACCESS_TOKEN_KEY)
    })
    await otherTabSignsInB()
    await act(async () => {
      expect((await live().renewSession('scheduled')).status).toBe('replaced')
    })
    expect(page.reload).toHaveBeenCalledTimes(1)
    expect(seededAtReload).toBeNull()
    expect(stop).toHaveBeenCalled()
    expect(await AsyncStorage.getItem(PREFS)).toBe(COPIES_OF_B)
    expect(await AsyncStorage.getItem(SYNCED)).toBe(SYNCED_OF_B)
    // A cache nobody can tell the owner of.
    expect(await cachedCameras()).toBeNull()

    cleanup()
    await mountApp()
    expect(live().token).toBe(B)
    expect(await store.getRefreshToken(HUB.id)).toBe('refresh-b')
    expect(await AsyncStorage.getItem(PREFS)).toBe(COPIES_OF_B)
  })

  it('signed somebody else in while this one’s renewal was on its way to a refusal: he stays signed in', async () => {
    await bootAs(A)
    const { answer, outcome } = await renewalInFlight()
    await otherTabSignsInB()
    await act(async () => {
      answer.give(refused())
      expect((await outcome).status).toBe('replaced')
    })
    expect(await store.getToken(HUB.id)).toBe(B)
    expect(await store.getRefreshToken(HUB.id)).toBe('refresh-b')
    expect(page.reload).toHaveBeenCalledTimes(1)
  })

  it('is still clearing: this one waits for it', async () => {
    await bootAs(A)
    await notePersonLeaving(HUB.id, A)
    await otherTabSignsInB()
    const outcome = live().renewSession('scheduled')
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 120)))
    expect(page.reload).not.toHaveBeenCalled()
    await AsyncStorage.removeItem(scopedStorageKey(PERSON_LEFT_STORAGE_KEY, HUB.id))
    await act(async () => {
      await outcome
    })
    expect(page.reload).toHaveBeenCalledTimes(1)
  })

  it('is noticed at once, by the change of the stored session', async () => {
    await bootAs(A)
    await otherTabSignsInB()
    const told = (newValue: string): boolean =>
      window.dispatchEvent(new StorageEvent('storage', { key: sessionTokenKey(HUB.id), newValue }))
    await act(async () => {
      told(A_RENEWED)
      await new Promise<void>((resolve) => setTimeout(resolve, 20))
    })
    // His own renewal in another tab is not a change of person.
    expect(page.reload).not.toHaveBeenCalled()
    await act(async () => {
      told(B)
      await vi.waitFor(() => expect(page.reload).toHaveBeenCalledTimes(1))
    })
  })

  it('renewed the same user: adopted, everything stays', async () => {
    await bootAs(A)
    const epoch = live().personEpoch
    await store.setSession(HUB.id, signInWrite({ token: A_RENEWED, refreshToken: 'refresh-a2' }))
    await act(async () => {
      expect((await live().renewSession('scheduled')).status).toBe('renewed')
    })
    expect(live().token).toBe(A_RENEWED)
    expect(live().personEpoch).toBe(epoch)
    expect(await cachedCameras()).not.toBeNull()
  })
})

describe('a hub that takes a request and never answers', () => {
  beforeEach(() => setTestPlatform('web'))
  afterEach(() => {
    vi.useRealTimers()
    setTestPlatform('ios')
  })

  it('does not hold the sign-out of a page it serves', async () => {
    // The hub serves the page: the shared cookie is cleared there too.
    const serving = { id: window.location.origin, label: 'hub', serverUrl: window.location.origin }
    await store.upsertServer(serving)
    await store.setSession(serving.id, signInWrite({ token: A, refreshToken: null }))
    await store.setActive(serving.id)
    await mountApp()
    const asked = vi.fn()
    vi.stubGlobal(
      'fetch',
      vi.fn((input: unknown, init?: RequestInit) => {
        if (!String(input).endsWith('/api/auth/session')) return Promise.resolve(new Response('{}', { status: 404 }))
        asked()
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
        })
      }),
    )
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await act(async () => {
      void live().signOut()
      await vi.advanceTimersByTimeAsync(CLEAR_HUB_SESSION_WAIT_MS + 100)
    })
    vi.useRealTimers()
    expect(asked).toHaveBeenCalled()
    await vi.waitFor(() => expect(live().token).toBeNull())
    expect(await store.getToken(serving.id)).toBeNull()
    await store.removeServer(serving.id)
  })
})

describe('a switch to a hub where somebody else signed in', () => {
  it('drops what the previous person left there', async () => {
    const second = { id: 'http://second.test:8080', label: 'second', serverUrl: 'http://second.test:8080' }
    await bootAs(A)
    // An app killed half way there: his session is stored, the other's copies are not cleared.
    await store.upsertServer(second)
    await store.setSession(second.id, signInWrite({ token: B, refreshToken: 'refresh-b' }))
    await notePersonLeaving(second.id, A)
    const left = cameraListCacheKey(second.serverUrl)
    await AsyncStorage.setItem(left, '{"cameras":[]}')
    await act(async () => {
      expect((await live().switchServer(second.id)).status).toBe('switched')
    })
    expect(live().token).toBe(B)
    expect(await AsyncStorage.getItem(left)).toBeNull()
    expect(await readPersonLeft(second.id)).toBeNull()
    // The hub left behind keeps its person's.
    expect(await cachedCameras()).not.toBeNull()
    await store.removeServer(second.id)
  })
})

describe('a session the hub ended', () => {
  async function endedByHub(): Promise<void> {
    await bootAs(A)
    await act(async () => {
      await live().renewSession('scheduled')
    })
    await vi.waitFor(() => expect(live().token).toBeNull())
  }

  it('keeps what the person left, for the same person', async () => {
    await endedByHub()
    expect(await cachedCameras()).not.toBeNull()
    await signInAs(A_RENEWED)
    expect(await cachedCameras()).not.toBeNull()
  })

  it('and drops it for anybody else', async () => {
    await endedByHub()
    await signInAs(B)
    expect(await cachedCameras()).toBeNull()
  })

  it('still knows whose it is after a restart', async () => {
    await endedByHub()
    cleanup()
    await mountApp()
    expect(await cachedCameras()).not.toBeNull()
    await signInAs(B)
    expect(await cachedCameras()).toBeNull()
  })

  it('an explicit sign-out clears at once', async () => {
    await bootAs(A)
    await act(async () => {
      await live().signOut()
    })
    expect(await cachedCameras()).toBeNull()
  })
})

describe('an app killed while the next person signs in', () => {
  it('finishes the clearing at the next launch, before any screen', async () => {
    await bootAs(A)
    // Killed right after the next person's token was stored.
    const killed = vi.spyOn(ServerStore.prototype, 'setActive').mockReturnValue(new Promise(() => undefined))
    void live().save(HUB, { token: B, refreshToken: 'refresh-new' })
    await vi.waitFor(() => expect(killed).toHaveBeenCalled())
    cleanup()
    killed.mockRestore()
    expect(await store.getToken(HUB.id)).toBe(B)
    expect(await cachedCameras()).not.toBeNull()

    await mountApp()
    expect(live().token).toBe(B)
    expect(await cachedCameras()).toBeNull()
  })
})
