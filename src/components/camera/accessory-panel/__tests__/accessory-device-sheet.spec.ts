/**
 * @vitest-environment jsdom
 *
 * The sheet of one device of the camera's list (planning#1543): what it offers follows the hub's answer, each pick is
 * this person's own and shows at once on the previewed row, and no command can be sent from it.
 */
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TileChoiceOptions, TileText } from '@dominevo/types/client'

import '../../../../app/i18n.js'
import { designOf, levelsClient, type LevelsClientOptions } from '../../../../device-levels/fixtures/row-fixtures.js'
import { LevelsFixtureHub } from '../../../../device-levels/level-client.js'
import { cameraAccessoryPrefs, useCameraPrefsStore } from '../../../../store/camera-prefs-store.js'
import { deliverLayoutTo } from '../../../../testing/layout-control.js'
import { hubCalls } from '../../../../testing/hub-stub.js'
import { mountScreen } from '../../../../testing/mount.js'
import { alarmIn, dishwasherIn, HUB_DEVICES, projectedHub, vacuumIn, type HubDevice } from '../../../../testing/hub-projection.js'
import { measureRowLists, ROW_LIST_PHONE } from '../../../../testing/row-list-layout.js'
import { tileAction, tileOf } from '../../../../widgets/grid-presets/fixtures/fixture-tiles.js'
import { AccessoryDeviceList } from '../AccessoryDeviceList.js'

vi.mock('../../../../device-levels/level-retry.js', () => ({ LEVEL_RETRY: { retry: false } }))
vi.mock('../../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../../testing/connection-stub.js')).connectionStubModule(),
)

const CAMERA = 101
const LAMP = 102
const text = (value: string): TileText => ({ key: `spec.${value}`, params: {}, text: value })
const SWITCH = { id: 'turnOn', kind: 'toggle' as const, label: text('On / Off'), slots: ['primary' as const] }
const LEVEL = { id: 'setLevel', kind: 'stepper' as const, label: text('Brightness'), slots: ['secondary' as const] }
const OPTIONS: TileChoiceOptions = {
  deviceId: LAMP,
  stored: null,
  stale: [],
  values: [{ key: 'measurement:power', label: text('Power'), display: text('8 W') }],
  controls: [SWITCH, LEVEL],
  automatic: { value: null, primaryControl: SWITCH, secondaryControls: ['setLevel'] },
}
const LEVELS: LevelsClientOptions = {
  designs: { [LAMP]: designOf(LAMP, 'Kitchen', { primary: true, stepper: 'level' }) },
  tiles: {
    [LAMP]: tileOf(LAMP, 'Kitchen', {
      icon: 'lightbulb',
      tone: 'primary',
      stateText: 'On',
      secondary: [{ type: 'level', value: 60, step: 10 }],
      primary: { ...tileAction('Off'), id: 'turnOff' },
    }),
  },
  ownOptions: () => OPTIONS,
}

/** The scope of a person who sees every device and may operate none. */
const WATCHES = {
  id: 'v1',
  username: 'viewer',
  isAdmin: false,
  scope: {
    isAdmin: false,
    role: 'viewer',
    features: [],
    allDevicesViewable: true,
    viewableDeviceCount: 1,
    device: { view: { all: true, deviceCount: 1 }, create: { all: false, deviceCount: 0 }, delete: { all: false, deviceCount: 0 } },
  },
}

function mount(levels: Partial<LevelsClientOptions> = {}, initial = true) {
  const hub = levelsClient({ ...LEVELS, ...levels })
  return { calls: hub.calls, toggle: mountList(hub.client, initial).toggle }
}

/** The list over a device as the hub's own projection answers for it. */
function mountReal(device: HubDevice): void {
  mountList(projectedHub([{ ...device, id: LAMP, name: 'Kitchen' }]), true, device.viewOnly === true ? { 'auth.me': WATCHES } : {})
}

