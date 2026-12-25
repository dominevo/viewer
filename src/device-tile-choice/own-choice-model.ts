/**
 * What one person's sheet of a camera's device shows and stores (planning#1543), from the hub's answer
 * (`getOwnTileChoiceOptions`) and the person's own document. "Automatic" is the choice made for everybody, which the
 * hub's options carry as `stored`, else what the hub picks; a key the device no longer offers draws as Automatic and
 * stays in the document.
 *
 * The hub holds the controls in two fields (one that may take the primary slot, and an ordered list of the others) and
 * the sheet shows one list. What is ticked there is what the row draws: see {@link pickableControls} for what the list
 * holds. "None" is only the person's own `noControls`; a stored choice that does not apply now reads Automatic and is
 * kept.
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
  /** The row draws the tile's own units, or is drawn without the hub's design: a choice takes no control away. */
  readonly fixedControls: boolean
  /** A stepper has room beside the commands that are always there. */
  readonly stepper: boolean
  /** The row has a command this person may use, or had one they took off: None can be said of it. */
  readonly commands: boolean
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

export interface PickableControls {
  readonly controls: readonly Control[]
  /** Only one of them can be on the row: the list is a single choice, with Automatic and None. */
  readonly single: boolean
}

/**
 * The controls the list offers one by one: those this row can draw. Modes are never on a row, and a stepper only where
 * it has room. Several buttons that take the one primary place (the arm modes of an alarm, start and dock of a robot)
 * are a single choice; the one stepper a row draws can be ticked beside a lone button. Of two steppers the row draws
 * one, whichever comes first, so neither is offered.
 */
export function pickableControls(options: TileChoiceOptions, room: RowRoom): PickableControls {
  const drawable = room.fixedControls ? [] : options.controls.filter((c) => c.kind === 'toggle' || (c.kind === 'stepper' && room.stepper))
  const buttons = drawable.filter((c) => c.slots.includes('primary'))
  const others = drawable.filter((c) => !c.slots.includes('primary'))
  const single = others.length !== 1 || buttons.length > 1
  return { controls: single ? buttons : drawable, single }
}

export interface ControlsView {
  readonly mode: 'automatic' | 'none' | 'chosen'
  readonly single: boolean
  readonly rows: readonly { readonly id: string; readonly label: string; readonly ticked: boolean }[]
}

/**
 * `null` = there is nothing to choose: the hub offers this person no control and the row has no command of theirs. A
 * row with a command the hub lists no choice for (an appliance's pause) still has Automatic and None.
 */
export function controlsView(options: TileChoiceOptions, own: OwnChoice, room: RowRoom): ControlsView | null {
  if (options.controls.length === 0 && !room.commands) return null
  const { controls, single } = pickableControls(options, room)
  const rowsOf = (ticked: readonly string[]): ControlsView['rows'] =>
    controls.map((c) => ({ id: c.id, label: c.label.text, ticked: ticked.includes(c.id) }))
  if (own.noControls) return { mode: 'none', single, rows: rowsOf([]) }
  const primary = validPrimary(options, own.choice?.primaryControl)
  const others = validOthers(options, own.choice?.secondaryControls)
  // In a single choice the button is the whole choice: the empty list stored beside it says nothing by itself.
  if (primary === undefined && (single || others === undefined)) return { mode: 'automatic', single, rows: rowsOf([]) }
  const automatic = automaticOf(options)
  // With no primary of its own the row still draws the automatic one, so it is ticked.
  const drawn = rowsOf([primary ?? automatic.primary, ...(others ?? automatic.others)].filter((id): id is string => id !== null))
  return drawn.some((row) => row.ticked) ? { mode: 'chosen', single, rows: drawn } : { mode: 'automatic', single, rows: drawn }
}

/** What a tap on a control stores, `null` when it changes nothing the row draws. */
export function toggledControls(options: TileChoiceOptions, own: OwnChoice, room: RowRoom, id: string): AccessoryControlsPick | null {
  const view = controlsView(options, own, room)
  const row = view?.rows.find((r) => r.id === id)
  if (view === null || row === undefined) return null
  if (view.single) return row.ticked ? null : { kind: 'chosen', primary: id, secondary: [] }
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
