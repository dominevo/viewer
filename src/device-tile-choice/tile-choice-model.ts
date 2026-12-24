/**
 * What the device page's Tile section draws (planning#1420), from the hub's answer alone: whether a choice is offered
 * at all, the three rows and their summaries, the options of each sheet, and the patch a tap sends. Nothing here
 * decides what a device can show: the candidates, the automatic pick and the limits are the hub's.
 */
import { TILE_SECONDARY_MAX, type TileChoiceControlKind, type TileChoiceOptions, type TileChoicePatch } from '@dominevo/types/client'

/**
 * `pending`: not asked or not answered yet. `unknown`: the read failed (an older hub has no such method, or the hub
 * could not be reached). `absent`: the hub ANSWERED that this device offers no choice. Only `offered` draws anything,
 * and `pending` / `unknown` never read as `absent`.
 */
export type TileChoiceState =
  | { readonly kind: 'pending' }
  | { readonly kind: 'unknown' }
  | { readonly kind: 'absent' }
  | { readonly kind: 'offered'; readonly options: TileChoiceOptions }

export type TileChoiceRead =
  | { readonly status: 'pending' }
  | { readonly status: 'failed' }
  | { readonly status: 'answered'; readonly options: TileChoiceOptions | null }

export type TileChoiceRowId = 'value' | 'control' | 'others'

/** The summary of a row: the automatic pick, no control at all, or the names of what was chosen. */
export type RowSummary =
  | { readonly kind: 'automatic' }
  | { readonly kind: 'none' }
  | { readonly kind: 'names'; readonly names: readonly string[] }

export interface TileChoiceRow {
  readonly id: TileChoiceRowId
  readonly summary: RowSummary
}

/** One option of a sheet. `key: null` is the Automatic row. */
export interface SheetOption {
  readonly key: string | null
  /** The candidate's name; the Automatic row has none (the screen names it). */
  readonly label: string | null
  /** The reading a value shows now, as the hub formatted it. */
  readonly display: string | null
  /** What kind of control it is, for the screen to say in words. */
  readonly controlKind: TileChoiceControlKind | null
  /** What the automatic pick is now (the Automatic row only). */
  readonly now: readonly string[]
  readonly chosen: boolean
  /** Its place on the tile, from 1, when it is one of several chosen. */
  readonly order: number | null
  /** The limit is reached and this one is not chosen. */
  readonly disabled: boolean
}

const controlsOf = (options: TileChoiceOptions, slot: 'primary' | 'secondary'): TileChoiceOptions['controls'] =>
  options.controls.filter((control) => control.slots.includes(slot))

export function tileChoiceState(read: TileChoiceRead): TileChoiceState {
  if (read.status === 'pending') return { kind: 'pending' }
  if (read.status === 'failed') return { kind: 'unknown' }
  const options = read.options
  if (options === null || tileChoiceRows(options).length === 0) return { kind: 'absent' }
  return { kind: 'offered', options }
}

/** The stored key, when the device still offers it: a key it dropped is drawn as the automatic pick. */
function storedValue(options: TileChoiceOptions): string | null {
  const key = options.stored?.primaryValue
  return key !== undefined && options.values.some((v) => v.key === key) ? key : null
}

function storedControl(options: TileChoiceOptions): string | null {
  const id = options.stored?.primaryControl
  return id !== undefined && controlsOf(options, 'primary').some((c) => c.id === id) ? id : null
}

/** The stored other controls still offered, in their order; `null` = automatic. */
function storedOthers(options: TileChoiceOptions): readonly string[] | null {
  const ids = options.stored?.secondaryControls
  if (ids === undefined) return null
  const offered = controlsOf(options, 'secondary')
  return ids.filter((id) => offered.some((c) => c.id === id))
}

const controlName = (options: TileChoiceOptions, id: string): string | null =>
  options.controls.find((c) => c.id === id)?.label.text ?? null

function names(options: TileChoiceOptions, ids: readonly string[]): readonly string[] {
  return ids.flatMap((id) => {
    const name = controlName(options, id)
    return name === null ? [] : [name]
  })
}

