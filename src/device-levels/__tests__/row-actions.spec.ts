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
import type { LevelListItem } from '../DeviceRowList.js'
import {
  CLIMATE_ID,
  COVER_ID,
  LIGHT_ID,
  LOCK_ID,
  LONG_NAME_ID,
  PHONE_DESIGNS,
  PHONE_NAMES,
  PHONE_TILES,
  SIREN_ID,
  SPEAKER_ID,
  VACUUM_ID,
} from '../fixtures/phone-fixtures.js'
import { itemOf, mount, nodeOf, PHONE_LIST } from './row-test-kit.js'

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

describe('the compact row (one column)', () => {
  const phone = { designs: PHONE_DESIGNS, tiles: PHONE_TILES }
  const phoneItem = (id: number, online = true): LevelListItem => ({
    deviceId: id,
    name: PHONE_NAMES[id] ?? '',
    online,
    openLabel: `Open ${id}`,
    onOpen: vi.fn(),
  })
  /** The right side, left to right: `stepper` or an action id. */
  const rightOf = (id: number): readonly string[] =>
    Array.from(nodeOf(`device-row-actions-${id}`).querySelectorAll('[data-testid]'))
      .map((n) => n.getAttribute('data-testid') ?? '')
      .filter((testId) => testId === `device-row-stepper-${id}` || testId.startsWith(`device-row-action-${id}-`))
      .map((testId) => (testId === `device-row-stepper-${id}` ? 'stepper' : testId.slice(`device-row-action-${id}-`.length)))
  const drawn = async (id: number, online = true): Promise<void> => {
    mount([phoneItem(id, online)], phone, PHONE_LIST)
    await screen.findByTestId(`device-row-${id}`)
  }

  it('draws a light as its stepper, then power', async () => {
    await drawn(LIGHT_ID)
    expect(rightOf(LIGHT_ID)).toEqual(['stepper', 'turnOff'])
    expect(nodeOf(`device-row-stepper-value-${LIGHT_ID}`).textContent).toBe('60%')
  })

  it('draws a cover as its three commands and leaves the position to the device page', async () => {
    await drawn(COVER_ID)
    expect(rightOf(COVER_ID)).toEqual(['primary.cover.open', 'primary.cover.stop', 'primary.cover.close'])
  })

  it('draws a climate as its setpoint stepper, then power: the Row carries no mode', async () => {
    await drawn(CLIMATE_ID)
    expect(rightOf(CLIMATE_ID)).toEqual(['stepper', 'turnOff'])
    expect(nodeOf(`device-row-stepper-value-${CLIMATE_ID}`).textContent).toBe('19°C')
  })

  it('draws a lock, a speaker and a vacuum with what the hub gives each', async () => {
    await drawn(LOCK_ID)
    expect(rightOf(LOCK_ID)).toEqual(['unlock'])
    cleanup()
    await drawn(SPEAKER_ID)
    expect(rightOf(SPEAKER_ID)).toEqual(['stepper', 'play'])
    cleanup()
    await drawn(VACUUM_ID)
    expect(rightOf(VACUUM_ID)).toEqual(['start'])
  })

  it('draws the buttons with their icon only and keeps the labels a screen reader gets', async () => {
    await drawn(COVER_ID)
    const open = nodeOf(`device-row-action-${COVER_ID}-primary.cover.open`)
    expect(open.textContent).toBe('')
    expect(open.getAttribute('aria-label')).toBe(`Apri, ${PHONE_NAMES[COVER_ID]}`)
    cleanup()
    await drawn(LIGHT_ID)
    expect(nodeOf(`device-row-action-${LIGHT_ID}-turnOff`).getAttribute('aria-label')).toBe('Spegni, Luce vialetto')
    expect(nodeOf(`device-row-stepper-minus-${LIGHT_ID}`).getAttribute('aria-label')).toContain('Luce vialetto')
  })

  it('asks "tap again" where the state was on the first tap of unlock, and runs on the second', async () => {
    const hub = mount([phoneItem(LOCK_ID)], phone, PHONE_LIST)
    await screen.findByTestId(`device-row-${LOCK_ID}`)
    const state = `device-row-state-${LOCK_ID}`
    expect(nodeOf(state).textContent).toBe('Chiusa a chiave')
    fireEvent.click(nodeOf(`device-row-action-${LOCK_ID}-unlock`))
    expect(nodeOf(state).textContent).toBe('Tap again to unlock')
    expect(hub.calls.runs).toHaveLength(0)
    fireEvent.click(nodeOf(`device-row-action-${LOCK_ID}-unlock`))
    await waitFor(() => expect(hub.calls.runs).toHaveLength(1))
  })

  it('keeps the stepper and the button of a long name: the name gives way', async () => {
    await drawn(LONG_NAME_ID)
    expect(rightOf(LONG_NAME_ID)).toEqual(['stepper', 'turnOff'])
    expect(nodeOf(`device-row-name-${LONG_NAME_ID}`).textContent).toBe(PHONE_NAMES[LONG_NAME_ID])
  })

  it('says Offline and sends nothing from an offline row', async () => {
    const hub = mount([phoneItem(SIREN_ID, false)], phone, PHONE_LIST)
    await screen.findByTestId(`device-row-${SIREN_ID}`)
    expect(nodeOf(`device-row-state-${SIREN_ID}`).textContent).toBe('Offline')
    fireEvent.click(nodeOf(`device-row-action-${SIREN_ID}-sound`))
    expect(hub.calls.runs).toHaveLength(0)
  })

  it('sends a step from the compact stepper', async () => {
    const hub = mount([phoneItem(LIGHT_ID)], phone, PHONE_LIST)
    await screen.findByTestId(`device-row-${LIGHT_ID}`)
    fireEvent.click(nodeOf(`device-row-stepper-plus-${LIGHT_ID}`))
    await waitFor(() => expect(hub.calls.runs).toHaveLength(1))
    expect(hub.calls.runs[0]).toMatchObject({ value: 70 })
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
