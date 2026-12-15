/**
 * @vitest-environment jsdom
 *
 * Settings of a saved server (planning#1118), through the real `ServerProvider` with two saved servers: A (active)
 * and B (not). Only `fetch` (the raw wire) and the live connection are faked. Proves: the list groups; the switch
 * button only on a non-active page; a non-active page asks ITS hub with ITS bearer; an unreachable / signed-out
 * server says so instead of spinning; sign out and remove call different paths.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import React, { useEffect } from 'react'

import { mountScreen } from '../../../testing/mount.js'
import { mountServerTab } from '../../../testing/mount-server-tab.js'
import { useServer, type ServerContextValue } from '../../../app/ServerProvider.js'
import { signInWrite, ServerStore } from '../../../connection/server-store.js'
import { asyncKvStore } from '../../../app/kv-async-storage.js'
import { secureKvStore } from '../../../app/kv-secure-storage.js'
import { setTestPlatform } from '../../../testing/platform-control.js'
import { setAdminFrameForTest } from '../../../shell/admin-frame.js'
import { routerCalls } from '../../../testing/native-stubs/expo-router.js'

vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)

let nativePresent = false
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => (nativePresent ? {} : null) }))

const { ServerPage } = await import('../ServerPage.js')
const { SettingsList } = await import('../SettingsList.js')

const A = { id: 'http://hub-a.test:8080', label: 'hub-a', serverUrl: 'http://hub-a.test:8080' }
const B = { id: 'http://hub-b.test:8080', label: 'hub-b', serverUrl: 'http://hub-b.test:8080' }

function jwt(expSec: number): string {
  return `h.${Buffer.from(JSON.stringify({ exp: expSec })).toString('base64')}.s`
}
const LIVE_A = jwt(Math.floor(Date.now() / 1000) + 7200)
const LIVE_B = jwt(Math.floor(Date.now() / 1000) + 7201)

interface WireCall {
  readonly url: string
  readonly authorization: string | undefined
}
let wire: WireCall[] = []
/** hub host -> answer; a host mapped to `null` does not answer at all. */
let hubs: Record<string, { me: unknown } | null> = {}

function stubFetch(): void {
  wire = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>
      const host = new URL(url).host
      wire.push({ url, authorization: headers.authorization })
      if (url.endsWith('/auth.getServerName')) return new Response('{}', { status: 404 })
      const hub = hubs[host]
      if (hub === null || hub === undefined) throw new Error('network down')
      if (url.endsWith('/api/release-identity')) return new Response(JSON.stringify({ productVersion: null, serverVersion: '0.1.89' }), { status: 200 })
      const procedure = url.slice(url.lastIndexOf('/') + 1).split('?')[0]
      const data = procedure === 'auth.me' ? hub.me : procedure === 'auth.logout' || procedure === 'auth.revokeSession' ? { success: true } : []
      return new Response(JSON.stringify({ result: { data: { json: data } } }), { status: 200 })
    }),
  )
}

/** The store writes are async and the whole suite runs in parallel: give them room. */
const SLOW = { timeout: 5000 }
const store = new ServerStore(asyncKvStore, { secrets: secureKvStore })
const seen: { server: ServerContextValue | null } = { server: null }
function Probe(): null {
  const server = useServer()
  useEffect(() => {
    seen.server = server
  })
  return null
}

async function seed(opts: { readonly bSignedIn?: boolean } = {}): Promise<void> {
  await store.upsertServer(A)
  await store.setSession(A.id, signInWrite({ token: LIVE_A, refreshToken: null }))
  await store.upsertServer(B)
  if (opts.bSignedIn !== false) await store.setSession(B.id, signInWrite({ token: LIVE_B, refreshToken: null }))
  await store.setActive(A.id)
}

async function mountPage(serverId: string): Promise<void> {
  mountScreen(
    React.createElement(React.Fragment, null, React.createElement(Probe), React.createElement(ServerPage, { serverId })),
  )
  await vi.waitFor(() => expect(seen.server?.loading).toBe(false))
}

beforeEach(async () => {
  nativePresent = false
  setTestPlatform('web')
  hubs = { 'hub-a.test:8080': { me: { id: 'ua', username: 'alice', isAdmin: true } }, 'hub-b.test:8080': { me: { id: 'ub', username: 'bob', isAdmin: false } } }
  await store.removeServer(A.id)
  await store.removeServer(B.id)
  stubFetch()
})
afterEach(() => {
  cleanup()
  seen.server = null
  vi.unstubAllGlobals()
  setTestPlatform('ios')
  setAdminFrameForTest(null)
})

