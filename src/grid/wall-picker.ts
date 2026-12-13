/**
 * wall-picker — the Wall's grid picker as a selector's data (planning#1199).
 *
 * Sections, in the board's order: Favourites and Motion; the locations; All;
 * "My grids" with a trailing "New grid" row, so the heading shows even with no
 * grid and creating one has a home. Pure — labels come in translated.
 */
import type { SelectorGroup, SelectorOption } from '@dominevo/ui-library/headless'

import type { WallGrid, WallGridSet } from './wall-grids.js'
import { FAVOURITES_KEY } from './wall-grids.js'

/** The "New grid" row's value. A grid key is `fav | motion | all | a:… | g:…`, so it cannot collide. */
export const NEW_GRID_VALUE = 'new'

/** The icon ids the renderer maps to glyphs of the app's own set. */
export const PICKER_ICON = {
  favourites: 'wall:favourites',
  motion: 'wall:motion',
  all: 'wall:all',
  newGrid: 'wall:new',
  grid: 'wall:grid',
} as const

export interface WallPickerLabels {
  readonly favourites: string
  readonly favouritesHint: string
  readonly motion: string
  readonly all: string
  readonly locations: string
  readonly everything: string
  readonly myGrids: string
  readonly newGrid: string
}

/** The label of an entry: a translated name for a smart grid, its own for the rest. */
export function wallGridLabel(entry: WallGrid, labels: WallPickerLabels): string {
  switch (entry.kind) {
    case 'favourites':
      return labels.favourites
    case 'motion':
      return labels.motion
    case 'all':
      return labels.all
    case 'location':
    case 'own':
      return entry.name ?? ''
  }
}

function iconFor(entry: WallGrid): string {
  switch (entry.kind) {
    case 'favourites':
      return PICKER_ICON.favourites
    case 'motion':
      return PICKER_ICON.motion
    case 'all':
      return PICKER_ICON.all
    case 'location':
      return entry.icon ?? PICKER_ICON.grid
    case 'own':
      return PICKER_ICON.grid
  }
}

function optionOf(entry: WallGrid, labels: WallPickerLabels): SelectorOption {
  const empty = entry.kind === 'favourites' && entry.cameraIds.length === 0
  return {
    value: entry.key,
    label: wallGridLabel(entry, labels),
    iconId: iconFor(entry),
    count: entry.cameraIds.length,
    ...(empty ? { detail: labels.favouritesHint } : {}),
  }
}

/** The picker's groups; `canCreate` adds the "New grid" row (a session that may not save grids has none). */
export function wallPickerGroups(
  set: WallGridSet,
  labels: WallPickerLabels,
  canCreate: boolean,
): readonly SelectorGroup[] {
  const of = (...kinds: readonly WallGrid['kind'][]): readonly SelectorOption[] =>
    set.entries.filter((e) => kinds.includes(e.kind)).map((e) => optionOf(e, labels))
  const groups: SelectorGroup[] = []
  const smart = of('favourites', 'motion')
  if (smart.length > 0) groups.push({ id: 'smart', title: '', options: smart })
  const locations = of('location')
  if (locations.length > 0) groups.push({ id: 'locations', title: labels.locations, options: locations })
  const all = of('all')
  if (all.length > 0) groups.push({ id: 'all', title: labels.everything, options: all })
  const own = of('own')
  const newRow: readonly SelectorOption[] = canCreate
    ? [{ value: NEW_GRID_VALUE, label: labels.newGrid, iconId: PICKER_ICON.newGrid }]
    : []
  if (own.length + newRow.length > 0) groups.push({ id: 'mine', title: labels.myGrids, options: [...own, ...newRow] })
  return groups
}

/** Whether an entry is the Favourites grid (its key is also the default's). */
export function isFavouritesKey(key: string): boolean {
  return key === FAVOURITES_KEY
}
