/**
 * @vitest-environment jsdom
 *
 * Edit mode of the Devices panel (planning#1542): the same row as view mode (tile, colour, state under the name), with
 * the list's own commands at the right instead of the device's. No device command can be sent from it, what can be
 * tapped wears a dashed mark, and a state that is not known is never drawn as off.
 */
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import '../../../../app/i18n.js'
import { designOf, levelsClient, type LevelsClientOptions } from '../../../../device-levels/fixtures/row-fixtures.js'
import { LevelsFixtureHub } from '../../../../device-levels/level-client.js'
import { cameraAccessoryPrefs, useCameraPrefsStore } from '../../../../store/camera-prefs-store.js'
import { resetStubConnection, setStubConnection } from '../../../../testing/connection-stub.js'
import { hubCalls } from '../../../../testing/hub-stub.js'
import { mountScreen } from '../../../../testing/mount.js'
import { measureRowLists, ROW_LIST_PHONE } from '../../../../testing/row-list-layout.js'
import { THEME } from '../../../../theme/tokens.js'
import { tileOf } from '../../../../widgets/grid-presets/fixtures/fixture-tiles.js'
import { AccessoryDeviceList } from '../AccessoryDeviceList.js'

vi.mock('../../../../device-levels/level-retry.js', () => ({ LEVEL_RETRY: { retry: false } }))
vi.mock('../../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../../testing/connection-stub.js')).connectionStubModule(),
)

const CAMERA = 101
const LAMP = 102
const PLUG = 103
const BLIND = 104
const COVER_OPEN = { key: 'primary.cover.open', icon: 'arrow-up', label: 'Open' }

const FLEET = [
  { id: LAMP, name: 'Kitchen', type: 'switch', online: true, features: ['switch'], location: null, parentDeviceId: null },
  { id: PLUG, name: 'Room 2', type: 'switch', online: true, features: ['switch'], location: null, parentDeviceId: null },
  { id: BLIND, name: 'Room 3', type: 'cover', online: true, features: ['cover'], location: null, parentDeviceId: null },
]

function hubOf(linked: readonly number[], offline: readonly number[] = []): Record<string, unknown> {
  const fleet = FLEET.map((d) => ({ ...d, online: !offline.includes(d.id) }))
  return {
    'deviceManager.listAll': (input?: { isCamera?: boolean; deviceIds?: readonly number[] }) => {
      if (input?.isCamera === true) return [{ id: CAMERA, name: 'Garden', type: 'camera', online: true, isCamera: true, features: [] }]
      const ids = input?.deviceIds
      return Array.isArray(ids) ? fleet.filter((d) => ids.includes(d.id)) : fleet
    },
    'deviceManager.getLinkedDevices': {
      mode: 'manual',
      devices: fleet.filter((d) => linked.includes(d.id)).map((d) => ({ deviceId: d.id, name: d.name, location: null, features: d.features })),
    },
  }
}

const LEVELS: LevelsClientOptions = {
  designs: {
    [LAMP]: designOf(LAMP, 'Kitchen', { primary: true }),
    [PLUG]: designOf(PLUG, 'Room 2', { primary: true }),
    [BLIND]: designOf(BLIND, 'Room 3', { commands: [COVER_OPEN] }, { confirmKeys: [COVER_OPEN.key] }),
  },
  tiles: {
    [LAMP]: tileOf(LAMP, 'Kitchen', { icon: 'lightbulb', tone: 'primary', stateText: 'On' }),
    [PLUG]: { ...tileOf(PLUG, 'Room 2', { icon: 'plug', tone: 'muted', stateText: 'Off' }), state: 'off' },
    [BLIND]: { ...tileOf(BLIND, 'Room 3', { icon: 'blinds', tone: 'muted', stateText: 'Closed' }), kind: 'cover', state: 'closed' },
  },
}

interface Mounted {
  readonly calls: ReturnType<typeof levelsClient>['calls']
  readonly toggle: () => void
  readonly disconnect: () => void
}

