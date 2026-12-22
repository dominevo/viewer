/**
 * @vitest-environment jsdom
 *
 * The Row panel over a stand-in hub: the slots, the measured fallbacks (state under the name, icons only), two
 * columns by the list's own width, the two-tap confirm, which tap opens the device, and the present row while the
 * hub has no design yet.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import '../../app/i18n.js'
import { deliverLayoutTo } from '../../testing/layout-control.js'
import { ThemeProvider } from '../../theme/theme-provider.js'
import { DeviceRowList, type LevelListItem } from '../DeviceRowList.js'
import {
  BLIND_ID,
  DOOR_ID,
  FIXTURE_DESIGNS,
  FIXTURE_TILES,
  HALL_ID,
  KITCHEN_ID,
  levelsClient,
  type LevelsClientOptions,
} from '../fixtures/row-fixtures.js'
import { LevelsFixtureHub } from '../level-client.js'
import { useLevelData } from '../use-level-data.js'

vi.stubGlobal('__DEV__', true)
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

afterEach(cleanup)

const NAMES: Readonly<Record<number, string>> = {
  [KITCHEN_ID]: 'Kitchen',
  [BLIND_ID]: 'Living room blind',
  [DOOR_ID]: 'Front door',
  [HALL_ID]: 'Hallway',
}

function itemOf(id: number, onOpen: () => void, online = true): LevelListItem {
  return { deviceId: id, name: NAMES[id] ?? `Device ${id}`, online, openLabel: `Open ${id}`, onOpen }
}

const h = React.createElement

function Harness({ items }: { readonly items: readonly LevelListItem[] }): React.JSX.Element {
  const data = useLevelData(items.map((i) => i.deviceId))
  return h(DeviceRowList, {
    items,
    data,
    renderFallback: (item: LevelListItem) => h('span', { 'data-testid': `fallback-${item.deviceId}` }, item.name),
  })
}

function mount(items: readonly LevelListItem[], options: LevelsClientOptions = {}): ReturnType<typeof levelsClient> {
  const hub = levelsClient(options)
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    h(
      QueryClientProvider,
      { client: queries },
      h(LevelsFixtureHub.Provider, { value: hub.client }, h(ThemeProvider, null, h(Harness, { items }))),
    ),
  )
  return hub
}

const nodeOf = (testId: string): HTMLElement => screen.getByTestId(testId)

describe('slots', () => {
  it('draws icon, name, state and the actions of a device from its hub design', async () => {
    mount([itemOf(KITCHEN_ID, vi.fn())])
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
    expect(nodeOf(`device-row-name-${KITCHEN_ID}`).textContent).toBe('Kitchen')
    expect(nodeOf(`device-row-state-${KITCHEN_ID}`).textContent).toContain('On')
    expect(screen.getByTestId(`device-row-icon-${KITCHEN_ID}`)).toBeTruthy()
    expect(screen.getByTestId(`device-row-action-${KITCHEN_ID}-turnOff`)).toBeTruthy()
    expect(screen.getByTestId(`device-row-stepper-value-${KITCHEN_ID}`).textContent).toBe('60%')
  })

  it('draws the cover as three buttons', async () => {
    mount([itemOf(BLIND_ID, vi.fn())])
    await screen.findByTestId(`device-row-${BLIND_ID}`)
    for (const id of ['cover.open', 'cover.stop', 'cover.close']) {
      expect(screen.getByTestId(`device-row-action-${BLIND_ID}-primary.${id}`)).toBeTruthy()
    }
  })
})

/** react-native-web turns a style into a class, so a layout decision shows as a class change. */
const classOf = (testId: string): string => nodeOf(testId).className

function columnOf(id: number): HTMLElement {
  const column = nodeOf(`device-row-actions-${id}`).parentElement
  if (column === null) throw new Error('no column')
  return column
}

