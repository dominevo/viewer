/**
 * @vitest-environment jsdom
 *
 * A device certificate signs in again by itself when the session ends. It is
 * kept per hub and stays its owner's, who need not be whoever was signed in:
 * it reopens only its owner's session (planning#1558, planning#1562). The real
 * certificate login runs, over a fake key and a scripted hub. The shell
 * layout's key, which the harness can only mirror, is read from its source.
 */
import { readFileSync } from 'node:fs'
import { act, cleanup } from '@testing-library/react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import AsyncStorage from '@react-native-async-storage/async-storage'
import React, { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ServerStore, signInWrite } from '../../connection/server-store.js'
import { cameraListCacheKey } from '../../data/camera-list-cache.js'
import { keyAliasFor } from '../../device-cert/cert-store.js'
import { deviceCertDeps } from '../../device-cert/deps.js'
import { setAutoLoginAfterSignIn } from '../../device-cert/device-session.js'
import { mountScreen } from '../../testing/mount.js'
import { asyncKvStore } from '../kv-async-storage.js'
import { secureKvStore } from '../kv-secure-storage.js'
import { useServer, type ServerContextValue } from '../ServerProvider.js'

vi.mock('../../device-cert/deps.js', async () => {
  const { fakeKeys } = await import('../../device-cert/__tests__/helpers.js')
  const { DeviceCertStore } = await import('../../device-cert/cert-store.js')
  const { secureKvStore: kv } = await import('../kv-secure-storage.js')
  return { deviceCertDeps: { keys: fakeKeys(), store: new DeviceCertStore(kv) }, deviceCertificatesSupported: () => true }
})
vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const HUB = { id: 'https://hub.test', label: 'hub', serverUrl: 'https://hub.test' }
const KEY = ['v2', 'media', 'position'] as const
const JSON_TYPE = { 'content-type': 'application/json' }
const DAY_MS = 24 * 60 * 60 * 1000
const store = new ServerStore(asyncKvStore, { secrets: secureKvStore })

function tokenOf(userId: string, session: number, expiresInS = 7200): string {
  const claims = { userId, username: userId, session, exp: Math.floor(Date.now() / 1000) + expiresInS }
  return `h.${Buffer.from(JSON.stringify(claims)).toString('base64')}.s`
}

/** The scripted hub: whose certificate it is, and what was ended on it. */
interface HubScript {
  owner: string
  token: string
  /** Runs before the certificate login is answered. */
  beforeLogin: () => Promise<void>
  readonly certificateLogins: string[]
  readonly loggedOut: string[]
}
const hub: HubScript = {
  owner: '',
  token: '',
  beforeLogin: () => Promise.resolve(),
  certificateLogins: [],
  loggedOut: [],
}

const ok = (json: unknown): Response =>
  new Response(JSON.stringify({ result: { data: { json } } }), { status: 200, headers: JSON_TYPE })

async function answer(url: string, init: RequestInit | undefined): Promise<Response> {
  // Only an address that identifies itself as the hub may end a session.
  if (url.endsWith('/api/release-identity')) {
    return new Response(JSON.stringify({ productVersion: null, serverVersion: null }), { status: 200 })
  }
  if (url.includes('auth.getServerName')) return new Response('{}', { status: 404 })
  if (url.includes('auth.getDeviceChallenge')) {
    return ok({ ok: true, nonce: 'n1', origin: HUB.serverUrl, expiresAt: Date.now() + DAY_MS })
  }
  if (url.includes('auth.loginWithDeviceCertificate')) {
    hub.certificateLogins.push(hub.owner)
    await hub.beforeLogin()
    const user = { id: hub.owner, username: hub.owner }
    return ok({ ok: true, token: hub.token, refreshToken: 'refresh-cert', user, certNotAfter: Date.now() + 300 * DAY_MS })
  }
  if (url.includes('auth.logout')) {
    hub.loggedOut.push(new Headers(init?.headers).get('authorization') ?? '')
    return ok({ success: true })
  }
  const refused = { error: { json: { message: 'UNAUTHORIZED', data: { code: 'UNAUTHORIZED', httpStatus: 401 } } } }
  return new Response(JSON.stringify(refused), { status: 401, headers: JSON_TYPE })
}

/** This device holds `owner`'s certificate, and it may sign in by itself. */
async function certificateOf(owner: string, token: string): Promise<void> {
  hub.owner = owner
  hub.token = token
  await deviceCertDeps.keys.generate(keyAliasFor(HUB.id))
  await deviceCertDeps.store.put(HUB.id, {
    credentialId: 'cred-1',
    certPem: 'PEM-1',
    notAfter: Date.now() + 300 * DAY_MS,
    issuedAt: 0,
    username: owner,
    definitiveRefusals: 0,
    autoLogin: true,
  })
}

const armed = async (): Promise<boolean | undefined> => (await deviceCertDeps.store.get(HUB.id))?.autoLogin

const seen: { server: ServerContextValue | null; client: QueryClient | null } = { server: null, client: null }

function Probe(): null {
  const server = useServer()
  const client = useQueryClient()
  useEffect(() => {
    seen.server = server
    seen.client = client
  })
  return null
}

function live(): ServerContextValue {
  if (seen.server === null) throw new Error('not mounted')
  return seen.server
}

const cachedCameras = (): Promise<string | null> => AsyncStorage.getItem(cameraListCacheKey(HUB.serverUrl))