function mountList(client: Record<string, unknown>, initial: boolean, more: Record<string, unknown> = {}) {
  const flip = { toggle: (): void => undefined }
  function Host(): React.ReactElement {
    const [editing, setEditing] = React.useState(initial)
    flip.toggle = () => setEditing((now) => !now)
    return React.createElement(
      LevelsFixtureHub.Provider,
      { value: client },
      React.createElement(AccessoryDeviceList, { deviceId: CAMERA, cameraName: 'Garden', editing }),
    )
  }
  mountScreen(React.createElement(Host), {
    hub: {
      'deviceManager.listAll': (input?: { isCamera?: boolean }) =>
        input?.isCamera === true
          ? [{ id: CAMERA, name: 'Garden', type: 'camera', online: true, isCamera: true, features: [] }]
          : [{ id: LAMP, name: 'Kitchen', type: 'light', online: true, features: ['switch'], location: null, parentDeviceId: null }],
      'deviceManager.getLinkedDevices': { mode: 'manual', devices: [{ deviceId: LAMP, name: 'Kitchen', location: null, features: ['switch'] }] },
      ...more,
    },
  })
  return { toggle: () => act(() => flip.toggle()) }
}

async function open(): Promise<void> {
  fireEvent.click(await screen.findByTestId(`device-edit-open-${LAMP}`))
  deliverLayoutTo(await screen.findByTestId('device-sheet-preview'), { width: 340, height: 52 })
}
const own = () => cameraAccessoryPrefs(useCameraPrefsStore.getState().prefs, CAMERA).byId[LAMP]
const seed = (entry: NonNullable<ReturnType<typeof own>>): void =>
  useCameraPrefsStore.getState().updateCameraAccessories(CAMERA, (p) => ({ ...p, byId: { ...p.byId, [LAMP]: entry } }))
const checked = (id: string): string | null => screen.getByTestId(`device-sheet-${id}`).getAttribute('aria-checked')
const tick = async (id: string): Promise<void> => {
  fireEvent.click(await screen.findByTestId(`device-sheet-${id}`))
}

beforeEach(() => {
  useCameraPrefsStore.getState().applyAccount({ byId: {}, order: [] })
  useCameraPrefsStore.getState().applyAccountRowChoices({})
})
afterEach(() => cleanup())

describe('what the sheet offers', () => {
  it('Name, Icon, Value and Controls, each saying Automatic', async () => {
    mount()
    await open()
    expect((await screen.findByTestId('device-sheet-value')).textContent).toBe('ValueAutomatic')
    expect(screen.getByTestId('device-sheet-controls').textContent).toBe('ControlsAutomatic')
    expect(screen.getByTestId('device-sheet-name').textContent).toBe('NameKitchen')
    expect(screen.getByTestId('device-sheet-icon').textContent).toBe('IconAutomatic')
  })

  it.each<readonly [string, LevelsClientOptions['ownOptions']]>([
    ['the hub has no such method', undefined],
    ['the hub has not answered', () => new Promise(() => undefined)],
    ['the hub offers nothing', () => null],
  ])('only Name and Icon when %s', async (_, ownOptions) => {
    mount({ ownOptions })
    await open()
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    expect(screen.getByTestId('device-sheet-name')).toBeTruthy()
    expect(screen.getByTestId('device-sheet-icon')).toBeTruthy()
    expect(screen.queryByTestId('device-sheet-value')).toBeNull()
    expect(screen.queryByTestId('device-sheet-controls')).toBeNull()
  })

  it('a device drawn without the hub\'s design offers no value and only Automatic and None', async () => {
    mount({ designs: {} })
    await open()
    const controls = await screen.findByTestId('device-sheet-controls')
    expect(screen.queryByTestId('device-sheet-value')).toBeNull()
    fireEvent.click(controls)
    expect(screen.queryByTestId('device-sheet-control-turnOn')).toBeNull()
    expect(screen.getByTestId('device-sheet-control-none')).toBeTruthy()
  })
})

