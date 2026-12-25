/**
 * @vitest-environment jsdom
 *
 * A person's own choice on the wire (planning#1543): which device each entry is keyed by, what a chunk carries, and
 * what a row's commands are sent with. The row keeps what it had while the read under a new choice is on its way.
 */
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DeviceTile, TileChoice } from '@dominevo/types/client'

import '../../app/i18n.js'
import { BLIND_ID, FIXTURE_TILES, KITCHEN_ID } from '../fixtures/row-fixtures.js'
import { itemOf, mount, nodeOf } from './row-test-kit.js'

vi.stubGlobal('__DEV__', true)
vi.mock('../level-retry.js', () => ({ LEVEL_RETRY: { retry: 1, retryDelay: () => 1 } }))
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

afterEach(() => cleanup())

const GROUP_ID = 300
const KITCHEN = FIXTURE_TILES[KITCHEN_ID]!
const POWER = { primaryValue: 'measurement:power' }
const SWITCH = { primaryControl: 'turnOn' }

function choicesOf(input: unknown): unknown {
  return typeof input === 'object' && input !== null && 'choices' in input ? input.choices : 'no key'
}
function idsOf(input: unknown): readonly unknown[] {
  return typeof input === 'object' && input !== null && 'deviceIds' in input && Array.isArray(input.deviceIds) ? input.deviceIds : []
}

const items = (...ids: number[]) => ids.map((id) => itemOf(id, vi.fn()))
const withGroup = (group: DeviceTile = { ...KITCHEN, name: 'Group', choiceFrom: GROUP_ID }) => ({ ...FIXTURE_TILES, [GROUP_ID]: group })

describe('the reads', () => {
  it('a list with no own choice sends no key at all', async () => {
    const hub = mount(items(KITCHEN_ID, BLIND_ID))
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
    expect(hub.calls.tileInputs.map(choicesOf)).toEqual(['no key'])
    expect(hub.calls.designInputs.map(choicesOf)).toEqual(['no key'])
    fireEvent.click(nodeOf(`device-row-action-${KITCHEN_ID}-turnOff`))
    await waitFor(() => expect(hub.calls.runs).toHaveLength(1))
    expect(hub.calls.runs[0]).not.toHaveProperty('choice')
  })

  it('a plain device: the same entry in the tiles and in the designs', async () => {
    const hub = mount(items(KITCHEN_ID, BLIND_ID), {}, undefined, undefined, new Map([[KITCHEN_ID, POWER]]))
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
    const entry = [{ deviceId: KITCHEN_ID, choice: POWER }]
    expect(choicesOf(hub.calls.tileInputs.at(-1))).toEqual(entry)
    expect(choicesOf(hub.calls.designInputs.at(-1))).toEqual(entry)
  })

  it('a container drawn as its child: its choice is keyed by the container in the tiles, by the child in the designs', async () => {
    const hub = mount(items(GROUP_ID), { tiles: withGroup() }, undefined, undefined, new Map([[GROUP_ID, SWITCH]]))
    await screen.findByTestId(`device-row-${GROUP_ID}`)
    expect(choicesOf(hub.calls.tileInputs.at(-1))).toEqual([{ deviceId: GROUP_ID, choice: SWITCH }])
    expect(hub.calls.designInputs.at(-1)).toMatchObject({
      deviceIds: [KITCHEN_ID],
      choiceFrom: { [String(KITCHEN_ID)]: GROUP_ID },
      choices: [{ deviceId: KITCHEN_ID, choice: SWITCH }],
    })
  })

  it('a child listed beside its container: two calls, each with its own row\'s choice', async () => {
    const own = new Map<number, TileChoice>([[GROUP_ID, SWITCH], [KITCHEN_ID, POWER]])
    const hub = mount(items(KITCHEN_ID, GROUP_ID), { tiles: withGroup() }, undefined, undefined, own)
    await screen.findByTestId(`device-row-${GROUP_ID}`)
    const withChild = hub.calls.designInputs.filter((input) => idsOf(input).includes(KITCHEN_ID)).slice(-2)
    expect(withChild.map(choicesOf)).toEqual(
      expect.arrayContaining([[{ deviceId: KITCHEN_ID, choice: POWER }], [{ deviceId: KITCHEN_ID, choice: SWITCH }]]),
    )
  })

  it('a chunk carries only its own devices', async () => {
    const ids = Array.from({ length: 70 }, (_, i) => 1000 + i)
    const tiles = Object.fromEntries(ids.map((id) => [id, { ...KITCHEN, ref: { kind: 'device' as const, deviceId: id }, authority: id }]))
    const hub = mount(items(...ids), { tiles }, undefined, undefined, new Map<number, TileChoice>([[1000, POWER], [1069, SWITCH]]))
    await waitFor(() => expect(hub.calls.designInputs.length).toBeGreaterThanOrEqual(3))
    expect(hub.calls.tileInputs.map(choicesOf)).toEqual([[{ deviceId: 1000, choice: POWER }], [{ deviceId: 1069, choice: SWITCH }]])
    expect(hub.calls.designInputs.slice(0, 3).map(choicesOf)).toEqual([[{ deviceId: 1000, choice: POWER }], 'no key', [{ deviceId: 1069, choice: SWITCH }]])
  })
})

