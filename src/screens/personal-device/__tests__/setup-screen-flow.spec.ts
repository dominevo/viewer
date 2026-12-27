// @vitest-environment jsdom
/**
 * What the setup screen DOES between its two steps (planning#1098): Continue registers once and stores nothing about the
 * position, a failure stays on step 1, a take-over replaces the registration, coming back
 * repeats nothing, nothing is stored before the phone's first answer, and the push registration follows a
 * permission re-read.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import React from 'react'
import en from '../../../../locales/en.json'
import { mountScreen } from '../../../testing/mount.js'
import { setTestPlatform } from '../../../testing/platform-control.js'
import { useNotificationsStore } from '../../../notifications/notifications-store.js'
import { syncPushRegistration } from '../../../notifications/registration/runtime.js'
import type { OwnDevice } from '../../../personal-device/hub-calls.js'
import type { LocationPermissionSnapshot } from '../../../personal-device/permission-state.js'
import { mapLocationPermission } from '../../../personal-device/permission-state.js'
import { adoptOwnDevice, listOwnDevices, registerThisDevice } from '../../../personal-device/registration.js'
import { reportNow, syncBackgroundDelivery } from '../../../personal-device/runtime.js'
import { clearPersonalDeviceSettings, patchPersonalDeviceSettings, usePersonalDeviceStore } from '../../../personal-device/settings-store.js'
import { PersonalDeviceSetupScreen } from '../PersonalDeviceSetupScreen.js'

interface PhoneAnswer {
  snapshot: LocationPermissionSnapshot | null
  read: boolean
  /** The stored position choice. */
  location: boolean
  request: ReturnType<typeof vi.fn>
}

const phone = vi.hoisted((): PhoneAnswer => ({ snapshot: null, read: true, location: true, request: vi.fn() }))

vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)
vi.mock('../../../personal-device/settings-store.js', async (orig) => ({
  ...(await orig<typeof import('../../../personal-device/settings-store.js')>()),
  patchPersonalDeviceSettings: vi.fn(async () => ({})),
}))
vi.mock('../../../personal-device/registration.js', async (orig) => ({
  ...(await orig<typeof import('../../../personal-device/registration.js')>()),
  registerThisDevice: vi.fn(),
  adoptOwnDevice: vi.fn(),
  listOwnDevices: vi.fn(),
}))
vi.mock('../../../personal-device/runtime.js', async (orig) => ({
  ...(await orig<typeof import('../../../personal-device/runtime.js')>()),
  registrationDeps: vi.fn(() => ({ hub: {}, ensureDevice: vi.fn(), identity: {} })),
  reportNow: vi.fn(async () => undefined),
  syncBackgroundDelivery: vi.fn(async () => undefined),
}))
vi.mock('../../../personal-device/use-personal-device.js', async () => {
  const { DEFAULT_SETTINGS } = await import('../../../personal-device/settings.js')
  const permissionState = await import('../../../personal-device/permission-state.js')
  return {
    usePersonalDevice: () => ({ serverId: 'test-hub', settings: { ...DEFAULT_SETTINGS, location: phone.location }, loaded: true }),
    useLocationPermission: () => ({
      snapshot: phone.snapshot,
      state: permissionState.mapLocationPermission(phone.snapshot),
      read: phone.read,
      request: phone.request,
      refresh: vi.fn(),
    }),
  }
})
vi.mock('../../../notifications/native-support.js', async (orig) => ({
  ...(await orig<typeof import('../../../notifications/native-support.js')>()),
  notificationsSupported: () => true,
}))
vi.mock('../../../notifications/registration/runtime.js', async (orig) => ({
  ...(await orig<typeof import('../../../notifications/registration/runtime.js')>()),
  syncPushRegistration: vi.fn(async () => undefined),
}))

const setup = en.v2.personalDevice.setup
const ALWAYS: LocationPermissionSnapshot = { granted: true, asked: true, canAskAgain: true, background: true, approximate: false, servicesEnabled: true }
const REFUSED: LocationPermissionSnapshot = { ...ALWAYS, granted: false, canAskAgain: false, background: false }
const OTHER: OwnDevice = { deviceId: 41, name: 'Hallway phone', installationId: 'other-installation', kind: 'phone', model: 'Test phone', lastReportAt: null }

/** The object every `patchPersonalDeviceSettings` call wrote, in order. */
function writes(): readonly object[] {
  return vi.mocked(patchPersonalDeviceSettings).mock.calls.map(([patch]) => patch)
}

function locationWrites(): readonly unknown[] {
  return writes().filter((patch) => 'location' in patch).map((patch) => Reflect.get(patch, 'location'))
}

