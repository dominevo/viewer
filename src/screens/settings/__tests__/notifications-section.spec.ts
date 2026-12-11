/**
 * @vitest-environment jsdom
 *
 * The Notifications section exists only on iOS with the native module in the
 * binary; an OTA-updated old binary, web and Android do not render it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import React from 'react'

import { mountScreen } from '../../../testing/mount.js'
import { setTestPlatform } from '../../../testing/platform-control.js'
import { notificationsCalls } from '../../../testing/native-stubs/expo-notifications.js'

let nativePresent = false
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => (nativePresent ? {} : null) }))
vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)

const { ServerPageBody } = await import('../ServerPage.js')
const { NotificationsPermissionScreen } = await import('../../NotificationsPermissionScreen.js')
const { redirectTargets } = await import('../../../testing/native-stubs/expo-router.js')

const HUB = { 'auth.me': { id: 'u1', username: 'operator', isAdmin: true } }

beforeEach(() => {
  notificationsCalls.length = 0
})
afterEach(() => {
  cleanup()
  setTestPlatform('ios')
  nativePresent = false
})

/** The switch lives on the server page's Notifications tab. */
function openNotificationsTab(): void {
  act(() => {
    fireEvent.click(screen.getByText('Notifications'))
  })
}

describe('NotificationsSection', () => {
  it('is not rendered on iOS when the binary lacks the native module', () => {
    setTestPlatform('ios')
    nativePresent = false
    mountScreen(React.createElement(ServerPageBody), { hub: HUB })
    openNotificationsTab()
    expect(screen.queryByTestId('notifications-switch')).toBeNull()
  })

  it.each(['web', 'android'] as const)('is not rendered on %s even with the module', (os) => {
    setTestPlatform(os)
    nativePresent = true
    mountScreen(React.createElement(ServerPageBody), { hub: HUB })
    openNotificationsTab()
    expect(screen.queryByTestId('notifications-switch')).toBeNull()
  })

  it('is rendered on iOS with the module, and mounting it never requests the permission', () => {
    setTestPlatform('ios')
    nativePresent = true
    mountScreen(React.createElement(ServerPageBody), { hub: HUB })
    openNotificationsTab()
    expect(screen.getByTestId('notifications-switch')).toBeTruthy()
    expect(notificationsCalls).not.toContain('requestPermissionsAsync')
  })
})

describe('the permission route', () => {
  it('goes home where notifications cannot work', () => {
    setTestPlatform('android')
    nativePresent = true
    mountScreen(React.createElement(NotificationsPermissionScreen), { hub: HUB })
    expect(screen.queryByTestId('notifications-enable')).toBeNull()
    expect(redirectTargets()).toContain('/')
  })
})