function mount(options: {
  readonly linked?: readonly number[]
  readonly offline?: readonly number[]
  readonly levels?: LevelsClientOptions
  readonly editing?: boolean
}): Mounted {
  const client = levelsClient(options.levels ?? LEVELS)
  const flip: { toggle: () => void; drop: () => void } = { toggle: () => undefined, drop: () => undefined }
  function Host(): React.ReactElement {
    const [editing, setEditing] = React.useState(options.editing ?? true)
    const [reachable, setReachable] = React.useState(true)
    flip.toggle = () => setEditing((now) => !now)
    flip.drop = () => setReachable(false)
    return React.createElement(
      LevelsFixtureHub.Provider,
      // A fixture hub is always connected: without it the rows follow the (stubbed) connection.
      { value: reachable ? client.client : null },
      React.createElement(AccessoryDeviceList, { deviceId: CAMERA, cameraName: 'Garden', editing }),
    )
  }
  mountScreen(React.createElement(Host), { hub: hubOf(options.linked ?? [LAMP, PLUG], options.offline) })
  return {
    calls: client.calls,
    toggle: () => act(() => flip.toggle()),
    disconnect: () => {
      setStubConnection({ state: 'disconnected' })
      act(() => flip.drop())
    },
  }
}

const accessories = (): ReturnType<typeof cameraAccessoryPrefs> => cameraAccessoryPrefs(useCameraPrefsStore.getState().prefs, CAMERA)
const seed = (value: Partial<ReturnType<typeof cameraAccessoryPrefs>>): void =>
  useCameraPrefsStore.getState().updateCameraAccessories(CAMERA, (p) => ({ ...p, ...value }))
const stateText = (id: number): string => screen.getByTestId(`device-edit-state-${id}`).textContent ?? ''
const rgb = (hex: string): string => {
  const probe = document.createElement('div')
  probe.style.backgroundColor = hex
  return probe.style.backgroundColor
}
const tileColour = (id: number): string => getComputedStyle(screen.getByTestId(`device-edit-tile-${id}`)).backgroundColor
const LIT = [THEME.light.primaryFill, THEME.dark.primaryFill].map(rgb)
const NEUTRAL = [THEME.light.surfaceHover, THEME.dark.surfaceHover].map(rgb)

beforeEach(() => useCameraPrefsStore.getState().applyAccount({ byId: {}, order: [] }))
afterEach(() => {
  cleanup()
  resetStubConnection()
})

describe('the row in edit mode is the row of view mode', () => {
  it('draws the state under the name and the lit colour of the tile', async () => {
    mount({})
    await waitFor(() => expect(stateText(LAMP)).toContain('On'))
    expect(stateText(PLUG)).toContain('Off')
    expect(LIT).toContain(tileColour(LAMP))
    expect(NEUTRAL).toContain(tileColour(PLUG))
  })

  it('says offline, not the last state, for a device the hub does not reach', async () => {
    mount({ offline: [LAMP] })
    await waitFor(() => expect(stateText(LAMP)).toContain('Offline'))
    expect(stateText(LAMP)).not.toContain('On')
    expect(NEUTRAL).toContain(tileColour(LAMP))
  })
})

describe('a state that is not known is never drawn as off', () => {
  it('claims nothing while the hub has not answered', async () => {
    mount({ levels: { designsHang: true } })
    await screen.findByLabelText('Rename Kitchen')
    expect(stateText(LAMP).trim()).toBe('')
  })

  it.each([
    ['a failed read', { designsReject: true }],
    ['a device with no design yet', { designs: { [PLUG]: designOf(PLUG, 'Room 2', { primary: true }) }, tiles: LEVELS.tiles }],
  ] as const)('says the state is unknown after %s, on a neutral tile', async (_why, levels) => {
    mount({ levels })
    await waitFor(() => expect(stateText(LAMP)).toBe('State unknown'))
    expect(NEUTRAL).toContain(tileColour(LAMP))
    // The list's own commands do not depend on the hub's drawing.
    expect(screen.getByLabelText('Hide Kitchen')).toBeTruthy()
  })
})

describe('what the hub says, and what is only left from before', () => {
  it('keeps the hub\'s own word for a lock with no direction', async () => {
    const jammed = { ...tileOf(LAMP, 'Kitchen', { icon: 'lock', tone: 'danger', stateText: 'Jammed', primary: null }), kind: 'lock' as const, state: 'jammed', rowActions: [] }
    mount({ levels: { ...LEVELS, tiles: { ...LEVELS.tiles, [LAMP]: jammed } } })
    await waitFor(() => expect(stateText(LAMP)).toBe('Jammed'))
  })

  it('claims no state from before a lost connection', async () => {
    const { disconnect } = mount({})
    await waitFor(() => expect(stateText(LAMP)).toContain('On'))
    disconnect()
    await waitFor(() => expect(stateText(LAMP)).toBe('State unknown'))
    expect(NEUTRAL).toContain(tileColour(LAMP))
  })
})

