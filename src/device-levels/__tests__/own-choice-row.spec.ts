/**
 * @vitest-environment jsdom
 *
 * What a chosen value and "no controls" do to the drawn row (planning#1543).
 */
import { cleanup, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DeviceTile } from '@dominevo/types/client'

import '../../app/i18n.js'
import { BLIND_ID, FIXTURE_TILES, HALL_ID, KITCHEN_ID, PLUG_ID } from '../fixtures/row-fixtures.js'
import { itemOf, mount, nodeOf, PHONE_LIST, WIDE_LIST } from './row-test-kit.js'

vi.stubGlobal('__DEV__', true)
vi.mock('../level-retry.js', () => ({ LEVEL_RETRY: { retry: 1, retryDelay: () => 1 } }))
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

afterEach(() => cleanup())

function withValue(id: number, text: string, over: Partial<DeviceTile> = {}): Record<number, DeviceTile> {
  return { ...FIXTURE_TILES, [id]: { ...FIXTURE_TILES[id]!, value: { key: 'x', params: {}, text }, ...over } }
}

const stateOf = async (id: number): Promise<string> => {
  await screen.findByTestId(`device-row-${id}`)
  return nodeOf(`device-row-state-${id}`).textContent ?? ''
}

describe('a value chosen for a device whose headline is its state', () => {
  it('is said after the state', async () => {
    mount([itemOf(PLUG_ID, vi.fn())], { tiles: withValue(PLUG_ID, '8 W') }, PHONE_LIST)
    expect(await stateOf(PLUG_ID)).toBe('Off · 8 W')
  })

  it('is not said twice when the state text carries it', async () => {
    mount([itemOf(KITCHEN_ID, vi.fn())], { tiles: withValue(KITCHEN_ID, '60%') }, PHONE_LIST)
    expect((await stateOf(KITCHEN_ID)).match(/60%/g)).toHaveLength(1)
  })

  it('is not said beside a state that is not known', async () => {
    mount([itemOf(PLUG_ID, vi.fn())], {
      tiles: withValue(PLUG_ID, '8 W', {
        state: 'unknown',
        primary: null,
        stateText: { key: 'u', params: {}, text: 'Unknown' },
        rowActions: [{ id: 'power', parts: [{ type: 'action', icon: 'power', label: { key: 'x', params: {}, text: 'On' }, confirm: null, needsInput: false, command: { via: 'run', action: 'turnOn' } }] }],
      }),
    })
    expect(await stateOf(PLUG_ID)).toBe('Unknown')
  })

  it('a value headline keeps its own slot, once', async () => {
    mount([itemOf(HALL_ID, vi.fn())], {}, PHONE_LIST)
    expect((await stateOf(HALL_ID)).match(/21\.5/g)).toHaveLength(1)
  })
})

describe('no controls', () => {
  it.each([['one line', PHONE_LIST], ['two levels', WIDE_LIST]])('%s: the state stays, every command goes', async (_, width) => {
    const rows = [KITCHEN_ID, BLIND_ID].map((id) => ({ ...itemOf(id, vi.fn()), noControls: true }))
    mount(rows, {}, width)
    expect(await stateOf(KITCHEN_ID)).toContain('60%')
    for (const id of [KITCHEN_ID, BLIND_ID]) {
      expect(screen.queryAllByTestId(new RegExp(`^device-row-(action|stepper)-${id}`))).toHaveLength(0)
      expect(nodeOf(`device-row-open-${id}`)).toBeTruthy()
    }
  })
})
