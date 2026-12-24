/**
 * @vitest-environment jsdom
 *
 * Where a person has been, and who gets it (planning#1558, planning#1317): the
 * positions this phone could not send yet go with the person who leaves the hub,
 * on every way out, and stay for the one who only comes back. Run with the real
 * provider, stores and reporter, over a hub client that records the reports.
 */
import { act, cleanup } from '@testing-library/react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import React, { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ServerStore, signInWrite } from '../../connection/server-store.js'
import { log } from '../../lib/logger.js'
import { CLEAR_PENDING_STORAGE_KEY } from '../../personal-device/pending-clear.js'
import { reportNow } from '../../personal-device/runtime.js'
import { DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY } from '../../personal-device/settings.js'
import { loadPersonalDeviceSettings, patchPersonalDeviceSettings, usePersonalDeviceStore } from '../../personal-device/settings-store.js'
import { TRAIL_STORAGE_KEY, trailFor } from '../../personal-device/trail-store.js'
import { scopedStorageKey, useServerScopeStore } from '../../store/server-scope.js'
import { TEST_SERVER_ID, mountScreen } from '../../testing/mount.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { asyncKvStore } from '../kv-async-storage.js'
import { secureKvStore } from '../kv-secure-storage.js'
import { PERSON_LEFT_STORAGE_KEY } from '../person-handover.js'
import { useServer, type ServerContextValue } from '../ServerProvider.js'

const world = vi.hoisted(() => ({
  reports: [] as unknown[],
  /** The certificate's session, when the hub ended the one before. */
  reopened: null as string | null,
}))

vi.mock('../../lib/reload-page.js', () => ({ reloadPage: vi.fn() }))
vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)
vi.mock('../certificate-reopen.js', () => ({
  reopenWithCertificate: async (held: ServerStore, server: { readonly id: string }) => {
    if (world.reopened !== null) await held.setSession(server.id, signInWrite({ token: world.reopened, refreshToken: null }))
    return world.reopened
  },
}))
vi.mock('../../notifications/registration/runtime.js', async (original) => ({
  ...(await original<typeof import('../../notifications/registration/runtime.js')>()),
  getBoundHubServerId: () => useServerScopeStore.getState().serverId,
  getBoundHubClient: () => ({
    personalDeviceApp: {
      report: {
        mutate: async (input: unknown) => {
          world.reports.push(input)
          return { accepted: true }
        },
      },
    },
  }),
}))
vi.mock('../../notifications/registration/device-identity.js', () => ({
  createPersonalDeviceIdentity: () => ({
    installationId: async () => 'inst',
    describe: () => ({ kind: 'phone', model: 'm', osName: 'os', osVersion: '1', appVersion: '1' }),
  }),
}))
vi.mock('../../personal-device/readings.js', () => ({
  collectReadings: async (_settings: unknown, takenAt: number) => ({ takenAt, batteryLevel: 0.5, charging: false }),
  readFix: async () => null,
}))
vi.mock('../../personal-device/location-permission.js', () => ({
  readLocationSnapshot: async () => ({ granted: true, asked: true, canAskAgain: true, background: true, approximate: false, servicesEnabled: true }),
}))

const HUB = { id: TEST_SERVER_ID, label: 'hub', serverUrl: 'http://hub.test:8080' }
const OTHER_HUB = { id: 'other-hub', label: 'other', serverUrl: 'http://other.test:8080' }
const LATITUDE_OF_A = 11.25
const PHONE = 7
const store = new ServerStore(asyncKvStore, { secrets: secureKvStore })

function tokenOf(userId: string, session: number, expiresInS = 7200): string {
  const claims = { userId, session, exp: Math.floor(Date.now() / 1000) + expiresInS }
  return `h.${Buffer.from(JSON.stringify(claims)).toString('base64')}.s`
}
const A = tokenOf('user-a', 1)
const A_AGAIN = tokenOf('user-a', 2)
const B = tokenOf('user-b', 1)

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

const trailKey = (serverId: string): string => scopedStorageKey(TRAIL_STORAGE_KEY, serverId)
const settingsKey = (serverId: string): string => scopedStorageKey(SETTINGS_STORAGE_KEY, serverId)
const choices = { ...DEFAULT_SETTINGS, enabled: true, location: true, deviceId: PHONE, deviceName: 'phone', setupDone: true }

/** A's phone is registered at the hub, and a position is still waiting to be sent. */
async function positionWaits(serverId: string): Promise<void> {
  await AsyncStorage.setItem(settingsKey(serverId), JSON.stringify(choices))
  usePersonalDeviceStore.setState({ serverId: null, settings: DEFAULT_SETTINGS, loaded: false })
  await loadPersonalDeviceSettings(serverId)
  const fix = { latitude: LATITUDE_OF_A, longitude: 20, fixAt: Date.now() - 60_000 }
  await trailFor(serverId, PHONE, () => undefined).add([fix])
  await kept(serverId)
}

