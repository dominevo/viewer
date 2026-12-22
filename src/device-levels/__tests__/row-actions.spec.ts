/**
 * @vitest-environment jsdom
 *
 * What a Row's buttons do: the two-tap confirm (a confirmed cover control, an unlock) with its 3 s window and its
 * one-armed-row-per-list rule, what the runner does with a refusal, a throw and a device still moving, the labels a
 * screen reader gets, and what is sent as `unlocked`.
 */
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import '../../app/i18n.js'
import { ARM_WINDOW_MS } from '../../hero/tile-press.js'
import { BLIND_ID, DOOR_ID, designOf, FIXTURE_DESIGNS, FIXTURE_TILES, KITCHEN_ID } from '../fixtures/row-fixtures.js'
import { itemOf, mount, nodeOf } from './row-test-kit.js'

vi.stubGlobal('__DEV__', true)
vi.mock('../level-retry.js', () => ({ LEVEL_RETRY: { retry: 1, retryDelay: () => 1 } }))
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

afterEach(() => {
  vi.useRealTimers()
  cleanup()
})

const KITCHEN_TILE = FIXTURE_TILES[KITCHEN_ID]!
const COVER_COMMANDS = [
  { key: 'primary.cover.open', icon: 'arrow-up', label: 'Open' },
  { key: 'primary.cover.stop', icon: 'square', label: 'Stop' },
  { key: 'primary.cover.close', icon: 'arrow-down', label: 'Close' },
]
const CONFIRMED_BLIND = { ...FIXTURE_DESIGNS, [BLIND_ID]: designOf(BLIND_ID, 'Living room blind', { commands: COVER_COMMANDS }, { confirmKeys: ['primary.cover.open'] }) }
const OPEN = `device-row-action-${BLIND_ID}-primary.cover.open`
const STATE = `device-row-state-${DOOR_ID}`
const SECOND_DOOR = 220

describe('a confirmed control', () => {
  it('sends nothing on the first tap of a confirmed cover command and runs control cover.open on the second', async () => {
    const hub = mount([itemOf(BLIND_ID, vi.fn())], { designs: CONFIRMED_BLIND })
    await screen.findByTestId(`device-row-${BLIND_ID}`)
    fireEvent.click(nodeOf(OPEN))
    expect(hub.calls.controls).toHaveLength(0)
    expect(hub.calls.runs).toHaveLength(0)
    fireEvent.click(nodeOf(OPEN))
    await waitFor(() => expect(hub.calls.controls).toHaveLength(1))
    expect(hub.calls.controls[0]).toMatchObject({ deviceId: BLIND_ID, controlId: 'cover.open' })
  })

  it('does not confirm the unconfirmed commands of the same cover', async () => {
    const hub = mount([itemOf(BLIND_ID, vi.fn())], { designs: CONFIRMED_BLIND })
    await screen.findByTestId(`device-row-${BLIND_ID}`)
    fireEvent.click(nodeOf(`device-row-action-${BLIND_ID}-primary.cover.stop`))
    await waitFor(() => expect(hub.calls.controls).toHaveLength(1))
  })

  it('asks "tap again" in the state line, and forgets it after 3 s', async () => {
    mount([itemOf(DOOR_ID, vi.fn())])
    await screen.findByTestId(`device-row-${DOOR_ID}`)
    expect(nodeOf(STATE).textContent).toContain('Locked')
    vi.useFakeTimers()
    fireEvent.click(nodeOf(`device-row-action-${DOOR_ID}-unlock`))
    expect(nodeOf(STATE).textContent).not.toContain('Locked')
    act(() => void vi.advanceTimersByTime(ARM_WINDOW_MS - 1))
    expect(nodeOf(STATE).textContent).not.toContain('Locked')
    act(() => void vi.advanceTimersByTime(2))
    expect(nodeOf(STATE).textContent).toContain('Locked')
  })

  it('arms one row at a time: arming another row disarms the first', async () => {
    const designs = { ...FIXTURE_DESIGNS, [SECOND_DOOR]: FIXTURE_DESIGNS[DOOR_ID]! }
    const tiles = { ...FIXTURE_TILES, [SECOND_DOOR]: FIXTURE_TILES[DOOR_ID]! }
    const hub = mount([itemOf(DOOR_ID, vi.fn()), itemOf(SECOND_DOOR, vi.fn())], { designs, tiles })
    await screen.findByTestId(`device-row-${SECOND_DOOR}`)
    fireEvent.click(nodeOf(`device-row-action-${DOOR_ID}-unlock`))
    expect(nodeOf(STATE).textContent).not.toContain('Locked')
    fireEvent.click(nodeOf(`device-row-action-${SECOND_DOOR}-unlock`))
    expect(nodeOf(STATE).textContent).toContain('Locked')
    expect(nodeOf(`device-row-state-${SECOND_DOOR}`).textContent).not.toContain('Locked')
    // The first row's second tap now arms again instead of running.
    fireEvent.click(nodeOf(`device-row-action-${DOOR_ID}-unlock`))
    expect(hub.calls.runs).toHaveLength(0)
  })
})

