// @vitest-environment jsdom
/**
 * The first-run setup is per user (`listMine` / `register`): the bridge offers it only with a live session of the
 * active hub, and offers it again after a later sign-in (planning#1098).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { act, cleanup, render } from '@testing-library/react'
import { resetRouterStub, routerCalls } from '../../testing/native-stubs/expo-router.js'

let session: { loading: boolean; token: string | null } = { loading: false, token: null }
const onForeground = vi.fn()

vi.mock('../../app/ServerProvider.js', () => ({ useServer: () => ({ ...session, server: null }) }))
vi.mock('../../hooks/use-screen-active.js', () => ({ useAppForeground: () => true }))
vi.mock('../../connection/server-name.js', () => ({ serverLabelOf: () => 'hub' }))
vi.mock('../use-position-consent.js', () => ({ usePositionQuestion: () => undefined }))
vi.mock('../native.js', () => ({ personalDeviceSupported: () => true }))
vi.mock('../runtime.js', () => ({ onForeground: (...a: unknown[]) => onForeground(...a) }))
vi.mock('../use-personal-device.js', () => ({
  usePersonalDevice: () => ({ serverId: 'hub-a', loaded: true, settings: { setupDone: false, deviceId: null } }),
}))
vi.mock('../../screens/settings/PersonalDeviceSection.js', () => ({ PERSONAL_DEVICE_SETUP_ROUTE: '/personal-device-setup' }))

const { PersonalDeviceBridge } = await import('../PersonalDeviceBridge.js')
const { useAppStore } = await import('../../apps/app-store.js')

const pushes = (): number => routerCalls().filter((c) => c.kind === 'push').length

beforeEach(() => {
  resetRouterStub()
  onForeground.mockClear()
  session = { loading: false, token: null }
  useAppStore.setState({ active: { appId: null }, launchSettled: true, launchRouted: true, viewerVisit: null })
})
afterEach(cleanup)

describe('PersonalDeviceBridge needs a signed-in session', () => {
  it('does not push the setup, nor report, while signed out or still loading', () => {
    const view = render(React.createElement(PersonalDeviceBridge))
    session = { loading: true, token: 'tok' }
    view.rerender(React.createElement(PersonalDeviceBridge))
    expect(pushes()).toBe(0)
    expect(onForeground).not.toHaveBeenCalled()
  })

  it('pushes once the user signs in, and again after a sign-out and a later sign-in', () => {
    const view = render(React.createElement(PersonalDeviceBridge))
    expect(pushes()).toBe(0)
    session = { loading: false, token: 'tok' }
    view.rerender(React.createElement(PersonalDeviceBridge))
    expect(pushes()).toBe(1)
    view.rerender(React.createElement(PersonalDeviceBridge))
    expect(pushes()).toBe(1)
    session = { loading: false, token: null }
    view.rerender(React.createElement(PersonalDeviceBridge))
    session = { loading: false, token: 'other-user' }
    view.rerender(React.createElement(PersonalDeviceBridge))
    expect(pushes()).toBe(2)
  })
})

describe('the setup is seen, whatever app is open', () => {
  const signedIn = (): void => {
    session = { loading: false, token: 'tok' }
    render(React.createElement(PersonalDeviceBridge))
  }

  it('asks a framed app to step aside for it', () => {
    useAppStore.setState({ active: { appId: 'notes' } })
    signedIn()
    expect(pushes()).toBe(1)
    expect(useAppStore.getState().viewerVisit).toMatchObject({ appId: 'notes' })
  })

  it('has nothing to move over the Viewer itself', () => {
    signedIn()
    expect(pushes()).toBe(1)
    expect(useAppStore.getState().viewerVisit).toBeNull()
  })

  it('waits for the launch, which may still open an app over it', () => {
    useAppStore.setState({ launchSettled: false, launchRouted: false })
    signedIn()
    expect(pushes()).toBe(0)
    act(() => useAppStore.getState().settleLaunch('notes'))
    expect(pushes()).toBe(0)
    act(() => useAppStore.getState().markLaunchRouted())
    expect(pushes()).toBe(1)
    expect(useAppStore.getState().viewerVisit).toMatchObject({ appId: 'notes' })
  })
})