/** The shared confirm dialog's button: `useConfirm` draws its card with the alert role on the web. */
function dialogButton(label: string): Element {
  const buttons = [...document.body.querySelectorAll('[role="alert"] [role="button"], [role="alert"] button')]
  const button = buttons.find((el) => el.textContent === label)
  if (button === undefined) throw new Error(`no "${label}" button in a confirmation (${buttons.map((b) => b.textContent ?? '').join(' | ')})`)
  return button
}

async function continueToStep2(): Promise<void> {
  fireEvent.click(screen.getByTestId('personal-device-continue'))
  await screen.findByTestId('personal-device-finish')
}

beforeEach(() => {
  vi.clearAllMocks()
  phone.snapshot = ALWAYS
  phone.read = true
  phone.location = true
  vi.mocked(registerThisDevice).mockResolvedValue({ kind: 'registered', deviceId: 7 })
  vi.mocked(adoptOwnDevice).mockResolvedValue({ kind: 'registered', deviceId: 41 })
  vi.mocked(listOwnDevices).mockResolvedValue({ kind: 'devices', devices: [], current: null })
  useNotificationsStore.setState({ refresh: vi.fn(async () => undefined) })
})

afterEach(() => {
  cleanup()
  setTestPlatform('ios')
})

describe('personal-device setup: leaving step 1', () => {
  it('the fixtures say what they claim', () => {
    expect(mapLocationPermission(ALWAYS)).toBe('always')
    expect(mapLocationPermission(REFUSED)).toBe('refused')
  })

  it('Continue registers once, stores the device, reports where the phone is, and opens step 2', async () => {
    mountScreen(React.createElement(PersonalDeviceSetupScreen))
    fireEvent.change(screen.getByTestId('personal-device-name'), { target: { value: '  Anna phone ' } })
    await continueToStep2()
    expect(registerThisDevice).toHaveBeenCalledTimes(1)
    expect(writes()).toEqual([{ enabled: true, deviceId: 7, deviceName: 'Anna phone' }])
    expect(syncBackgroundDelivery).toHaveBeenCalledTimes(1)
    expect(reportNow).toHaveBeenCalledWith('setup')
    expect(screen.getByTestId('personal-device-setup-step').textContent).toBe(setup.step.replace('{{n}}', '2').replace('{{total}}', '2'))
  })

  it('Back then Continue registers and reports nothing again', async () => {
    mountScreen(React.createElement(PersonalDeviceSetupScreen))
    await continueToStep2()
    fireEvent.click(screen.getByTestId('personal-device-setup-back'))
    await continueToStep2()
    expect(registerThisDevice).toHaveBeenCalledTimes(1)
    expect(locationWrites()).toEqual([])
    expect(reportNow).toHaveBeenCalledTimes(1)
  })

  it('a refused location stores nothing about the position, and no first report is sent', async () => {
    phone.snapshot = REFUSED
    mountScreen(React.createElement(PersonalDeviceSetupScreen))
    await continueToStep2()
    expect(locationWrites()).toEqual([])
    expect(reportNow).not.toHaveBeenCalled()
    expect(syncBackgroundDelivery).not.toHaveBeenCalled()
  })

  it('a registration that fails stays on step 1, says so, and stores nothing', async () => {
    vi.mocked(registerThisDevice).mockResolvedValue({ kind: 'failed', reason: 'unreachable' })
    mountScreen(React.createElement(PersonalDeviceSetupScreen))
    fireEvent.click(screen.getByTestId('personal-device-continue'))
    expect((await screen.findByTestId('personal-device-setup-error')).textContent).toContain(en.v2.notifications.regReason_unreachable)
    expect(screen.queryByTestId('personal-device-finish')).toBeNull()
    expect(screen.getByTestId('personal-device-continue')).toBeTruthy()
    expect(writes()).toEqual([])
  })

  it.each([['register'], ['take over']])('%s: signed out while the hub was answering, the answer is stored for nobody', async (how) => {
    usePersonalDeviceStore.setState({ serverId: 'test-hub', loaded: true })
    const answer = vi.fn(async () => {
      await clearPersonalDeviceSettings('test-hub')
      return { kind: 'registered' as const, deviceId: 7 }
    })
    vi.mocked(registerThisDevice).mockImplementation(answer)
    vi.mocked(adoptOwnDevice).mockImplementation(answer)
    vi.mocked(listOwnDevices).mockResolvedValue({ kind: 'devices', devices: [OTHER], current: null })
    setTestPlatform('web')
    mountScreen(React.createElement(PersonalDeviceSetupScreen))
    if (how === 'register') fireEvent.click(screen.getByTestId('personal-device-continue'))
    else {
      fireEvent.click(await screen.findByText(OTHER.name))
      fireEvent.click(await waitFor(() => dialogButton(setup.adoptConfirm)))
    }
    await waitFor(() => expect(answer).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.getByTestId('personal-device-continue').getAttribute('aria-disabled')).not.toBe('true'))
    expect(writes()).toEqual([])
    expect(screen.queryByTestId('personal-device-finish')).toBeNull()
    expect(screen.queryByTestId('personal-device-adopted')).toBeNull()
  })

  it('taking over a device replaces the registration: Continue registers nothing', async () => {
    vi.mocked(listOwnDevices).mockResolvedValue({ kind: 'devices', devices: [OTHER], current: null })
    // The dialog is the same drawn one on every platform; this flow is pinned on the web.
    setTestPlatform('web')
    mountScreen(React.createElement(PersonalDeviceSetupScreen))
    fireEvent.click(await screen.findByText(OTHER.name))
    fireEvent.click(await waitFor(() => dialogButton(setup.adoptConfirm)))
    await screen.findByTestId('personal-device-adopted')
    expect(screen.queryByTestId('personal-device-name')).toBeNull()
    await continueToStep2()
    expect(adoptOwnDevice).toHaveBeenCalledTimes(1)
    expect(registerThisDevice).not.toHaveBeenCalled()
    expect(writes()).toEqual([{ enabled: true, deviceId: 41, deviceName: OTHER.name }])
  })

  it('a Continue pressed as soon as the take-over is drawn registers nothing (planning#1576)', async () => {
    vi.mocked(listOwnDevices).mockResolvedValue({ kind: 'devices', devices: [OTHER], current: null })
    setTestPlatform('web')
    mountScreen(React.createElement(PersonalDeviceSetupScreen))
    fireEvent.click(await screen.findByText(OTHER.name))
    fireEvent.click(await waitFor(() => dialogButton(setup.adoptConfirm)))
    // Pressed from the DOM change itself: the button still holds the handler of the render before.
    await new Promise<void>((resolve) => {
      const seen = new MutationObserver(() => {
        if (screen.queryByTestId('personal-device-adopted') === null) return
        seen.disconnect()
        screen.getByTestId('personal-device-continue').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
        resolve()
      })
      seen.observe(document.body, { childList: true, subtree: true })
    })
    await screen.findByTestId('personal-device-finish')
    expect(adoptOwnDevice).toHaveBeenCalledTimes(1)
    expect(registerThisDevice).not.toHaveBeenCalled()
  })

  it('nothing is registered or stored before the phone has answered about location', async () => {
    phone.snapshot = null
    phone.read = false
    mountScreen(React.createElement(PersonalDeviceSetupScreen))
    fireEvent.click(screen.getByTestId('personal-device-continue'))
    await waitFor(() => expect(listOwnDevices).toHaveBeenCalled())
    expect(screen.getByTestId('personal-device-continue').hasAttribute('disabled') || screen.getByTestId('personal-device-continue').getAttribute('aria-disabled') === 'true').toBe(true)
    expect(registerThisDevice).not.toHaveBeenCalled()
    expect(writes()).toEqual([])
    expect(screen.queryByTestId('personal-device-finish')).toBeNull()
  })

  it('re-reads the notification permission in the foreground and lets the push registration follow it', async () => {
    mountScreen(React.createElement(PersonalDeviceSetupScreen))
    await waitFor(() => expect(syncPushRegistration).toHaveBeenCalledTimes(1))
    expect(useNotificationsStore.getState().refresh).toHaveBeenCalledTimes(1)
  })
})

describe('personal-device setup: the location question', () => {
  const ask = async (): Promise<void> => {
    mountScreen(React.createElement(PersonalDeviceSetupScreen))
    fireEvent.click(await screen.findByTestId('personal-device-ask-location'))
    await waitFor(() => expect(phone.request).toHaveBeenCalledTimes(1))
  }

  it('a new device asks the phone and stores nothing: the permission decides', async () => {
    phone.snapshot = { ...ALWAYS, granted: false, asked: false, background: false }
    phone.request.mockResolvedValue('always')
    await ask()
    expect(writes()).toEqual([])
  })

  it('a stored off with Always granted: Continue is no yes, Allow is', async () => {
    phone.location = false
    phone.request.mockResolvedValue('always')
    mountScreen(React.createElement(PersonalDeviceSetupScreen))
    await continueToStep2()
    expect(locationWrites()).toEqual([])
    expect(reportNow).not.toHaveBeenCalled()
    cleanup()
    await ask()
    await waitFor(() => expect(writes()).toContainEqual({ location: true, locationAsked: true }))
  })
})
