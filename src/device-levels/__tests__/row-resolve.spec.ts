import type { DeviceTile } from '@dominevo/types/client'
import { describe, expect, it } from 'vitest'

import {
  BLIND_ID,
  DOOR_ID,
  FIXTURE_DESIGNS,
  FIXTURE_TILES,
  HALL_ID,
  KITCHEN_ID,
} from '../fixtures/row-fixtures.js'
import { resolveRow } from '../row-resolve.js'
import { parseRowDesign } from '../row-spec.js'
import type { RowView } from '../row-types.js'

function viewOf(id: number, tile: DeviceTile = FIXTURE_TILES[id]!): RowView {
  const fixture = FIXTURE_DESIGNS[id]!
  const spec = parseRowDesign(fixture.design)
  if (spec === null) throw new Error('no Row in fixture')
  return resolveRow(spec, { ...fixture, tile, values: new Map() })
}

function withSecondary(id: number, value: number | null): DeviceTile {
  const tile = FIXTURE_TILES[id]!
  return { ...tile, secondary: tile.secondary.map((s) => (s.type === 'level' ? { ...s, value } : s)) }
}

describe('resolveRow slots', () => {
  it('reads icon, name, state and the actions from the hub design', () => {
    const view = viewOf(KITCHEN_ID)
    expect(view.iconKey).toBe('lightbulb')
    expect(view.name).toBe('Kitchen')
    expect(view.lit).toBe(true)
    expect(view.state.map((p) => p.text).join(' ')).toContain('On')
    expect(view.actions.map((a) => a.id)).toEqual(['turnOff'])
  })

  it('does not say the level twice when the state text already carries it', () => {
    const text = viewOf(KITCHEN_ID).state.map((p) => p.text).join(' | ')
    expect(text.match(/60%/g)?.length).toBe(1)
  })

  it('shows a sensor headline as its value', () => {
    expect(viewOf(HALL_ID).value).toBe('21.5°C')
  })
})

describe('lit', () => {
  function litOf(id: number, over: Partial<Pick<DeviceTile, 'state' | 'lit'>>): boolean {
    const { lit: _lit, ...tile } = FIXTURE_TILES[id]!
    return viewOf(id, { ...tile, ...over }).lit
  }

  it('is what the hub says of the tile, whatever word the state is', () => {
    expect(litOf(BLIND_ID, { state: 'open', lit: true })).toBe(true)
    expect(litOf(HALL_ID, { state: 'heat', lit: true })).toBe(true)
    expect(litOf(HALL_ID, { state: 'playing', lit: true })).toBe(true)
    expect(litOf(KITCHEN_ID, { state: 'on', lit: true })).toBe(true)
    expect(litOf(KITCHEN_ID, { state: 'off', lit: false })).toBe(false)
    expect(litOf(KITCHEN_ID, { state: 'on', lit: false })).toBe(false)
  })

  it('is the state `on` with an older hub that does not say', () => {
    expect(litOf(KITCHEN_ID, { state: 'on' })).toBe(true)
    expect(litOf(KITCHEN_ID, { state: 'off' })).toBe(false)
    expect(litOf(BLIND_ID, { state: 'open' })).toBe(false)
  })
})

describe('cover', () => {
  it('draws the three commands, each a control', () => {
    const view = viewOf(BLIND_ID)
    expect(view.actions).toHaveLength(3)
    expect(view.actions.map((a) => a.effect)).toEqual([
      { kind: 'control', controlId: 'cover.open' },
      { kind: 'control', controlId: 'cover.stop' },
      { kind: 'control', controlId: 'cover.close' },
    ])
  })
})

describe('stepper', () => {
  it('moves by the button step', () => {
    const stepper = viewOf(KITCHEN_ID).stepper
    expect(stepper?.text).toBe('60%')
    expect(stepper?.minusTo).toBe(50)
    expect(stepper?.plusTo).toBe(70)
  })
  it('clamps at the maximum and disables plus there', () => {
    expect(viewOf(KITCHEN_ID, withSecondary(KITCHEN_ID, 100)).stepper?.plusTo).toBeNull()
    expect(viewOf(KITCHEN_ID, withSecondary(KITCHEN_ID, 95)).stepper?.plusTo).toBe(100)
  })
  it('clamps at the minimum and disables minus there', () => {
    expect(viewOf(KITCHEN_ID, withSecondary(KITCHEN_ID, 0)).stepper?.minusTo).toBeNull()
    expect(viewOf(KITCHEN_ID, withSecondary(KITCHEN_ID, 4)).stepper?.minusTo).toBe(0)
  })
  it('is not drawn at all with no reported value, no inert stepper and no dash', () => {
    expect(viewOf(KITCHEN_ID, withSecondary(KITCHEN_ID, null)).stepper).toBeNull()
  })
})

describe('confirm', () => {
  it('carries the confirm of the primary action', () => {
    const view = viewOf(DOOR_ID)
    expect(view.actions[0]?.confirm).toBe('unlock')
  })
})
