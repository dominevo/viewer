/**
 * The tile vocabulary generator (planning#1414): the Swift lists are the hub's `TILE_CONFIRMS` and `TILE_ACTION_IDS`, in order.
 * Each branch runs against a drifted input, never by editing node_modules.
 */
import { TILE_ACTION_IDS, TILE_CONFIRMS } from '@dominevo/types/client'
import { describe, expect, it } from 'vitest'
// @ts-expect-error plain .mjs script
import { drift, expectedSource } from '../generate-tile-vocabulary.mjs'

describe('the tile vocabulary generator', () => {
  it('is in sync with the committed file and the hub lists', () => {
    expect(drift(expectedSource(TILE_CONFIRMS, TILE_ACTION_IDS))).toBeNull()
  })

  it('names every confirmation word and action of the hub', () => {
    const source: string = expectedSource(TILE_CONFIRMS, TILE_ACTION_IDS)
    for (const word of [...TILE_CONFIRMS, ...TILE_ACTION_IDS]) expect(source).toContain(`"${word}",`)
  })

  it('the hub adding or dropping a confirmation or an action is drift', () => {
    const [, ...dropped] = TILE_CONFIRMS
    expect(drift(expectedSource([...TILE_CONFIRMS, 'brand-new'], TILE_ACTION_IDS))).toBe('stale')
    expect(drift(expectedSource(dropped, TILE_ACTION_IDS))).toBe('stale')
    expect(drift(expectedSource(TILE_CONFIRMS, [...TILE_ACTION_IDS, 'brandNew']))).toBe('stale')
  })
})
