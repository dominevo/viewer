/**
 * @vitest-environment jsdom
 *
 * The shell chrome mounted: the rail (selector, general settings, avatar menu) and the one sheet
 * (apps for the phone, rows for everyone). No search anywhere.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent } from '@testing-library/react'
import React from 'react'

import { mountScreen } from '../../testing/mount.js'
import { useAppStore } from '../app-store.js'
import { ShellRail } from '../ShellRail.js'
import { ShellSheet } from '../ShellSheet.js'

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
    takesSharedSearch: true,
    settings: null,
    ...extra,
  },
})

const ADMIN = entry('admin', { entry: { kind: 'web', path: '/', auth: 'session-cookie' } })
const VIEWER = entry('viewer', { order: 1, entry: { kind: 'native', route: '/cameras' } })
const HUB = {
  'auth.me': { id: 'u1', username: 'operator', isAdmin: true },
  'apps.listApps': [VIEWER, ADMIN],
}

beforeEach(() => useAppStore.getState().closeShellSheet())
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

  it('a row that opens a destination closes the sheet', () => {
    useAppStore.getState().openShellSheet('full')
    const view = mountScreen(React.createElement(ShellSheet, { kind: 'full' }), { hub: HUB })
    fireEvent.click(view.getByTestId('shell-row-general-settings'))
    expect(useAppStore.getState().shellSheet).toBeNull()
  })

  it('reload is offered only while an app is framed', () => {
    const view = mountScreen(React.createElement(ShellSheet, { kind: 'account' }), { hub: HUB })
    expect(view.queryByTestId('shell-row-reload-app')).toBeNull()
  })
})
