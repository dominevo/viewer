/**
 * The shapes the Row level reads: what the hub answered (design, tile, values) and what the Row draws from it.
 * All of them come from the hub's own contract; nothing here names a device kind.
 */
import type { DeviceTile, TileConfirm, WidgetCommand, WidgetControl, WidgetDesign } from '@dominevo/types/client'

import type { CapOutput } from '../data/cap-types.js'
import type { DeviceTone } from '../hero/device-tone.js'

export type ReadValueResult = CapOutput<'deviceTiles', 'readValues'>['items'][number]

/** What the hub knows of one device at the Row level, read together. */
export interface LevelRowData {
  readonly design: WidgetDesign
  readonly commands: Readonly<Record<string, WidgetCommand>>
  readonly controls: Readonly<Record<string, WidgetControl>>
  readonly tile: DeviceTile
  /** A reading by its source key (`null` for one with no value); `null` itself while `readValues` is pending or failed. */
  readonly values: ReadonlyMap<string, ReadValueResult | null> | null
  /**
   * The value this person chose for their own row, by the hub's key, and only while the device offers it. Absent = the
   * row says what its design says (`tile.value` alone is no choice: the hub fills it for many devices).
   */
  readonly ownValue?: string
}

/** One part of the state text: `priority` 0 is never dropped, a higher number drops first. */
export interface StatePart {
  readonly text: string
  readonly priority: number
  /** The device's own words (state, badge) rather than a measurement. */
  readonly kind: 'text' | 'value'
}

/** What a tap on an action does. */
export type ActionEffect =
  | { readonly kind: 'run'; readonly action: string }
  /** `value` is the hub's own operand of the control (a text, or -1 / 1 for a step it resolves); none = the caller's. */
  | { readonly kind: 'control'; readonly controlId: string; readonly value?: number | string }
  | { readonly kind: 'open' }
  /** Opens the device's remote in place; the hub is sent nothing. */
  | { readonly kind: 'remote' }

export interface ActionView {
  readonly id: string
  readonly iconKey: string
  readonly label: string
  readonly effect: ActionEffect
  /** The first tap arms, the second runs. */
  readonly confirm: TileConfirm | null
  /** The hub's own: 0 = never dropped, a higher number drops first. */
  readonly priority: number
  /** A switch the tile says is on (`selectedBind`); a plain action is never selected. */
  readonly selected: boolean
  /** A control the hub offered with no command, or whose `enabledBind` is not true: drawn dimmed and never run. */
  readonly disabled: boolean
  /** Actions of one control share its key and are drawn together (a fan's two oscillation switches). */
  readonly group: string | null
}

export interface StepperView {
  readonly id: string
  readonly action: string
  /** The shown value with its unit; a device that reports none has no stepper at all. */
  readonly text: string
  readonly minusTo: number | null
  readonly plusTo: number | null
  /** The hub's own: 0 = never dropped, a higher number drops first. */
  readonly priority: number
  /** A stepper of the hub's own intents: its steps run this control with -1 / 1 and no value is computed here. */
  readonly controlId: string | null
}

export interface RowView {
  readonly iconKey: string
  readonly tone: DeviceTone
  readonly lit: boolean
  readonly name: string
  readonly state: readonly StatePart[]
  /** The headline reading of a sensor-like device, drawn before the state. */
  readonly value: string | null
  readonly actions: readonly ActionView[]
  readonly stepper: StepperView | null
  /** The controls are the tile's units (`row-units.ts`): fitted by {@link unitsRight}, the stepper first. */
  readonly fromUnits: boolean
}

/** The device whose remote to open: the row's own, or the child it stands in for. */
export interface RemoteTarget {
  readonly deviceId: number
  readonly name: string
}
