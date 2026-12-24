/**
 * @vitest-environment jsdom
 *
 * A media player's row (planning#1539): the volume (stepper and mute) and the remote are always in it, then play or
 * pause, then previous and next, each only while there is room; the same with the unit order of today's hub and with
 * the coming one. The remote is offered only where the host may open it, and opens in place.
 */
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import '../../app/i18n.js'
import {
  M_OFF_ID,
  M_PLAIN_ID,
  M_REMOTE_ID,
  M_UNKNOWN_BARE_ID,
  M_UNKNOWN_ID,
  mediaUnits,
  mediaUnitsKept,
  MUTE_ONCE,
  mutePart,
  PAUSE,
  PLAY,
  UNIT_DESIGNS,
  UNIT_NAMES,
  UNIT_TILES,
} from '../fixtures/unit-fixtures.js'
import type { RemoteTarget } from '../row-types.js'
import { itemOf, mount, nodeOf, PHONE_LIST, rightOf, WIDE_LIST, type Mounted } from './row-test-kit.js'

vi.stubGlobal('__DEV__', true)
vi.mock('../level-retry.js', () => ({ LEVEL_RETRY: { retry: 1, retryDelay: () => 1 } }))
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

afterEach(cleanup)

/** The list of a 320 pt phone. */
const NARROW_LIST = 288
type Tile = NonNullable<(typeof UNIT_TILES)[number]>
type Units = NonNullable<Tile['rowActions']>

interface Drawn {
  readonly hub: Mounted
  readonly onOpenRemote: ReturnType<typeof vi.fn<(target: RemoteTarget) => void>>
}

async function draw(id: number, width: number, change: Partial<Tile> = {}, allowed = true, online = true): Promise<Drawn> {
  const onOpenRemote = vi.fn<(target: RemoteTarget) => void>()
  const item = { ...itemOf(id, vi.fn(), online), name: UNIT_NAMES[id] ?? '' }
  const tiles = { [id]: { ...UNIT_TILES[id]!, ...change } }
  const hub = mount([item], { designs: UNIT_DESIGNS, tiles }, width, allowed ? onOpenRemote : undefined)
  await screen.findByTestId(`device-row-${id}`)
  return { hub, onOpenRemote }
}

const HUBS: readonly (readonly [string, Units])[] = [
  ['the volume unit last', mediaUnits([PAUSE], 35, 'last')],
  ['the volume unit first', mediaUnits([PAUSE], 35, 'first')],
  ['the volume parts kept, each its own unit', mediaUnitsKept([PAUSE], 35)],
]

describe.each(HUBS)('a hub that sends %s', (_name, rowActions) => {
  it('phone, with a remote: volume, mute and remote, whatever the width', async () => {
    for (const width of [PHONE_LIST, NARROW_LIST]) {
      await draw(M_REMOTE_ID, width, { rowActions })
      expect(rightOf(M_REMOTE_ID)).toEqual(['stepper', 'volume.mute', 'remote'])
      cleanup()
    }
  })

  it('phone, without a remote: volume and mute, then pause where the name keeps its room', async () => {
    await draw(M_PLAIN_ID, PHONE_LIST, { rowActions })
    expect(rightOf(M_PLAIN_ID)).toEqual(['stepper', 'volume.mute', 'pause'])
    cleanup()
    await draw(M_PLAIN_ID, NARROW_LIST, { rowActions })
    expect(rightOf(M_PLAIN_ID)).toEqual(['stepper', 'volume.mute'])
  })

  it('two columns: everything that fits, previous and next together', async () => {
    await draw(M_REMOTE_ID, WIDE_LIST, { rowActions })
    expect(rightOf(M_REMOTE_ID)).toEqual(['stepper', 'volume.mute', 'remote', 'pause', 'playback.previous', 'playback.next'])
    cleanup()
    await draw(M_REMOTE_ID, 620, { rowActions })
    expect(rightOf(M_REMOTE_ID)).toEqual(['stepper', 'volume.mute', 'remote', 'pause'])
    cleanup()
    await draw(M_REMOTE_ID, 480, { rowActions })
    expect(rightOf(M_REMOTE_ID)).toEqual(['stepper', 'volume.mute', 'remote'])
  })
})

