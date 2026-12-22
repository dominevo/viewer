/**
 * What a save answered, in words (planning#1431): every refusal the hub can name has its own message, a stale one
 * offers a reload, and a THROWN failure is an error, never a refusal.
 */
import { GRID_PRESETS_MAX } from '@dominevo/types/client'

import type { GridPresetRefusal, GridPresetSaveResult } from './grid-preset-types.js'
import type { GridShape } from './grid-preset-model.js'

export type RefusalOutcome =
  /** Someone saved a newer version: the editor offers to reload it. */
  | { readonly kind: 'stale' }
  | { readonly kind: 'refused'; readonly key: string; readonly params: Readonly<Record<string, string | number>> }

export type SaveOutcome = { readonly kind: 'saved' } | RefusalOutcome

const KEYS: Readonly<Record<Exclude<GridPresetRefusal, 'stale' | 'device-not-visible'>, string>> = {
  limit: 'v2.gridPresets.refusal.limit',
  'not-found': 'v2.gridPresets.refusal.notFound',
  'slot-out-of-range': 'v2.gridPresets.refusal.slotOutOfRange',
  'span-misaligned': 'v2.gridPresets.refusal.spanMisaligned',
  overlap: 'v2.gridPresets.refusal.overlap',
  'duplicate-device': 'v2.gridPresets.refusal.duplicateDevice',
}

/** The message of a refusal. `slot` is the hub's 0-based slot for `device-not-visible`; `grid` turns it into a row and column. */
export function refusalOutcome(reason: GridPresetRefusal, slot: number | undefined, grid: GridShape): RefusalOutcome {
  if (reason === 'stale') return { kind: 'stale' }
  if (reason === 'device-not-visible') {
    if (slot === undefined) return { kind: 'refused', key: 'v2.gridPresets.refusal.deviceNotVisibleUnplaced', params: {} }
    return {
      kind: 'refused',
      key: 'v2.gridPresets.refusal.deviceNotVisible',
      params: { row: Math.floor(slot / grid.cols) + 1, column: (slot % grid.cols) + 1 },
    }
  }
  return { kind: 'refused', key: KEYS[reason], params: reason === 'limit' ? { max: GRID_PRESETS_MAX } : {} }
}

export function outcomeOf(result: GridPresetSaveResult, grid: GridShape): SaveOutcome {
  if (result.status === 'ok') return { kind: 'saved' }
  return refusalOutcome(result.reason, result.slot, grid)
}
