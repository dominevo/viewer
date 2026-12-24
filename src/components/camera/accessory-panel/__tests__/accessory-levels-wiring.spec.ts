/**
 * @vitest-environment jsdom
 *
 * The Devices panel draws the hub's Row in view mode and hands it what the present row had: the operator's name,
 * the local badge, and the same opening of the device (a route, or the host panel). Edit mode keeps the present rows.
 */
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import '../../../../app/i18n.js'
import { designOf, levelsClient } from '../../../../device-levels/fixtures/row-fixtures.js'
import { LevelsFixtureHub } from '../../../../device-levels/level-client.js'
import { tileOf } from '../../../../widgets/grid-presets/fixtures/fixture-tiles.js'
import { useCameraPrefsStore } from '../../../../store/camera-prefs-store.js'
import { hubCalls } from '../../../../testing/hub-stub.js'
import { mountScreen } from '../../../../testing/mount.js'
import { routerCalls } from '../../../../testing/native-stubs/expo-router.js'
import { measureRowLists, ROW_LIST_PHONE } from '../../../../testing/row-list-layout.js'
import { AccessoryDeviceList } from '../AccessoryDeviceList.js'

vi.mock('../../../../device-levels/level-retry.js', () => ({ LEVEL_RETRY: { retry: 1, retryDelay: () => 1 } }))
vi.mock('../../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../../testing/connection-stub.js')).connectionStubModule(),
)

const FLEET = [
  { id: 900, name: 'Faretto', type: 'switch', online: true, features: ['switch'], location: 'Hall', parentDeviceId: null },
  { id: 901, name: 'Lamp', type: 'switch', online: true, features: ['switch'], location: 'Hall', parentDeviceId: null },
]

const HUB = {
  'deviceManager.listAll': (input?: { isCamera?: boolean; deviceIds?: readonly number[] }) => {
    if (input?.isCamera === true) return [{ id: 101, name: 'Front door', type: 'camera', online: true, isCamera: true, features: [] }]
    if (Array.isArray(input?.deviceIds)) return FLEET.filter((d) => input?.deviceIds?.includes(d.id))
    return FLEET
  },
  'deviceManager.getLinkedDevices': {
    mode: 'manual',
    devices: [{ deviceId: 900, name: 'Faretto', location: null, features: ['switch'] }],
  },
}

beforeEach(() => {
  useCameraPrefsStore.getState().applyAccount({ byId: {}, order: [] })
})
afterEach(cleanup)

function levels(): ReturnType<typeof levelsClient> {
  return levelsClient({
    designs: { 900: designOf(900, 'Faretto', { primary: true }), 901: designOf(901, 'Lamp', { primary: true }) },
    tiles: { 900: tileOf(900, 'Faretto', { icon: 'lightbulb', primary: null }), 901: tileOf(901, 'Lamp', { icon: 'lightbulb', primary: null }) },
  })
}

function panel(hub: ReturnType<typeof levelsClient>, extra: Record<string, unknown> = {}): React.ReactElement {
  return React.createElement(
    LevelsFixtureHub.Provider,
    { value: hub.client },
    React.createElement(AccessoryDeviceList, { deviceId: 101, cameraName: 'Front door', editing: false, ...extra }),
  )
}

