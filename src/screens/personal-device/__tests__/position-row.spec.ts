// @vitest-environment jsdom
/** The drawn row and the question, with the real stores: what a tap writes, and that a person is asked once. */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import React from 'react'
import en from '../../../../locales/en.json'
import { mountScreen } from '../../../testing/mount.js'
import type { LocationPermissionSnapshot } from '../../../personal-device/permission-state.js'
import { needsPositionAnswer, DEFAULT_SETTINGS, type PersonalDeviceSettings } from '../../../personal-device/settings.js'
import { usePersonalDeviceStore } from '../../../personal-device/settings-store.js'
import { usePositionQuestion } from '../../../personal-device/use-position-consent.js'
import { PositionRow } from '../PositionRow.js'

const phone = vi.hoisted(() => ({ snapshot: null as LocationPermissionSnapshot | null, openSettings: vi.fn(), sync: vi.fn(async () => 'running'), report: vi.fn(async () => undefined) }))

vi.mock('../../../connection/ConnectionProvider.js', async () => (await import('../../../testing/connection-stub.js')).connectionStubModule())
vi.mock('../../../personal-device/location-permission.js', () => ({ readLocationSnapshot: async () => phone.snapshot, openPhoneSettings: phone.openSettings }))
vi.mock('../../../personal-device/runtime.js', () => ({ syncBackgroundDelivery: phone.sync, reportNow: phone.report }))

const ALWAYS: LocationPermissionSnapshot = { granted: true, asked: true, canAskAgain: true, background: true, approximate: false, servicesEnabled: true }
const text = en.v2.personalDevice.position

function Surface({ request }: { readonly request: () => Promise<'always'> }): React.JSX.Element {
  const settings = usePersonalDeviceStore((s) => s.settings)
  usePositionQuestion(needsPositionAnswer(settings), 'Home')
  return React.createElement(PositionRow, { settings, permission: { snapshot: phone.snapshot, read: true, request } })
}
function mount(settings: Partial<PersonalDeviceSettings>, request = vi.fn(async () => 'always' as const)) {
  usePersonalDeviceStore.setState({ serverId: 'hub-a', loaded: true, settings: { ...DEFAULT_SETTINGS, enabled: true, deviceId: 7, ...settings } })
  mountScreen(React.createElement(Surface, { request }))
  return request
}
const tap = (): void => void fireEvent.click(screen.getByTestId('personal-device-position'))
const stored = (): PersonalDeviceSettings => usePersonalDeviceStore.getState().settings
function dialogButton(label: string): Element {
  const found = [...document.body.querySelectorAll('[role="alert"] [role="button"], [role="alert"] button')].find((el) => el.textContent === label)
  if (found === undefined) throw new Error(`no "${label}" button`)
  return found
}

beforeEach(async () => {
  vi.clearAllMocks()
  phone.snapshot = ALWAYS
  await AsyncStorage.clear()
})
afterEach(cleanup)

describe('the position row', () => {
  it('says what the phone allows and opens its settings; nobody is asked', async () => {
    mount({})
    expect(screen.getByText(text.always)).toBeTruthy()
    tap()
    expect(phone.openSettings).toHaveBeenCalledTimes(1)
    await Promise.resolve()
    expect(screen.queryByText(text.askTitle)).toBeNull()
  })

  it('never asked: the tap asks the phone, and starts what it allows', async () => {
    phone.snapshot = { ...ALWAYS, granted: false, asked: false, background: false }
    const request = mount({}, vi.fn(async () => {
      phone.snapshot = ALWAYS
      return 'always' as const
    }))
    tap()
    await waitFor(() => expect(phone.sync).toHaveBeenCalledTimes(1))
    expect(request).toHaveBeenCalledTimes(1)
    expect(phone.openSettings).not.toHaveBeenCalled()
  })
})

describe('a position turned off in an older version', () => {
  it('"Not now": nothing starts, the row says so, no second question, and the row turns it on', async () => {
    mount({ location: false })
    fireEvent.click(await waitFor(() => dialogButton(en.v2.personalDevice.setup.notNow)))
    await waitFor(() => expect(stored().locationAsked).toBe(true))
    expect(stored().location).toBe(false)
    expect(phone.sync).not.toHaveBeenCalled()
    expect(screen.getByText(text.notSent)).toBeTruthy()
    await waitFor(() => expect(screen.queryByText(text.askTitle)).toBeNull())
    tap()
    await waitFor(() => expect(stored().location).toBe(true))
    expect(phone.report).toHaveBeenCalledWith('setup')
    expect(screen.getByText(text.always)).toBeTruthy()
  })

  it('"Send the position" turns it on', async () => {
    mount({ location: false })
    fireEvent.click(await waitFor(() => dialogButton(text.askSend)))
    await waitFor(() => expect(stored()).toMatchObject({ location: true, locationAsked: true }))
    await waitFor(() => expect(phone.sync).toHaveBeenCalledTimes(1))
  })
})