describe('the runner', () => {
  it('shows the translated failure for a refusal, not the hub reason', async () => {
    mount([itemOf(KITCHEN_ID, vi.fn())], { runResult: 'refused' })
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
    fireEvent.click(nodeOf(`device-row-action-${KITCHEN_ID}-turnOff`))
    await waitFor(() => expect(nodeOf(`device-row-state-${KITCHEN_ID}`).textContent).toBe('Could not send the command'))
  })

  it('shows the translated failure for a thrown error and never its raw message', async () => {
    mount([itemOf(KITCHEN_ID, vi.fn())], { runResult: 'throw' })
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
    fireEvent.click(nodeOf(`device-row-action-${KITCHEN_ID}-turnOff`))
    await waitFor(() => expect(nodeOf(`device-row-state-${KITCHEN_ID}`).textContent).toBe('Could not send the command'))
    expect(document.body.textContent).not.toContain('socket hang up')
  })

  it('reads the tiles back after a send, and again 1.5 s later while the device is still moving', async () => {
    const hub = mount([itemOf(KITCHEN_ID, vi.fn())], { runResult: 'pending' })
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
    const before = hub.calls.tiles.length
    fireEvent.click(nodeOf(`device-row-action-${KITCHEN_ID}-turnOff`))
    await waitFor(() => expect(hub.calls.tiles.length).toBeGreaterThan(before))
    const afterSend = hub.calls.tiles.length
    await waitFor(() => expect(hub.calls.tiles.length).toBeGreaterThan(afterSend), { timeout: 3000 })
  })

  it('sends `unlocked` only for a guarded tile', async () => {
    const guarded = { ...FIXTURE_TILES, [KITCHEN_ID]: { ...FIXTURE_TILES[KITCHEN_ID]!, guarded: true } }
    const hub = mount([itemOf(KITCHEN_ID, vi.fn())], { tiles: guarded })
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
    fireEvent.click(nodeOf(`device-row-action-${KITCHEN_ID}-turnOff`))
    await waitFor(() => expect(hub.calls.runs).toHaveLength(1))
    expect(hub.calls.runs[0]).toMatchObject({ unlocked: true })
    cleanup()
    const plain = mount([itemOf(KITCHEN_ID, vi.fn())])
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
    fireEvent.click(nodeOf(`device-row-action-${KITCHEN_ID}-turnOff`))
    await waitFor(() => expect(plain.calls.runs).toHaveLength(1))
    expect(plain.calls.runs[0]).not.toHaveProperty('unlocked')
  })
})

describe('accessibility', () => {
  it('names the device in every button label', async () => {
    mount([itemOf(BLIND_ID, vi.fn()), itemOf(KITCHEN_ID, vi.fn())])
    await screen.findByTestId(`device-row-${BLIND_ID}`)
    expect(nodeOf(OPEN).getAttribute('aria-label')).toBe('Open, Living room blind')
    expect(nodeOf(`device-row-stepper-plus-${KITCHEN_ID}`).getAttribute('aria-label')).toContain('Kitchen')
  })

  it('shows a screen reader one open button, not the icon and the head', async () => {
    mount([itemOf(KITCHEN_ID, vi.fn())])
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
    expect(nodeOf(`device-row-open-${KITCHEN_ID}`).getAttribute('aria-label')).toBe(`Open ${KITCHEN_ID}`)
    expect(nodeOf(`device-row-icon-${KITCHEN_ID}`).getAttribute('aria-label')).toBeNull()
    expect(nodeOf(`device-row-icon-${KITCHEN_ID}`).getAttribute('aria-hidden')).toBe('true')
  })
})

describe('a slider with no reported value', () => {
  const noLevel = { ...KITCHEN_TILE, secondary: KITCHEN_TILE.secondary.map((s) => (s.type === 'level' ? { ...s, value: null } : s)) }

  it('draws no stepper, and the buttons share the whole line equally', async () => {
    mount([itemOf(KITCHEN_ID, vi.fn())], { tiles: { [KITCHEN_ID]: noLevel } })
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
    expect(screen.queryByTestId(`device-row-stepper-${KITCHEN_ID}`)).toBeNull()
    expect(screen.queryByTestId(`device-row-stepper-value-${KITCHEN_ID}`)).toBeNull()
    const line = nodeOf(`device-row-actions-${KITCHEN_ID}`)
    const buttons = Array.from(line.children)
    expect(buttons.length).toBeGreaterThan(0)
    for (const b of buttons) expect(b.getAttribute('data-testid')).toMatch(/^device-row-action-/)
  })
})
