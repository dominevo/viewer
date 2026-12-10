// @vitest-environment jsdom
/**
 * The two setup steps draw a control exactly where something can be pressed (planning#1098): an open request
 * has its button, a granted one has a check and no button, and a switch whose permission is missing is locked
 * with the reason.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import React from 'react'
import en from '../../../../locales/en.json'
import { mountScreen } from '../../../testing/mount.js'
import { DEFAULT_SETTINGS } from '../../../personal-device/settings.js'
import { locationLockReason, locationRequestView, notificationsRequestView } from '../../../personal-device/setup-flow.js'
import { SetupPermissionsStep, SetupSendStep, type SetupPermissionsStepProps } from '../SetupSteps.js'

vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)

afterEach(cleanup)

const setup = en.v2.personalDevice.setup

function permissionsProps(overrides: Partial<SetupPermissionsStepProps>): SetupPermissionsStepProps {
  return {
    name: 'Hallway phone',
    onNameChange: vi.fn(),
    adoptedName: null,
    location: locationRequestView('undetermined', true),
    notifications: notificationsRequestView('undetermined', false),
    asking: null,
    onAskLocation: vi.fn(),
    onAskNotifications: vi.fn(),
    onOpenSettings: vi.fn(),
    others: [],
    describeOther: () => '',
    onAdopt: vi.fn(),
    error: null,
    busy: false,
    canContinue: true,
    onContinue: vi.fn(),
    onPostpone: vi.fn(),
    ...overrides,
  }
}

describe('setup step 1: permissions', () => {
  it('an open request carries the button that asks, and the choices are explained as text', () => {
    const props = permissionsProps({})
    mountScreen(React.createElement(SetupPermissionsStep, props))
    fireEvent.click(screen.getByTestId('personal-device-ask-location'))
    fireEvent.click(screen.getByTestId('personal-device-ask-notifications'))
    expect(props.onAskLocation).toHaveBeenCalledTimes(1)
    expect(props.onAskNotifications).toHaveBeenCalledTimes(1)
    expect(screen.getByText(setup.locationChoices).closest('button')).toBeNull()
  })

  it('a granted request shows the result and no button; the other one stays open', () => {
    mountScreen(React.createElement(SetupPermissionsStep, permissionsProps({ location: locationRequestView('always', true) })))
    expect(screen.getByTestId('personal-device-location-granted').textContent).toContain(setup.resultAlways)
    expect(screen.queryByTestId('personal-device-ask-location')).toBeNull()
    expect(screen.queryByTestId('personal-device-location-settings')).toBeNull()
    expect(screen.queryByText(setup.locationChoices)).toBeNull()
    expect(screen.getByTestId('personal-device-ask-notifications')).toBeTruthy()
  })

  it('a refusal the phone will not ask about again says what it means and opens the phone settings', () => {
    const props = permissionsProps({ location: locationRequestView('refused', false) })
    mountScreen(React.createElement(SetupPermissionsStep, props))
    expect(screen.getByText(setup.locationRefused)).toBeTruthy()
    expect(screen.queryByText(setup.locationChoices)).toBeNull()
    expect(screen.queryByTestId('personal-device-location-granted')).toBeNull()
    fireEvent.click(screen.getByTestId('personal-device-location-settings'))
    expect(props.onOpenSettings).toHaveBeenCalledTimes(1)
  })

  it('draws no permission row the phone cannot ask for', () => {
    mountScreen(React.createElement(SetupPermissionsStep, permissionsProps({ location: null, notifications: null })))
    expect(screen.queryByText(setup.permissionsTitle)).toBeNull()
    expect(screen.getByTestId('personal-device-continue')).toBeTruthy()
  })
})

/** The switch input behind a row's test id (react-native-web puts the id on the wrapper or on the input). */
function switchOf(testID: string): HTMLElement {
  const host = screen.getByTestId(testID)
  return host.getAttribute('role') === 'switch' ? host : within(host).getByRole('switch')
}

describe('setup step 2: what to send', () => {
  const switches = (state: 'refused' | 'always') => ({
    settings: { ...DEFAULT_SETTINGS, enabled: true },
    permissionState: state,
    support: { wifiName: true, steps: true, barometer: true, ambientLight: false, freeStorage: true },
    set: vi.fn(),
    toggleSteps: vi.fn(),
    stepsDenied: false,
    locationLockKey: locationLockReason(state),
  })

  it('locks the location switch off with the reason when the permission was refused', () => {
    mountScreen(React.createElement(SetupSendStep, { switches: switches('refused'), onFinish: vi.fn(), onBack: vi.fn() }))
    expect(screen.getByTestId('sensor-location-desc').textContent).toBe(setup.lockRefused)
    expect(switchOf('sensor-location').hasAttribute('disabled')).toBe(true)
    expect(switchOf('sensor-location').getAttribute('aria-checked')).not.toBe('true')
    expect(switchOf('sensor-battery').hasAttribute('disabled')).toBe(false)
  })

  it('leaves it free and on when the phone allowed location', () => {
    const props = switches('always')
    mountScreen(React.createElement(SetupSendStep, { switches: props, onFinish: vi.fn(), onBack: vi.fn() }))
    expect(screen.getByTestId('sensor-location-desc').textContent).toBe(en.v2.personalDevice.rowLocationDesc)
    expect(switchOf('sensor-location').hasAttribute('disabled')).toBe(false)
    fireEvent.click(switchOf('sensor-battery'))
    expect(props.set).toHaveBeenCalledWith('battery', false)
  })

  it('Done and Back are the two ways out', () => {
    const onFinish = vi.fn()
    const onBack = vi.fn()
    mountScreen(React.createElement(SetupSendStep, { switches: switches('always'), onFinish, onBack }))
    fireEvent.click(screen.getByTestId('personal-device-finish'))
    fireEvent.click(screen.getByTestId('personal-device-setup-back'))
    expect(onFinish).toHaveBeenCalledTimes(1)
    expect(onBack).toHaveBeenCalledTimes(1)
  })
})
