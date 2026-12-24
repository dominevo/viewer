/**
 * @vitest-environment jsdom
 *
 * A commanded device whose state is not known takes the Row with the hub's own commands for it, none of them drawn as
 * the state (planning#1540; before it kept the present row, planning#1465). The present row stays only where the hub
 * sends no command. A jammed lock follows once the hub sends lock or unlock for it. An offline device is unchanged.
 */
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import '../../app/i18n.js'
import { DOOR_ID, FIXTURE_DESIGNS, FIXTURE_TILES } from '../fixtures/row-fixtures.js'
import {
  JAMMED_ID,
  JAMMED_UNITS_NOW,
  U_ALARM_ID,
  U_CLIMATE_ID,
  U_LIGHT_ID,
  U_LOCK_ID,
  U_SIREN_ID,
  UNIT_DESIGNS,
  UNIT_TILES,
} from '../fixtures/unit-fixtures.js'
import { itemOf, mount, nodeOf, PHONE_LIST, rightOf, WIDE_LIST } from './row-test-kit.js'

vi.stubGlobal('__DEV__', true)
vi.mock('../level-retry.js', () => ({ LEVEL_RETRY: { retry: 1, retryDelay: () => 1 } }))
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

afterEach(cleanup)

const UNITS = { designs: UNIT_DESIGNS, tiles: UNIT_TILES }

describe('a device with no known state, whose commands the hub sends', () => {
  const pairs = [
    ['light', U_LIGHT_ID, ['turnOn', 'turnOff']],
    ['siren', U_SIREN_ID, ['sound', 'silence']],
    ['climate', U_CLIMATE_ID, ['turnOn', 'turnOff']],
    ['lock', U_LOCK_ID, ['lock', 'unlock']],
    // An alarm has four directions: none is cut, disarm least of all.
    ['alarm', U_ALARM_ID, ['armAway', 'armHome', 'armNight', 'disarm']],
  ] as const

  describe.each([PHONE_LIST, WIDE_LIST])('in a list %s wide', (width) => {
    it.each(pairs)('takes the Row for a %s: the commands alone, none selected, and the hub\'s words', async (_kind, id, commands) => {
      mount([itemOf(id, vi.fn())], UNITS, width)
      await screen.findByTestId(`device-row-${id}`)
      expect(screen.queryByTestId(`fallback-${id}`)).toBeNull()
      expect(rightOf(id)).toEqual(commands)
      expect(nodeOf(`device-row-state-${id}`).textContent).toBe('Stato sconosciuto')
      for (const command of commands) {
        const button = nodeOf(`device-row-action-${id}-${command}`)
        expect(button.getAttribute('aria-selected')).not.toBe('true')
        expect(button.getAttribute('aria-disabled')).not.toBe('true')
      }
    })
  })

  it('runs a command of the pair as the hub names it', async () => {
    const hub = mount([itemOf(U_LIGHT_ID, vi.fn())], UNITS, PHONE_LIST)
    fireEvent.click(await screen.findByTestId(`device-row-action-${U_LIGHT_ID}-turnOff`))
    await waitFor(() => expect(hub.calls.runs).toHaveLength(1))
    expect(hub.calls.runs[0]).toMatchObject({ deviceId: U_LIGHT_ID, action: 'turnOff' })
  })

  it('asks before unlocking, and locks at the first tap', async () => {
    const hub = mount([itemOf(U_LOCK_ID, vi.fn())], UNITS, PHONE_LIST)
    fireEvent.click(await screen.findByTestId(`device-row-action-${U_LOCK_ID}-unlock`))
    expect(hub.calls.runs).toHaveLength(0)
    expect(nodeOf(`device-row-state-${U_LOCK_ID}`).textContent).toBe('Tap again to unlock')
    fireEvent.click(nodeOf(`device-row-action-${U_LOCK_ID}-unlock`))
    await waitFor(() => expect(hub.calls.runs).toHaveLength(1))
    expect(hub.calls.runs[0]).toMatchObject({ action: 'unlock' })
    cleanup()
    const other = mount([itemOf(U_LOCK_ID, vi.fn())], UNITS, PHONE_LIST)
    fireEvent.click(await screen.findByTestId(`device-row-action-${U_LOCK_ID}-lock`))
    await waitFor(() => expect(other.calls.runs).toHaveLength(1))
  })

  describe('an armed unlock when the state becomes known', () => {
    const settled = (state: string, primary: 'lock' | 'unlock'): (typeof UNIT_TILES)[number] => ({
      ...UNIT_TILES[U_LOCK_ID]!,
      state,
      stateText: { key: 'x', params: {}, text: state },
      primary: { id: primary, label: { key: 'x', params: {}, text: primary }, confirm: primary === 'unlock' ? 'unlock' : null, needsInput: false, local: false },
      rowActions: [],
    })
    const arm = async (next: (typeof UNIT_TILES)[number]): Promise<ReturnType<typeof mount>> => {
      const tiles = { [U_LOCK_ID]: UNIT_TILES[U_LOCK_ID]! }
      const hub = mount([itemOf(U_LOCK_ID, vi.fn())], { ...UNITS, tiles }, PHONE_LIST)
      fireEvent.click(await screen.findByTestId(`device-row-action-${U_LOCK_ID}-unlock`))
      tiles[U_LOCK_ID] = next!
      await hub.refresh()
      return hub
    }

    it('stays armed for the unlock of a locked door', async () => {
      const hub = await arm(settled('locked', 'unlock'))
      await waitFor(() => expect(rightOf(U_LOCK_ID)).toEqual(['unlock']))
      expect(nodeOf(`device-row-state-${U_LOCK_ID}`).textContent).toBe('Tap again to unlock')
      expect(hub.calls.runs).toHaveLength(0)
      fireEvent.click(nodeOf(`device-row-action-${U_LOCK_ID}-unlock`))
      await waitFor(() => expect(hub.calls.runs).toHaveLength(1))
      expect(hub.calls.runs[0]).toMatchObject({ action: 'unlock' })
    })

    it('is armed for nothing else: an unlocked door offers its lock, unarmed', async () => {
      const hub = await arm(settled('unlocked', 'lock'))
      await waitFor(() => expect(rightOf(U_LOCK_ID)).toEqual(['lock']))
      expect(nodeOf(`device-row-state-${U_LOCK_ID}`).textContent).toBe('unlocked')
      expect(hub.calls.runs).toHaveLength(0)
    })
  })

  it('opens the device for a command that needs a code', async () => {
    const tile = UNIT_TILES[U_ALARM_ID]!
    const units = tile.rowActions!.map((u) => ({ ...u, parts: u.parts.map((p) => (p.type === 'action' ? { ...p, needsInput: true } : p)) }))
    const onOpen = vi.fn()
    const hub = mount([itemOf(U_ALARM_ID, onOpen)], { ...UNITS, tiles: { [U_ALARM_ID]: { ...tile, rowActions: units } } }, PHONE_LIST)
    fireEvent.click(await screen.findByTestId(`device-row-action-${U_ALARM_ID}-disarm`))
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(hub.calls.runs).toHaveLength(0)
  })
})

