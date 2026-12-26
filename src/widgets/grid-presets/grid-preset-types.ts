/** The grid preset types, derived from the hub's `deviceTiles` cap: nothing here is a second declaration of a shape. */
import type { GridCell, GridPreset as StoredGridPreset, GridPresetDensity, GridPresetFamily } from '@dominevo/types/client'

import type { CapInput, CapOutput } from '../../data/cap-types.js'

export type { GridCell, GridPresetDensity, GridPresetFamily }

/** The title over a grid, absent for none. A hub that does not know it keeps the preset without it. */
export interface GridPresetTitle {
  readonly title?: string
}

export type GridPreset = StoredGridPreset & GridPresetTitle

/** What a save sends. */
export type GridPresetInput = CapInput<'deviceTiles', 'saveGridPreset'>['preset'] & GridPresetTitle

/** What the hub answers a save. */
export type GridPresetSaveResult = CapOutput<'deviceTiles', 'saveGridPreset'>

type Refused = Extract<GridPresetSaveResult, { readonly status: 'refused' }>

/** Why a save was refused. */
export type GridPresetRefusal = Refused['reason']

/** The part of a preset the grid rules read. */
export interface GridPresetBody {
  readonly family: GridPresetFamily
  readonly density: GridPresetDensity
  readonly cells: readonly GridCell[]
}

/** The local copy of a preset being edited: nothing of it is written until Save. */
export interface GridPresetDraft extends GridPresetBody {
  readonly name: string
  /** Empty for none. */
  readonly title: string
}
