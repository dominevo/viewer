/**
 * @vitest-environment jsdom
 *
 * The shell's General settings mounted as one page (App, then Advanced). The Settings tab is
 * the viewer's own settings, no segments.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, screen } from '@testing-library/react'
import React from 'react'

import { mountScreen } from '../../../testing/mount.js'
import { setTestPlatform } from '../../../testing/platform-control.js'
import { DEVICE_SETTINGS_DEFAULTS, useDeviceSettingsStore } from '../../../store/device-settings-store.js'
import { SettingsScreen } from '../../SettingsScreen.js'
import { GeneralSettingsScreen } from '../../GeneralSettingsScreen.js'

vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)

const HUB = { 'auth.me': { id: 'u1', username: 'operator', isAdmin: true } }

beforeEach(() => {
  setTestPlatform('web')
  useDeviceSettingsStore.setState({ settings: DEVICE_SETTINGS_DEFAULTS, hydrated: true })
})
afterEach(() => {
  cleanup()
  setTestPlatform('ios')
})

describe('General settings page', () => {
  it('lists the App pages, then the Servers group, then Add server (phone: the list first)', () => {
    mountScreen(React.createElement(GeneralSettingsScreen), { hub: HUB })
    const app = screen.getByText('App')
    const servers = screen.getByText('Servers')
    expect(app.compareDocumentPosition(servers) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    for (const id of ['general', 'diagnostics', 'about']) expect(screen.getByTestId(`settings-app-${id}`)).toBeTruthy()
    expect(screen.queryByTestId('settings-app-viewing')).toBeNull()
    expect(screen.getByTestId('settings-add-server')).toBeTruthy()
    expect(screen.queryByRole('tab', { name: 'Advanced' })).toBeNull()
  })
})

describe('the Settings tab', () => {
  it('shows the viewer settings only: no segment selector, no shared sections', () => {
    mountScreen(React.createElement(SettingsScreen), { hub: HUB })
    expect(screen.getByTestId('settings-viewer')).toBeTruthy()
    expect(screen.getByText('Stream defaults')).toBeTruthy()
    expect(screen.queryByText('Advanced')).toBeNull()
    expect(screen.queryByText('Diagnostics')).toBeNull()
  })
})