describe('the settings list', () => {
  it('has an App group, a Servers group with every saved server (the active one marked), then Add server', async () => {
    await seed()
    mountScreen(React.createElement(React.Fragment, null, React.createElement(Probe), React.createElement(SettingsList, { selected: null, onOpen: vi.fn() })))
    await vi.waitFor(() => expect(screen.getByTestId(`settings-server-${B.id}`)).toBeTruthy())
    expect(screen.getByTestId('settings-group-app')).toBeTruthy()
    expect(screen.getByTestId(`settings-server-${A.id}`).textContent).toContain('Active')
    expect(screen.getByTestId(`settings-server-${B.id}`).textContent).not.toContain('Active')
    expect(screen.getByTestId('settings-add-server')).toBeTruthy()
  })

  it('a server row opens that server', async () => {
    await seed()
    const onOpen = vi.fn()
    mountScreen(React.createElement(React.Fragment, null, React.createElement(Probe), React.createElement(SettingsList, { selected: null, onOpen })))
    const row = await screen.findByTestId(`settings-server-${B.id}`)
    act(() => {
      fireEvent.click(row)
    })
    expect(onOpen).toHaveBeenCalledWith({ kind: 'server', serverId: B.id })
  })
})

describe('the page of the ACTIVE server', () => {
  it('has no "Switch to this server" and no read-only notices', async () => {
    await seed()
    await mountPage(A.id)
    expect(screen.getByTestId('server-page')).toBeTruthy()
    expect(screen.queryByTestId('server-page-switch')).toBeNull()
    expect(screen.queryByTestId('server-page-read-only')).toBeNull()
  })
})

describe('the tabs of the page', () => {
  it('are Account, Security, Notifications and Network; Account is open first and the others hold their sections', async () => {
    await seed()
    await mountPage(A.id)
    for (const label of ['Account', 'Security', 'Notifications', 'Network']) expect(screen.getAllByText(label).length).toBeGreaterThan(0)
    expect(screen.getByTestId('server-page-account')).toBeTruthy()
    expect(screen.getByTestId('server-page-remove')).toBeTruthy()
    act(() => {
      fireEvent.click(screen.getAllByText('Network')[0] as HTMLElement)
    })
    expect(screen.queryByTestId('server-page-account')).toBeNull()
    expect(screen.queryByTestId('server-page-remove')).toBeNull()
  })

  const openTab = (label: string): void => {
    act(() => {
      fireEvent.click(screen.getAllByText(label)[0] as HTMLElement)
    })
  }

  it('Account holds the summary and the danger group', async () => {
    await seed()
    await mountPage(A.id)
    expect(screen.getByTestId('server-page-account')).toBeTruthy()
    expect(screen.getByTestId('server-page-danger')).toBeTruthy()
  })

  it('Security holds the password and tokens sections', async () => {
    mountServerTab('Security', {
      hub: { 'auth.me': { id: 'ua', username: 'alice', isAdmin: true }, 'auth.listTokens': [], 'auth.listOwnSessions': [] },
    })
    expect(await screen.findByTestId('password-section')).toBeTruthy()
    expect(await screen.findByTestId('tokens-section')).toBeTruthy()
    expect(screen.queryByTestId('server-page-danger')).toBeNull()
  })

  it('Notifications holds the notifications section and no second test push (native)', async () => {
    nativePresent = true
    setTestPlatform('ios')
    await seed()
    await mountPage(A.id)
    openTab('Notifications')
    await waitFor(() => expect(screen.getByTestId('notifications-section')).toBeTruthy())
    expect(screen.queryByTestId('test-push-panel')).toBeNull()
  })

  it('Network holds the network group', async () => {
    await seed()
    await mountPage(A.id)
    openTab('Network')
    await waitFor(() => expect(screen.getByTestId('network-section')).toBeTruthy())
  })
})

