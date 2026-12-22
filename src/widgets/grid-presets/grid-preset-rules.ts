/**
 * Copied from `@dominevo/types` (`device/tile/grid-preset`) until its `/client` entry exports them (planning#1431);
 * this file is deleted at that types bump and every other file of this folder imports from here, so the swap is one
 * import. Exactly these names are copies, nothing else: `gridPresetViolation` (same check order as the hub),
 * `GRID_PRESET_NAME_MAX` (64) and `GRID_PRESET_LABEL_MAX` (32). `GRID_PRESET_SLOTS` is only re-exported from `/client`.
 * The hub stays the authority: a body it refuses is shown, never trusted to this copy.
 */
import { GRID_PRESET_SLOTS } from '@dominevo/types/client'

import type { GridPresetBody, GridPresetRefusal } from './grid-preset-types.js'

export { GRID_PRESET_SLOTS }

export const GRID_PRESET_NAME_MAX = 64
export const GRID_PRESET_LABEL_MAX = 32

/** The first rule a body of cells breaks, or `null` (same order as the hub). */
export function gridPresetViolation(body: GridPresetBody): GridPresetRefusal | null {
  const { cols, rows } = GRID_PRESET_SLOTS[body.density][body.family]
  const taken = new Set<number>()
  const devices = new Set<number>()
  for (const cell of body.cells) {
    if (cell.slot + cell.span - 1 >= cols * rows) return 'slot-out-of-range'
    if (cell.span === 2 && (cell.slot % cols) % 2 !== 0) return 'span-misaligned'
  }
  for (const cell of body.cells) {
    for (let s = cell.slot; s < cell.slot + cell.span; s += 1) {
      if (taken.has(s)) return 'overlap'
      taken.add(s)
    }
    if (devices.has(cell.deviceId)) return 'duplicate-device'
    devices.add(cell.deviceId)
  }
  return null
}
