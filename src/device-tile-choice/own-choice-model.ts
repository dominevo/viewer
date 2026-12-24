/**
 * What one person's sheet of a camera's device shows and stores (planning#1543), from the hub's answer
 * (`getOwnTileChoiceOptions`) and the person's own document. "Automatic" is the choice made for everybody, which the
 * hub's options carry as `stored`, else what the hub picks; a key the device no longer offers draws as Automatic and
 * stays in the document.
 *
 * The hub holds the controls in two fields (one that may take the primary slot, and an ordered list of the others) and
 * the sheet shows one list. What is ticked there is what the row draws, so the list holds only controls that can be
 * said and drawn that way ({@link pickableControls}); any other command stays on the device's page.
 */
import type { TileChoice, TileChoiceOptions } from '@dominevo/types/client'

import type { AccessoryControlsPick } from '../accessories/accessory-prefs.js'
import { patchFor, sheetOptions, type SheetOption } from './tile-choice-model.js'

type Value = TileChoiceOptions['values'][number]
type Control = TileChoiceOptions['controls'][number]

/** What the person's document says of one device. */
export interface OwnChoice {
  readonly choice: TileChoice | undefined
  readonly noControls: boolean
}

/** What the drawn row can hold; it decides which controls can be picked for it. */
export interface RowRoom {
  /** The row draws the tile's own units (a media player): a choice only orders them, it takes none away. */
  readonly fixedControls: boolean
  /** A stepper has room beside the commands that are always there. */
  readonly stepper: boolean
}

const takes = (options: TileChoiceOptions, id: string, slot: 'primary' | 'secondary'): boolean =>
  options.controls.some((c) => c.id === id && c.slots.includes(slot))

/** The other controls a choice names that are still offered; `undefined` = it chose none that counts. */
function validOthers(options: TileChoiceOptions, ids: readonly string[] | undefined): readonly string[] | undefined {
  if (ids === undefined) return undefined
  const valid = [...new Set(ids)].filter((id) => takes(options, id, 'secondary'))
  return valid.length === 0 && ids.length > 0 ? undefined : valid
}

const validPrimary = (options: TileChoiceOptions, id: string | undefined): string | undefined =>
  id !== undefined && takes(options, id, 'primary') ? id : undefined

/** What Automatic gives: the choice made for everybody unless the device dropped it, else the hub's own pick. */
function automaticOf(options: TileChoiceOptions): { readonly value: Value | null; readonly primary: string | null; readonly others: readonly string[] } {
  const { stored, automatic } = options
  return {
    value: options.values.find((v) => v.key === stored?.primaryValue) ?? automatic.value,
    primary: validPrimary(options, stored?.primaryControl) ?? automatic.primaryControl?.id ?? null,
    others: validOthers(options, stored?.secondaryControls) ?? automatic.secondaryControls,
  }
}

/** The options as the value rules of the household's sheet read them, with the person's own choice as the stored one. */
function asOwn(options: TileChoiceOptions, own: OwnChoice): TileChoiceOptions {
  const key = own.choice?.primaryValue
  return { ...options, stored: key === undefined ? null : { primaryValue: key }, automatic: { ...options.automatic, value: automaticOf(options).value } }
}

/** `null` = the hub offers no value to choose. */
export function valueRows(options: TileChoiceOptions, own: OwnChoice): readonly SheetOption[] | null {
  return options.values.length === 0 ? null : sheetOptions(asOwn(options, own), 'value')
}

/** The hub's words for the value Automatic shows; `null` = the device's state is its headline. */
export function automaticValueText(options: TileChoiceOptions): string | null {
  const value = automaticOf(options).value
  if (value === null) return null
  if (value.label.text !== '') return value.label.text
  return value.display === null || value.display.text === '' ? null : value.display.text
}

/** What a tap on a value stores: a key, `null` for Automatic, `undefined` when it changes nothing. */
export function pickedValue(options: TileChoiceOptions, own: OwnChoice, key: string | null): string | null | undefined {
  return patchFor(asOwn(options, own), 'value', key)?.primaryValue
}

/**
 * The controls the list offers one by one: those this row can draw. Modes are never on a row, and a stepper only where
 * it has room. Two controls for the one primary place, or two steppers for the one a row draws, cannot both be ticked
 * and both be drawn, and a player's controls are not taken away by a choice: there the list offers none, only Automatic
 * and None.
 */
export function pickableControls(options: TileChoiceOptions, room: RowRoom): readonly Control[] {
  if (room.fixedControls) return []
  const drawable = options.controls.filter((c) => c.kind === 'toggle' || (c.kind === 'stepper' && room.stepper))
  const several = (slot: 'primary' | 'secondary'): boolean => drawable.filter((c) => c.slots.includes(slot)).length > 1
  return several('primary') || several('secondary') ? [] : drawable
}

export interface ControlsView {
  readonly mode: 'automatic' | 'none' | 'chosen'
  readonly rows: readonly { readonly id: string; readonly label: string; readonly ticked: boolean }[]
}

/** `null` = no control may be chosen (a person who only watches, or a device with none). */
export function controlsView(options: TileChoiceOptions, own: OwnChoice, room: RowRoom): ControlsView | null {
  if (options.controls.length === 0) return null
  const pickable = pickableControls(options, room)
  const rowsOf = (ticked: readonly string[]): ControlsView['rows'] =>
    pickable.map((c) => ({ id: c.id, label: c.label.text, ticked: ticked.includes(c.id) }))
  if (own.noControls) return { mode: 'none', rows: rowsOf([]) }
  const primary = validPrimary(options, own.choice?.primaryControl)
  const others = validOthers(options, own.choice?.secondaryControls)
  if (primary === undefined && others === undefined) return { mode: 'automatic', rows: rowsOf([]) }
  const automatic = automaticOf(options)
  // With no primary of its own the row still draws the automatic one, so it is ticked.
  const drawn = [primary ?? automatic.primary, ...(others ?? automatic.others)].filter((id): id is string => id !== null)
  return { mode: 'chosen', rows: rowsOf(drawn) }
}

/** What a tap on a control stores, `null` when it changes nothing the row draws. */
export function toggledControls(options: TileChoiceOptions, own: OwnChoice, room: RowRoom, id: string): AccessoryControlsPick | null {
  const view = controlsView(options, own, room)
  if (view === null || !view.rows.some((r) => r.id === id)) return null
  const before = view.rows.filter((r) => r.ticked).map((r) => r.id)
  const after = before.includes(id) ? before.filter((other) => other !== id) : [...before, id]
  if (after.length === 0) return { kind: 'none' }
  const primary = after.find((other) => takes(options, other, 'primary'))
  const pick: AccessoryControlsPick = {
    kind: 'chosen',
    ...(primary === undefined ? {} : { primary }),
    secondary: after.filter((other) => other !== primary),
  }
  // Without a primary of its own the row draws the automatic one again: taking that one off changes nothing.
  const next: OwnChoice = { choice: { primaryControl: pick.primary, secondaryControls: pick.secondary }, noControls: false }
  const drawn = controlsView(options, next, room)?.rows.filter((r) => r.ticked).map((r) => r.id) ?? []
  const same = view.mode === 'chosen' && drawn.length === before.length && drawn.every((other) => before.includes(other))
  return same ? null : pick
}