async function kept(serverId: string): Promise<void> {
  expect(await AsyncStorage.getItem(trailKey(serverId))).toContain(String(LATITUDE_OF_A))
  expect(await AsyncStorage.getItem(settingsKey(serverId))).not.toBeNull()
}

async function gone(serverId: string): Promise<void> {
  expect(await AsyncStorage.getItem(trailKey(serverId))).toBeNull()
  expect(await AsyncStorage.getItem(settingsKey(serverId))).toBeNull()
}

async function mount(): Promise<void> {
  mountScreen(React.createElement(Probe))
  await vi.waitFor(() => expect(seen.server?.loading).toBe(false))
}

async function storedSession(server: typeof HUB, token: string): Promise<void> {
  await store.upsertServer(server)
  await store.setSession(server.id, signInWrite({ token, refreshToken: 'refresh' }))
}

async function signedInAs(token: string): Promise<void> {
  await storedSession(HUB, token)
  await store.setActive(HUB.id)
  await mount()
  await positionWaits(HUB.id)
}

const signedInAsA = (): Promise<void> => signedInAs(A)
const noteLeft = (): Promise<string | null> => AsyncStorage.getItem(scopedStorageKey(PERSON_LEFT_STORAGE_KEY, HUB.id))

/** The app starts with no session stored, and the certificate on this phone opens `token`. */
async function startWithCertificateOf(token: string): Promise<void> {
  expect(live().token).toBeNull()
  cleanup()
  seen.server = null
  world.reopened = token
  await mount()
  expect(live().token).toBe(token)
}

const signIn = (token: string): Promise<void> => act(() => live().save(HUB, { token, refreshToken: 'refresh-new' }))

async function signOut(): Promise<void> {
  await act(async () => {
    await live().signOut()
  })
}

async function hubEndsTheSession(): Promise<void> {
  await act(async () => {
    await live().renewSession('scheduled')
  })
}

/** Whoever is signed in reports with this phone under the same registration: what does the hub get? */
async function reportsNow(): Promise<string> {
  await loadPersonalDeviceSettings(HUB.id)
  await patchPersonalDeviceSettings(choices)
  expect(await reportNow('location-update')).toMatchObject({ kind: 'sent' })
  return JSON.stringify(world.reports)
}

beforeEach(async () => {
  setTestPlatform('ios')
  await AsyncStorage.clear()
  world.reports = []
  world.reopened = null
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
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  setTestPlatform('ios')
  await store.removeServer(HUB.id)
  await store.removeServer(OTHER_HUB.id)
  seen.server = null
})

describe('the positions of a person who leaves', () => {
  it('a report by the same person carries them: this spec can see them go', async () => {
    await signedInAsA()
    expect(await reportsNow()).toContain(String(LATITUDE_OF_A))
  })

  it('another person signs in over the live session: gone before his session is stored, and never sent', async () => {
    await signedInAsA()
    const setSession = vi.spyOn(ServerStore.prototype, 'setSession')
    let waiting: string | null = 'not asked'
    setSession.mockImplementationOnce(async () => {
      waiting = await AsyncStorage.getItem(trailKey(HUB.id))
    })
    await signIn(B)
    expect(waiting).toBeNull()
    await gone(HUB.id)
    expect(await reportsNow()).not.toContain(String(LATITUDE_OF_A))
  })

  it('he signs out', async () => {
    await signedInAsA()
    await signOut()
    await gone(HUB.id)
  })

  it('he signs out of a hub that is not the active one', async () => {
    await signedInAsA()
    await storedSession(OTHER_HUB, A)
    await positionWaits(OTHER_HUB.id)
    await act(async () => {
      await live().signOutServer(OTHER_HUB.id)
    })
    await gone(OTHER_HUB.id)
    await kept(HUB.id)
  })

  it('the hub is removed', async () => {
    await signedInAsA()
    await act(() => live().removeServer(HUB.id))
    await gone(HUB.id)
  })

  it('the hub ended his session, then another person signs in: never sent', async () => {
    await signedInAsA()
    await hubEndsTheSession()
    await kept(HUB.id)
    await signIn(B)
    await gone(HUB.id)
    expect(await reportsNow()).not.toContain(String(LATITUDE_OF_A))
  })

  it('nobody can tell who was here before', async () => {
    await store.upsertServer(HUB)
    await mount()
    await positionWaits(HUB.id)
    await signIn(B)
    await gone(HUB.id)
  })

  it('a session of nobody readable ended, and a certificate opens another person’s at a later start: never sent', async () => {
    await signedInAs('opaque-token')
    await hubEndsTheSession()
    await gone(HUB.id)
    expect(await noteLeft()).toBeNull()
    await startWithCertificateOf(B)
    await gone(HUB.id)
    expect(await reportsNow()).not.toContain(String(LATITUDE_OF_A))
  })

  it('the same when they could not be deleted at once: the note stays with them, and the next start deletes both', async () => {
    await signedInAs('opaque-token')
    const remove = AsyncStorage.removeItem.bind(AsyncStorage)
    vi.spyOn(AsyncStorage, 'removeItem').mockImplementation((key) =>
      key === trailKey(HUB.id) ? Promise.reject(new Error('locked')) : remove(key),
    )
    await hubEndsTheSession()
    expect(await noteLeft()).toBe(JSON.stringify({ userId: null }))
    vi.restoreAllMocks()
    await startWithCertificateOf(B)
    await gone(HUB.id)
    expect(await noteLeft()).toBeNull()
    expect(await reportsNow()).not.toContain(String(LATITUDE_OF_A))
  })

  it('a certificate opens another person’s session', async () => {
    await signedInAsA()
    world.reopened = B
    await hubEndsTheSession()
    expect(live().token).toBe(B)
    await gone(HUB.id)
  })

  it('the app died before another person’s sign-in was settled: gone at the next start', async () => {
    await storedSession(HUB, B)
    await store.setActive(HUB.id)
    await AsyncStorage.setItem(scopedStorageKey(PERSON_LEFT_STORAGE_KEY, HUB.id), JSON.stringify({ userId: 'user-a' }))
    await positionWaits(HUB.id)
    await mount()
    await gone(HUB.id)
  })

  it.each(['ios', 'web'] as const)('a switch to a hub where another person is signed in by now, on %s', async (platform) => {
    setTestPlatform(platform)
    await signedInAsA()
    await storedSession(OTHER_HUB, B)
    await AsyncStorage.setItem(scopedStorageKey(PERSON_LEFT_STORAGE_KEY, OTHER_HUB.id), JSON.stringify({ userId: 'user-a' }))
    await positionWaits(OTHER_HUB.id)
    await act(async () => {
      expect((await live().switchServer(OTHER_HUB.id)).status).toBe('switched')
    })
    await gone(OTHER_HUB.id)
    await kept(HUB.id)
  })

  it('web: another person signed in from the other tab', async () => {
    setTestPlatform('web')
    await signedInAsA()
    await store.setSession(HUB.id, signInWrite({ token: B, refreshToken: 'refresh-b' }))
    await hubEndsTheSession()
    await gone(HUB.id)
  })
})