describe('measured decisions', () => {
  it('puts the state under the name when the name would get under 72 px, and back beside it when there is room', async () => {
    mount([itemOf(KITCHEN_ID, vi.fn())])
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
    const head = `device-row-open-${KITCHEN_ID}`
    const state = `device-row-state-${KITCHEN_ID}`
    deliverLayoutTo(nodeOf(`device-row-measure-name-${KITCHEN_ID}`), { width: 150, height: 18 })
    deliverLayoutTo(nodeOf(`device-row-measure-part-${KITCHEN_ID}-0`), { width: 60, height: 14 })
    deliverLayoutTo(columnOf(KITCHEN_ID), { width: 300, height: 56 })
    const beside = { head: classOf(head), state: classOf(state) }
    deliverLayoutTo(columnOf(KITCHEN_ID), { width: 130, height: 56 })
    await waitFor(() => expect(classOf(head)).not.toBe(beside.head))
    expect(classOf(state)).not.toBe(beside.state)
    deliverLayoutTo(columnOf(KITCHEN_ID), { width: 300, height: 56 })
    await waitFor(() => expect(classOf(head)).toBe(beside.head))
    expect(classOf(state)).toBe(beside.state)
  })

  it('does not move the state under a name shorter than the floor', async () => {
    mount([itemOf(KITCHEN_ID, vi.fn())])
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
    const head = `device-row-open-${KITCHEN_ID}`
    deliverLayoutTo(nodeOf(`device-row-measure-name-${KITCHEN_ID}`), { width: 40, height: 18 })
    deliverLayoutTo(nodeOf(`device-row-measure-part-${KITCHEN_ID}-0`), { width: 60, height: 14 })
    deliverLayoutTo(columnOf(KITCHEN_ID), { width: 300, height: 56 })
    const beside = classOf(head)
    deliverLayoutTo(columnOf(KITCHEN_ID), { width: 120, height: 56 })
    expect(classOf(head)).toBe(beside)
  })

  it('draws icons only when the widest button does not fit its share, words otherwise', async () => {
    mount([itemOf(BLIND_ID, vi.fn())])
    await screen.findByTestId(`device-row-${BLIND_ID}`)
    const open = `device-row-action-${BLIND_ID}-primary.cover.open`
    expect(nodeOf(open).textContent).toBe('Open')
    for (const id of ['cover.open', 'cover.stop', 'cover.close']) {
      deliverLayoutTo(nodeOf(`device-row-measure-action-${BLIND_ID}-primary.${id}`), { width: 90, height: 30 })
    }
    deliverLayoutTo(columnOf(BLIND_ID), { width: 200, height: 56 })
    await waitFor(() => expect(nodeOf(open).textContent).toBe(''))
    expect(nodeOf(`device-row-action-${BLIND_ID}-primary.cover.stop`).textContent).toBe('')
    deliverLayoutTo(columnOf(BLIND_ID), { width: 400, height: 56 })
    await waitFor(() => expect(nodeOf(open).textContent).toBe('Open'))
  })

  it('draws two columns from 480 px of the list itself', async () => {
    mount([itemOf(KITCHEN_ID, vi.fn()), itemOf(HALL_ID, vi.fn())])
    await screen.findByTestId(`device-row-${HALL_ID}`)
    const list = nodeOf('device-row-list')
    const cell = (): string => nodeOf(`device-row-${HALL_ID}`).parentElement?.className ?? ''
    deliverLayoutTo(list, { width: 390, height: 300 })
    const narrow = cell()
    deliverLayoutTo(list, { width: 808, height: 300 })
    await waitFor(() => expect(cell()).not.toBe(narrow))
    deliverLayoutTo(list, { width: 479, height: 300 })
    await waitFor(() => expect(cell()).toBe(narrow))
  })
})

