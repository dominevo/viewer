/**
 * @vitest-environment jsdom
 *
 * The server page (planning#1118): which of the personal-device section and the notifications controls show, per platform and
 * binary. Notifications must work with personal-device reporting OFF (iOS users who never turn reporting on).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import React from 'react'

import { mountScreen } from '../../../testing/mount.js'
import { setTestPlatform } from '../../../testing/platform-control.js'

let notificationsModule = false
let personalDevice = false
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => (notificationsModule ? {} : null) }))
vi.mock('../../../personal-device/native.js', async (original) => ({
  ...(await original<typeof import('../../../personal-device/native.js')>()),
  personalDeviceSupported: () => personalDevice,
}))
vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)

const { ServerPageBody } = await import('../ServerPage.js')
const HUB = { 'auth.me': { id: 'u1', username: 'operator', isAdmin: true } }

/** The server page's tab bar: pick a tab by its label. */
function goTo(tab: string): void {
  act(() => {
    fireEvent.click(screen.getByText(tab))
  })
}

function open(os: 'ios' | 'android' | 'web', notifications: boolean, personal: boolean): void {
  setTestPlatform(os)
  notificationsModule = notifications
  personalDevice = personal
  mountScreen(React.createElement(ServerPageBody), { hub: HUB })
}

afterEach(() => {
  cleanup()
  setTestPlatform('ios')
  notificationsModule = false
  personalDevice = false
})

describe('General settings: personal device and notifications', () => {
  it('iOS, both supported, reporting off: the notifications switch is still there', () => {
    open('ios', true, true)
    expect(screen.getByTestId('personal-device-section')).toBeTruthy()
    expect(screen.getByTestId('personal-device-master')).toBeTruthy()
    goTo('Notifications')
    expect(screen.getByTestId('notifications-switch')).toBeTruthy()
    goTo('Account')
    expect(screen.queryByTestId('personal-device-location')).toBeNull()
  })

  it('Android, personal device only: the section, no notifications controls', () => {
    open('android', true, true)
    expect(screen.getByTestId('personal-device-section')).toBeTruthy()
    expect(screen.queryByTestId('notifications-switch')).toBeNull()
  })

  it('an older binary (no personal-device modules) on iOS keeps the plain notifications section', () => {
    open('ios', true, false)
    expect(screen.queryByTestId('personal-device-section')).toBeNull()
    goTo('Notifications')
    expect(screen.getByTestId('notifications-switch')).toBeTruthy()
  })

  it('web / Electron: neither', () => {
    open('web', true, false)
    expect(screen.queryByTestId('personal-device-section')).toBeNull()
    expect(screen.queryByTestId('notifications-switch')).toBeNull()
  })
})
