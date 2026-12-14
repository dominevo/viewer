/**
 * @vitest-environment jsdom
 *
 * The shell chrome mounted: the rail (selector, general settings, avatar menu) and the one sheet
 * (apps for the phone, rows for everyone). No search anywhere.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, within } from '@testing-library/react'
import React from 'react'

import { mountScreen } from '../../testing/mount.js'
import { routerCalls } from '../../testing/native-stubs/expo-router.js'
import { useAppStore } from '../app-store.js'
import { ShellAppTile } from '../ShellAppTile.js'
import { ShellRail } from '../ShellRail.js'
import { ShellSheet } from '../ShellSheet.js'
import { HOST_API } from '../../plugins/host-registry.js'

const route = vi.hoisted(() => ({ base: 'http://hub' as string | null, channel: 'lan' as string }))
vi.mock('../../connection/use-live-hub-url.js', () => ({ useLiveHubUrl: () => route.base }))
vi.mock('../../connection/use-route-channel.js', () => ({ useRouteChannel: () => route.channel }))
vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

// A saved server, so the Server row has a name to show (the harness saves none).
const saved = vi.hoisted(() => ({
  server: { id: 'srv-1', label: 'Home hub', serverUrl: 'http://hub.test:8080' } as { id: string; label: string; serverUrl: string } | null,
}))
vi.mock('../../app/ServerProvider.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../app/ServerProvider.js')>()
  return {
    ...actual,
    useServer: () => ({ ...actual.useServer(), server: saved.server }),
  }
})

const entry = (id: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  addonId: `addon-${id}`,
  app: {
    id,
    label: { key: `apps.${id}`, fallback: id },
    icon: { kind: 'glyph', name: 'monitor' },
    entry: { kind: 'web', path: `/${id}`, auth: 'handoff' },
    reach: { kind: 'hub' },
    adminOnly: false,
    nav: [],
    settings: null,
    ...extra,
  },
})

const ADMIN = entry('admin', { entry: { kind: 'web', path: '/', auth: 'session-cookie' } })
const VIEWER = entry('viewer', { order: 1, entry: { kind: 'web', path: '/viewer/dominevo/', auth: 'session-cookie' } })
const HUB = {
  'auth.me': { id: 'u1', username: 'operator', isAdmin: true },
  'apps.listApps': [VIEWER, ADMIN],
}

beforeEach(() => {
  route.base = 'http://hub'
  route.channel = 'lan'
  saved.server = { id: 'srv-1', label: 'Home hub', serverUrl: 'http://hub.test:8080' }
  useAppStore.getState().closeShellSheet()
})
afterEach(cleanup)

describe('the app tile face', () => {
  it('shows the Dominevo mark on a Viewer screen, no app icon', async () => {
    const view = mountScreen(React.createElement(ShellAppTile), { hub: HUB })
    await vi.waitFor(() => expect(view.getByTestId('shell-app-tile-mark')).toBeTruthy())
    expect(view.queryByTestId('shell-app-tile-app')).toBeNull()
  })

  it('shows the open drawer app\'s icon instead of the mark', async () => {
    const hub = { ...HUB, 'apps.listApps': [VIEWER, ADMIN, entry('series', { entry: { kind: 'web', path: '/series', auth: 'session-cookie' } })] }
    useAppStore.getState().open({ appId: 'series' })
    const view = mountScreen(React.createElement(ShellAppTile), { hub })
    await vi.waitFor(() => expect(view.getByTestId('shell-app-tile-app')).toBeTruthy())
    expect(view.queryByTestId('shell-app-tile-mark')).toBeNull()
    useAppStore.getState().open({ appId: null })
  })
})

describe('the shell rail', () => {
  it('holds general settings and the account avatar, and no search', () => {
    const view = mountScreen(React.createElement(ShellRail), { hub: HUB })
    expect(view.getByTestId('shell-general-settings')).toBeTruthy()
    expect(view.getByTestId('shell-avatar-button')).toBeTruthy()
    expect(view.container.querySelector('[data-testid*="search"]')).toBeNull()
  })

  it('the avatar opens the account sheet, not the full one', () => {
    const view = mountScreen(React.createElement(ShellRail), { hub: HUB })
    fireEvent.click(view.getByTestId('shell-avatar-button'))
    expect(useAppStore.getState().shellSheet).toBe('account')
  })
})

describe('the rail avatar carries the route dot', () => {
  const dot = (view: ReturnType<typeof mountScreen>): HTMLElement | null => view.queryByTestId('shell-avatar-route-dot')

  it('LOCAL on the local network', () => {
    const view = mountScreen(React.createElement(ShellRail), { hub: HUB })
    expect(dot(view)?.getAttribute('aria-label')).toBe('LOCAL')
  })

  it('REMOTE when the route is remote', () => {
    route.channel = 'public'
    const view = mountScreen(React.createElement(ShellRail), { hub: HUB })
    expect(dot(view)?.getAttribute('aria-label')).toBe('REMOTE')
  })

  it('no dot while the live hub address is unknown', () => {
    route.base = null
    expect(dot(mountScreen(React.createElement(ShellRail), { hub: HUB }))).toBeNull()
  })
})

describe('the route badge lives in the sheet, for every app', () => {
  it('account sheet: LOCAL on the local network, in the head', () => {
    const view = mountScreen(React.createElement(ShellSheet, { kind: 'account' }), { hub: HUB })
    expect(within(view.getByTestId('shell-sheet-who')).getByText('LOCAL')).toBeTruthy()
  })

  it('full sheet: LOCAL on the Server row', () => {
    const view = mountScreen(React.createElement(ShellSheet, { kind: 'full' }), { hub: HUB })
    expect(within(view.getByTestId('shell-row-server')).getByText('LOCAL')).toBeTruthy()
  })

  it('REMOTE when the route is remote', () => {
    route.channel = 'public'
    const view = mountScreen(React.createElement(ShellSheet, { kind: 'full' }), { hub: HUB })
    expect(within(view.getByTestId('shell-row-server')).getByText('REMOTE')).toBeTruthy()
  })

  it('no badge while the live hub address is unknown', () => {
    route.base = null
    const view = mountScreen(React.createElement(ShellSheet, { kind: 'full' }), { hub: HUB })
    expect(view.queryByText('LOCAL')).toBeNull()
    expect(view.queryByText('REMOTE')).toBeNull()
  })
})

describe('the shell sheet', () => {
  it('the account sheet has General settings only (planning#1118) and no apps section', async () => {
    const view = mountScreen(React.createElement(ShellSheet, { kind: 'account' }), { hub: HUB })
    expect(view.getByTestId('shell-row-general-settings')).toBeTruthy()
    expect(view.queryByTestId('shell-row-my-access')).toBeNull()
    for (const gone of ['account', 'switch-server', 'open-at-launch', 'sign-out']) {
      expect(view.queryByTestId(`shell-row-${gone}`)).toBeNull()
    }
    expect(view.queryByTestId('shell-sheet-apps')).toBeNull()
  })

  it('the full (phone) sheet adds the apps, once the hub answered with more than one', async () => {
    const view = mountScreen(React.createElement(ShellSheet, { kind: 'full' }), { hub: HUB })
    await vi.waitFor(() => expect(view.getByTestId('shell-sheet-apps')).toBeTruthy())
    expect(view.getByTestId('shell-sheet-app-admin')).toBeTruthy()
  })

  it('the apps are a horizontal scrollable band ABOVE the menu rows, not rows of the list', async () => {
    const view = mountScreen(React.createElement(ShellSheet, { kind: 'full' }), { hub: HUB })
    const band = await vi.waitFor(() => view.getByTestId('shell-sheet-apps-band'))
    const rows = view.getByTestId('shell-sheet-rows')
    expect(band.contains(view.getByTestId('shell-sheet-app-admin'))).toBe(true)
    expect(band.contains(view.getByTestId('shell-sheet-app-viewer'))).toBe(true)
    expect(rows.contains(view.getByTestId('shell-sheet-app-admin'))).toBe(false)
    expect(band.compareDocumentPosition(rows) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('tapping a tile opens that app and closes the sheet', async () => {
    useAppStore.getState().openShellSheet('full')
    const view = mountScreen(React.createElement(ShellSheet, { kind: 'full' }), { hub: HUB })
    fireEvent.click(await vi.waitFor(() => view.getByTestId('shell-sheet-app-admin')))
    expect(useAppStore.getState().shellSheet).toBeNull()
  })

  it('the phone sheet: apps, then the Server, Account and General settings rows, no head', async () => {
    const view = mountScreen(React.createElement(ShellSheet, { kind: 'full' }), { hub: HUB })
    const rows = view.getByTestId('shell-sheet-rows')
    expect([...rows.querySelectorAll('[data-testid^="shell-row-"]')].map((n) => n.getAttribute('data-testid')).filter((id) => !id?.endsWith('-row'))).toEqual([
      'shell-row-server',
      'shell-row-account',
      'shell-row-general-settings',
    ])
    expect(view.queryByTestId('shell-sheet-who')).toBeNull()
    await vi.waitFor(() => expect(view.getByTestId('shell-row-account').textContent).toContain('operator'))
  })

  it('the Account row opens the account destination and closes the sheet', () => {
    useAppStore.getState().openShellSheet('full')
    const view = mountScreen(React.createElement(ShellSheet, { kind: 'full' }), { hub: HUB })
    fireEvent.click(view.getByTestId('shell-row-account'))
    expect(useAppStore.getState().shellSheet).toBeNull()
    expect(routerCalls().some((c) => JSON.stringify(c.target).includes('/account'))).toBe(true)
  })

  it('the Server row opens THAT server\'s own Settings page, not the Settings list', () => {
    useAppStore.getState().openShellSheet('full')
    const view = mountScreen(React.createElement(ShellSheet, { kind: 'full' }), { hub: HUB })
    fireEvent.click(view.getByTestId('shell-row-server'))
    expect(useAppStore.getState().shellSheet).toBeNull()
    const targets = routerCalls().map((c) => JSON.stringify(c.target))
    expect(targets.some((t) => t.includes('server:srv-1'))).toBe(true)
  })

  it('no Server row while no server is saved', () => {
    saved.server = null
    const view = mountScreen(React.createElement(ShellSheet, { kind: 'full' }), { hub: HUB })
    expect(view.queryByTestId('shell-row-server')).toBeNull()
    expect(view.getByTestId('shell-row-account')).toBeTruthy()
  })

  it('a row that opens a destination closes the sheet', () => {
    useAppStore.getState().openShellSheet('full')
    const view = mountScreen(React.createElement(ShellSheet, { kind: 'full' }), { hub: HUB })
    fireEvent.click(view.getByTestId('shell-row-general-settings'))
    expect(useAppStore.getState().shellSheet).toBeNull()
  })

  it('the band marks the active tile selected and selects the tapped app', async () => {
    useAppStore.setState({ active: { appId: 'viewer' } })
    useAppStore.getState().openShellSheet('full')
    const view = mountScreen(React.createElement(ShellSheet, { kind: 'full' }), { hub: HUB })
    const admin = await vi.waitFor(() => view.getByTestId('shell-sheet-app-admin'))
    expect(view.getByTestId('shell-sheet-app-viewer').getAttribute('aria-selected')).toBe('true')
    expect(admin.getAttribute('aria-selected')).toBe('false')
    fireEvent.click(admin)
    expect(useAppStore.getState().active.appId).toBe('admin')
    useAppStore.setState({ active: { appId: null } })
  })

  it('the band is hidden until the hub answered', () => {
    const view = mountScreen(React.createElement(ShellSheet, { kind: 'full' }), { hub: {} })
    expect(view.queryByTestId('shell-sheet-apps')).toBeNull()
  })

  it('the sheet has no Reload row: the web strip owns Refresh', () => {
    const view = mountScreen(React.createElement(ShellSheet, { kind: 'account' }), { hub: HUB })
    expect(view.queryByTestId('shell-row-reload-app')).toBeNull()
  })
})

describe('the incompatible-plugin marker (planning#1220)', () => {
  const plugin = (id: string, hostApi: number): Record<string, unknown> =>
    entry(id, { entry: { kind: 'rn-plugin', native: 'n.js', web: 'w.js', hostApi, version: '0.1.1+abc123def456' } })
  const hub = { ...HUB, 'apps.listApps': [VIEWER, plugin('fine', HOST_API), plugin('ahead', HOST_API + 1)] }

  it('the rail marks only the app built for a newer host API', async () => {
    const view = mountScreen(React.createElement(ShellRail), { hub })
    await vi.waitFor(() => expect(view.getByTestId('shell-app-ahead')).toBeTruthy())
    expect(within(view.getByTestId('shell-app-ahead')).queryByTestId('app-incompat-mark')).not.toBeNull()
    expect(within(view.getByTestId('shell-app-fine')).queryByTestId('app-incompat-mark')).toBeNull()
    expect(within(view.getByTestId('shell-app-viewer')).queryByTestId('app-incompat-mark')).toBeNull()
  })

  it('the phone band marks it too', async () => {
    const view = mountScreen(React.createElement(ShellSheet, { kind: 'full' }), { hub })
    await vi.waitFor(() => expect(view.getByTestId('shell-sheet-app-ahead')).toBeTruthy())
    expect(within(view.getByTestId('shell-sheet-app-ahead')).queryByTestId('app-incompat-mark')).not.toBeNull()
    expect(within(view.getByTestId('shell-sheet-app-fine')).queryByTestId('app-incompat-mark')).toBeNull()
  })
})
