/**
 * @vitest-environment jsdom
 *
 * Whose design a row draws (planning#1420 review). A design is held with the device it was read for: a row whose tile
 * now names another device draws nothing of it, asks for its own, and falls to the present row when that read fails.
 * A designs read that fails outright after a stand-in appeared takes nothing from the rows that had their design.
 */
import { fireEvent, cleanup, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DeviceTile } from '@dominevo/types/client'

import '../../app/i18n.js'
import { BLIND_ID, FIXTURE_TILES, KITCHEN_ID } from '../fixtures/row-fixtures.js'
import { itemOf, mount, nodeOf } from './row-test-kit.js'

vi.stubGlobal('__DEV__', true)
vi.mock('../level-retry.js', () => ({ LEVEL_RETRY: { retry: 1, retryDelay: () => 1 } }))
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

afterEach(() => cleanup())

const GROUP_ID = 300
const KITCHEN = FIXTURE_TILES[KITCHEN_ID]!
const BLIND = FIXTURE_TILES[BLIND_ID]!

function carriesChoice(input: unknown): boolean {
  return typeof input === 'object' && input !== null && 'choiceFrom' in input
}

function asksFor(input: unknown, device: number): boolean {
  return typeof input === 'object' && input !== null && 'deviceIds' in input && Array.isArray(input.deviceIds) && input.deviceIds.includes(device)
}

/** The hub's tiles, changed by a test between two reads. */
function tilesWith(group: DeviceTile): Record<number, DeviceTile> {
  return { ...FIXTURE_TILES, [GROUP_ID]: group }
}

describe('a stand-in that moves to another child', () => {
  it('asks the design of the new child and draws nothing of the old one while it waits', async () => {
    const tiles = tilesWith({ ...KITCHEN, name: 'Group', choiceFrom: GROUP_ID })
    const hub = mount([itemOf(GROUP_ID, vi.fn())], { tiles, designsFor: (input) => (asksFor(input, BLIND_ID) ? 'hang' : 'ok') })
    await screen.findByTestId(`device-row-${GROUP_ID}`)
    tiles[GROUP_ID] = { ...BLIND, name: 'Group', choiceFrom: GROUP_ID }
    fireEvent.click(nodeOf(`device-row-action-${GROUP_ID}-turnOff`))
    await waitFor(() =>
      expect(hub.calls.designInputs).toContainEqual(
        expect.objectContaining({ deviceIds: [BLIND_ID], choiceFrom: { [String(BLIND_ID)]: GROUP_ID } }),
      ),
    )
    await waitFor(() => expect(screen.getByTestId(`device-row-pending-${GROUP_ID}`)).toBeTruthy())
    expect(screen.queryByTestId(`device-row-${GROUP_ID}`)).toBeNull()
    expect(screen.queryByTestId(`device-row-action-${GROUP_ID}-turnOff`)).toBeNull()
  })

  it('falls to the present row when the design of the new child cannot be read', async () => {
    const tiles = tilesWith({ ...KITCHEN, name: 'Group', choiceFrom: GROUP_ID })
    mount([itemOf(GROUP_ID, vi.fn())], { tiles, designsFor: (input) => (asksFor(input, BLIND_ID) ? 'reject' : 'ok') })
    await screen.findByTestId(`device-row-${GROUP_ID}`)
    tiles[GROUP_ID] = { ...BLIND, name: 'Group', choiceFrom: GROUP_ID }
    fireEvent.click(nodeOf(`device-row-action-${GROUP_ID}-turnOff`))
    expect(await screen.findByTestId(`fallback-${GROUP_ID}`)).toBeTruthy()
    expect(screen.queryByTestId(`device-row-${GROUP_ID}`)).toBeNull()
    expect(screen.queryByTestId(`device-row-pending-${GROUP_ID}`)).toBeNull()
  })
})

describe('a designs read that fails outright once a stand-in appeared', () => {
  it('leaves the rows that had their design as they were, and the stand-in on its present row', async () => {
    // Not a stand-in yet: the group is asked for itself, has no design, and draws its present row.
    const tiles = tilesWith({ ...BLIND, name: 'Group' })
    const hub = mount([itemOf(KITCHEN_ID, vi.fn()), itemOf(GROUP_ID, vi.fn())], {
      tiles,
      designsFor: (input) => (carriesChoice(input) ? 'reject' : 'ok'),
    })
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
    await screen.findByTestId(`fallback-${GROUP_ID}`)
    tiles[GROUP_ID] = { ...BLIND, name: 'Group', choiceFrom: GROUP_ID }
    fireEvent.click(nodeOf(`device-row-action-${KITCHEN_ID}-turnOff`))
    // One call asks both rows and carries the choice: all of that read fails.
    await waitFor(() => expect(hub.calls.designInputs.filter(carriesChoice).length).toBeGreaterThan(1))
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(screen.getByTestId(`device-row-${KITCHEN_ID}`)).toBeTruthy()
    expect(screen.queryByTestId(`fallback-${KITCHEN_ID}`)).toBeNull()
    expect(screen.getByTestId(`fallback-${GROUP_ID}`)).toBeTruthy()
  })
})
