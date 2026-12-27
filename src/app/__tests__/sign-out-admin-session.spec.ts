/**
 * @vitest-environment jsdom
 *
 * An explicit sign-out of the hub that serves the page leaves nobody signed in
 * on that browser (planning#1689): the admin UI's own session goes too, on the
 * hub and here. Through the real `ServerProvider`.
 */
import { act, cleanup } from '@testing-library/react'
import React, { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { DiscoveredEndpoint } from '../../connection/endpoint-discovery.js'
import { ServerStore } from '../../connection/server-store.js'
import { ADMIN_ACCESS_TOKEN_KEY, ADMIN_REFRESH_TOKEN_KEY, ADMIN_TOKEN_EXPIRES_KEY } from '../../device-embed/device-embed-url.js'
import { mountScreen } from '../../testing/mount.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { asyncKvStore } from '../kv-async-storage.js'
import { secureKvStore } from '../kv-secure-storage.js'
import { useServer, type ServerContextValue } from '../ServerProvider.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const ORIGIN = window.location.origin
const SERVING = { id: ORIGIN, label: 'hub', serverUrl: ORIGIN }
const OTHER = { id: 'http://other.test:8080', label: 'other', serverUrl: 'http://other.test:8080' }
/** The hub that serves the page, saved under its public address. */
const PUBLIC = { id: 'https://hub.example.com', label: 'public', serverUrl: 'https://hub.example.com' }
const HUBS = [SERVING, OTHER, PUBLIC]
const LAST_PATH = 'dominevo:last-path'
const ADMIN_KEYS = [ADMIN_ACCESS_TOKEN_KEY, ADMIN_REFRESH_TOKEN_KEY, ADMIN_TOKEN_EXPIRES_KEY, LAST_PATH]

const seen: { server: ServerContextValue | null } = { server: null }
function Probe(): null {
  const server = useServer()
  useEffect(() => {
    seen.server = server
  })
  return null
}

interface Call {
  readonly to: string
  readonly what: string
  readonly bearer: string | null
}
let calls: Call[] = []
let hub: (what: string) => Promise<Response>

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const done = (): Promise<Response> => Promise.resolve(json(200, { result: { data: { json: { success: true, revoked: 1 } } } }))
const logoutsOf = (): readonly (string | null)[] => calls.filter((c) => c.what === 'POST auth.logout').map((c) => c.bearer)
const sentTo = (bearer: string): readonly string[] => calls.filter((c) => c.bearer === `Bearer ${bearer}`).map((c) => c.to)
const held = (): readonly string[] => ADMIN_KEYS.filter((key) => window.localStorage.getItem(key) !== null)

function adminSignedIn(token = 'admin-token'): void {
  window.localStorage.setItem(ADMIN_ACCESS_TOKEN_KEY, token)
  window.localStorage.setItem(ADMIN_REFRESH_TOKEN_KEY, 'admin-refresh')
  window.localStorage.setItem(ADMIN_TOKEN_EXPIRES_KEY, '1')
  window.localStorage.setItem(LAST_PATH, '/system/storage')
}

const announced = (baseUrl: string): DiscoveredEndpoint => ({
  label: 'LAN',
  baseUrl,
  kind: 'lan-ipv4',
  interfaceKind: 'lan',
  plausible: true,
  plausibleReason: '',
  priority: 1,
})
const announce = (id: string, baseUrl: string): Promise<void> =>
  new ServerStore(asyncKvStore, { secrets: secureKvStore }).setEndpoints(id, [announced(baseUrl)])

async function signIn(server: typeof SERVING, token: string): Promise<void> {
  await act(async () => {
    await seen.server?.save(server, { token, refreshToken: `refresh-${token}` })
  })
}

beforeEach(async () => {
  setTestPlatform('web')
  calls = []
  hub = done
  vi.stubGlobal(
    'fetch',
    vi.fn((input: unknown, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/api/release-identity')) return Promise.resolve(json(200, { productVersion: null, serverVersion: null }))
      if (url.includes('auth.getServerName')) return Promise.resolve(json(404, {}))
      const what = `${init?.method ?? 'GET'} ${url.split('/').at(-1) ?? ''}`
      calls.push({ to: new URL(url, ORIGIN).origin, what, bearer: new Headers(init?.headers).get('authorization') })
      // As the browser does: a request given up on is refused, whatever the hub does.
      const givenUp = new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
      })
      return Promise.race([hub(what), givenUp])
    }),
  )
  const store = new ServerStore(asyncKvStore, { secrets: secureKvStore })
  for (const { id } of HUBS) await store.removeServer(id)
  window.localStorage.clear()
  mountScreen(React.createElement(Probe))
  await vi.waitFor(() => expect(seen.server?.loading).toBe(false))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  window.localStorage.clear()
  setTestPlatform('ios')
  seen.server = null
})