describe('a jammed lock', () => {
  const jammed = UNIT_TILES[JAMMED_ID]!
  const draw = (tile: typeof jammed): void => {
    mount([itemOf(JAMMED_ID, vi.fn())], { ...UNITS, tiles: { [JAMMED_ID]: tile } }, PHONE_LIST)
  }

  it('takes the Row with lock and unlock once the hub sends them', async () => {
    draw(jammed)
    await screen.findByTestId(`device-row-${JAMMED_ID}`)
    expect(rightOf(JAMMED_ID)).toEqual(['lock', 'unlock'])
    expect(nodeOf(`device-row-state-${JAMMED_ID}`).textContent).toBe('Bloccata')
  })

  it('takes them also beside a retry primary, never the retry alone', async () => {
    const retry = { id: 'retry' as const, label: { key: 'x', params: {}, text: 'Riprova' }, confirm: null, needsInput: false, local: false }
    draw({ ...jammed, primary: retry })
    await screen.findByTestId(`device-row-${JAMMED_ID}`)
    expect(rightOf(JAMMED_ID)).toEqual(['lock', 'unlock'])
  })

  it('keeps the present row while the hub sends only a retry', async () => {
    draw({ ...jammed, rowActions: JAMMED_UNITS_NOW })
    await screen.findByTestId(`fallback-${JAMMED_ID}`)
    expect(screen.queryByTestId(`device-row-${JAMMED_ID}`)).toBeNull()
  })
})

const LOCK = FIXTURE_TILES[DOOR_ID]
if (LOCK === undefined) throw new Error('fixture lock missing')
const withState = (state: string, primary = LOCK.primary) => ({ ...LOCK, kind: 'lock' as const, state, primary })

function mountLock(tile: typeof LOCK, online = true): ReturnType<typeof mount> {
  return mount([itemOf(DOOR_ID, () => {}, online)], { designs: FIXTURE_DESIGNS, tiles: { [DOOR_ID]: tile } })
}

describe('a lock whose state is known, or that is offline', () => {
  it('takes the Row once the state is known', async () => {
    mountLock(withState('locked'))
    await screen.findByTestId(`device-row-${DOOR_ID}`)
    expect(screen.queryByTestId(`fallback-${DOOR_ID}`)).toBeNull()
  })

  it('takes the Row, disabled, when offline', async () => {
    const hub = mountLock(withState('offline', null), false)
    await screen.findByTestId(`device-row-${DOOR_ID}`)
    expect(screen.queryByTestId(`fallback-${DOOR_ID}`)).toBeNull()
    expect(screen.getByTestId(`device-row-state-${DOOR_ID}`).textContent).toContain('Offline')
    expect(hub.calls.runs).toHaveLength(0)
  })
})

describe('a kind with no known state and no command from the hub', () => {
  const unknown = (kind: (typeof LOCK)['kind']) => ({ ...LOCK, kind, state: 'unknown', primary: null })

  it.each(['light', 'lock', 'switch', 'valve', 'alarm', 'climate', 'vacuum', 'media'] as const)('keeps the present row for a %s', async (kind) => {
    mountLock(unknown(kind))
    await screen.findByTestId(`fallback-${DOOR_ID}`)
    expect(screen.queryByTestId(`device-row-${DOOR_ID}`)).toBeNull()
  })

  it('keeps it too when the units carry no command of the pair', async () => {
    const [, latch] = UNIT_TILES[U_LOCK_ID]!.rowActions!
    mountLock({ ...unknown('lock'), rowActions: [latch!] })
    await screen.findByTestId(`fallback-${DOOR_ID}`)
  })

  it.each(['sensor-measurement', 'cover'] as const)('takes the Row for a %s, which loses no command', async (kind) => {
    mountLock(unknown(kind))
    await screen.findByTestId(`device-row-${DOOR_ID}`)
    expect(screen.queryByTestId(`fallback-${DOOR_ID}`)).toBeNull()
  })
})