describe('the page of a NON-active server', () => {
  it('offers the switch, and asks ITS hub with ITS bearer (never the active one\'s)', async () => {
    await seed()
    await mountPage(B.id)
    expect(screen.getByTestId('server-page-switch')).toBeTruthy()
    await waitFor(() => expect(screen.getByTestId('server-page-account').textContent).toContain('bob'))
    const probes = wire.filter((c) => c.url.includes('auth.me'))
    expect(probes.length).toBeGreaterThan(0)
    for (const call of probes) {
      expect(call.url).toContain('hub-b.test')
      expect(call.authorization).toBe(`Bearer ${LIVE_B}`)
    }
    expect(wire.some((c) => c.url.includes('hub-a.test') && c.authorization === `Bearer ${LIVE_B}`)).toBe(false)
  })

  it('renders the live-connection sections read-only, with what to do', async () => {
    await seed()
    await mountPage(B.id)
    // The tokens and the device certificate sit on the Security tab.
    const security = await screen.findByText('Security')
    act(() => {
      fireEvent.click(security)
    })
    await waitFor(() => expect(screen.getAllByTestId('server-page-read-only').length).toBeGreaterThan(0))
    expect(screen.getAllByText('Switch to this server to change this').length).toBeGreaterThan(0)
  })

  it('an unreachable hub says so, with Retry, instead of spinning', async () => {
    await seed()
    hubs['hub-b.test:8080'] = null
    await mountPage(B.id)
    expect(await screen.findByTestId('server-page-unreachable')).toBeTruthy()
    expect(screen.getByTestId('server-page-retry')).toBeTruthy()
    expect(screen.queryByTestId('server-page-checking')).toBeNull()
    // Remove stays reachable: an unreachable server can still be forgotten.
    expect(screen.getByTestId('server-page-remove')).toBeTruthy()
  })

  it('a server with no session says it is signed out and offers no Sign out', async () => {
    await seed({ bSignedIn: false })
    await mountPage(B.id)
    expect(await screen.findByTestId('server-page-signed-out')).toBeTruthy()
    expect(screen.queryByTestId('server-page-sign-out')).toBeNull()
    expect(screen.getByTestId('server-page-remove')).toBeTruthy()
  })
})

describe('sign out of a server vs remove it', () => {
  async function confirmWith(label: string): Promise<void> {
    const buttons = await screen.findAllByText(label)
    act(() => {
      fireEvent.click(buttons[buttons.length - 1] as HTMLElement)
    })
  }

  it('Sign out ends THAT server\'s session and keeps it saved; the active one is untouched', async () => {
    await seed()
    await mountPage(B.id)
    await screen.findByTestId('server-page-sign-out')
    act(() => {
      fireEvent.click(screen.getByTestId('server-page-sign-out'))
    })
    await confirmWith('Sign out')
    await waitFor(async () => expect(await store.getToken(B.id)).toBeNull(), SLOW)
    expect((await store.getServers()).map((s) => s.id)).toContain(B.id)
    expect(await store.getToken(A.id)).toBe(LIVE_A)
  })

  it('Remove forgets THAT server on this phone and leaves the active one', async () => {
    await seed()
    await mountPage(B.id)
    await screen.findByTestId('server-page-remove')
    act(() => {
      fireEvent.click(screen.getByTestId('server-page-remove'))
    })
    await confirmWith('Remove')
    await waitFor(async () => expect((await store.getServers()).map((s) => s.id)).not.toContain(B.id), SLOW)
    expect(await store.getToken(A.id)).toBe(LIVE_A)
    await waitFor(() => expect(routerCalls().some((c) => c.kind === 'replace' && c.target === '/general-settings')).toBe(true), SLOW)
  })
})

describe('framed by the admin UI (planning#1055): the admin owns the session', () => {
  it('the server page offers no switch, no sign out and no remove', async () => {
    await seed()
    setAdminFrameForTest(true)
    await mountPage(B.id)
    await waitFor(() => expect(screen.getByTestId('server-page-account').textContent).toContain('bob'))
    for (const id of ['server-page-switch', 'server-page-sign-out', 'server-page-remove', 'server-page-danger']) {
      expect(screen.queryByTestId(id)).toBeNull()
    }
  })

  it('the list offers no Add server', async () => {
    await seed()
    setAdminFrameForTest(true)
    mountScreen(React.createElement(React.Fragment, null, React.createElement(Probe), React.createElement(SettingsList, { selected: null, onOpen: vi.fn() })))
    await screen.findByTestId(`settings-server-${B.id}`)
    expect(screen.queryByTestId('settings-add-server')).toBeNull()
  })
})