describe('an explicit sign-out of the hub that serves the page', () => {
  it("ends the admin UI's session on the hub, and removes it here", async () => {
    await signIn(SERVING, 'viewer-token')
    adminSignedIn()
    await act(async () => {
      await seen.server?.signOut()
    })
    expect(logoutsOf()).toEqual(expect.arrayContaining(['Bearer viewer-token', 'Bearer admin-token']))
    expect(held()).toEqual([])
    expect(calls.some((c) => c.what === 'DELETE session')).toBe(true)
  })

  it('does so from the list of servers too, when another hub is the active one', async () => {
    await signIn(SERVING, 'viewer-token')
    await signIn(OTHER, 'other-token')
    adminSignedIn()
    await act(async () => {
      await seen.server?.signOutServer(SERVING.id)
    })
    expect(logoutsOf()).toContain('Bearer admin-token')
    expect(held()).toEqual([])
    expect(calls.some((c) => c.what === 'DELETE session')).toBe(true)
  })

  it('"everywhere" does so when the hub ended the sessions, and touches nothing when it did not', async () => {
    await signIn(SERVING, 'viewer-token')
    adminSignedIn()
    hub = () => Promise.resolve(json(500, {}))
    await act(async () => {
      expect(await seen.server?.signOut({ everywhere: true })).not.toBe('done')
    })
    expect(held()).toEqual(ADMIN_KEYS)
    hub = done
    await act(async () => {
      expect(await seen.server?.signOut({ everywhere: true })).toBe('done')
    })
    expect(held()).toEqual([])
  })

  it('removes it here when the hub never answers, within one wait', async () => {
    await signIn(SERVING, 'viewer-token')
    adminSignedIn()
    hub = () => new Promise(() => undefined)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await act(async () => {
      void seen.server?.signOut()
      await vi.advanceTimersByTimeAsync(5_100)
    })
    vi.useRealTimers()
    await vi.waitFor(() => expect(seen.server?.token).toBeNull())
    expect(held()).toEqual([])
  })

  it('does so when the hub is removed', async () => {
    await signIn(SERVING, 'viewer-token')
    adminSignedIn()
    await act(async () => {
      await seen.server?.removeServer(SERVING.id)
    })
    expect(logoutsOf()).toEqual(expect.arrayContaining(['Bearer viewer-token', 'Bearer admin-token']))
    expect(held()).toEqual([])
    expect(calls.some((c) => c.what === 'DELETE session')).toBe(true)
  })
})

describe('the hub that serves the page, saved under another address', () => {
  it.each([
    ['a sign-out', (server: ServerContextValue) => server.signOut()],
    ['a removal', (server: ServerContextValue) => server.removeServer(PUBLIC.id)],
  ])("%s ends the admin UI's session, whose token goes to the page's own origin only", async (_what, leave) => {
    await signIn(PUBLIC, 'viewer-token')
    await announce(PUBLIC.id, ORIGIN)
    adminSignedIn()
    await act(async () => {
      if (seen.server !== null) await leave(seen.server)
    })
    expect(held()).toEqual([])
    expect(sentTo('admin-token')).toEqual([ORIGIN])
    expect(sentTo('viewer-token')).toContain(PUBLIC.serverUrl)
    expect(calls.filter((c) => c.what === 'DELETE session').map((c) => c.to)).toEqual([ORIGIN])
  })
})

describe("the admin UI's session stays", () => {
  it('at a sign-out of a hub that announces only other addresses', async () => {
    await signIn(OTHER, 'other-token')
    await announce(OTHER.id, 'http://192.0.2.7:4443')
    adminSignedIn()
    await act(async () => {
      await seen.server?.signOut()
    })
    expect(held()).toEqual(ADMIN_KEYS)
    expect(sentTo('admin-token')).toEqual([])
  })

  it('at the removal of a hub of another origin', async () => {
    await signIn(OTHER, 'other-token')
    adminSignedIn()
    await act(async () => {
      await seen.server?.removeServer(OTHER.id)
    })
    expect(held()).toEqual(ADMIN_KEYS)
    expect(logoutsOf()).toEqual(['Bearer other-token'])
  })

  it('at the removal of an entry nobody is signed in to', async () => {
    await signIn(SERVING, 'viewer-token')
    await act(async () => {
      await seen.server?.signOut()
    })
    calls = []
    adminSignedIn()
    await act(async () => {
      await seen.server?.removeServer(SERVING.id)
    })
    expect(held()).toEqual(ADMIN_KEYS)
    expect(calls.filter((c) => c.what === 'POST auth.logout' || c.what === 'DELETE session')).toEqual([])
  })

  it('at a sign-out of a hub of another origin', async () => {
    await signIn(OTHER, 'other-token')
    adminSignedIn()
    await act(async () => {
      await seen.server?.signOut()
    })
    expect(held()).toEqual(ADMIN_KEYS)
    expect(logoutsOf()).toEqual(['Bearer other-token'])
  })

  it('when the hub ended the session', async () => {
    await signIn(SERVING, 'viewer-token')
    adminSignedIn()
    hub = () => Promise.resolve(json(401, { error: { json: { message: 'UNAUTHORIZED', data: { code: 'UNAUTHORIZED', httpStatus: 401 } } } }))
    await act(async () => {
      await seen.server?.renewSession('scheduled')
    })
    await vi.waitFor(() => expect(seen.server?.token).toBeNull())
    expect(held()).toEqual(ADMIN_KEYS)
  })

  it('at a switch to another hub', async () => {
    await signIn(OTHER, 'other-token')
    await signIn(SERVING, 'viewer-token')
    adminSignedIn()
    await act(async () => {
      await seen.server?.switchServer(OTHER.id)
    })
    expect(held()).toEqual(ADMIN_KEYS)
  })

  it('on native', async () => {
    setTestPlatform('ios')
    await signIn(SERVING, 'viewer-token')
    adminSignedIn()
    await act(async () => {
      await seen.server?.signOut()
    })
    expect(held()).toEqual(ADMIN_KEYS)
    expect(logoutsOf()).toEqual(['Bearer viewer-token'])
  })
})
