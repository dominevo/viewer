/**
 * @vitest-environment jsdom
 *
 * What a chosen value and "no controls" do to the drawn row (planning#1543).
 */
import { cleanup, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TileChoiceOptions } from '@dominevo/types/client'

import '../../app/i18n.js'
import { BLIND_ID, FIXTURE_TILES, KITCHEN_ID, PLUG_ID } from '../fixtures/row-fixtures.js'
import { itemOf, mount, nodeOf, PHONE_LIST, WIDE_LIST } from './row-test-kit.js'

vi.stubGlobal('__DEV__', true)
vi.mock('../level-retry.js', () => ({ LEVEL_RETRY: { retry: 1, retryDelay: () => 1 } }))
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

afterEach(() => cleanup())

const stateOf = async (id: number): Promise<string> => {
  await screen.findByTestId(`device-row-${id}`)
  return nodeOf(`device-row-state-${id}`).textContent ?? ''
}

const POWER = 'measurement:power'
const CHOSEN = new Map([[PLUG_ID, { primaryValue: POWER }]])
const tiles = { ...FIXTURE_TILES, [PLUG_ID]: { ...FIXTURE_TILES[PLUG_ID]!, value: { key: 'x', params: {}, text: '8 W' } } }
const offering = (...keys: string[]): TileChoiceOptions => ({
  deviceId: PLUG_ID,
  stored: null,
  stale: [],
  values: keys.map((key) => ({ key, label: { key, params: {}, text: key }, display: null })),
  controls: [],
  automatic: { value: null, primaryControl: null, secondaryControls: [] },
})

describe('a value on the tile', () => {
  it('is no choice by itself, and nothing more is asked', async () => {
    const ownOptions = vi.fn(() => offering(POWER))
    mount([itemOf(PLUG_ID, vi.fn())], { tiles, ownOptions }, PHONE_LIST)
    expect(await stateOf(PLUG_ID)).toBe('Off')
    expect(ownOptions).not.toHaveBeenCalled()
  })

  it('is said after the state when this person chose it', async () => {
    mount([itemOf(PLUG_ID, vi.fn())], { tiles, ownOptions: () => offering(POWER) }, PHONE_LIST, undefined, CHOSEN)
    expect(await stateOf(PLUG_ID)).toBe('Off · 8 W')
  })

  it.each<readonly [string, (() => TileChoiceOptions | null) | undefined]>([
    ['the device no longer offers it', () => offering('measurement:temperature')],
    ['the hub offers nothing', () => null],
    ['the hub knows no such choice', undefined],
  ])('is not said when %s', async (_, ownOptions) => {
    mount([itemOf(PLUG_ID, vi.fn())], { tiles, ...(ownOptions === undefined ? {} : { ownOptions }) }, PHONE_LIST, undefined, CHOSEN)
    await stateOf(PLUG_ID)
    await waitFor(() => expect(nodeOf(`device-row-state-${PLUG_ID}`).textContent).toBe('Off'))
  })

  it('stays while the hub cannot be read', async () => {
    mount([itemOf(PLUG_ID, vi.fn())], { tiles, ownOptions: () => Promise.reject(new Error('socket hang up')) }, PHONE_LIST, undefined, CHOSEN)
    await stateOf(PLUG_ID)
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(await stateOf(PLUG_ID)).toBe('Off · 8 W')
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