describe('no device command in edit mode', () => {
  it('draws no device action and sends nothing for any press', async () => {
    const { calls } = mount({})
    await waitFor(() => expect(stateText(LAMP)).toContain('On'))
    expect(document.querySelector('[data-testid^="device-row-action"]')).toBeNull()
    for (const button of screen.getAllByRole('button')) fireEvent.click(button)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(calls.runs).toHaveLength(0)
    expect(calls.controls).toHaveLength(0)
    expect(hubCalls().filter((c) => c.kind === 'mutate')).toHaveLength(0)
  })

  it('entering edit cancels an armed confirmation', async () => {
    const { calls, toggle } = mount({ linked: [BLIND], editing: false })
    await measureRowLists(ROW_LIST_PHONE)
    const open = `device-row-action-${BLIND}-${COVER_OPEN.key}`
    fireEvent.click(await screen.findByTestId(open))
    await waitFor(() => expect(screen.getByTestId(`device-row-state-${BLIND}`).textContent).toContain('again'))
    toggle()
    await screen.findByLabelText('Rename Room 3')
    expect(stateText(BLIND)).not.toContain('again')
    toggle()
    fireEvent.click(await screen.findByTestId(open))
    expect(calls.controls).toHaveLength(0)
    expect(calls.runs).toHaveLength(0)
  })
})

describe('the commands of the list', () => {
  it('moves a row, and stops at both ends', async () => {
    mount({})
    await screen.findByLabelText('Rename Kitchen')
    expect(screen.getByLabelText('Move Kitchen up').getAttribute('aria-disabled')).toBe('true')
    expect(screen.getByLabelText('Move Room 2 down').getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(screen.getByLabelText('Move Kitchen down'))
    await waitFor(() => expect(accessories().order).toEqual([PLUG, LAMP]))
  })

  it('keeps a hidden device listed, looking hidden, with Show', async () => {
    mount({})
    await waitFor(() => expect(LIT).toContain(tileColour(LAMP)))
    fireEvent.click(screen.getByLabelText('Hide Kitchen'))
    fireEvent.click(await screen.findByLabelText('Show Kitchen'))
    await screen.findByLabelText('Hide Kitchen')
    fireEvent.click(screen.getByLabelText('Hide Kitchen'))
    await screen.findByLabelText('Show Kitchen')
    expect(stateText(LAMP)).toContain('Hidden')
    expect(NEUTRAL).toContain(tileColour(LAMP))
  })

  it('offers the bin for a local addition only, and it removes it', async () => {
    seed({ added: [PLUG] })
    mount({ linked: [LAMP] })
    await waitFor(() => expect(stateText(PLUG)).toContain('Added here'))
    expect(screen.queryByLabelText('Remove Kitchen from this list')).toBeNull()
    fireEvent.click(screen.getByLabelText('Remove Room 2 from this list'))
    await waitFor(() => expect(accessories().added).toEqual([]))
  })

  it('opens the icon choice from the tile', async () => {
    mount({})
    fireEvent.click(await screen.findByLabelText('Change the icon of Kitchen'))
    await screen.findByText('Icon for Kitchen')
  })
})

describe('the marks that say what can be tapped', () => {
  it('the icon, the name and the add card are dashed', async () => {
    mount({})
    await screen.findByLabelText('Rename Kitchen')
    for (const id of [`device-edit-tile-mark-${LAMP}`, `device-edit-name-mark-${LAMP}`, 'device-edit-add']) {
      const style = getComputedStyle(screen.getByTestId(id))
      expect(style.borderTopStyle, id).toBe('dashed')
      expect(parseFloat(style.borderTopWidth), id).toBeGreaterThan(0)
    }
  })

  it('the state under the name is not part of the marked name', async () => {
    mount({})
    await waitFor(() => expect(stateText(LAMP)).toContain('On'))
    const marked = screen.getByTestId(`device-edit-name-mark-${LAMP}`).parentElement?.parentElement
    expect(marked?.textContent).toBe('Kitchen')
  })

  it('an emptied field shows the hub\'s name it falls back to', async () => {
    mount({})
    const field = await screen.findByLabelText('Rename Kitchen')
    fireEvent.change(field, { target: { value: '' } })
    expect(field.getAttribute('placeholder')).toBe('Kitchen')
  })

  it('leaving the field untouched stores no name', async () => {
    mount({})
    const field = await screen.findByLabelText('Rename Kitchen')
    fireEvent.focus(field)
    fireEvent.blur(field)
    expect(accessories().byId[LAMP]).toBeUndefined()
  })
})
