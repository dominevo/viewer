/**
 * @vitest-environment jsdom
 *
 * The Row panel over a stand-in hub: the slots, the measured fallbacks (state under the name, icons only), two
 * columns by the list's own width, the two-tap confirm, which tap opens the device, and the present row while the
 * hub has no design yet.
 */
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import '../../app/i18n.js'
import { deliverLayoutTo } from '../../testing/layout-control.js'
import { BLIND_ID, DOOR_ID, designOf, FIXTURE_DESIGNS, FIXTURE_TILES, HALL_ID, KITCHEN_ID } from '../fixtures/row-fixtures.js'
import { itemOf, mount, nodeOf, PHONE_LIST, WIDE_LIST } from './row-test-kit.js'

vi.stubGlobal('__DEV__', true)
vi.mock('../level-retry.js', () => ({ LEVEL_RETRY: { retry: 1, retryDelay: () => 1 } }))
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

afterEach(cleanup)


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

describe('density', () => {
  const action = `device-row-action-${KITCHEN_ID}-turnOff`
  const row = `device-row-${KITCHEN_ID}`

  it('draws the compact row in one column and the two-level row in two, by the width of the list', async () => {
    mount([itemOf(KITCHEN_ID, vi.fn())], {}, PHONE_LIST)
    await screen.findByTestId(row)
    const compact = classOf(row)
    // Compact: the actions sit beside the text, icon only, the stepper first.
    expect(nodeOf(action).textContent).toBe('')
    expect(nodeOf(`device-row-actions-${KITCHEN_ID}`).parentElement).toBe(nodeOf(row))
    expect(nodeOf(`device-row-actions-${KITCHEN_ID}`).firstElementChild?.getAttribute('data-testid')).toBe(`device-row-stepper-${KITCHEN_ID}`)
    deliverLayoutTo(nodeOf('device-row-list'), { width: WIDE_LIST, height: 300 })
    await waitFor(() => expect(classOf(row)).not.toBe(compact))
    // Two columns: today's row, the actions under the head with their words, the stepper last.
    expect(nodeOf(action).textContent).toBe('Off')
    expect(nodeOf(`device-row-actions-${KITCHEN_ID}`).parentElement).not.toBe(nodeOf(row))
    expect(nodeOf(`device-row-actions-${KITCHEN_ID}`).lastElementChild?.getAttribute('data-testid')).toBe(`device-row-stepper-${KITCHEN_ID}`)
    deliverLayoutTo(nodeOf('device-row-list'), { width: 479, height: 300 })
    await waitFor(() => expect(classOf(row)).toBe(compact))
  })

  it('keeps the state under the name in the compact row, whatever the widths', async () => {
    mount([itemOf(KITCHEN_ID, vi.fn())], {}, PHONE_LIST)
    await screen.findByTestId(row)
    const head = nodeOf(`device-row-open-${KITCHEN_ID}`)
    expect(Array.from(head.children).map((n) => n.getAttribute('data-testid'))).toEqual([`device-row-name-${KITCHEN_ID}`, `device-row-state-${KITCHEN_ID}`])
    const before = head.className
    deliverLayoutTo(nodeOf(`device-row-measure-name-${KITCHEN_ID}`), { width: 40, height: 18 })
    deliverLayoutTo(nodeOf(`device-row-measure-part-${KITCHEN_ID}-0`), { width: 60, height: 14 })
    deliverLayoutTo(head, { width: 300, height: 36 })
    expect(head.className).toBe(before)
  })

  it('measures a value of the state in the weight the compact row draws it in; the two-level row keeps its measure', async () => {
    const READING_ID = 212
    const designs = { ...FIXTURE_DESIGNS, [READING_ID]: designOf(READING_ID, 'Room 2', { primary: true, segment: 'temp' }) }
    const tiles = { ...FIXTURE_TILES, [READING_ID]: FIXTURE_TILES[KITCHEN_ID]! }
    const weightOf = (index: number): string => nodeOf(`device-row-measure-part-${READING_ID}-${index}`).firstElementChild?.className ?? ''
    mount([itemOf(READING_ID, vi.fn())], { designs, tiles }, PHONE_LIST)
    await screen.findByTestId(`device-row-${READING_ID}`)
    await screen.findByTestId(`device-row-measure-part-${READING_ID}-1`)
    expect(weightOf(1)).not.toBe(weightOf(0))
    deliverLayoutTo(nodeOf('device-row-list'), { width: WIDE_LIST, height: 300 })
    await waitFor(() => expect(weightOf(1)).toBe(weightOf(0)))
  })

  it('drops the optional state parts that do not fit the width left, never the state itself', async () => {
    const READING_ID = 211
    const designs = { ...FIXTURE_DESIGNS, [READING_ID]: designOf(READING_ID, 'Room 2', { primary: true, segment: 'temp' }) }
    const tiles = { ...FIXTURE_TILES, [READING_ID]: FIXTURE_TILES[KITCHEN_ID]! }
    mount([itemOf(READING_ID, vi.fn())], { designs, tiles }, PHONE_LIST)
    await screen.findByTestId(`device-row-${READING_ID}`)
    const text = (): string => nodeOf(`device-row-state-${READING_ID}`).textContent ?? ''
    await waitFor(() => expect(text()).toContain('19.2'))
    deliverLayoutTo(nodeOf(`device-row-measure-part-${READING_ID}-0`), { width: 60, height: 14 })
    deliverLayoutTo(nodeOf(`device-row-measure-part-${READING_ID}-1`), { width: 50, height: 14 })
    deliverLayoutTo(nodeOf(`device-row-open-${READING_ID}`), { width: 80, height: 36 })
    await waitFor(() => expect(text()).not.toContain('19.2'))
    expect(text()).toContain('On')
    deliverLayoutTo(nodeOf(`device-row-open-${READING_ID}`), { width: 200, height: 36 })
    await waitFor(() => expect(text()).toContain('19.2'))
  })

  it('draws nothing before the list is measured: neither layout flashes', async () => {
    mount([itemOf(KITCHEN_ID, vi.fn())], {}, null)
    await waitFor(() => expect(nodeOf('device-row-list')).toBeTruthy())
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(screen.queryByTestId(row)).toBeNull()
    expect(screen.queryByTestId(`device-row-pending-${KITCHEN_ID}`)).toBeNull()
    deliverLayoutTo(nodeOf('device-row-list'), { width: PHONE_LIST, height: 300 })
    await screen.findByTestId(row)
  })

  it('reads a width of 0 (a hidden panel) as not measured: it keeps the row it had, and draws none at first', async () => {
    const zero = (): void => deliverLayoutTo(nodeOf('device-row-list'), { width: 0, height: 0 })
    mount([itemOf(KITCHEN_ID, vi.fn())], {}, null)
    await waitFor(() => expect(nodeOf('device-row-list')).toBeTruthy())
    zero()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(screen.queryByTestId(row)).toBeNull()
    deliverLayoutTo(nodeOf('device-row-list'), { width: WIDE_LIST, height: 300 })
    await screen.findByTestId(row)
    const twoLevel = classOf(row)
    zero()
    expect(classOf(row)).toBe(twoLevel)
    expect(nodeOf(action).textContent).toBe('Off')
    deliverLayoutTo(nodeOf('device-row-list'), { width: 390, height: 300 })
    await waitFor(() => expect(classOf(row)).not.toBe(twoLevel))
    const compact = classOf(row)
    zero()
    expect(classOf(row)).toBe(compact)
    expect(nodeOf(action).textContent).toBe('')
  })

  it('draws the placeholder at the height of the row it stands for', async () => {
    const pending = `device-row-pending-${KITCHEN_ID}`
    mount([itemOf(KITCHEN_ID, vi.fn())], { designsHang: true }, PHONE_LIST)
    const compact = classOf(pending)
    deliverLayoutTo(nodeOf('device-row-list'), { width: WIDE_LIST, height: 300 })
    await waitFor(() => expect(classOf(pending)).not.toBe(compact))
  })

  it('says Offline and opens the device from icon and text in the compact row', async () => {
    const onOpen = vi.fn()
    mount([itemOf(KITCHEN_ID, onOpen, false)], {}, PHONE_LIST)
    await screen.findByTestId(row)
    expect(nodeOf(`device-row-state-${KITCHEN_ID}`).textContent).toBe('Offline')
    fireEvent.click(nodeOf(`device-row-icon-${KITCHEN_ID}`))
    fireEvent.click(nodeOf(`device-row-open-${KITCHEN_ID}`))
    expect(onOpen).toHaveBeenCalledTimes(2)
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
    await screen.findByTestId('fallback-999')
  })

  it('draws a placeholder of the Row height while the designs are pending, never the present row first', async () => {
    mount([itemOf(KITCHEN_ID, vi.fn())])
    expect(screen.getByTestId(`device-row-pending-${KITCHEN_ID}`)).toBeTruthy()
    expect(screen.queryByTestId(`fallback-${KITCHEN_ID}`)).toBeNull()
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
    expect(screen.queryByTestId(`fallback-${KITCHEN_ID}`)).toBeNull()
  })

  it('draws the present row once the bounded retries of a failing call are spent', async () => {
    const hub = mount([itemOf(KITCHEN_ID, vi.fn())], { designsReject: true })
    await screen.findByTestId(`fallback-${KITCHEN_ID}`)
    expect(hub.calls.designs).toHaveLength(2)
  })

  it('recovers when a failed call answers on a retry', async () => {
    mount([itemOf(KITCHEN_ID, vi.fn())], { designsRejectFirst: 1 })
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
  })

  it('draws the present row for a device the hub failed to project', async () => {
    mount([itemOf(KITCHEN_ID, vi.fn()), itemOf(HALL_ID, vi.fn())], { failed: [HALL_ID] })
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
    await screen.findByTestId(`fallback-${HALL_ID}`)
  })

  it('gives a present row one cell like a Row, in two columns', async () => {
    mount([itemOf(KITCHEN_ID, vi.fn()), itemOf(999, vi.fn())], {}, PHONE_LIST)
    await screen.findByTestId('fallback-999')
    const cellOf = (testId: string): string => nodeOf(testId).parentElement?.className ?? ''
    const narrow = cellOf('fallback-999')
    deliverLayoutTo(nodeOf('device-row-list'), { width: 808, height: 300 })
    await waitFor(() => expect(cellOf('fallback-999')).not.toBe(narrow))
    expect(cellOf('fallback-999')).toBe(cellOf(`device-row-${KITCHEN_ID}`))
  })
})