describe('the picks', () => {
  it('a value is stored as this person\'s own, asked to the hub, and Automatic takes it back', async () => {
    const { calls } = mount()
    await open()
    await tick('value')
    expect(checked('value-automatic')).toBe('true')
    expect(screen.getByTestId('device-sheet-value-automatic').textContent).toBe('AutomaticState')
    expect(screen.getByTestId('device-sheet-value-measurement:power').textContent).toBe('Power8 W')
    await tick('value-measurement:power')
    expect(own()).toEqual({ choice: { primaryValue: 'measurement:power' } })
    expect(checked('value-measurement:power')).toBe('true')
    await waitFor(() => expect(calls.tileInputs.at(-1)).toMatchObject({ choices: [{ deviceId: LAMP, choice: { primaryValue: 'measurement:power' } }] }))
    fireEvent.click(screen.getByLabelText('Back'))
    expect(screen.getByTestId('device-sheet-value').textContent).toBe('ValuePower')
    await tick('value')
    await tick('value-automatic')
    expect(own()).toBeUndefined()
    expect(hubCalls().filter((c) => c.kind === 'mutate')).toHaveLength(0)
  })

  it('the controls are one list; None takes them off the previewed row and the row in the list', async () => {
    const { toggle } = mount()
    await open()
    await screen.findByTestId(`device-row-stepper-${LAMP}`)
    await tick('controls')
    await tick('control-setLevel')
    expect(own()).toEqual({ choice: { secondaryControls: ['setLevel'] } })
    // The row draws its automatic button beside it, so both are ticked.
    expect([checked('control-turnOn'), checked('control-setLevel')]).toEqual(['true', 'true'])
    await tick('control-setLevel')
    expect(own()).toEqual({ choice: { primaryControl: 'turnOn', secondaryControls: [] } })
    await tick('control-none')
    expect(own()).toEqual({ noControls: true })
    fireEvent.click(screen.getByLabelText('Back'))
    expect(screen.getByTestId('device-sheet-controls').textContent).toBe('ControlsNone')
    deliverLayoutTo(screen.getByTestId('device-sheet-preview'), { width: 340, height: 52 })
    expect(screen.getByTestId(`device-row-${LAMP}`)).toBeTruthy()
    expect(screen.queryByTestId(`device-row-stepper-${LAMP}`)).toBeNull()
    fireEvent.click(screen.getByTestId('device-sheet-back'))
    toggle()
    await measureRowLists(ROW_LIST_PHONE)
    await screen.findByTestId(`device-row-${LAMP}`)
    expect(document.querySelector('[data-testid^="device-row-action"][data-testid*="turnOff"]')).toBeNull()
  })

  it('None takes the commands off a row drawn without the hub\'s design too', async () => {
    mount({ designs: {} }, false)
    await measureRowLists(ROW_LIST_PHONE)
    expect(await screen.findByLabelText('On')).toBeTruthy()
    act(() => seed({ noControls: true }))
    expect(screen.queryByLabelText('On')).toBeNull()
    expect(screen.getByTestId(`accessory-open-${LAMP}`)).toBeTruthy()
  })

  it('a key the device no longer offers draws as Automatic and stays stored', async () => {
    seed({ choice: { primaryValue: 'gone', primaryControl: 'old' } })
    mount()
    await open()
    expect((await screen.findByTestId('device-sheet-value')).textContent).toBe('ValueAutomatic')
    expect(screen.getByTestId('device-sheet-controls').textContent).toBe('ControlsAutomatic')
    expect(own()).toEqual({ choice: { primaryValue: 'gone', primaryControl: 'old' } })
  })
})

const summary = async (): Promise<string | null> => (await screen.findByTestId('device-sheet-controls')).textContent
const showPreview = (): void => deliverLayoutTo(screen.getByTestId('device-sheet-preview'), { width: 340, height: 52 })
const previewButtons = (): readonly string[] =>
  [...screen.getByTestId('device-sheet-preview').querySelectorAll(`[data-testid^="device-row-action-${LAMP}-"]`)].map((b) => b.getAttribute('data-testid') ?? '')
/** Esc on the web and the back gesture both arrive at the modal's `onRequestClose`; react-native-web hears the key up. */
const pressEsc = (): void => {
  fireEvent.keyUp(document, { key: 'Escape' })
}