describe('taps', () => {
  it('opens the device from the icon and the head, and not from a button', async () => {
    const onOpen = vi.fn()
    const hub = mount([itemOf(KITCHEN_ID, onOpen)])
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
    fireEvent.click(nodeOf(`device-row-icon-${KITCHEN_ID}`))
    fireEvent.click(nodeOf(`device-row-open-${KITCHEN_ID}`))
    expect(onOpen).toHaveBeenCalledTimes(2)
    fireEvent.click(nodeOf(`device-row-action-${KITCHEN_ID}-turnOff`))
    expect(onOpen).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(hub.calls.runs).toHaveLength(1))
  })

  it('sends a step to the hub from the stepper', async () => {
    const hub = mount([itemOf(KITCHEN_ID, vi.fn())])
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
    fireEvent.click(nodeOf(`device-row-stepper-plus-${KITCHEN_ID}`))
    await waitFor(() => expect(hub.calls.runs).toHaveLength(1))
    expect(hub.calls.runs[0]).toMatchObject({ value: 70 })
  })

  it('arms a confirm action on the first tap and runs it on the second', async () => {
    const hub = mount([itemOf(DOOR_ID, vi.fn())])
    await screen.findByTestId(`device-row-${DOOR_ID}`)
    const button = nodeOf(`device-row-action-${DOOR_ID}-unlock`)
    fireEvent.click(button)
    expect(hub.calls.runs).toHaveLength(0)
    await waitFor(() => expect(nodeOf(`device-row-state-${DOOR_ID}`).textContent).not.toContain('Locked'))
    fireEvent.click(button)
    await waitFor(() => expect(hub.calls.runs).toHaveLength(1))
  })
})

describe('offline', () => {
  it('says Offline and disables the buttons', async () => {
    const hub = mount([itemOf(KITCHEN_ID, vi.fn(), false)])
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
    expect(nodeOf(`device-row-state-${KITCHEN_ID}`).textContent).toContain('Offline')
    fireEvent.click(nodeOf(`device-row-action-${KITCHEN_ID}-turnOff`))
    expect(hub.calls.runs).toHaveLength(0)
  })
})

describe('no design yet', () => {
  it('draws the present row for a device the hub has no design for', async () => {
    mount([itemOf(KITCHEN_ID, vi.fn()), itemOf(999, vi.fn())])
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
    expect(screen.getByTestId('fallback-999')).toBeTruthy()
  })

  it('draws the present row while the designs are pending', () => {
    mount([itemOf(KITCHEN_ID, vi.fn())])
    expect(screen.getByTestId(`fallback-${KITCHEN_ID}`)).toBeTruthy()
  })

  it('keeps the present row when the designs call fails', async () => {
    const hub = mount([itemOf(KITCHEN_ID, vi.fn())], { designsReject: true })
    await waitFor(() => expect(hub.calls.designs).toHaveLength(1))
    expect(screen.getByTestId(`fallback-${KITCHEN_ID}`)).toBeTruthy()
  })

  it('keeps the present row for a device the hub failed to project', async () => {
    mount([itemOf(KITCHEN_ID, vi.fn()), itemOf(HALL_ID, vi.fn())], { failed: [HALL_ID] })
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
    expect(screen.getByTestId(`fallback-${HALL_ID}`)).toBeTruthy()
  })
})

describe('chunking', () => {
  it('asks designs in slices of 32 and tiles in slices of 64', async () => {
    const ids = Array.from({ length: 70 }, (_, i) => 1000 + i)
    const designs = Object.fromEntries(ids.map((id) => [id, FIXTURE_DESIGNS[HALL_ID]!]))
    const tiles = Object.fromEntries(ids.map((id) => [id, FIXTURE_TILES[HALL_ID]!]))
    const hub = mount(ids.map((id) => itemOf(id, vi.fn())), { designs, tiles })
    await waitFor(() => expect(hub.calls.designs).toHaveLength(3))
    expect(hub.calls.designs.map((c) => c.length).sort((a, b) => b - a)).toEqual([32, 32, 6])
    await waitFor(() => expect(hub.calls.tiles).toHaveLength(2))
    expect(hub.calls.tiles.map((c) => c.length).sort((a, b) => b - a)).toEqual([64, 6])
  })
})