describe('the positions of a person who comes back', () => {
  it('he signs in again over his own session', async () => {
    await signedInAsA()
    await signIn(A_AGAIN)
    await kept(HUB.id)
  })

  it('the hub ended his session, and he signs in again', async () => {
    await signedInAsA()
    await hubEndsTheSession()
    await kept(HUB.id)
    await signIn(A_AGAIN)
    await kept(HUB.id)
    expect(await reportsNow()).toContain(String(LATITUDE_OF_A))
  })

  it('his certificate opens it again', async () => {
    await signedInAsA()
    world.reopened = A_AGAIN
    await hubEndsTheSession()
    expect(live().token).toBe(A_AGAIN)
    await kept(HUB.id)
  })

  it('the hub ended his session, and his certificate opens it at a later start', async () => {
    await signedInAsA()
    await hubEndsTheSession()
    await startWithCertificateOf(A_AGAIN)
    await kept(HUB.id)
    expect(await reportsNow()).toContain(String(LATITUDE_OF_A))
  })

  it('he starts the app again', async () => {
    await storedSession(HUB, A)
    await store.setActive(HUB.id)
    await positionWaits(HUB.id)
    await mount()
    await kept(HUB.id)
  })
})

describe('positions that cannot be deleted', () => {
  it('do not hold the sign-out; it is logged without a position, and tried again before anybody reads them', async () => {
    await signedInAsA()
    const warn = vi.spyOn(log, 'warn')
    const remove = AsyncStorage.removeItem.bind(AsyncStorage)
    vi.spyOn(AsyncStorage, 'removeItem').mockImplementation((key) =>
      key === trailKey(HUB.id) ? Promise.reject(new Error('locked')) : remove(key),
    )
    await signOut()
    expect(live().token).toBeNull()
    expect(await store.getToken(HUB.id)).toBeNull()
    expect(warn).toHaveBeenCalledWith('server-store', expect.stringContaining('tried again'), { serverId: HUB.id })
    expect(JSON.stringify(warn.mock.calls)).not.toContain(String(LATITUDE_OF_A))
    expect(await AsyncStorage.getItem(CLEAR_PENDING_STORAGE_KEY)).toContain(HUB.id)
    vi.restoreAllMocks()
    await signIn(B)
    expect(await reportsNow()).not.toContain(String(LATITUDE_OF_A))
  })

  it('a deletion that never answers does not hold the sign-out either', async () => {
    await signedInAsA()
    const remove = AsyncStorage.removeItem.bind(AsyncStorage)
    vi.spyOn(AsyncStorage, 'removeItem').mockImplementation((key) =>
      key === trailKey(HUB.id) ? new Promise<void>(() => undefined) : remove(key),
    )
    await signOut()
    expect(live().token).toBeNull()
  }, 8_000)
})