describe('the controls of real devices', () => {
  it('the arm modes of an alarm are radios, and the row draws the one picked', async () => {
    mountReal(alarmIn('disarmed'))
    await open()
    expect(await summary()).toBe('ControlsAutomatic')
    await tick('controls')
    const radios = [...screen.getByRole('radiogroup').querySelectorAll('[role="radio"]')].map((r) => r.getAttribute('data-testid'))
    expect(radios).toEqual(['automatic', 'armAway', 'armHome', 'armNight', 'none'].map((id) => `device-sheet-control-${id}`))
    await tick('control-armHome')
    await tick('control-armNight')
    expect([checked('control-armHome'), checked('control-armNight')]).toEqual(['false', 'true'])
    expect(own()).toEqual({ choice: { primaryControl: 'armNight', secondaryControls: [] } })
    fireEvent.click(screen.getByLabelText('Back'))
    showPreview()
    await waitFor(() => expect(previewButtons()).toEqual([`device-row-action-${LAMP}-armNight`]))
  })

  it('a button and a stepper are ticks, not radios', async () => {
    mountReal(HUB_DEVICES.light)
    await open()
    await tick('controls')
    expect(screen.queryByRole('radiogroup')).toBeNull()
    expect(screen.getByTestId('device-sheet-control-setLevel').getAttribute('role')).toBe('checkbox')
  })

  it('a choice that does not apply now reads Automatic, never None, and is kept', async () => {
    seed({ choice: { primaryControl: 'dock', secondaryControls: [] } })
    mountReal(vacuumIn('docked'))
    await open()
    expect(await summary()).toBe('ControlsAutomatic')
    await waitFor(() => expect(previewButtons()).toHaveLength(1))
    await tick('controls')
    expect([checked('control-automatic'), checked('control-none')]).toEqual(['true', 'false'])
    expect(own()).toEqual({ choice: { primaryControl: 'dock', secondaryControls: [] } })
  })

  it('an appliance the hub lists no control for can still be set to None, and back', async () => {
    mountReal(dishwasherIn('running'))
    await open()
    await waitFor(() => expect(previewButtons()).toHaveLength(1))
    await tick('controls')
    await tick('control-none')
    expect(own()).toEqual({ noControls: true })
    fireEvent.click(screen.getByLabelText('Back'))
    showPreview()
    expect(await summary()).toBe('ControlsNone')
    expect(previewButtons()).toHaveLength(0)
    await tick('controls')
    await tick('control-automatic')
    expect(own()).toBeUndefined()
  })

  it.each([undefined, { noControls: true }])('no Controls for a person who only watches (%o)', async (stored) => {
    if (stored !== undefined) seed(stored)
    mountReal({ ...HUB_DEVICES.light, viewOnly: true })
    await open()
    await screen.findByTestId('device-sheet-value')
    await waitFor(() => expect(screen.queryByTestId('device-sheet-controls')).toBeNull())
  })
})

describe('Esc and the back gesture', () => {
  it.each(['value', 'controls'])('go back from the %s page, and close the sheet from the first', async (page) => {
    mountReal(HUB_DEVICES.light)
    await open()
    await tick(page)
    pressEsc()
    await screen.findByTestId('device-sheet-name')
    pressEsc()
    await waitFor(() => expect(screen.queryByTestId('device-sheet')).toBeNull())
  })
})

describe('the preview', () => {
  it('is the row itself, and runs nothing', async () => {
    const { calls } = mount()
    await open()
    const preview = screen.getByTestId('device-sheet-preview')
    const button = await screen.findByTestId(`device-row-action-${LAMP}-turnOff`)
    expect(preview.contains(button)).toBe(true)
    expect(preview.hasAttribute('inert')).toBe(true)
    for (const target of preview.querySelectorAll('button')) fireEvent.click(target)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(calls.runs).toHaveLength(0)
    expect(calls.controls).toHaveLength(0)
  })

  it('leaving edit mode closes the sheet', async () => {
    const { toggle } = mount()
    await open()
    toggle()
    expect(screen.queryByTestId('device-sheet')).toBeNull()
  })
})