/** The rows the section draws: a row with no candidate is not drawn. */
export function tileChoiceRows(options: TileChoiceOptions): readonly TileChoiceRow[] {
  const rows: TileChoiceRow[] = []
  if (options.values.length > 0) {
    const key = storedValue(options)
    const label = options.values.find((v) => v.key === key)?.label.text
    rows.push({ id: 'value', summary: label === undefined ? { kind: 'automatic' } : { kind: 'names', names: [label] } })
  }
  if (controlsOf(options, 'primary').length > 0) {
    const id = storedControl(options)
    const name = id === null ? null : controlName(options, id)
    rows.push({ id: 'control', summary: name === null ? { kind: 'automatic' } : { kind: 'names', names: [name] } })
  }
  if (controlsOf(options, 'secondary').length > 0) {
    const ids = storedOthers(options)
    const summary: RowSummary =
      ids === null ? { kind: 'automatic' } : ids.length === 0 ? { kind: 'none' } : { kind: 'names', names: names(options, ids) }
    rows.push({ id: 'others', summary })
  }
  return rows
}

function automaticOption(chosen: boolean, now: readonly string[]): SheetOption {
  return { key: null, label: null, display: null, controlKind: null, now, chosen, order: null, disabled: false }
}

/** The options of a row's sheet: Automatic first, then the hub's candidates in the hub's order. */
export function sheetOptions(options: TileChoiceOptions, row: TileChoiceRowId): readonly SheetOption[] {
  if (row === 'value') {
    const key = storedValue(options)
    const now = options.automatic.value === null ? [] : [options.automatic.value.label.text]
    return [
      automaticOption(key === null, now),
      ...options.values.map((v) => ({
        key: v.key,
        label: v.label.text,
        display: v.display?.text ?? null,
        controlKind: null,
        now: [],
        chosen: v.key === key,
        order: null,
        disabled: false,
      })),
    ]
  }
  if (row === 'control') {
    const id = storedControl(options)
    const now = options.automatic.primaryControl === null ? [] : [options.automatic.primaryControl.label.text]
    return [
      automaticOption(id === null, now),
      ...controlsOf(options, 'primary').map((c) => ({
        key: c.id,
        label: c.label.text,
        display: null,
        controlKind: c.kind,
        now: [],
        chosen: c.id === id,
        order: null,
        disabled: false,
      })),
    ]
  }
  const ids = storedOthers(options)
  const full = ids !== null && ids.length >= TILE_SECONDARY_MAX
  return [
    automaticOption(ids === null, names(options, options.automatic.secondaryControls)),
    ...controlsOf(options, 'secondary').map((c) => {
      const index = ids === null ? -1 : ids.indexOf(c.id)
      return {
        key: c.id,
        label: c.label.text,
        display: null,
        controlKind: c.kind,
        now: [],
        chosen: index >= 0,
        order: index >= 0 ? index + 1 : null,
        disabled: full && index < 0,
      }
    }),
  ]
}

/**
 * The patch a tap on an option sends, or `null` when the tap changes nothing. One field per row: the others stay as
 * the hub holds them. Automatic is `null`. The other controls are a list in tap order, up to the hub's limit; a tap on
 * a chosen one takes it out, and taking the last one out leaves none (which is not automatic).
 */
export function patchFor(options: TileChoiceOptions, row: TileChoiceRowId, key: string | null): TileChoicePatch | null {
  if (row === 'value') {
    if (key === storedValue(options) && (key !== null || options.stored?.primaryValue === undefined)) return null
    return { primaryValue: key }
  }
  if (row === 'control') {
    if (key === storedControl(options) && (key !== null || options.stored?.primaryControl === undefined)) return null
    return { primaryControl: key }
  }
  if (key === null) return options.stored?.secondaryControls === undefined ? null : { secondaryControls: null }
  const ids = storedOthers(options) ?? []
  if (ids.includes(key)) return { secondaryControls: ids.filter((id) => id !== key) }
  if (ids.length >= TILE_SECONDARY_MAX) return null
  return { secondaryControls: [...ids, key] }
}

/** The other controls the tile shows now: the chosen ones, else the automatic pick. */
export function shownOthers(options: TileChoiceOptions): readonly string[] {
  return names(options, storedOthers(options) ?? options.automatic.secondaryControls)
}