describe('the Devices panel in view mode', () => {
  it('draws the operator\'s name and the local badge of a row, and a server row without it', async () => {
    mountScreen(panel(levels()), { hub: HUB })
    await measureRowLists()
    await screen.findByTestId('device-row-900')
    act(() => {
      useCameraPrefsStore.getState().updateCameraAccessories(101, (p) => ({ ...p, added: [901], byId: { ...p.byId, 901: { name: 'Reading lamp' } } }))
    })
    await screen.findByTestId('device-row-901')
    expect(screen.getByTestId('device-row-name-901').textContent).toBe('Reading lamp')
    expect(screen.getByTestId('device-row-state-901').textContent).toContain('Added here')
    expect(screen.getByTestId('device-row-name-900').textContent).toBe('Faretto')
    expect(screen.getByTestId('device-row-state-900').textContent).not.toContain('Added here')
  })

  it('opens the device from the head with the same route as the present row', async () => {
    mountScreen(panel(levels()), { hub: HUB })
    await measureRowLists()
    fireEvent.click(await screen.findByTestId('device-row-open-900'))
    await waitFor(() => expect(routerCalls().some((c) => c.kind === 'push')).toBe(true))
    expect(routerCalls().find((c) => c.kind === 'push')?.target).toBe('/device/900?name=Faretto&type=switch')
  })

  it('hands the row to the host panel when there is one', async () => {
    const opened: number[] = []
    mountScreen(panel(levels(), { onOpenDetails: (row: { device: { id: number } }) => opened.push(row.device.id) }), { hub: HUB })
    await measureRowLists()
    fireEvent.click(await screen.findByTestId('device-row-icon-900'))
    await waitFor(() => expect(opened).toEqual([900]))
    expect(routerCalls().some((c) => c.kind === 'push')).toBe(false)
  })

  it('keeps the present rows in edit mode', async () => {
    mountScreen(panel(levels(), { editing: true }), { hub: HUB })
    await screen.findByLabelText('Rename Faretto')
    expect(screen.queryByTestId('device-row-900')).toBeNull()
  })

  it('draws the one-line row at a phone\'s width', async () => {
    mountScreen(panel(levels()), { hub: HUB })
    await measureRowLists(ROW_LIST_PHONE)
    const row = await screen.findByTestId('device-row-900')
    // One line: the actions sit in the row itself, beside the text, with no words on the button.
    expect(screen.getByTestId('device-row-actions-900').parentElement).toBe(row)
    expect(screen.getByTestId('device-row-open-900').parentElement).toBe(row)
    expect(screen.getByTestId('device-row-actions-900').textContent).toBe('')
    expect(screen.getByTestId('device-row-name-900').textContent).toBe('Faretto')
  })

  it('comes back from Edit drawn at the width it had, without waiting for a new measure', async () => {
    const flip: { toggle: () => void } = { toggle: () => undefined }
    const hub = levels()
    function Host(): React.ReactElement {
      const [editing, setEditing] = React.useState(false)
      flip.toggle = () => setEditing((now) => !now)
      return panel(hub, { editing })
    }
    mountScreen(React.createElement(Host), { hub: HUB })
    await measureRowLists(ROW_LIST_PHONE)
    await screen.findByTestId('device-row-900')
    act(() => flip.toggle())
    await screen.findByLabelText('Rename Faretto')
    expect(screen.queryByTestId('device-row-list')).toBeNull()
    act(() => flip.toggle())
    // jsdom delivers no layout: the row is there only because the host remembered the width, and it is the same Row.
    await screen.findByTestId('device-row-900')
    expect(screen.getByTestId('device-row-actions-900').textContent).toBe('')
  })

  it('does not ask the present rows\' model for a device whose first designs answer is pending', async () => {
    const asked = (): boolean => hubCalls().some((c) => c.path.includes('getRowModels'))
    mountScreen(panel(levelsClient({ designsHang: true })), { hub: HUB })
    await measureRowLists()
    await screen.findByTestId('device-row-pending-900')
    await new Promise((r) => setTimeout(r, 100))
    expect(asked()).toBe(false)
    cleanup()
    mountScreen(panel(levelsClient({ designsReject: true })), { hub: HUB })
    await measureRowLists()
    await waitFor(() => expect(asked()).toBe(true), { timeout: 5000 })
  })
})

describe('the remote of a media player in the panel (planning#1539)', () => {
  const player = (): ReturnType<typeof levelsClient> =>
    levelsClient({
      designs: { 900: designOf(900, 'Faretto', { primary: true }) },
      tiles: { 900: { ...tileOf(900, 'Faretto', { icon: 'tv', primary: null }), kind: 'media', state: 'playing', remote: true, rowActions: [] } },
    })
  const viewer = (features: readonly string[], canActuate: boolean) => ({
    ...HUB,
    'auth.me': {
      id: 'v1',
      username: 'viewer',
      isAdmin: false,
      scope: {
        isAdmin: false,
        role: 'viewer',
        features,
        allDevicesViewable: true,
        viewableDeviceCount: 2,
        device: {
          view: { all: true, deviceCount: 2 },
          create: { all: canActuate, deviceCount: canActuate ? 2 : 0 },
          delete: { all: false, deviceCount: 0 },
        },
      },
    },
  })

  it('opens the remote sheet over the list, not a page', async () => {
    mountScreen(panel(player()), { hub: viewer(['device.remote'], true) })
    await measureRowLists(ROW_LIST_PHONE)
    fireEvent.click(await screen.findByTestId('device-row-action-900-remote'))
    await screen.findByTestId('remote-sheet')
    expect(routerCalls().some((c) => c.kind === 'push')).toBe(false)
  })

  it.each([
    ['without the remote feature', [], true],
    ['who may not operate devices', ['device.remote'], false],
  ] as const)('draws no remote for a person %s', async (_who, features, canActuate) => {
    mountScreen(panel(player()), { hub: viewer(features, canActuate) })
    await measureRowLists(ROW_LIST_PHONE)
    await screen.findByTestId('device-row-900')
    await waitFor(() => expect(hubCalls().some((c) => c.path === 'auth.me')).toBe(true))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(screen.queryByTestId('device-row-action-900-remote')).toBeNull()
  })
})
