/**
 * The grid preset rules the hub enforces on save (planning#1431), kept here ONLY until the types package exports them
 * on `/client`: `gridPresetViolation` and the two length limits mirror the contract in `@dominevo/types`
 * (`device/tile/grid-preset`). This file is deleted at the types bump that exports them (planning#1431); every other
 * file of this folder imports the rules from here, so the swap is one import. The hub stays the authority: a body the
 * hub refuses is shown, never trusted to this copy.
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