async function boot(token: string, refreshToken: string | null): Promise<void> {
  await store.upsertServer(HUB)
  await store.setSession(HUB.id, signInWrite({ token, refreshToken }))
  await store.setActive(HUB.id)
  await AsyncStorage.setItem(cameraListCacheKey(HUB.serverUrl), '{"cameras":[]}')
  mountScreen(React.createElement(Probe))
  await vi.waitFor(() => expect(seen.server?.loading).toBe(false))
}

/** The hub refuses the renewal: the session is over. */
async function sessionEnds(): Promise<void> {
  await act(async () => {
    await live().renewSession('scheduled')
  })
}

/** What the login screen does after a password. */
async function signInWithPassword(token: string): Promise<void> {
  await act(() => live().save(HUB, { token, refreshToken: 'refresh-password' }))
  await setAutoLoginAfterSignIn(deviceCertDeps, HUB.id, token)
}

beforeEach(async () => {
  await AsyncStorage.clear()
  await store.removeServer(HUB.id)
  await deviceCertDeps.store.clear(HUB.id)
  hub.beforeLogin = () => Promise.resolve()
  hub.certificateLogins.length = 0
  hub.loggedOut.length = 0
  vi.stubGlobal('fetch', vi.fn((input: unknown, init?: RequestInit) => answer(String(input), init)))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  seen.server = null
  seen.client = null
})

describe('the hub ends a session on a device with a certificate', () => {
  it('its owner’s: reopened, and every answer stays', async () => {
    const reopened = tokenOf('user-a', 2)
    await certificateOf('user-a', reopened)
    await boot(tokenOf('user-a', 1), 'refresh-a')
    // Kept for ever: the harness collects an unobserved answer at once.
    seen.client?.setQueryDefaults(KEY, { gcTime: Infinity })
    seen.client?.setQueryData(KEY, 'position of A')
    await sessionEnds()
    expect(live().token).toBe(reopened)
    expect(seen.client?.getQueryData(KEY)).toBe('position of A')
    expect(await cachedCameras()).not.toBeNull()
  })

  it('another user’s: the login screen, not the owner’s app', async () => {
    const ofOwner = tokenOf('user-a', 2)
    await certificateOf('user-a', ofOwner)
    await boot(tokenOf('user-b', 1), 'refresh-b')
    await sessionEnds()
    expect(live().token).toBeNull()
    expect(await store.getToken(HUB.id)).toBeNull()
    // The session it opened is not left behind on the hub, nor tried again.
    await vi.waitFor(() => expect(hub.loggedOut).toContain(`Bearer ${ofOwner}`))
    expect(await armed()).toBe(false)
    // What was there is still for the person whose session ended.
    expect(await cachedCameras()).not.toBeNull()
  })

  it('of a person nobody can name: opened as the owner’s, with nothing left from before', async () => {
    const reopened = tokenOf('user-a', 2)
    await certificateOf('user-a', reopened)
    await boot('opaque-token', 'refresh-x')
    await sessionEnds()
    expect(live().token).toBe(reopened)
    expect(await cachedCameras()).toBeNull()
  })

  it('does not take the place of who signed in while the certificate was asked', async () => {
    await certificateOf('user-a', tokenOf('user-a', 2))
    await boot(tokenOf('user-a', 1), 'refresh-a')
    const b = tokenOf('user-b', 1)
    hub.beforeLogin = () => live().save(HUB, { token: b, refreshToken: 'refresh-b' })
    await sessionEnds()
    expect(live().token).toBe(b)
    expect(await store.getToken(HUB.id)).toBe(b)
    expect(await store.getRefreshToken(HUB.id)).toBe('refresh-b')
  })
})

describe('the owner signs out and somebody else signs in', () => {
  it('his session ends: the certificate is not even asked, and the owner gets it back with his own sign-in', async () => {
    const reopened = tokenOf('user-a', 3)
    await certificateOf('user-a', reopened)
    await boot(tokenOf('user-a', 1), 'refresh-a')
    await act(async () => {
      await live().signOut()
    })
    await signInWithPassword(tokenOf('user-b', 1))
    await sessionEnds()
    expect(live().token).toBeNull()
    expect(hub.certificateLogins).toEqual([])

    await signInWithPassword(tokenOf('user-a', 2))
    await sessionEnds()
    expect(live().token).toBe(reopened)
  })
})

describe('a stored session that ended before the launch', () => {
  it('is not reopened by another user’s certificate', async () => {
    await certificateOf('user-a', tokenOf('user-a', 2))
    await boot(tokenOf('user-b', 1, -60), null)
    expect(live().token).toBeNull()
    expect(await store.getToken(HUB.id)).toBeNull()
  })

  it('is reopened by its person’s, with his data', async () => {
    const reopened = tokenOf('user-a', 2)
    await certificateOf('user-a', reopened)
    await boot(tokenOf('user-a', 1, -60), null)
    expect(live().token).toBe(reopened)
    expect(await cachedCameras()).not.toBeNull()
  })
})

describe('the shell layout', () => {
  it('keys the connected subtree by person: a mounted query keeps the client it started with', () => {
    const layout = readFileSync('app/(app)/_layout.tsx', 'utf8')
    expect(layout).toMatch(/<ConnectionProvider\s+key=\{`\$\{server\.id\}:\$\{String\(personEpoch\)\}`\}/)
  })
})
