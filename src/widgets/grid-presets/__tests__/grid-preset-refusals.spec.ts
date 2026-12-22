import { describe, expect, it } from 'vitest'

import enLocale from '../../../../locales/en.json'
import itLocale from '../../../../locales/it.json'
import { outcomeOf, refusalOutcome } from '../grid-preset-refusals.js'
import type { GridPresetRefusal, GridPresetSaveResult } from '../grid-preset-types.js'

const GRID = { cols: 2, rows: 4 }
const ALL: readonly GridPresetRefusal[] = ['stale', 'limit', 'not-found', 'slot-out-of-range', 'span-misaligned', 'overlap', 'duplicate-device', 'device-not-visible']

function lookup(tree: unknown, key: string): unknown {
  return key.split('.').reduce<unknown>((node, part) => (typeof node === 'object' && node !== null ? Reflect.get(node, part) : undefined), tree)
}

describe('refusal messages', () => {
  it('names every refusal in both languages, with a message of its own', () => {
    const seen = new Set<string>()
    for (const reason of ALL) {
      const outcome = refusalOutcome(reason, 1, GRID)
      const key = outcome.kind === 'refused' ? outcome.key : 'v2.gridPresets.refusal.stale'
      expect(typeof lookup(enLocale, key), `${reason} en`).toBe('string')
      expect(typeof lookup(itLocale, key), `${reason} it`).toBe('string')
      seen.add(key)
    }
    expect(seen.size).toBe(ALL.length)
  })

  it('stale is its own outcome (the editor offers a reload)', () => {
    expect(refusalOutcome('stale', undefined, GRID)).toEqual({ kind: 'stale' })
  })

  it('device-not-visible says where: the slot becomes a row and a column of the density', () => {
    expect(refusalOutcome('device-not-visible', 5, GRID)).toMatchObject({ params: { row: 3, column: 2 } })
    expect(refusalOutcome('device-not-visible', 5, { cols: 4, rows: 4 })).toMatchObject({ params: { row: 2, column: 2 } })
    expect(refusalOutcome('device-not-visible', undefined, GRID)).toMatchObject({ key: 'v2.gridPresets.refusal.deviceNotVisibleUnplaced' })
  })

  it('limit carries the maximum the message states', () => {
    expect(refusalOutcome('limit', undefined, GRID)).toMatchObject({ params: { max: 32 } })
  })

  it('maps a save answer: ok is saved, a refusal is its message', () => {
    const ok: GridPresetSaveResult = {
      status: 'ok',
      preset: { id: 'grp_aaaaaaaaaaaaaaaaaaaaaa', name: 'A', family: 'large', density: 'extended', cells: [], version: 1, updatedAt: 1 },
    }
    expect(outcomeOf(ok, GRID)).toEqual({ kind: 'saved' })
    expect(outcomeOf({ status: 'refused', reason: 'overlap' }, GRID)).toMatchObject({ kind: 'refused', key: 'v2.gridPresets.refusal.overlap' })
    expect(outcomeOf({ status: 'refused', reason: 'stale' }, GRID)).toEqual({ kind: 'stale' })
  })
})
