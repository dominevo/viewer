/**
 * @vitest-environment jsdom
 *
 * A tile that stands in for a container (planning#1420) hands `choiceFrom` back on the design read and on every
 * command, a tile without it sends what it always sent (no key), and a `stale` refusal reads the row again and sends
 * nothing more. Fixtures: 300 is a container whose tile is the Kitchen light's (201), 301 one whose tile is the blind's.
 */
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DeviceTile } from '@dominevo/types/client'

import '../../app/i18n.js'
import { BLIND_ID, FIXTURE_TILES, KITCHEN_ID } from '../fixtures/row-fixtures.js'
import { choiceMapOf, designRounds, standInOf, standInsOf, type StandIn } from '../stand-in.js'
import { itemOf, mount, nodeOf } from './row-test-kit.js'

vi.stubGlobal('__DEV__', true)
vi.mock('../level-retry.js', () => ({ LEVEL_RETRY: { retry: 1, retryDelay: () => 1 } }))
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

afterEach(() => cleanup())

const GROUP_ID = 300
const BLIND_GROUP_ID = 301
const KITCHEN = FIXTURE_TILES[KITCHEN_ID]!
const BLIND = FIXTURE_TILES[BLIND_ID]!
const TILES: Readonly<Record<number, DeviceTile>> = {
  ...FIXTURE_TILES,
  [GROUP_ID]: { ...KITCHEN, name: 'Group', choiceFrom: GROUP_ID },
  [BLIND_GROUP_ID]: { ...BLIND, name: 'Blind group', choiceFrom: BLIND_GROUP_ID },
}

function inputsOf(calls: readonly unknown[]): readonly Record<string, unknown>[] {
  return calls.filter((c): c is Record<string, unknown> => typeof c === 'object' && c !== null)
}

describe('the stand-in of a tile', () => {
  it('is the child a container tile was drawn from, and nothing for a tile of its own device', () => {
    expect(standInOf(GROUP_ID, TILES[GROUP_ID]!)).toEqual({ device: KITCHEN_ID, choiceFrom: GROUP_ID })
    expect(standInOf(KITCHEN_ID, KITCHEN)).toBeNull()
    expect(standInsOf(undefined).size).toBe(0)
  })

  it('never asks one device twice in a call, and keeps the picks in order without a stand-in', () => {
    const standIns = new Map<number, StandIn>([[GROUP_ID, { device: KITCHEN_ID, choiceFrom: GROUP_ID }]])
    const rounds = designRounds([KITCHEN_ID, GROUP_ID, BLIND_ID], standIns, 32)
    expect(rounds.map((r) => r.map((a) => a.device))).toEqual([[KITCHEN_ID, BLIND_ID], [KITCHEN_ID]])
    expect(choiceMapOf(rounds[0]!)).toBeUndefined()
    expect(choiceMapOf(rounds[1]!)).toEqual({ [String(KITCHEN_ID)]: GROUP_ID })
    expect(designRounds([1, 2, 3], new Map(), 2).map((r) => r.map((a) => a.pick))).toEqual([[1, 2], [3]])
  })
})

describe('a row whose tile stands in for a container', () => {
  it('reads the design of the child with the choice of the container', async () => {
    const hub = mount([itemOf(GROUP_ID, vi.fn())], { tiles: TILES })
    await screen.findByTestId(`device-row-${GROUP_ID}`)
    const asked = inputsOf(hub.calls.designInputs).find((i) => i.choiceFrom !== undefined)
    expect(asked).toMatchObject({ deviceIds: [KITCHEN_ID], choiceFrom: { [String(KITCHEN_ID)]: GROUP_ID } })
  })

  it('hands choiceFrom back on run', async () => {
    const hub = mount([itemOf(GROUP_ID, vi.fn())], { tiles: TILES })
    await screen.findByTestId(`device-row-${GROUP_ID}`)
    fireEvent.click(nodeOf(`device-row-action-${GROUP_ID}-turnOff`))
    await waitFor(() => expect(hub.calls.runs).toHaveLength(1))
    expect(hub.calls.runs[0]).toMatchObject({ deviceId: KITCHEN_ID, action: 'turnOff', choiceFrom: GROUP_ID })
  })

  it('hands choiceFrom back on runControl, addressed to the child the design was read for', async () => {
    const hub = mount([itemOf(BLIND_GROUP_ID, vi.fn())], { tiles: TILES })
    await screen.findByTestId(`device-row-${BLIND_GROUP_ID}`)
    fireEvent.click(nodeOf(`device-row-action-${BLIND_GROUP_ID}-primary.cover.stop`))
    await waitFor(() => expect(hub.calls.controls).toHaveLength(1))
    expect(hub.calls.controls[0]).toMatchObject({ deviceId: BLIND_ID, controlId: 'cover.stop', choiceFrom: BLIND_GROUP_ID })
  })

  it('reads the container and its child in separate calls when both are listed', async () => {
    const hub = mount([itemOf(KITCHEN_ID, vi.fn()), itemOf(GROUP_ID, vi.fn())], { tiles: TILES })
    await screen.findByTestId(`device-row-${GROUP_ID}`)
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
    for (const ids of hub.calls.designs) expect(new Set(ids).size).toBe(ids.length)
    const plain = inputsOf(hub.calls.designInputs).filter((i) => i.choiceFrom === undefined)
    expect(plain.length).toBeGreaterThan(0)
  })
})

describe('a row of its own device', () => {
  it('sends no choiceFrom key on the design read, run or runControl', async () => {
    const hub = mount([itemOf(KITCHEN_ID, vi.fn()), itemOf(BLIND_ID, vi.fn())])
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
    fireEvent.click(nodeOf(`device-row-action-${KITCHEN_ID}-turnOff`))
    fireEvent.click(nodeOf(`device-row-action-${BLIND_ID}-primary.cover.stop`))
    await waitFor(() => expect(hub.calls.runs.length + hub.calls.controls.length).toBe(2))
    for (const input of inputsOf([...hub.calls.designInputs, ...hub.calls.runs, ...hub.calls.controls])) {
      expect(Object.keys(input)).not.toContain('choiceFrom')
    }
    expect(hub.calls.controls[0]).toMatchObject({ deviceId: BLIND_ID })
  })
})

describe('a stale refusal', () => {
  it('reads the designs and the tiles again and sends nothing more', async () => {
    const hub = mount([itemOf(GROUP_ID, vi.fn())], { tiles: TILES, runResult: 'refused' })
    await screen.findByTestId(`device-row-${GROUP_ID}`)
    const designsBefore = hub.calls.designs.length
    const tilesBefore = hub.calls.tiles.length
    fireEvent.click(nodeOf(`device-row-action-${GROUP_ID}-turnOff`))
    await waitFor(() => expect(hub.calls.designs.length).toBeGreaterThan(designsBefore))
    await waitFor(() => expect(hub.calls.tiles.length).toBeGreaterThan(tilesBefore))
    expect(hub.calls.runs).toHaveLength(1)
    expect(hub.calls.controls).toHaveLength(0)
  })

  it('does not read the designs again for a refusal that is not stale', async () => {
    const hub = mount([itemOf(KITCHEN_ID, vi.fn())], { runResult: 'denied' })
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
    const designsBefore = hub.calls.designs.length
    const tilesBefore = hub.calls.tiles.length
    fireEvent.click(nodeOf(`device-row-action-${KITCHEN_ID}-turnOff`))
    await waitFor(() => expect(hub.calls.tiles.length).toBeGreaterThan(tilesBefore))
    expect(hub.calls.designs.length).toBe(designsBefore)
  })
})
