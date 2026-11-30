import { describe, expect, it } from 'vitest'
import { DEFAULT_TILE_LABELS, fillLabel, type TileLabelKey } from '../tile-labels'
import { TILE_LABEL_HOLES } from '../../../../shared/tile-label-holes'

describe('label holes', () => {
  it('fills every hole named, and a hole with no value stays empty', () => {
    expect(fillLabel('model {{saw}} · kept {{kept}}', { saw: 5, kept: 2 })).toBe('model 5 · kept 2')
    expect(fillLabel('{{hidden}} hidden', {})).toBe(' hidden')
  })

  it('the shared list matches the holes the English defaults carry, both ways', () => {
    for (const key of Object.keys(DEFAULT_TILE_LABELS) as TileLabelKey[]) {
      const found = [...DEFAULT_TILE_LABELS[key].matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort()
      expect([...(TILE_LABEL_HOLES[key] ?? [])].sort(), key).toEqual(found)
    }
  })
})