describe('the id list changes', () => {
  it('keeps the rows already drawn and makes only the new device wait', async () => {
    const hub = mount([itemOf(KITCHEN_ID, vi.fn())])
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
    hub.update([itemOf(KITCHEN_ID, vi.fn()), itemOf(HALL_ID, vi.fn())])
    expect(screen.getByTestId(`device-row-${KITCHEN_ID}`)).toBeTruthy()
    expect(screen.queryByTestId(`fallback-${KITCHEN_ID}`)).toBeNull()
    expect(screen.queryByTestId(`device-row-pending-${KITCHEN_ID}`)).toBeNull()
    expect(screen.getByTestId(`device-row-pending-${HALL_ID}`)).toBeTruthy()
    await screen.findByTestId(`device-row-${HALL_ID}`)
  })
})

describe('readings', () => {
  const READING_ID = 210
  const designs = { ...FIXTURE_DESIGNS, [READING_ID]: designOf(READING_ID, 'Hallway', { valueHeadline: true, segment: 'temp' }) }
  const tiles = { ...FIXTURE_TILES, [READING_ID]: FIXTURE_TILES[HALL_ID]! }
  const textOf = (): string => nodeOf(`device-row-state-${READING_ID}`).textContent ?? ''

  it('draws the reading once readValues answers', async () => {
    mount([itemOf(READING_ID, vi.fn())], { designs, tiles })
    await screen.findByTestId(`device-row-${READING_ID}`)
    await waitFor(() => expect(textOf()).toContain('19.2'))
  })

  it('draws the row without the reading, not as one with no readings, while readValues is pending or failed', async () => {
    for (const readings of ['hang', 'reject'] as const) {
      cleanup()
      mount([itemOf(READING_ID, vi.fn())], { designs, tiles, readings })
      await screen.findByTestId(`device-row-${READING_ID}`)
      expect(textOf()).not.toContain('19.2')
    }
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

  it('keeps the other chunks when one getTiles chunk fails', async () => {
    const ids = Array.from({ length: 70 }, (_, i) => 1000 + i)
    const designs = Object.fromEntries(ids.map((id) => [id, FIXTURE_DESIGNS[HALL_ID]!]))
    const tiles = Object.fromEntries(ids.map((id) => [id, FIXTURE_TILES[HALL_ID]!]))
    mount(ids.map((id) => itemOf(id, vi.fn())), { designs, tiles, tilesRejectFor: (chunk) => chunk.length === 6 })
    await screen.findByTestId('device-row-1000')
    await screen.findByTestId('fallback-1069')
    expect(screen.getByTestId('device-row-1063')).toBeTruthy()
  })
})
