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
import { useAppStore } from '../app-store.js'
import { frameController } from '../frame-controller.js'
import { ShellRail } from '../ShellRail.js'
import { ShellSheet } from '../ShellSheet.js'

const route = vi.hoisted(() => ({ base: 'http://hub' as string | null, channel: 'lan' as string }))
vi.mock('../../connection/use-live-hub-url.js', () => ({ useLiveHubUrl: () => route.base }))
vi.mock('../../connection/use-route-channel.js', () => ({ useRouteChannel: () => route.channel }))
vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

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
  useAppStore.getState().closeShellSheet()
})
afterEach(cleanup)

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
  it.each(['account', 'full'] as const)('%s sheet: LOCAL on the local network', (kind) => {
    const view = mountScreen(React.createElement(ShellSheet, { kind }), { hub: HUB })
    expect(within(view.getByTestId('shell-sheet-who')).getByText('LOCAL')).toBeTruthy()
  })

  it('REMOTE when the route is remote', () => {
    route.channel = 'public'
    const view = mountScreen(React.createElement(ShellSheet, { kind: 'full' }), { hub: HUB })
    expect(within(view.getByTestId('shell-sheet-who')).getByText('REMOTE')).toBeTruthy()
  })

  it('no badge while the live hub address is unknown', () => {
    route.base = null
    const view = mountScreen(React.createElement(ShellSheet, { kind: 'full' }), { hub: HUB })
    expect(view.queryByText('LOCAL')).toBeNull()
    expect(view.queryByText('REMOTE')).toBeNull()
  })
})

describe('the shell sheet', () => {
  it('the account sheet has the account rows and no apps section', async () => {
    const view = mountScreen(React.createElement(ShellSheet, { kind: 'account' }), { hub: HUB })
    expect(view.getByTestId('shell-row-general-settings')).toBeTruthy()
    await vi.waitFor(() => expect(view.getByTestId('shell-row-my-access')).toBeTruthy())
    expect(view.getByTestId('shell-row-switch-server')).toBeTruthy()
    expect(view.getByTestId('shell-row-sign-out')).toBeTruthy()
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

  it('a row that opens a destination closes the sheet', () => {
    useAppStore.getState().openShellSheet('full')
    const view = mountScreen(React.createElement(ShellSheet, { kind: 'full' }), { hub: HUB })
    fireEvent.click(view.getByTestId('shell-row-general-settings'))
    expect(useAppStore.getState().shellSheet).toBeNull()
  })

  it('Server and Open at launch show their sheet INSTEAD of the menu sheet (one modal at a time)', async () => {
    const view = mountScreen(React.createElement(ShellSheet, { kind: 'full' }), { hub: HUB })
    fireEvent.click(view.getByTestId('shell-row-switch-server'))
    expect(view.getByTestId('server-switch-sheet')).toBeTruthy()
    expect(view.queryByTestId('shell-sheet')).toBeNull()
    cleanup()
    const again = mountScreen(React.createElement(ShellSheet, { kind: 'full' }), { hub: HUB })
    fireEvent.click(again.getByTestId('shell-row-open-at-launch'))
    expect(again.getByTestId('launch-preference-sheet')).toBeTruthy()
    expect(again.queryByTestId('shell-sheet')).toBeNull()
  })

  it('My access with admin already framed navigates the frame instead of only setting an unspent entry path', async () => {
    const sent: string[] = []
    const detach = frameController.attachNavigate((p) => sent.push(p) > 0)
    useAppStore.setState({ active: { appId: 'admin' } })
    const view = mountScreen(React.createElement(ShellSheet, { kind: 'account' }), { hub: HUB })
    fireEvent.click(await vi.waitFor(() => view.getByTestId('shell-row-my-access')))
    detach()
    useAppStore.setState({ active: { appId: null } })
    expect(sent).toEqual(['/system/my-access'])
  })

  it('navigate answers false when no frame is attached', () => {
    expect(frameController.navigate('/x')).toBe(false)
  })

  it('My access opens Admin on the access page when another app is active', async () => {
    useAppStore.setState({ active: { appId: null }, entryPath: null })
    const view = mountScreen(React.createElement(ShellSheet, { kind: 'account' }), { hub: HUB })
    fireEvent.click(await vi.waitFor(() => view.getByTestId('shell-row-my-access')))
    expect(useAppStore.getState().active.appId).toBe('admin')
    expect(useAppStore.getState().entryPath).toBe('/system/my-access')
    useAppStore.setState({ active: { appId: null }, entryPath: null })
  })

  it('My access falls back to openApp when admin is active but the frame did not take the message', async () => {
    const detach = frameController.attachNavigate(() => false)
    useAppStore.setState({ active: { appId: 'admin' }, entryPath: null })
    const view = mountScreen(React.createElement(ShellSheet, { kind: 'account' }), { hub: HUB })
    fireEvent.click(await vi.waitFor(() => view.getByTestId('shell-row-my-access')))
    detach()
    expect(useAppStore.getState().entryPath).toBe('/system/my-access')
    useAppStore.setState({ active: { appId: null }, entryPath: null })
  })

  it('closing a sub-sheet returns to the menu and keeps the shell sheet open', () => {
    useAppStore.getState().openShellSheet('full')
    const view = mountScreen(React.createElement(ShellSheet, { kind: 'full' }), { hub: HUB })
    fireEvent.click(view.getByTestId('shell-row-open-at-launch'))
    fireEvent.click(within(view.getByTestId('launch-preference-sheet')).getAllByLabelText('Close')[0]!)
    expect(view.getByTestId('shell-sheet')).toBeTruthy()
    expect(useAppStore.getState().shellSheet).toBe('full')
    fireEvent.click(view.getByTestId('shell-row-switch-server'))
    fireEvent.click(within(view.getByTestId('server-switch-sheet')).getAllByLabelText('Close')[0]!)
    expect(view.getByTestId('shell-sheet')).toBeTruthy()
    expect(useAppStore.getState().shellSheet).toBe('full')
  })

  it('the band has a section label, marks the active tile selected and selects the tapped app', async () => {
    useAppStore.setState({ active: { appId: 'viewer' } })
    useAppStore.getState().openShellSheet('full')
    const view = mountScreen(React.createElement(ShellSheet, { kind: 'full' }), { hub: HUB })
    const admin = await vi.waitFor(() => view.getByTestId('shell-sheet-app-admin'))
    expect(view.getByTestId('shell-sheet-apps').textContent).toContain('Apps')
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