describe('a change of choice', () => {
  it('reads both again and keeps the row drawn meanwhile', async () => {
    const list = items(KITCHEN_ID)
    const hub = mount(list)
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
    hub.update(list, new Map([[KITCHEN_ID, POWER]]))
    expect(screen.getByTestId(`device-row-${KITCHEN_ID}`)).toBeTruthy()
    await waitFor(() => expect(choicesOf(hub.calls.tileInputs.at(-1))).toEqual([{ deviceId: KITCHEN_ID, choice: POWER }]))
    await waitFor(() => expect(choicesOf(hub.calls.designInputs.at(-1))).toEqual([{ deviceId: KITCHEN_ID, choice: POWER }]))
    expect(screen.queryByTestId(`device-row-pending-${KITCHEN_ID}`)).toBeNull()
  })

  it('a read that fails under the new choice leaves the old row, whose commands still carry the old choice', async () => {
    const list = items(KITCHEN_ID)
    const fails = (input: unknown): boolean => JSON.stringify(choicesOf(input)).includes('turnOn')
    const hub = mount(
      list,
      { tilesRejectFor: (_, input) => fails(input), designsFor: (input) => (fails(input) ? 'reject' : 'ok') },
      undefined,
      undefined,
      new Map([[KITCHEN_ID, POWER]]),
    )
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
    hub.update(list, new Map([[KITCHEN_ID, SWITCH]]))
    await waitFor(() => expect(hub.calls.tileInputs.filter(fails).length).toBeGreaterThan(1))
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(screen.getByTestId(`device-row-${KITCHEN_ID}`)).toBeTruthy()
    fireEvent.click(nodeOf(`device-row-action-${KITCHEN_ID}-turnOff`))
    await waitFor(() => expect(hub.calls.runs).toHaveLength(1))
    expect(hub.calls.runs[0]).toMatchObject({ choice: POWER })
  })
})

describe('the commands', () => {
  it('run carries the choice of a container, beside its choiceFrom', async () => {
    const hub = mount(items(GROUP_ID), { tiles: withGroup() }, undefined, undefined, new Map([[GROUP_ID, SWITCH]]))
    await screen.findByTestId(`device-row-${GROUP_ID}`)
    fireEvent.click(nodeOf(`device-row-action-${GROUP_ID}-turnOff`))
    await waitFor(() => expect(hub.calls.runs).toHaveLength(1))
    expect(hub.calls.runs[0]).toMatchObject({ choiceFrom: GROUP_ID, choice: SWITCH })
  })

  it('runControl carries it too', async () => {
    const hub = mount(items(BLIND_ID), {}, undefined, undefined, new Map([[BLIND_ID, POWER]]))
    await screen.findByTestId(`device-row-${BLIND_ID}`)
    fireEvent.click(nodeOf(`device-row-action-${BLIND_ID}-primary.cover.open`))
    await waitFor(() => expect(hub.calls.controls).toHaveLength(1))
    expect(hub.calls.controls[0]).toMatchObject({ controlId: 'cover.open', choice: POWER })
  })
})