describe('the remote', () => {
  it('opens in place for the device of the row, and sends nothing', async () => {
    const { hub, onOpenRemote } = await draw(M_REMOTE_ID, PHONE_LIST)
    const button = nodeOf(`device-row-action-${M_REMOTE_ID}-remote`)
    expect(button.getAttribute('aria-label')).toContain('Remote')
    fireEvent.click(button)
    expect(onOpenRemote).toHaveBeenCalledWith({ deviceId: M_REMOTE_ID, name: UNIT_NAMES[M_REMOTE_ID] })
    expect(hub.calls.runs).toHaveLength(0)
    expect(hub.calls.controls).toHaveLength(0)
  })

  it('of a row that stands in for a container is the child\'s', async () => {
    const child = M_PLAIN_ID
    const { onOpenRemote } = await draw(M_REMOTE_ID, PHONE_LIST, { ref: { kind: 'device', deviceId: child }, choiceFrom: M_REMOTE_ID })
    fireEvent.click(nodeOf(`device-row-action-${M_REMOTE_ID}-remote`))
    expect(onOpenRemote).toHaveBeenCalledWith({ deviceId: child, name: UNIT_NAMES[M_REMOTE_ID] })
  })

  it('is absent for a person who may not open it; its place goes to pause', async () => {
    await draw(M_REMOTE_ID, PHONE_LIST, {}, false)
    expect(rightOf(M_REMOTE_ID)).toEqual(['stepper', 'volume.mute', 'pause'])
  })

  it('is there while the player is off, and disabled while it is offline', async () => {
    await draw(M_OFF_ID, PHONE_LIST)
    // Off reports no volume: no stepper is made up, and the room goes to power.
    expect(rightOf(M_OFF_ID)).toEqual(['volume.mute', 'remote', 'turnOn'])
    expect(nodeOf(`device-row-action-${M_OFF_ID}-remote`).getAttribute('aria-disabled')).not.toBe('true')
    cleanup()
    const { onOpenRemote } = await draw(M_REMOTE_ID, PHONE_LIST, { state: 'offline', primary: null, rowActions: undefined, secondary: [] }, true, false)
    const button = nodeOf(`device-row-action-${M_REMOTE_ID}-remote`)
    expect(button.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(button)
    expect(onOpenRemote).not.toHaveBeenCalled()
  })

  it('is in the row of a hub that sends no units, beside what its design draws', async () => {
    await draw(M_REMOTE_ID, PHONE_LIST, { rowActions: undefined })
    expect(rightOf(M_REMOTE_ID)).toEqual(['stepper', 'remote', 'pause'])
  })
})

describe('the volume', () => {
  it('sends a step from the hub\'s stepper and the mute as its own control', async () => {
    const { hub } = await draw(M_REMOTE_ID, PHONE_LIST)
    expect(nodeOf(`device-row-stepper-value-${M_REMOTE_ID}`).textContent).toBe('35%')
    fireEvent.click(nodeOf(`device-row-stepper-plus-${M_REMOTE_ID}`))
    await waitFor(() => expect(hub.calls.runs).toHaveLength(1))
    expect(hub.calls.runs[0]).toMatchObject({ action: 'setLevel', value: 45 })
    await waitFor(() => expect(nodeOf(`device-row-action-${M_REMOTE_ID}-volume.mute`).getAttribute('aria-disabled')).not.toBe('true'))
    fireEvent.click(nodeOf(`device-row-action-${M_REMOTE_ID}-volume.mute`))
    await waitFor(() => expect(hub.calls.controls).toHaveLength(1))
    expect(hub.calls.controls[0]).toMatchObject({ controlId: 'volume.mute', value: 'on' })
  })

  it('unmutes a muted player', async () => {
    const { hub } = await draw(M_REMOTE_ID, PHONE_LIST, { rowActions: [{ id: 'volume.mute', parts: [mutePart(true)] }] })
    fireEvent.click(nodeOf(`device-row-action-${M_REMOTE_ID}-volume.mute`))
    await waitFor(() => expect(hub.calls.controls).toHaveLength(1))
    expect(hub.calls.controls[0]).toMatchObject({ controlId: 'volume.mute', value: 'off' })
  })
})

describe('a player whose state is unknown', () => {
  const PAIR = [PLAY, PAUSE]
  const unselected = (id: number): void => {
    for (const command of rightOf(id).filter((c) => c !== 'stepper')) {
      expect(nodeOf(`device-row-action-${id}-${command}`).getAttribute('aria-selected')).not.toBe('true')
    }
    expect(nodeOf(`device-row-state-${id}`).textContent).toBe('Stato sconosciuto')
  }

  it.each([
    ['the volume unit first', mediaUnits(PAIR, 35, 'first')],
    ['the volume unit last', mediaUnits(PAIR, 35, 'last')],
    ['the volume parts kept', mediaUnitsKept(PAIR, 35)],
  ] as const)('keeps volume, mute and remote, then play and pause together where they fit (%s)', async (_name, rowActions) => {
    for (const width of [PHONE_LIST, NARROW_LIST]) {
      await draw(M_UNKNOWN_ID, width, { rowActions })
      expect(rightOf(M_UNKNOWN_ID)).toEqual(['stepper', 'volume.mute', 'remote'])
      expect(nodeOf(`device-row-stepper-value-${M_UNKNOWN_ID}`).textContent).toBe('35%')
      unselected(M_UNKNOWN_ID)
      cleanup()
    }
    await draw(M_UNKNOWN_ID, WIDE_LIST, { rowActions })
    expect(rightOf(M_UNKNOWN_ID)).toEqual(['stepper', 'volume.mute', 'remote', 'play', 'pause'])
    unselected(M_UNKNOWN_ID)
    cleanup()
    // Room for one more button, not for two: the pair is never halved.
    await draw(M_UNKNOWN_ID, 620, { rowActions })
    expect(rightOf(M_UNKNOWN_ID)).toEqual(['stepper', 'volume.mute', 'remote'])
  })

  it.each([PHONE_LIST, WIDE_LIST])('sends a momentary mute as it is, without an operand (list %s wide)', async (width) => {
    const [volume, ...rest] = mediaUnits(PAIR, 35, 'first')
    const { hub } = await draw(M_UNKNOWN_ID, width, { rowActions: [{ ...volume!, parts: [volume!.parts[0]!, MUTE_ONCE] }, ...rest] })
    expect(rightOf(M_UNKNOWN_ID).slice(0, 3)).toEqual(['stepper', 'volume.mute', 'remote'])
    unselected(M_UNKNOWN_ID)
    fireEvent.click(nodeOf(`device-row-action-${M_UNKNOWN_ID}-volume.mute`))
    await waitFor(() => expect(hub.calls.controls).toHaveLength(1))
    expect(hub.calls.controls[0]).toMatchObject({ controlId: 'volume.mute' })
    expect(hub.calls.controls[0]).not.toHaveProperty('value')
  })

  it('steps the volume from the value the hub reports, and makes none up', async () => {
    const { hub } = await draw(M_UNKNOWN_ID, PHONE_LIST)
    fireEvent.click(nodeOf(`device-row-stepper-plus-${M_UNKNOWN_ID}`))
    await waitFor(() => expect(hub.calls.runs).toHaveLength(1))
    expect(hub.calls.runs[0]).toMatchObject({ action: 'setLevel', value: 45 })
    cleanup()
    await draw(M_UNKNOWN_ID, PHONE_LIST, { rowActions: mediaUnits(PAIR, null, 'first') })
    expect(rightOf(M_UNKNOWN_ID)).toEqual(['volume.mute', 'remote', 'play', 'pause'])
  })

  it.each([PHONE_LIST, NARROW_LIST, WIDE_LIST])('has remote, play and pause when the hub sends no volume (list %s wide)', async (width) => {
    await draw(M_UNKNOWN_BARE_ID, width)
    expect(rightOf(M_UNKNOWN_BARE_ID)).toEqual(['remote', 'play', 'pause'])
    unselected(M_UNKNOWN_BARE_ID)
  })
})
